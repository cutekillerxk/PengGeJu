import { randomBytes, randomInt } from 'node:crypto'
import { send, requireValid } from './room-protocol.js'
import { screenIds, screenRoom } from './screen-view.js'

export const SCREEN_PROTOCOL = 'pgj-screen-v1'
const PAIR_MS = 5 * 60_000
const RESUME_MS = 5 * 60_000
const IDLE_MS = 2 * 60_000

// Only the local reverse proxy may provide the actual source address. A
// global cap also bounds the number of keys held for distributed failures.
function source(req) {
  const ip = req.socket.remoteAddress
  const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(ip)
  return local && req.headers['x-real-ip'] || ip
}

// Nothing here is stored in the room, on a seat, or in the account database.
// Codes are consumed on first use. A reconnect replaces the previous socket
// and consumes its ticket synchronously before any more state is published.
export function createScreens(rooms, clock) {
  const bindings = new Map()
  const codes = new Map()
  const tickets = new Map()
  const waiting = new Map()
  const failures = new Map()
  let attempts = 0
  let resetAt = 0

  function resetLimits(now) {
    if (now < resetAt) return
    resetAt = now + 60_000
    failures.clear()
    attempts = 0
  }

  function status(host, link, now) {
    send(host.client, {
      type: 'screenStatus', now, view:link?.view??'table', recap:link?.view==='recap',
      status: !link ? 'off' : link.code ? 'pairing' : link.client ? 'live' : 'reconnecting',
      code: link?.code, expiresAt: link?.expiresAt,
    })
  }

  function end(client, message) {
    send(client, {type: 'screenClosed', message})
    client.close(1000)
  }

  function drop(room, message = '房间或房主已变更，请重新配对', notify = true) {
    const link = bindings.get(room)
    if (!link) return
    bindings.delete(room)
    codes.delete(link.code)
    tickets.delete(link.token)
    if (link.client) end(link.client, message)
    if (notify) status(link.host, null, clock())
  }

  function valid(link, now) {
    if (!link) return false
    if (link.host.id !== link.room.hostId || rooms.get(link.room.code) !== link.room) {
      drop(link.room)
      return false
    }
    if (link.expiresAt != null && now >= link.expiresAt) {
      drop(link.room, '配对已过期，请重新配对')
      return false
    }
    return true
  }

  function publish(room, now, next) {
    const link = bindings.get(room)
    if (!valid(link, now)) return
    // Change the stage once. A later broadcast must not override a manual
    // switch back to the table during the ceremony.
    let view=link.view
    if (room.festival?.phase==='awards' && link.awarded!==room.festivalRevision) {
      link.awarded=room.festivalRevision
      view='awards'
    } else if (room.serial!==link.serial || (!room.festival && ['scores','awards'].includes(view)) ||
      (view==='awards' && room.festival?.phase!=='awards')) view='table'
    link.serial=room.serial
    if (view!==link.view) {
      link.view=view
      status(link.host, link, now)
    }
    if (!link.client) return
    try {
      send(link.client, {type: 'screenState', now, room: screenRoom(room, link, next)})
    } catch (error) {
      // Projection failures must never abort a player's action or the timer.
      console.error('Screen snapshot failed', error)
      drop(room, '大屏暂时不可用，请稍后重试')
    }
  }

  // Ephemeral events are never queued or replayed to a newly paired display.
  function react(room,kind,id,targetId,effect) {
    const link=bindings.get(room)
    if(!link?.client || link.host.id!==room.hostId || link.client.bufferedAmount>65536)return
    const msg={type:'screenReact',serial:room.serial,kind,id:link.ids(id),targetId:link.ids(targetId)}
    if(effect?.spectator)msg.spectator=true
    if(effect?.chorus){msg.chorus=true;msg.count=effect.count}
    send(link.client,msg)
  }

  function control(room, host, action, now, requestedView) {
    requireValid(host.id === room.hostId, '仅房主可以管理大屏')
    const link = bindings.get(room)
    if (action === 'open') {
      let code
      do { code = String(randomInt(1_000_000)).padStart(6, '0') } while (rooms.has(code) || codes.has(code))
      if (link) drop(room, '房主已重新配对', false)
      const ended=room.festival?.phase==='awards'
      const pending = {room, host, ids: screenIds(), code, expiresAt: now + PAIR_MS, serial:room.serial,
        view:ended?'awards':'table', awarded:ended?room.festivalRevision:null}
      bindings.set(room, pending)
      codes.set(code, pending)
      return status(host, pending, now)
    }
    if (action === 'close') return link ? drop(room, '房主已关闭大屏') : status(host, null, now)
    if (action === 'status') {
      if (!link || valid(link, now)) status(host, link, now)
      return
    }
    requireValid(action === 'recap'||action==='view', '无效的大屏操作')
    requireValid(valid(link, now) && !link.code, '请先配对大屏')
    const view=action==='recap'?(link.view==='recap'?'table':'recap'):requestedView
    requireValid(['table','scores','recap','awards'].includes(view),'无效的大屏视图')
    requireValid(view==='table'||!room.game||room.game.phase==='ended','请在本局结束后播放回顾或切换榜单')
    if(view==='scores')requireValid(room.festival,'请先开启聚会')
    if(view==='awards')requireValid(room.festival?.phase==='awards','本场聚会还未颁奖')
    link.view=view
    link.serial=room.serial
    status(host, link, now)
    publish(room, now)
  }

  function serve(client, req) {
    const ip = source(req)
    waiting.set(client, clock() + IDLE_MS)
    let link
    let errors = 0
    client.on('close', () => {
      waiting.delete(client)
      if (!link || link.client !== client || bindings.get(link.room) !== link) return
      link.client = null
      const now = clock()
      link.expiresAt = now + RESUME_MS
      status(link.host, link, now)
    })
    function reject(message) {
      send(client, {type:'error', message})
      if (++errors >= 5) client.close(1008)
    }
    client.on('message', (data, binary) => {
      // The display channel cannot enter the account/room request handler,
      // including before pairing, after expiry, or while the socket closes.
      if (errors >= 5) return
      let request
      try {
        if (!binary && data.length <= 256) request = JSON.parse(data.toString())
      } catch {}
      if (link) {
        if (link.client !== client || bindings.get(link.room) !== link) return
        if (request?.type === 'unpair') return drop(link.room, '已退出大屏')
        return reject('大屏仅供观看')
      }
      if (!waiting.has(client)) return
      const now = clock()
      let match
      if (request?.type === 'pair') {
        resetLimits(now)
        const failed = failures.get(ip) ?? 0
        if (failed >= 10 || attempts >= 60) {
          waiting.delete(client)
          send(client, {type:'error', message:'尝试次数过多，请稍后再试'})
          return client.close(1008)
        }
        match = codes.get(request.code)
        if (!valid(match, now)) {
          failures.set(ip, failed + 1)
          attempts++
          return reject('配对码不正确或已过期')
        }
      } else if (request?.type === 'resume') {
        match = tickets.get(request.token)
        if (!valid(match, now)) {
          waiting.delete(client)
          return end(client, '连接已过期，请重新配对')
        }
      } else return reject('大屏仅支持配对与重连')

      waiting.delete(client)
      link = match
      codes.delete(link.code)
      tickets.delete(link.token)
      const previous = link.client
      link.code = link.expiresAt = undefined
      link.client = client
      link.token = randomBytes(32).toString('base64url')
      tickets.set(link.token, link)
      if (previous) end(previous, '大屏已重新连接')
      send(client, {type:'paired', token:link.token})
      status(link.host, link, now)
      publish(link.room, now)
    })
  }

  function tick(now) {
    for (const link of bindings.values()) valid(link, now)
    for (const [client, expiresAt] of waiting) if (now >= expiresAt) {
      waiting.delete(client)
      client.close(1000)
    }
    if (attempts) resetLimits(now)
  }

  function ink(room,delta) {
    const link=bindings.get(room)
    if(link?.client && valid(link,clock()))send(link.client,delta)
  }

  return {control, react, ink, publish, serve, drop, tick, reserved: code => codes.has(code)}
}
