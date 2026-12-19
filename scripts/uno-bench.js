import assert from 'node:assert/strict'
import { on, once } from 'node:events'
import { createServer } from 'node:http'
import { performance } from 'node:perf_hooks'
import { setTimeout as sleep } from 'node:timers/promises'
import WebSocket from 'ws'
import { attachRooms } from '../server/rooms.js'

const server = createServer()
const stop = attachRooms(server, { games: ['uno'] })
const clients = []
const warmup = 20
const durations = []
const actions = {}
let room

async function receive(client) {
  const { value, done } = await client.frames.next()
  assert.ok(!done, '连接已关闭')
  return value[0]
}

function decode(frame, type) {
  const msg = JSON.parse(frame.toString())
  if (msg.type !== type) throw new Error(msg.message || '未收到预期消息 ' + type)
  return msg
}

// Limit each socket to a burst of 20 and then one new request per 110 ms.
// This includes join, ready and rematch requests. Wait outside the measured span.
async function pace(client) {
  const wait = client.queue - 19 * 110 - performance.now()
  if (wait > 0) await sleep(Math.ceil(wait))
  client.queue = Math.max(client.queue, performance.now()) + 110
}

function verify(frames, action) {
  const visibleCards = new Set()
  let reference
  for (const [i, frame] of frames.entries()) {
    const { room: current, now } = decode(frame, 'state')
    const { game, ...lobby } = current
    const client = clients[i]
    assert.equal(lobby.gameId, 'uno')
    assert.equal(lobby.players.length, clients.length)
    assert.equal(lobby.players[i].id, client.id)
    assert.ok(lobby.players.every(p => !('token' in p || 'hand' in p)))
    client.game = game
    let shared = null
    if (game) {
      const { hand, playableIds, drawnId, canDraw, canPass, canAccept, canChallenge,
        canCallUno, canCatch, canExtend, riskyDraw4, ...common } = game
      assert.equal(canExtend,client.id===game.turnId && game.phase!=='uno' && game.phase!=='ended' && game.deadline>now)
      shared = common
      assert.equal(game.players[i].id, client.id)
      assert.equal(game.players[i].count, hand.length)
      assert.ok(game.players.every(p => !('hand' in p || 'token' in p)))
      assert.ok(!('deck' in game || 'discard' in game || 'penalty' in game || 'hadColor' in game))
      for (const card of hand) {
        assert.ok(card.id !== game.top.id && !visibleCards.has(card.id), '顶牌或其他玩家的手牌泄露')
        visibleCards.add(card.id)
      }
      assert.ok(playableIds.every(id => hand.some(c => c.id === id)))
      if (drawnId !== null) assert.ok(hand.some(c => c.id === drawnId))
      if (client.id !== game.turnId) {
        assert.ok(!playableIds.length && !drawnId && !canDraw && !canPass &&
          !canAccept && !canChallenge && !canCallUno && !riskyDraw4)
      }
      assert.equal(canCatch, game.phase === 'uno' && game.turnId !== client.id)
      if (action) assert.equal(game.seq, action.seq + 1, '动作序号失步')
      if (action?.type === 'play') assert.equal(game.top.id, action.cardId)
    }
    const snapshot = JSON.stringify({ now, lobby, shared })
    if (i === 0) reference = snapshot
    else assert.equal(snapshot, reference, '各端公共状态不同步')
    room = current
  }
}

async function broadcast(client, request, measure = false) {
  await pace(client)
  const payload = JSON.stringify(request)
  const delivery = Promise.all(clients.map(receive))
  const start = performance.now()
  client.socket.send(payload)
  const frames = await delivery
  const elapsed = performance.now() - start
  verify(frames, request.action)
  if (measure) {
    durations.push(elapsed)
    const type = request.action.type
    actions[type] = (actions[type] || 0) + 1
  }
}

function chooseAction(game, step) {
  if (game.phase === 'color') return { type: 'color', color: 'blue' }
  if (game.canCallUno) return { type: 'uno' }
  if (game.canChallenge && !game.playableIds.length) return { type: 'challenge' }
  if (game.playableIds.length) {
    return {
      type: 'play', cardId: game.playableIds[0],
      color: ['red', 'yellow', 'green', 'blue'][step % 4],
      targetId: game.players.find(p => p.id !== game.turnId).id
    }
  }
  if (game.canAccept) return { type: 'accept' }
  assert.ok(game.canDraw, '当前座位没有可执行动作')
  return { type: 'draw' }
}

try {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const url = 'ws://127.0.0.1:' + server.address().port + '/ws'
  for (let i = 0; i < 10; i++) {
    const socket = new WebSocket(url)
    await once(socket, 'open')
    // Joining sends session + state back to back, so keep a persistent iterator.
    const frames = on(socket, 'message', { signal: AbortSignal.timeout(45_000) })
    const client = { socket, frames, queue: 0 }
    clients.push(client)
    await pace(client)
    socket.send(JSON.stringify({
      type: i ? 'join' : 'create', gameId: 'uno', code: room?.code, name: '玩家' + i, avatar: i % 8
    }))
    client.id = decode(await receive(client), 'session').id
    verify(await Promise.all(clients.map(receive)))
  }
  for (const client of clients.slice(1)) {
    await broadcast(client, { type: 'ready', ready: true, settingsVersion: room.settingsVersion })
  }
  for (let step = 0; step < warmup + 300; step++) {
    if (!room.game || room.game.phase === 'ended') {
      await broadcast(clients[0], { type: 'start', settingsVersion: room.settingsVersion })
    }
    const client = clients.find(c => c.id === room.game.turnId)
    const action = { ...chooseAction(client.game, step), seq: client.game.seq }
    await broadcast(client, { type: 'act', match:client.game.match, decision:client.game.decision, action }, step >= warmup)
  }
  durations.sort((a, b) => a - b)
  const percentile = p => durations[Math.ceil(durations.length * p) - 1].toFixed(2)
  console.log('本机回环 · UNO 好友欢乐局 · 10 个 WebSocket 客户端 · 预热 ' + warmup + ' 步')
  console.log('有效操作 ' + durations.length + ' 次，状态同步和手牌隔离校验通过', actions)
  console.log('发送到全员收到（毫秒），不含限速等待、外部网络、客户端 JSON 解码和界面渲染')
  console.log('P50 ' + percentile(0.5) + '   P95 ' + percentile(0.95) + '   P99 ' + percentile(0.99) + '   最大 ' + percentile(1))
} finally {
  for (const { frames, socket } of clients) {
    await frames.return()
    socket.terminate()
  }
  stop()
  server.close()
}
