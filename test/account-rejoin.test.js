import test from 'node:test'
import assert from 'node:assert/strict'
import { on, once } from 'node:events'
import { createServer } from 'node:http'
import WebSocket from 'ws'
import { openAccounts } from '../server/accounts.js'
import { roomStore } from '../server/room-store.js'
import { attachRooms } from '../server/rooms.js'
import { sender } from '../test-support/protocol.js'

// Reopening a page retains the account login but loses the tab's seat token.
// Use real socket messages, a controlled clock and isolated SQLite databases.
async function table(t, { anonymous = false, snapshots = false } = {}) {
  let now = 1_800_000_000_000
  let server, stop, code
  const accounts = anonymous ? null : openAccounts(':memory:')
  const db = snapshots ? roomStore(':memory:') : null
  // Flush the real serialized snapshots but keep the in-memory DB across boots.
  const store = db && { ...db, close: db.flush }
  async function boot() {
    server = createServer()
    stop = attachRooms(server, { accounts, store, clock: () => now, games: ['ddz'] })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
  }
  async function shutdown() {
    stop()
    await new Promise(resolve => server.close(resolve))
  }
  await boot()
  t.after(async () => {
    await shutdown()
    db?.close(now)
    accounts?.close()
  })
  async function restart(elapsed) {
    await shutdown()
    now += elapsed
    await boot()
  }
  async function connect(name, credential) {
    const socket = new WebSocket('ws://127.0.0.1:' + server.address().port + '/ws')
    await once(socket, 'open')
    const frames = on(socket, 'message', { signal: AbortSignal.timeout(8000) })
    t.after(() => frames.return())
    const send = sender(socket)
    async function take(type, matches = () => true) {
      for (;;) {
        const m = JSON.parse((await frames.next()).value[0])
        if (m.type === type && matches(m)) return m
        assert.equal(m.type, 'state', m.message || '等待 ' + type + ' 收到 ' + m.type)
      }
    }
    const state = async matches => (await take('state', m => !matches || matches(m.room))).room
    const p = { send, take, socket, state }
    if (accounts && (name || credential)) {
      send({ type: 'account', name, avatar: 1, token: credential })
      const m = await take('account')
      p.credential = credential || m.token
      p.uid = m.account.uid
      p.resumeRooms = m.resumeRooms
    }
    p.enter = async (request = {}) => {
      send({ type: code ? 'join' : 'create', code, gameId: 'ddz', name, avatar: 1, ...request })
      const session = await take('session')
      code = session.code
      return Object.assign(p, { ...session, room: await state() })
    }
    return p
  }
  const join = async name => (await connect(name)).enter()
  const reopen = async p => (await connect(undefined, p.credential)).enter()
  async function start() {
    const players = []
    for (const name of ['甲', '乙', '丙']) {
      const p = await join(name)
      if (players.length) p.send({ type: 'ready', ready: true })
      players.push(p)
    }
    const [host] = players
    await host.state(r => r.players.length === 3 && r.players.every(p => p.ready))
    host.send({ type: 'start' })
    for (const p of players) p.room = await p.state(r => !!r.game)
    return players
  }
  return { connect, join, reopen, start, restart, time: () => now, advance: ms => { now += ms } }
}

async function disconnect(p, observer) {
  p.socket.close()
  await observer.state(r => r.players.some(q => q.id === p.id && !q.online))
}

test('重开页面从原房号恢复同一手牌与时限，轮换凭据，旧标签不能再顶替当前座位', async t => {
  const { start, connect, advance } = await table(t)
  const [host, guest] = await start()
  await disconnect(guest, host)
  advance(8200)
  const fresh = await connect(undefined, guest.credential)
  await fresh.enter({ token: guest.token })
  assert.equal(fresh.resumed, true)
  assert.equal(fresh.id, guest.id)
  assert.notEqual(fresh.token, guest.token)
  assert.deepEqual(fresh.room.game, guest.room.game)
  assert.deepEqual(fresh.room.players, guest.room.players)
  const old = await connect(undefined, guest.credential)
  old.send({ type: 'resume', code: guest.code, token: guest.token })
  assert.equal((await old.take('error')).reason, 'expired')
  old.send({ type: 'join', code: guest.code })
  assert.match((await old.take('error')).message, /此账号已在房间中/)
  // Refresh with the current tab token retains the original resume contract.
  await old.enter({ type: 'resume', token: fresh.token })
  assert.equal((await fresh.take('left')).reason, 'replaced')
  assert.equal(old.id, guest.id)
  assert.equal(old.token, fresh.token)
  assert.equal(old.resumed, undefined)
})

test('只按已登录账号查找离线座位，未登录、同名或提交 UID 不授予原座', async t => {
  const { start, connect } = await table(t)
  const [host, guest] = await start()
  await disconnect(guest, host)
  const anon = await connect()
  anon.send({ type: 'join', code: host.code, uid: guest.uid, name: '乙' })
  assert.match((await anon.take('error')).message, /登录账号/)
  const sameName = await connect('乙')
  sameName.send({ type: 'join', code: host.code, uid: guest.uid })
  assert.match((await sameName.take('error')).message, /昵称/)
  const other = await connect('丁')
  await other.enter({ uid: guest.uid, name: '乙' })
  assert.notEqual(other.id, guest.id)
  assert.equal(other.resumed, undefined)
  assert.deepEqual(other.room.game.hand, [])
})

test('未启用账号库时仍须持有原座位凭据才能恢复', async t => {
  const { join, connect } = await table(t, { anonymous: true })
  const host = await join('甲'), guest = await join('乙')
  await disconnect(guest, host)
  const p = await connect('乙')
  p.send({ type: 'join', code: host.code, name: '乙', avatar: 1 })
  assert.match((await p.take('error')).message, /昵称/)
  await p.enter({ type: 'resume', token: guest.token })
  assert.equal(p.id, guest.id)
})

test('满员房中排队者保留顺序和准备状态，观战者仍看不到私牌', async t => {
  const { start, join, reopen } = await table(t)
  const [host] = await start()
  const first = await join('候补一')
  const second = await join('候补二')
  for (const p of [first, second]) {
    p.send({ type: 'seat', choice: 'play' })
    await p.state(r => r.players.find(q => q.id === p.id).queue > 0)
  }
  const viewer = await join('观战')
  for (let i = 0; i < 6; i++) await join('旁观' + i)
  const before = await host.state(r => r.players.length === 12)
  await disconnect(first, host)
  await disconnect(viewer, host)
  for (const p of [viewer, first]) {
    const back = await reopen(p)
    assert.equal(back.resumed, true)
    assert.equal(back.id, p.id)
    assert.equal(back.room.players.length, 12)
    assert.deepEqual(back.room.players.find(q => q.id === p.id), before.players.find(q => q.id === p.id))
    assert.deepEqual(back.room.game.hand, [])
  }
})

test('主动离开或被踢后的账号只能重新入房，不能复用原座位', async t => {
  const { join, reopen } = await table(t)
  const host = await join('甲')
  let guest = await join('乙')
  for (const reason of ['leave', 'kick']) {
    if (reason === 'leave') guest.send({ type: 'leave' })
    else host.send({ type: 'kick', id: guest.id })
    await guest.take('left')
    const fresh = await reopen(guest)
    assert.equal(fresh.resumed, undefined)
    assert.notEqual(fresh.id, guest.id)
    assert.notEqual(fresh.token, guest.token)
    assert.equal(fresh.room.players[1].ready, false)
    guest = fresh
  }
})

test('离线房主已移交权限时只恢复座位，过期再加入只能观战本局', async t => {
  const { start, reopen, advance } = await table(t)
  const [host, member] = await start()
  await disconnect(host, member)
  advance(31_000)
  await member.state(r => r.hostId === member.id)
  const back = await reopen(host)
  assert.equal(back.id, host.id)
  assert.equal(back.room.hostId, member.id)
  await disconnect(back, member)
  advance(300_000)
  await member.state(r => r.players.length === 2)
  const fresh = await reopen(host)
  assert.equal(fresh.resumed, undefined)
  assert.notEqual(fresh.id, host.id)
  assert.deepEqual(fresh.room.game.hand, [])
  assert.equal(fresh.room.players.find(p => p.id === fresh.id).playing, false)
})

test('重启后通过账号恢复，观战回房不启动计时，原玩家回桌只恢复一次计时', async t => {
  const { start, join, reopen, restart, connect } = await table(t, { snapshots: true })
  const [host, guest] = await start()
  const viewer = await join('旁观')
  await restart(65_000)
  const spectator = await reopen(viewer)
  assert.equal(spectator.resumed, true)
  assert.deepEqual(spectator.room.game.hand, [])
  const other = await connect('新人')
  other.send({ type: 'join', code: host.code })
  assert.match((await other.take('error')).message, /恢复中/)
  const a = await reopen(host)
  const b = await reopen(guest)
  for (const [p, original] of [[a, host], [b, guest]]) {
    assert.equal(p.resumed, true)
    assert.equal(p.id, original.id)
    assert.notEqual(p.token, original.token)
    assert.deepEqual(p.room.game.hand, original.room.game.hand)
    assert.equal(p.room.game.deadline, original.room.game.deadline + 65_000)
  }
  await restart(1000)
  const again = await connect(undefined, host.credential)
  again.send({ type: 'resume', code: host.code, token: host.token })
  assert.equal((await again.take('error')).reason, 'expired')
  await again.enter({ type: 'resume', token: a.token })
  assert.equal(again.id, host.id)
  assert.equal(again.room.game.deadline, host.room.game.deadline + 66_000)
})

async function refreshReservations(p) {
  p.send({ type: 'getAccount' })
  const response = await p.take('account')
  assert.equal(response.account.uid, p.uid)
  assert.equal(response.account.resumeRooms, undefined)
  return response.resumeRooms
}

test('继续游戏按离线时间倒序显示本人最近三个等待区，在线、被踢、退出立即移除', async t => {
  const { connect, advance, time } = await table(t)
  const lobby = await connect('橘子')
  assert.deepEqual(lobby.resumeRooms, [])
  const hosts = [], seats = []
  for (let i = 0; i < 4; i++) {
    const host = await (await connect('房主' + i)).enter({ type: 'create' })
    const p = await connect(undefined, lobby.credential)
    await p.enter({ code: host.code })
    hosts.push(host)
    seats.push(p)
  }
  assert.deepEqual(await refreshReservations(lobby), [])
  const expected = []
  for (const i of [2, 0, 3, 1]) {
    await disconnect(seats[i], hosts[i])
    expected.unshift({ code: hosts[i].code, gameId: 'ddz', handNumber: 0,
      playing: false, expiresAt: time() + 300_000 })
    advance(800)
  }
  const back = await connect(undefined, lobby.credential)
  assert.deepEqual(back.resumeRooms, expected.slice(0, 3))
  assert.deepEqual(await refreshReservations(lobby), expected.slice(0, 3))
  await back.enter({ code: expected.shift().code })
  assert.equal(back.id, seats[1].id)
  assert.deepEqual(await refreshReservations(lobby), expected)
  back.send({ type: 'leave' })
  await back.take('left')
  assert.deepEqual(await refreshReservations(lobby), expected)
  hosts[3].send({ type: 'kick', id: seats[3].id })
  await hosts[3].state(r => r.players.length === 1)
  lobby.send({ type:'join', code:hosts[3].code, resumeOnly:true })
  assert.match((await lobby.take('error')).message,/原座位/)
  assert.deepEqual(await refreshReservations(lobby), expected.slice(1))
  assert.deepEqual(await refreshReservations(hosts[0]), [])
})

test('继续游戏只提供必要字段，区分参赛与旁观，账号恢复后读取新身份的房间', async t => {
  const { start, join, connect, time } = await table(t)
  const [host, guest] = await start()
  const viewer = await join('观众')
  await disconnect(guest, host)
  await disconnect(viewer, host)
  const item = { code: host.code, gameId: 'ddz', handNumber: 1, expiresAt: time() + 300_000 }
  const spectator = await connect(undefined, viewer.credential)
  assert.deepEqual(spectator.resumeRooms, [{ ...item, playing: false }])
  const player = await connect(undefined, guest.credential)
  assert.deepEqual(player.resumeRooms, [{ ...item, playing: true }])
  player.send({ type: 'issueKey' })
  const { key } = await player.take('recoveryKey')
  spectator.send({ type: 'recoverAccount', key })
  const recovered = await spectator.take('account')
  assert.equal(recovered.account.uid, guest.uid)
  assert.deepEqual(recovered.resumeRooms, player.resumeRooms)
  const outsider = await connect('无关账号')
  outsider.send({ type: 'getAccount', uid: guest.uid })
  assert.deepEqual((await outsider.take('account')).resumeRooms, [])
  host.send({ type: 'lobby' })
  await host.state(r => !r.game)
  assert.deepEqual(await refreshReservations(player), [{ ...item, handNumber: 0, playing: false }])
})

test('继续游戏到五分钟整即失效，重复刷新不延长保留时间', async t => {
  const { join, connect, time, advance } = await table(t)
  const host = await join('甲')
  const guest = await join('乙')
  const lobby = await connect(undefined, guest.credential)
  const expiresAt = time() + 300_000
  await disconnect(guest, host)
  advance(299_999)
  assert.equal((await refreshReservations(lobby))[0].expiresAt, expiresAt)
  advance(1)
  assert.deepEqual(await refreshReservations(lobby), [])
  const again = await connect(undefined, guest.credential)
  assert.deepEqual(again.resumeRooms, [])
})

test('快照恢复沿用断线时刻，旧页面凭据失效不影响大厅按房号自动复位', async t => {
  const { start, connect, time, restart, advance } = await table(t, { snapshots: true })
  const [host, guest] = await start()
  await disconnect(guest, host)
  const expected = [{ code: host.code, gameId: 'ddz', handNumber: 1, playing: true, expiresAt: time() + 300_000 }]
  advance(5000)
  await restart(65_000)
  const lobby = await connect(undefined, guest.credential)
  assert.deepEqual(lobby.resumeRooms, expected)
  lobby.send({ type: 'resume', code: host.code, token: 'expired' })
  assert.equal((await lobby.take('error')).reason, 'expired')
  assert.deepEqual(await refreshReservations(lobby), expected)
  await lobby.enter({ code: expected[0].code })
  assert.equal(lobby.resumed, true)
  assert.equal(lobby.id, guest.id)
  assert.deepEqual(lobby.room.game.hand, guest.room.game.hand)
  assert.deepEqual((await connect(undefined, guest.credential)).resumeRooms, [])
})
