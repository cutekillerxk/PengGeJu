import test from 'node:test'
import assert from 'node:assert/strict'
import { on, once } from 'node:events'
import { createServer } from 'node:http'
import WebSocket from 'ws'
import { openAccounts } from '../server/accounts.js'
import { create, tick } from '../server/games/tianji.js'
import { createPartyService } from '../server/party.js'
import { settle } from '../server/room-settlement.js'
import { attachRooms } from '../server/rooms.js'
import { sender } from '../test-support/protocol.js'

async function table(t) {
  let now = 1_800_000_000_000
  const server = createServer()
  const stop = attachRooms(server, {games:['tianji'], clock:() => now})
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => { stop(); server.close() })
  async function enter(name, request) {
    const ws = new WebSocket('ws://127.0.0.1:' + server.address().port + '/ws')
    await once(ws,'open')
    const messages = on(ws, 'message', {signal:AbortSignal.timeout(10000)})
    t.after(() => messages.return())
    async function read(type) {
      const msg = JSON.parse((await messages.next()).value[0].toString())
      assert.equal(msg.type, type, msg.message)
      return msg
    }
    const send = sender(ws)
    send({name, avatar:0, ...request})
    const {id, code, token} = await read('session')
    return {id, code, token, send, read, state:async () => (await read('state')).room}
  }
  return {enter, elapse:ms => { now += ms }}
}

test('田忌赛马联机 · 草稿单发、重连、旁观隔离、同步锁牌、分道比牌与跨局结算', async t => {
  const {enter, elapse} = await table(t)
  const host = await enter('甲', {type:'create', gameId:'tianji'})
  const {code} = host
  const peers = [host]
  async function sync() {
    await Promise.all(peers.map(async p => { p.room = await p.state() }))
    return host.room.game
  }
  await sync()
  const guest = await enter('乙', {type:'join', code})
  peers.push(guest)
  await sync()
  guest.send({type:'ready', ready:true})
  await sync()
  host.send({type:'start'})
  const first = await sync()
  assert.equal(first.phase, 'arrange')
  assert.equal(first.clockMs, 45000)
  const spectator = await enter('丙', {type:'join', code})
  peers.push(spectator)
  await sync()
  assert.ok(!('mine' in spectator.room.game))
  spectator.send({type:'act', action:{type:'lock', cards:first.mine}})
  assert.match((await spectator.read('error')).message, /观战/)
  guest.send({type:'act', action:{type:'lock', cards:first.mine}})
  assert.match((await guest.read('error')).message, /自己的全部/)

  const draft = [...guest.room.game.mine].reverse()
  guest.send({type:'act', action:{type:'arrange', cards:draft}})
  assert.deepEqual((await guest.state()).game.mine, draft)
  const resumed = await enter('乙', {type:'resume', code, token:guest.token})
  assert.equal((await guest.read('left')).reason, 'replaced')
  peers[1] = resumed
  await sync()
  assert.equal(resumed.id, guest.id)
  assert.deepEqual(resumed.room.game.mine, draft)
  host.send({type:'act', action:{type:'lock', cards:first.mine}})
  const waiting = await sync()
  assert.equal(waiting.decision, first.decision)
  assert.equal(waiting.deadline, first.deadline)
  assert.ok(waiting.players[0].done)
  assert.ok(spectator.room.game.players.every(p => !('cards' in p) && !p.lanes.length))
  assert.deepEqual(resumed.room.game.players, waiting.players)
  host.send({type:'act', action:{type:'arrange', cards:first.mine}})
  assert.match((await host.read('error')).message, /锁定/)
  resumed.send({type:'act', decision:first.decision, action:{type:'lock', cards:draft}})
  for (let lane=1; lane<=3; lane++) {
    const g = await sync()
    assert.equal(g.phase, 'show')
    assert.equal(g.revealed, lane)
    assert.equal(g.clockMs, 4000)
    assert.ok(!('mine' in spectator.room.game) && !('winnerIds' in spectator.room.game))
    for (const peer of peers) assert.deepEqual(peer.room.game.players, g.players)
    for (const [i,p] of g.players.entries()) {
      assert.ok(!('cards' in p) && p.done && !p.auto)
      const hand = [first.mine,draft][i]
      assert.deepEqual(p.lanes.flatMap(l => l.cards), hand.slice(0, [0,1,3,6][lane]))
    }
    elapse(4000)
  }
  const end = await sync()
  assert.equal(end.phase, 'ended')
  const totals = host.room.players.map(p => p.score)
  assert.deepEqual(totals, peers.map(p => Number(end.winnerIds.includes(p.id))))
  assert.equal(spectator.room.players.at(-1).played, undefined)
  host.send({type:'start'})
  const next = await sync()
  assert.equal(next.handNumber, 2)
  assert.equal(next.revealed, 0)
  assert.ok(next.players.every(p => !p.done && !p.points && !p.lanes.length))
  assert.deepEqual(host.room.players.map(p => p.score), totals)
  host.send({type:'act', match:first.match, action:{type:'lock', cards:first.mine}})
  assert.match((await host.read('error')).message, /牌局已更新/)
})

test('田忌赛马陪练 · 开局补一位机器人，超时仅自动锁定未提交的真人', async t => {
  const {enter, elapse} = await table(t)
  const host = await enter('甲', {type:'create', gameId:'tianji', practice:true})
  const {game} = await host.state()
  assert.equal(game.players.length, 2)
  assert.equal(game.players.filter(p => p.bot).length, 1)
  elapse(2000)
  const before = (await host.state()).game
  assert.ok(before.players.find(p => p.bot).done)
  assert.equal(before.decision, game.decision)
  elapse(43000)
  const after = (await host.state()).game
  assert.equal(after.phase, 'show')
  assert.ok(after.expired)
  assert.deepEqual(after.players.filter(p => p.auto).map(p => p.id), [host.id])
  assert.deepEqual(after.players[0].lanes[0].cards, game.mine.slice(0,1))
})

test('田忌赛马满桌轮换 · 全桌同分无人让位，并列最高只轮换输家，旁观者不写入战绩', t => {
  const accounts = openAccounts(':memory:')
  t.after(() => accounts.close())
  const players = Array.from({length:9}, (_,i) => {
    const profile = {name:'玩家'+i, avatar:i%8}
    const {uid} = accounts.create(profile)
    return {...profile, id:'p'+i, uid, order:i+1, ready:true, client:{}}
  })
  const seats = players.slice(0,8)
  const room = {gameId:'tianji', players, rotation:true, tail:9, party:createPartyService({accounts})}
  // In the first deal four aces, three 10½ hands and one triple award
  // exactly one point each. Swapping two pairs of middle lanes gives two leaders.
  const hands = [
    'As 2s 2h 3d 6c Kc', 'Ah 2d 2c 3c 6d Ks', 'Ad 3s 4s 4d 7h 9c', 'Ac 3h 4h 4c 7d 9s',
    '5s Ts Js 6s 7c 9h', '5h Th Jh 6h 7s 9d', '5d Td Jd 8s 8h Qs', '5c 8d 8c Qd Qh Qc',
  ].map(line => line.split(' '))
  assert.equal(new Set(hands.flat()).size, 48)
  function play(id) {
    room.game = create(seats, {}, 0)
    room.game.players.forEach((p,i) => { p.cards = [...hands[i]] })
    room.match = {id, mode:'friends', uids:new Map(seats.map(p => [p.id,p.uid]))}
    room.party.start(room,0)
    for (let i=0; i<4; i++) assert.ok(tick(room.game,room.game.deadline))
    settle(room,57000)
    settle(room,57001)
    return room.game.winnerIds
  }
  assert.deepEqual(play('draw'), [])
  assert.ok(room.game.players.every(p => p.points === 1))
  assert.deepEqual(players.map(p => p.order), [1,2,3,4,5,6,7,8,9])
  for (const i of [0,1]) {
    const previous = hands[i].slice(1,3)
    hands[i].splice(1,2, ...hands[i+4].splice(1,2, ...previous))
  }
  assert.deepEqual(play('shared'), ['p0','p1'])
  assert.deepEqual(players.map(p => p.order), [1,2,10,4,5,6,7,8,3])
  for (const [i,p] of seats.entries()) {
    const score = i < 2 ? 1 : 0
    assert.deepEqual(accounts.read(p.uid).stats.map(row => ({...row})),
      [{gameId:'tianji', mode:'friends', played:2, won:score, score}])
  }
  assert.deepEqual(accounts.read(players[8].uid).stats, [])
  const report = accounts.report({gameId:'tianji'})
  assert.equal(report.total,8)
  assert.equal(report.summary.matches,2)
})
