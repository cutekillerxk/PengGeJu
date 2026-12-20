import { randomBytes, createHash } from 'node:crypto'
import { requireValid, send } from './room-protocol.js'

const HOST_GRACE = 30_000
export const RESUME_GRACE = 5 * 60_000
export const BOT_PREFIX = '机·'
export const isOnline = player => player.bot || !!player.client
const digest = token => createHash('sha256').update(token).digest('hex')

function validatedProfile(request) {
  const name = typeof request.name === 'string' ? request.name.trim().normalize() : ''
  requireValid(name.length && [...name].length <= 10 &&
    !/[<>\p{Cc}\p{Cs}\p{Bidi_Control}\u200b]/u.test(name), '请输入 1 至 10 个有效字符作为昵称')
  requireValid(!name.startsWith(BOT_PREFIX), '「机·」是机器人专用前缀，请换一个昵称')
  const { avatar } = request
  requireValid(Number.isInteger(avatar) && avatar >= 0 && avatar < 8, '请选择有效头像')
  return {name, avatar}
}

function makePlayer(request, client, uid) {
  const {name, avatar} = validatedProfile(request)
  return {
    id: randomBytes(12).toString('base64url'),
    uid, name, avatar, client, bot: false, ready: false, offlineAt: null,
  }
}

// Only a server-authenticated identity can match a reservation. Anonymous
// rooms still require the original tab's token, even for a matching name.
function accountSeat(room, uid) {
  return uid ? room?.players.find(p => !p.bot && p.uid === uid) : null
}

function canResume(player, now) {
  return !isOnline(player) && player.offlineAt != null && now < player.offlineAt + RESUME_GRACE
}

// Read current seats rather than maintaining a second, possibly stale index.
// Lobby listings deliberately exclude every private field of the seat and game.
function resumeRooms(rooms, uid, now) {
  const recent = []
  for (const room of rooms.values()) {
    const p = accountSeat(room, uid)
    if (!p || !canResume(p, now)) continue
    const active = !!room.game && room.game.phase !== 'ended'
    recent.push({
      code: room.code, gameId: room.gameId,
      handNumber: active ? room.handNumber : 0,
      expiresAt: p.offlineAt + RESUME_GRACE,
      playing: active && room.seats.has(p.id),
    })
  }
  return recent.sort((a,b) => b.expiresAt - a.expiresAt).slice(0, 3)
}

// Each server instance owns its connections. Only the room roster and seat
// token digests survive a restart, never the live socket maps.
export function createRoomSessions({ rooms, accounts, createRoom, joinRoom, onHostChange, planBots }) {
  const sessions = new WeakMap()
  const identities = new WeakMap()

  function accountRequest(client, request, now) {
    const { type } = request
    if (!accounts) return
    const session = sessions.get(client)
    let uid = identities.get(client)
    let login
    if (type === 'account') {
      requireValid(!session && !uid, '此连接已登录')
      if (request.token != null) {
        uid = accounts.authenticate(request.token)
        if (!uid) return send(client, {type:'error',reason:'invalidAccount',message:'登录已失效，请恢复或新建账号'})
      } else {
        login = accounts.create(validatedProfile(request))
      }
    } else if (type === 'recoverAccount') {
      requireValid(!session, '请先退出房间再恢复账号')
      login = accounts.recover(request.key, uid)
      requireValid(login, '恢复码无效、已使用或属于当前账号')
    } else {
      requireValid(uid, '账号未登录，请刷新重试')
      if (type === 'updateProfile') {
        // A personal table theme changes no seat identity or public outfit.
        const themeOnly = request.look && typeof request.look === 'object' &&
          Object.keys(request.look).length === 1 && typeof request.look.theme === 'string'
        requireValid(!session || themeOnly, '请先退出房间再修改资料')
        if (request.look !== undefined) {
          requireValid(request.name === undefined && request.avatar === undefined &&
            accounts.equip(uid,request.look), '请先解锁该装扮或称号')
        } else {
          // A name edit and an avatar tap may both be in flight. Only replace
          // the requested fields, including when two devices are logged in.
          const current = accounts.profile(uid)
          accounts.update(uid,validatedProfile({
            name: request.name === undefined ? current.name : request.name,
            avatar: request.avatar === undefined ? current.avatar : request.avatar,
          }))
        }
      } else if (type === 'issueKey') {
        requireValid(!session, '请先退出房间再管理账号')
        return send(client, {type:'recoveryKey',key:accounts.issueKey(uid)})
      }
    }
    uid = login?.uid ?? uid
    identities.set(client, uid)
    send(client, {
      type: 'account', account: accounts.read(uid), token: login?.token,
      restored: type === 'recoverAccount', resumeRooms: resumeRooms(rooms, uid, now),
    })
  }

  function setHost(room, player) {
    const previous = room.hostId
    room.hostId = player?.id ?? null
    if (player) player.ready = !!player.order
    if (previous !== room.hostId) onHostChange(room)
  }

  function checkHost(room, now) {
    const host = room.players.find(p => p.id === room.hostId)
    if (host && (host.client || now - host.offlineAt < HOST_GRACE)) return false
    const next = room.players.find(p => p.client && room.seats.has(p.id)) ||
      room.players.find(p => p.client)
    if (!next && host) return false
    setHost(room, next)
    return !!next
  }

  function detach(player, reason) {
    if (!player.client) return
    sessions.delete(player.client)
    send(player.client, { type: 'left', reason })
    player.client = null
  }

  function disconnect(client, now) {
    const current = sessions.get(client)
    if (!current) return
    sessions.delete(client)
    current.player.client = null
    current.player.offlineAt = now
    return current.room
  }

  function remove(room, player, reason) {
    detach(player, reason)
    room.players = room.players.filter(p => p !== player)
  }

  function expire(room, now) {
    const before = room.players.length
    room.players = room.players.filter(p => isOnline(p) || canResume(p, now))
    return before !== room.players.length
  }

  function restoreClock(room, player, now) {
    if (room.restoreAt == null) return
    // A spectator may return while the original seats are still offline.
    // Preserve the saved clock until an actual participant comes back.
    if (room.game && room.game.phase !== 'ended' && !room.seats.has(player.id)) return
    if (room.game?.deadline != null) {
      const pause = Math.max(0, now - room.restoreAt)
      room.game.deadline += pause
      if (room.game.roundEnd != null) room.game.roundEnd += pause
      planBots(room, now)
    }
    room.restoreAt = null
  }

  function enter(client, request, now) {
    requireValid(!sessions.has(client), '请先退出当前房间')
    const { type, code } = request
    const uid = identities.get(client)
    requireValid(!accounts || uid, '请刷新页面，登录账号后再进房')
    let room = rooms.get(code)
    const previous = type === 'join' ? accountSeat(room, uid) : null
    // An expired lobby card must never create a new seat (or rejoin after a kick).
    if (type === 'join' && request.resumeOnly === true) {
      requireValid(previous, '原座位已不在房间，请重新加入')
    }
    let player = previous
    if (previous || type === 'resume') {
      if (previous) {
        requireValid(!previous.client, '此账号已在房间中')
      } else {
        const hash = typeof request.token === 'string' ? digest(request.token) : ''
        player = room?.players.find(p => !p.bot && p.tokenHash === hash)
      }
      if (!player || player.uid !== uid || (!player.client && !canResume(player, now))) {
        send(client, { type: 'error', message: '座位已失效，请重新加入', reason: 'expired' })
        return
      }
      detach(player, 'replaced')
      player.client = client
      player.offlineAt = null
    } else {
      player = makePlayer(accounts ? accounts.profile(uid) : request, client, uid)
      if (type === 'create') {
        room = createRoom(player, request, now)
        rooms.set(room.code, room)
      } else {
        requireValid(room, '房间不存在，请核对房间号')
        requireValid(room.restoreAt == null || !room.game || room.game.phase === 'ended',
          '牌局恢复中，请等原玩家回桌后再加入')
        joinRoom(room, player)
      }
    }
    player.flair = accounts?.publicFlair?.(uid) || null
    restoreClock(room, player, now)
    if (room.restoreAt == null) checkHost(room, now)
    sessions.set(client, { room, player })
    // A stale tab must not be able to replace an account-recovered seat.
    const token = type === 'resume' ? request.token : randomBytes(32).toString('base64url')
    player.tokenHash = digest(token)
    send(client, { type: 'session', code: room.code, token, id: player.id, ...(previous ? { resumed:true } : {}) })
    return room
  }

  return {
    get: client => sessions.get(client),
    forget: client => sessions.delete(client),
    accountRequest, enter, disconnect, remove, expire, checkHost, setHost,
  }
}
