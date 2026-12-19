import test from 'node:test'
import assert from 'node:assert/strict'
import { once, on } from 'node:events'
import { createServer } from 'node:http'
import WebSocket from 'ws'
import { attachRooms } from '../server/rooms.js'
import { sender } from '../test-support/protocol.js'
import { chooseDdzAction } from '../server/bots/ddz.js'

async function fixture(t) {
  let now = 1_800_000_000_000
  const server = createServer()
  const stop = attachRooms(server, { clock: () => now })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => { stop(); server.close() })

  async function enter(name, req) {
    const ws = new WebSocket('ws://127.0.0.1:' + server.address().port + '/ws')
    await once(ws, 'open')
    const messages = on(ws, 'message', { signal: AbortSignal.timeout(10_000) })
    t.after(() => messages.return())
    const send = sender(ws)
    async function read(type) {
      const msg = JSON.parse((await messages.next()).value[0].toString())
      assert.equal(msg.type, type, msg.message)
      return msg
    }
    send({ name, avatar: 0, ...req })
    const { id, token, code } = await read('session')
    return { send, read, id, token, code, ws }
  }
  return { enter, advance: ms => { now += ms } }
}

test('斗地主联机房支持三人、私密视图、重连、互动、观战和跨局积分', async t => {
  const { enter, advance } = await fixture(t)
  const host = await enter('甲', { type: 'create', gameId: 'ddz' })
  const { code } = host
  const join = { type: 'join', code }
  const seats = [host]
  async function sync() {
    await Promise.all(seats.map(async c => { c.room = (await c.read('state')).room }))
    return host.room.game
  }
  async function send(c, msg) {
    c.send(msg)
    return sync()
  }
  await sync()
  for (const name of ['乙', '丙']) {
    const p = await enter(name, join)
    seats.push(p)
    await sync()
    await send(p, { type: 'ready', ready: true })
  }
  let game = await send(host, { type: 'start' })
  assert.equal(game.phase, 'bid')
  const original = seats[1]
  const resumed = await enter('乙', { type: 'resume', code, token: original.token })
  assert.equal((await original.read('left')).reason, 'replaced')
  seats[1] = resumed
  await sync()
  assert.equal(resumed.id, original.id)
  assert.deepEqual(resumed.room.game.hand, original.room.game.hand)

  const watcher = await enter('观战', join)
  seats.push(watcher)
  await sync()
  watcher.send({ type: 'act', action: { type: 'bid', score: 3, seq: game.seq } })
  assert.match((await watcher.read('error')).message, /观战/)
  const actor = seats.find(c => c.id === game.turnId)
  assert.ok(actor.room.game.canExtend)
  const before = game
  game = await send(actor, { type: 'extend', deadline: game.deadline })
  assert.equal(game.deadline, before.deadline + 15000)
  assert.equal(game.seq, before.seq)
  assert.ok(!actor.room.game.canExtend)
  actor.send({ type: 'react', targetId: resumed.id, kind: 'clap' })
  for (const c of seats) assert.deepEqual(await c.read('react'), {
    type: 'react', id: actor.id, targetId: resumed.id, kind: 'clap',
  })
  game = await send(actor, { type: 'act', action: { type: 'bid', score: 2, seq: game.seq } })
  assert.equal(game.highBid, 2)
  assert.equal(game.baseScore, 0)
  assert.equal(game.players.find(p => p.id === actor.id).bid, 2)
  const second = seats.find(c => c.id === game.turnId)
  second.send({ type: 'act', action: { type: 'bid', score: 1, seq: game.seq } })
  assert.match((await second.read('error')).message, /更高/)

  let steps = 0
  while (game.phase !== 'ended') {
    assert.ok(++steps < 180)
    const all = new Set()
    for (const c of seats) {
      const g = c.room.game
      assert.equal(g.seq, game.seq)
      assert.ok(g.players.every(p => !('hand' in p) && !('token' in p)))
      if (g.turnId !== c.id) assert.deepEqual(g.hints, [])
      if (c === watcher) assert.deepEqual(g.hand, [])
      assert.equal(g.hand.length, g.players.find(p => p.id === c.id)?.count ?? 0)
      for (const card of g.hand) {
        assert.ok(!all.has(card.id))
        all.add(card.id)
      }
    }
    const current = seats.find(c => c.id === game.turnId)
    const action = chooseDdzAction(current.room.game, current.id)
    advance(1000)
    game = await send(current, { type: 'act', action })
  }
  for (const c of seats) {
    assert.deepEqual(c.room.game.players, game.players)
    if (c !== watcher) assert.deepEqual(game.players.find(p => p.id === c.id).hand, c.room.game.hand)
    for (const p of game.players) {
      assert.equal(p.hand.length, p.count)
      assert.equal(Math.abs(p.delta), (p.id === game.landlordId ? 2 : 1) * game.baseScore * game.multiplier)
    }
  }
  const totals = game.players.map(p => p.delta)
  assert.deepEqual(host.room.players.map(p => p.score), [...totals, 0])
  assert.equal(watcher.room.players.at(-1).played, undefined)
  seats.pop()
  watcher.send({ type: 'leave' })
  await sync()
  assert.deepEqual(host.room.players.map(p => p.score), totals)
  const rematch = await send(host, { type: 'start' })
  assert.equal(rematch.handNumber, 2)
  assert.equal(rematch.phase, 'bid')
  assert.ok(rematch.players.every(p => p.bid === null && !('hand' in p)))
  assert.deepEqual(host.room.players.map(p => p.score), totals)
  assert.ok(host.room.players.every(p => p.played === 1))
})

test('斗地主单人陪练补两位机器人，机器人自动叫分，切回卧底清空', async t => {
  const { enter, advance } = await fixture(t)
  const host = await enter('甲', { type: 'create', gameId: 'ddz', practice: true })
  const state = async () => (await host.read('state')).room
  let room = await state()
  assert.equal(room.players.length, 3)
  assert.equal(room.players.filter(p => p.bot).length, 2)
  assert.equal(room.game.hand.length, 17)
  if (room.game.turnId === host.id) {
    host.send({ type: 'act', action: { type: 'bid', seq: room.game.seq, score: 1 } })
    room = await state()
  }
  const before = room.game
  advance(2000)
  room = await state()
  assert.equal(room.game.seq, before.seq + 1)
  assert.equal(room.game.lastAction.id, before.turnId)
  assert.ok(!room.game.lastAction.auto)
  const bid = room.game.players.find(p => p.id === before.turnId).bid
  assert.ok([0, 1, 2, 3].includes(bid) && (!bid || bid > before.highBid))
  host.send({ type: 'lobby' })
  await state()
  host.send({ type: 'switch', gameId: 'spy' })
  room = await state()
  assert.equal(room.gameId, 'spy')
  assert.deepEqual(room.players.map(p => p.id), [host.id])
})
