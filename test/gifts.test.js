import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'node:http'
import { on, once } from 'node:events'
import WebSocket from 'ws'
import { attachRooms } from '../server/rooms.js'
import { sender } from '../test-support/protocol.js'

const kinds = ['flower', 'tomato', 'egg', 'toast', 'highfive', 'coin']

// Use a real loopback room with a fixed clock so 1799/1800 ms are distinct.
async function table(t, gameId, count) {
  let now = 1_800_000_000_000
  const server = createServer()
  const stop = attachRooms(server, { clock: () => now })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => { stop(); server.close() })
  const players = []
  async function sync() {
    await Promise.all(players.map(async p => { p.room = (await p.read('state')).room }))
    return players[0].room.game
  }
  async function join() {
    const ws = new WebSocket('ws://127.0.0.1:' + server.address().port + '/ws')
    await once(ws, 'open')
    const messages = on(ws, 'message', { signal: AbortSignal.timeout(8000) })
    t.after(() => messages.return())
    const send = sender(ws)
    async function read(type) {
      const msg = JSON.parse((await messages.next()).value[0])
      assert.equal(msg.type, type, msg.message)
      return msg
    }
    const request = players.length ? { type: 'join', code: players[0].code }
      : { type: 'create', gameId, practice: count === 1 }
    send({ ...request, name: '玩家' + players.length, avatar: players.length })
    const { id, code } = await read('session')
    const player = { id, code, send, read }
    players.push(player)
    await sync()
    return player
  }
  const host = await join()
  for (let i = 1; i < count; i++) {
    const friend = await join()
    friend.send({ type: 'ready', ready: true, settingsVersion: friend.room.settingsVersion })
    await sync()
  }
  if (count > 1) {
    host.send({ type: 'start' })
    await sync()
  }
  async function act(player, action) {
    player.send({ type: 'act', action })
    return sync()
  }
  async function react(player, kind, targetId) {
    player.send({ type: 'react', kind, targetId, id: '伪造来源', text: '不会转发' })
    for (const p of players) {
      assert.deepEqual(await p.read('react'), { type: 'react', kind, id: player.id, targetId: targetId ?? null })
    }
  }
  return { players, join, act, react, advance: ms => { now += ms } }
}

async function reject(player, kind, targetId, reason) {
  player.send({ type: 'react', kind, targetId })
  assert.match((await player.read('error')).message, reason)
}

test('六种道具必须指定同桌其他座位，观战者只接收，互动不消耗出牌机会', async t => {
  const { players, join, act, react, advance } = await table(t, 'poker', 2)
  const [host, guest] = players
  const watcher = await join()
  const before = host.room.game
  for (const kind of kinds) {
    await reject(host, kind, undefined, /其他玩家/)
    await reject(host, kind, host.id, /其他玩家/)
  }
  for (const target of [null, 1, [guest.id]]) await reject(host, 'flower', target, /其他玩家/)
  for (const target of ['已离席', watcher.id]) await reject(host, 'flower', target, /座位/)
  await reject(watcher, 'tomato', guest.id, /观战/)
  for (const kind of kinds) {
    await react(host, kind, guest.id)
    advance(1800)
  }
  // No state push should have intervened. The original decision receipt is
  // still accepted and only this call moves the turn to the other player.
  assert.equal(before.turnId, host.id)
  const after = await act(host, { type: 'call' })
  assert.equal(after.decision, before.decision + 1)
  assert.equal(after.turnId, guest.id)
  assert.equal(after.match, before.match)
})

test('道具与表情共享每人 1800 毫秒冷却，接收方可以立即回礼', async t => {
  const { players: [a, b], react, advance } = await table(t, 'poker', 2)
  await react(a, 'flower', b.id)
  await react(b, 'highfive', a.id)
  advance(1799)
  await reject(a, 'clap', undefined, /稍等/)
  advance(1)
  await react(a, 'clap')
  advance(1799)
  await reject(a, 'coin', b.id, /稍等/)
  advance(1)
  await react(a, 'coin', b.id)
})

test('陪练中的机器人也能作为道具目标', async t => {
  const { players: [host], react } = await table(t, 'poker', 1)
  const bot = host.room.players.find(p => p.bot && p.playing)
  await react(host, 'toast', bot.id)
})

test('谁是卧底投票时暂停道具，出局玩家不能干扰下一轮发言', async t => {
  const { players, act, react } = await table(t, 'spy', 4)
  const [a, b] = players
  // In a four-player test room the majority word identifies a civilian.
  const out = players.find(p => players.some(q => p !== q && p.room.game.word === q.room.game.word))
  const alive = players.filter(p => p !== out)
  let game
  for (const p of players) game = await act(p, { type: 'confirm' })
  for (let i = 0; i < players.length; i++) {
    game = await act(players.find(p => p.id === game.turnId), { type: 'done' })
  }
  assert.equal(game.phase, 'vote')
  await reject(a, 'tomato', b.id, /投票/)
  for (const p of players) {
    game = await act(p, { type: 'vote', targetId: p === out ? alive[0].id : out.id })
  }
  assert.equal(game.phase, 'speak')
  assert.equal(game.players.find(p => p.id === out.id).alive, false)
  await reject(out, 'egg', alive[0].id, /出局/)
  await react(alive[0], 'flower', alive[1].id)
})
