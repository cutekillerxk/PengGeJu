import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { setTimeout as wait } from 'node:timers/promises'
import WebSocket from 'ws'
import { attachRooms } from '../server/rooms.js'
import { builtinWords } from '../server/spy-words.js'
import { sender } from '../test-support/protocol.js'

// Exercise the same JSON protocol as the browser, with a controllable server clock.
async function fixture(t, options = {}) {
  let now = 1_800_000_000_000
  const server = createServer()
  const shutdown = attachRooms(server, { ...options, clock: () => now })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    shutdown()
    server.close()
  })

  async function connect() {
    const socket = new WebSocket(`ws://127.0.0.1:${server.address().port}/ws`)
    const inbox = []
    socket.on('message', data => inbox.push(JSON.parse(data.toString())))
    await once(socket, 'open')
    async function take(type, matches = () => true) {
      const signal = AbortSignal.timeout(3000)
      for (;;) {
        if (!inbox.length) await once(socket, 'message', { signal })
        const message = inbox.shift()
        if (message.type === type && matches(message)) return message
        assert.equal(message.type, 'state', `Unexpected message: ${JSON.stringify(message)}`)
      }
    }
    return {
      socket, take,
      send: sender(socket),
      state: async (matches = () => true) => (await take('state', m => matches(m.room))).room,
    }
  }

  async function enter(name, request) {
    const client = await connect()
    client.send({ name, avatar: 1, ...request })
    const { id, token, code } = await client.take('session')
    const room = await client.state()
    return { ...client, id, token, code, room }
  }

  async function start(gameId, count, uno) {
    const host = await enter('队长', { type: 'create', gameId })
    if (uno) {
      host.send({ type: 'settings', uno })
      await host.state()
    }
    const players = [host]
    for (let i = 1; i < count; i++) {
      const member = await enter('队员' + i, { type: 'join', code: host.code })
      member.send({ type: 'ready', ready: true, settingsVersion: member.room.settingsVersion })
      players.push(member)
    }
    await host.state(r => r.players.length === count && r.players.every(p => p.ready))
    host.send({ type: 'start' })
    for (const p of players) p.room = await p.state(r => !!r.game)
    return players
  }
  async function solo(gameId, count) {
    const host = await enter('测试员', { type: 'create', gameId })
    host.send({ type: 'bots', count })
    await host.state()
    host.send({ type: 'start' })
    host.room = await host.state(r => !!r.game)
    return host
  }
  return { connect, enter, start, solo, advance: ms => { now += ms } }
}

test('一键陪练直接下发首局，按游戏补齐固定座位并沿用默认房规', async t => {
  const { enter } = await fixture(t)
  for (const [gameId, size] of [['uno', 4], ['poker', 6]]) {
    const host = await enter('练习者', {
      type: 'create', gameId, practice: true, count: 11, bot: true,
      uno: { mode: 'classic', challenge: false, timed: true },
    })
    const { players, game, hostId } = host.room
    assert.equal(hostId, host.id)
    assert.equal(players.length, size)
    assert.ok(players.every(p => p.online && p.ready && p.playing && p.bot === (p.id !== host.id)))
    assert.deepEqual(game.players.map(p => p.id), players.map(p => p.id))
    if (gameId === 'uno') {
      const { mode, challenge, timed } = game
      assert.deepEqual({ mode, challenge, timed }, { mode: 'party', challenge: true, timed: false })
    } else {
      assert.equal(game.phase, 'preflop')
      assert.ok(game.players.every(p => p.cards.length === (p.id === host.id ? 2 : 0)))
    }
  }
})

test('陪练中可邀请真人旁观，返回原房后能移除机器人并与真人开局', async t => {
  const { enter } = await fixture(t)
  const host = await enter('房主', { type: 'create', gameId: 'uno', practice: true })
  const guest = await enter('朋友', { type: 'join', code: host.code })
  assert.equal(guest.room.players.at(-1).playing, false)
  assert.deepEqual(guest.room.game.hand, [])
  host.send({ type: 'lobby' })
  const lobby = await guest.state(r => !r.game)
  assert.equal(lobby.code, host.code)
  assert.equal(lobby.players.filter(p => p.bot).length, 3)
  host.send({ type: 'bots', count: 0 })
  await guest.state(r => r.players.length === 2)
  guest.send({ type: 'ready', ready: true, settingsVersion: lobby.settingsVersion })
  await host.state(r => r.players.length === 2 && r.players.every(p => p.ready))
  host.send({ type: 'start' })
  const next = await guest.state(r => !!r.game)
  assert.deepEqual(next.game.players.map(p => p.id), [host.id, guest.id])
  assert.ok(next.game.hand.length)
})

test('陪练只允许通过新建房间开启，不能绕过发布限制或影响已存在的房间', async t => {
  const { enter, connect } = await fixture(t, { games: ['uno'] })
  const visitor = await connect()
  const create = { type: 'create', gameId: 'uno', name: '访客', avatar: 0 }
  for (const practice of [1, 'true', null, {}]) {
    visitor.send({ ...create, practice })
    assert.match((await visitor.take('error')).message, /陪练/)
  }
  visitor.send({ ...create, gameId: 'poker', practice: true })
  assert.match((await visitor.take('error')).message, /未开放/)
  const host = await enter('房主', { type: 'create', gameId: 'uno', practice: false })
  assert.equal(host.room.game, null)
  assert.equal(host.room.players.length, 1)
  const { code, token } = host
  for (const type of ['join', 'resume']) {
    visitor.send({ type, code, token, name: '访客', avatar: 0, practice: true })
    assert.match((await visitor.take('error')).message, /陪练/)
  }
  for (const type of ['start', 'switch', 'bots']) {
    host.send({ type, gameId: 'uno', count: 3, practice: true })
    assert.match((await host.take('error')).message, /陪练/)
  }
  const guest = await enter('朋友', { type: 'join', code })
  assert.equal(guest.room.game, null)
  assert.deepEqual(guest.room.players.map(p => p.id), [host.id, guest.id])
})

test('关闭卧底测试入口后，拒绝陪练、机器人指令和冒用机器人标识', async t => {
  const { connect, enter } = await fixture(t,{allowSpyPractice:false})
  const visitor = await connect()
  const create = { type: 'create', name: '玩家', avatar: 0, gameId: 'spy' }
  visitor.send({ ...create, practice: true })
  assert.match((await visitor.take('error')).message, /真人.*陪练/)
  visitor.send({ ...create, name: '机·白猫' })
  assert.match((await visitor.take('error')).message, /机器人/)
  const host = await enter('房主', { type: 'create', gameId: 'spy', practice: false, bot: true })
  assert.equal(host.room.game, null)
  assert.equal(host.room.players[0].bot, false)
  for (const count of [0, 2, 11]) {
    host.send({ type: 'bots', count, gameId: 'poker' })
    assert.match((await host.take('error')).message, /真人.*机器人/)
  }
  visitor.send({ type: 'join', code: host.code, name: ' 机·小熊 ', avatar: 0 })
  assert.match((await visitor.take('error')).message, /机器人/)
  const guest = await enter('玩家', { type: 'join', code: host.code, bot: true, ready: true })
  assert.deepEqual(guest.room.players.map(p => [p.bot, p.ready]), [[false, true], [false, false]])
  host.send({ type: 'start' })
  assert.match((await host.take('error')).message, /3 至 12/)
})

test('卧底测试桌可调整到 12 人，切回普通房时清机器人且不能伪造测试标志', async t=>{
  const {enter}=await fixture(t)
  const host=await enter('房主',{type:'create',gameId:'spy',practice:true})
  assert.equal(host.room.game.practice,true)
  assert.equal(host.room.players.filter(p=>p.bot).length,4)
  assert.deepEqual(host.room.game.clues,[])
  const guest=await enter('观战',{type:'join',code:host.code})
  assert.equal(guest.room.game.word,null)
  assert.equal(guest.room.game.spyWord,undefined)
  assert.ok(guest.room.game.players.every(p=>p.role===null))
  guest.send({type:'act',action:{type:'clue',text:'猜猜我是谁'}})
  assert.match((await guest.take('error')).message,/观战/)
  host.send({type:'lobby'})
  await host.state(r=>!r.game)
  host.send({type:'bots',count:10})
  await host.state(r=>r.players.length===12)
  guest.send({type:'ready',ready:true})
  await host.state(r=>r.players.every(p=>p.ready))
  host.send({type:'start'})
  assert.equal((await host.state(r=>r.game?.spyCount===3)).game.players.length,12)
  host.send({type:'lobby'})
  await host.state(r=>!r.game)
  host.send({type:'switch',gameId:'uno'})
  await host.state(r=>r.gameId==='uno')
  host.send({type:'switch',gameId:'spy',spyPractice:true})
  const ordinary=await host.state(r=>r.gameId==='spy')
  assert.equal(ordinary.spyPractice,undefined)
  assert.equal(ordinary.players.length,2)
  host.send({type:'bots',count:1,spyPractice:true})
  assert.match((await host.take('error')).message,/真人/)
})

test('机器人仅由房主增减，不能被冒领、转让房主或独占空房间', async t => {
  const { connect, enter } = await fixture(t)
  const host = await enter('玩家', { type: 'create', gameId: 'uno', bot: true })
  const { code } = host
  assert.equal(host.room.players[0].bot, false)
  for (const count of [-1, 1.5, 10, '2', null, undefined]) {
    host.send({ type: 'bots', count })
    assert.match((await host.take('error')).message, /数量/)
  }
  host.send({ type: 'bots', count: 9 })
  const full = await host.state()
  assert.equal(new Set(full.players.map(p => p.name)).size, 10)
  assert.ok(full.players.slice(1).every(p => p.bot && p.online && p.ready && p.name.startsWith('机·')))
  const bot = full.players[1]
  const visitor = await connect()
  for (const token of [undefined, null, bot.id]) {
    visitor.send({ type: 'resume', code, token })
    assert.equal((await visitor.take('error')).reason, 'expired')
  }
  host.send({ type: 'transfer', id: bot.id })
  assert.match((await host.take('error')).message, /机器人/)
  host.send({ type: 'kick', id: bot.id })
  const kicked = await host.state()
  assert.equal(kicked.players.length, 9)
  assert.ok(!kicked.players.some(p => p.id === bot.id))
  host.send({ type: 'bots', count: 0 })
  assert.equal((await host.state()).players.length, 1)
  host.send({ type: 'bots', count: 2 })
  await host.state()
  host.send({ type: 'leave' })
  await host.take('left')
  visitor.send({ type: 'join', code, name: '访客', avatar: 0 })
  assert.match((await visitor.take('error')).message, /不存在/)
})

test('满座时机器人让位，切换牌局只移除超额机器人，换房规后机器人自动准备', async t => {
  const { enter } = await fixture(t)
  const host = await enter('队长', { type: 'create', gameId: 'uno' })
  host.send({ type: 'bots', count: 9 })
  await host.state()
  const member = await enter('成员', { type: 'join', code: host.code })
  assert.equal(member.room.players.length, 10)
  assert.equal(member.room.players.filter(p => p.bot).length, 8)
  member.send({ type: 'bots', count: 0 })
  assert.match((await member.take('error')).message, /房主/)
  host.send({ type: 'switch', gameId: 'poker' })
  const poker = await member.state(r => r.gameId === 'poker')
  assert.deepEqual(poker.players.filter(p => !p.bot).map(p => p.id), [host.id, member.id])
  assert.equal(poker.players.filter(p => p.bot).length, 7)
  host.send({ type: 'bots', count: 8 })
  assert.match((await host.take('error')).message, /数量/)
  const extra = await enter('新人', { type: 'join', code: host.code })
  assert.equal(extra.room.players.length, 9)
  assert.equal(extra.room.players.filter(p => p.bot).length, 6)
  host.send({ type: 'switch', gameId: 'uno' })
  const uno = await extra.state(r => r.gameId === 'uno')
  assert.equal(uno.players.filter(p => p.bot).length, 6)
  host.send({ type: 'settings', uno: { mode: 'classic', timed: true, challenge: false } })
  const updated = await extra.state(r => r.settingsVersion === uno.settingsVersion+1)
  assert.ok(updated.players.every(p => p.ready === (p.bot || p.id === host.id)))
  host.send({ type: 'leave' })
  await host.take('left')
  const transferred = await member.state(r => r.hostId === member.id)
  assert.ok(!transferred.players.find(p => p.id === transferred.hostId).bot)
  extra.socket.close()
  await member.state(r => r.players.some(p => p.id === extra.id && !p.online))
  member.send({ type: 'bots', count: 9 })
  assert.match((await member.take('error')).message, /0 至 8/)
})

test('机器人满桌时真人可旁观 UNO，重赛才让出座位', async t => {
  const { enter, advance } = await fixture(t)
  const host = await enter('队长', { type: 'create', gameId: 'uno' })
  host.send({ type: 'settings', uno: { mode: 'classic', timed: true, challenge: true } })
  await host.state()
  host.send({ type: 'bots', count: 9 })
  await host.state()
  host.send({ type: 'start' })
  const first = await host.state()
  const guest = await enter('来客', { type: 'join', code: host.code })
  assert.equal(guest.room.players.find(p => p.id === guest.id).playing, false)
  assert.deepEqual(guest.room.game.hand, [])
  assert.equal(guest.room.game.players.length, 10)
  guest.send({type:'seat',choice:'play'})
  await guest.state(r=>r.players.some(p=>p.id===guest.id && p.seated))
  if (first.game.phase === 'color') {
    advance(6000)
    await guest.state(r => r.game.phase === 'play')
  }
  advance(301_000)
  await guest.state(r => r.game.phase === 'ended')
  host.send({ type: 'start' })
  const next = await guest.state(r => r.game.phase !== 'ended')
  assert.equal(next.players.length, 10)
  assert.equal(next.players.filter(p => p.bot).length, 8)
  assert.ok(next.players.find(p => p.id === guest.id).playing)
  assert.ok(next.game.hand.length)
})

test('两种牌局切到卧底时清空机器人，保留房主、在线和离线的真人，重新准备后开局', async t => {
  const { enter, advance } = await fixture(t)
  for (const gameId of ['uno', 'poker']) {
    const owner = await enter('创建者', { type: 'create', gameId, practice: true })
    const { code } = owner
    const host = await enter('新房主', { type: 'join', code })
    const guest = await enter('朋友', { type: 'join', code })
    owner.send({ type: 'lobby' })
    const lobby = await owner.state(r => !r.game)
    assert.ok(lobby.players.some(p => p.bot))
    owner.send({ type: 'transfer', id: host.id })
    await host.state(r => r.hostId === host.id)
    guest.socket.close()
    await host.state(r => r.players.some(p => p.id === guest.id && !p.online))
    host.send({ type: 'switch', gameId: 'spy' })
    const spy = await host.state(r => r.gameId === 'spy')
    assert.equal(spy.code, code)
    assert.equal(spy.hostId, host.id)
    assert.deepEqual(spy.players.map(p => p.id), [owner.id, host.id, guest.id])
    assert.ok(spy.players.every(p => !p.bot && !p.playing && !p.ready))
    host.send({type:'seat',choice:'play'})
    await host.state(r=>r.players[1].ready)
    assert.equal(spy.players[2].online, false)
    host.send({ type: 'start' })
    assert.match((await host.take('error')).message, /3 至 12/)
    const back = await enter('', { type: 'resume', code, token: guest.token, bot: true })
    assert.equal(back.id, guest.id)
    for (const p of [owner, back]) p.send({ type: 'ready', ready: true, settingsVersion:spy.settingsVersion })
    await host.state(r => r.players.every(p => p.ready))
    host.send({ type: 'start' })
    const started = await host.state(r => !!r.game)
    assert.equal(started.game.phase, 'reveal')
    assert.deepEqual(started.game.players.map(p => p.id), [owner.id, host.id, guest.id])
    assert.ok(started.players.every(p => p.playing && !p.bot))
    advance(2000)
    host.send({ type: 'act', action: { type: 'confirm' } })
    const confirmed = await host.state()
    assert.deepEqual(confirmed.game.players.map(p => p.confirmed), [false, true, false])
    host.send({ type: 'lobby' })
    await host.state(r => !r.game)
    host.send({ type: 'switch', gameId })
    const returned = await host.state(r => r.gameId === gameId)
    assert.ok(returned.players.every(p => !p.bot))
    host.send({ type: 'bots', count: 1 })
    assert.equal((await host.state()).players.filter(p => p.bot).length, 1)
  }
})

test('单人德州局无人在线时不代操作，重连后继续机器人回合', async t => {
  const { solo, enter, advance } = await fixture(t)
  const host = await solo('poker', 1)
  host.send({ type: 'bots', count: 0 })
  assert.match((await host.take('error')).message, /等待区/)
  host.send({ type: 'act', action: { type: 'call' } })
  const before = await host.state()
  assert.equal(before.game.turnId, before.players[1].id)
  host.socket.close()
  await once(host.socket, 'close')
  await wait(30)
  advance(1300)
  await wait(300) // Allow one 250 ms maintenance interval with no human online.
  const back = await enter('重连', { type: 'resume', code: host.code, token: host.token })
  assert.deepEqual(back.room.game.log, before.game.log)
  assert.notDeepEqual((await back.state()).game.log, before.game.log)
})

test('单人德州局，机器人在回合时限前行动，底牌保持私密', async t => {
  const { solo, advance } = await fixture(t)
  const host = await solo('poker', 1)
  assert.equal(host.room.game.turnId, host.id)
  host.send({ type: 'act', action: { type: 'call' } })
  const turn = await host.state()
  assert.equal(turn.game.turnId, turn.players[1].id)
  advance(1300)
  const moved = await host.state()
  assert.notDeepEqual(moved.game.log, turn.game.log)
  assert.deepEqual(moved.game.players[1].cards, [])
})

test('单人 UNO 局机器人按最新牌局操作，不向真人暴露手牌', async t => {
  const { solo, advance } = await fixture(t)
  const host = await solo('uno', 1)
  let { game } = host.room
  // Opening wild, ordinary draw, and an optional keep all lead to the bot.
  for (let n = 0; n < 3 && game.turnId === host.id; n++) {
    const type = { color: 'color', play: 'draw', drawn: 'keep' }[game.phase]
    host.send({ type: 'act', action: { type, seq: game.seq, color: 'red' } })
    game = (await host.state()).game
  }
  assert.equal(game.turnId, host.room.players[1].id)
  // The opening bot waits for the last card (1330 ms). A bot responding
  // to a human still uses the ordinary, shorter action clock.
  advance(game.decision === 0 ? 1600 : 1300)
  const moved = await host.state()
  assert.equal(moved.game.seq, game.seq + 1)
  assert.ok(moved.game.players.every(p => !p.hand))
  assert.equal(moved.game.hand.length, moved.game.players[0].count)
})

test('房间校验头像、昵称、权限、人数和准备状态，换游戏保留房号与玩家', async t => {
  const { connect, enter } = await fixture(t)
  const host = await enter('队长', { type: 'create', gameId: 'spy' })
  assert.match(host.code, /^[1-9]\d{5}$/)
  assert.equal(host.room.hostId, host.id)
  assert.equal(host.room.players[0].ready, true)
  assert.ok(!JSON.stringify(host.room).includes(host.token))

  const member = await connect()
  member.socket.send('invalid json')
  await member.take('error')
  member.send({ type: 'ping', time: 7 })
  assert.equal((await member.take('pong')).time, 7)
  for (const request of [
    { type: 'join', code: '000000' }, { gameId: 'constructor' },
    { avatar: 8 }, { name: '   ' }, { name: '<div>' }, { name: '01234567890' },
    { type: 'join', code: host.code, name: '队长' },
  ]) {
    member.send({ type: 'create', gameId: 'spy', name: '小鱼', avatar: 0, ...request })
    await member.take('error')
  }
  member.send({ type: 'join', code: host.code, name: '  小鱼 ', avatar: 7 })
  await member.take('session')
  assert.equal((await member.state()).players[1].name, '小鱼')
  await host.state()
  member.send({ type: 'start' })
  assert.match((await member.take('error')).message, /房主/)
  host.send({ type: 'start' })
  assert.match((await host.take('error')).message, /3/)
  member.send({ type: 'ready', ready: true })
  await host.state(r => r.players[1].ready)
  host.send({ type: 'switch', gameId: 'poker' })
  const switched = await member.state(r => r.gameId === 'poker')
  assert.equal(switched.code, host.code)
  assert.deepEqual(switched.players.map(p => p.ready), [true, false])
  host.send({ type: 'start' })
  assert.match((await host.take('error')).message, /准备/)
})

test('旧客户端无法创建或切换到已移除的游戏', async t => {
  const { connect, enter } = await fixture(t)
  const host = await connect()
  host.send({ type: 'create', gameId: 'flux', name: '队长', avatar: 0 })
  assert.match((await host.take('error')).message, /未开放/)
  host.send({ type: 'create', gameId: 'poker', name: '队长', avatar: 0 })
  const { code } = await host.take('session')
  await host.state()
  host.send({ type: 'switch', gameId: 'flux' })
  assert.match((await host.take('error')).message, /未开放/)
  const member = await enter('队员', { type: 'join', code })
  assert.equal(member.room.gameId, 'poker')
})

test('限定版服务端拒绝未开放游戏的创建和切换，保留原房间状态', async t => {
  const { connect, enter } = await fixture(t, { games: ['spy'] })
  const host = await connect()
  for (const gameId of ['poker', 'uno']) {
    host.send({ type: 'create', gameId, name: '队长', avatar: 0 })
    assert.match((await host.take('error')).message, /未开放/)
  }
  host.send({ type: 'create', gameId: 'spy', name: '队长', avatar: 0 })
  const { code } = await host.take('session')
  assert.equal((await host.state()).gameId, 'spy')
  for (const gameId of ['poker', 'uno']) {
    host.send({ type: 'switch', gameId })
    assert.match((await host.take('error')).message, /未开放/)
  }
  const member = await enter('队员', { type: 'join', code })
  assert.equal(member.room.gameId, 'spy')
})

test('UNO 仅房主能在等待区修改完整规则，拒绝旧设置下的准备或开局', async t => {
  const { enter } = await fixture(t)
  const defaults = { mode: 'party', challenge: true, timed: false }
  const custom = { mode: 'classic', challenge: false, timed: true }
  const host = await enter('队长', { type: 'create', gameId: 'spy' })
  host.send({ type: 'settings', uno: custom })
  assert.match((await host.take('error')).message, /等待区/)
  host.send({ type: 'switch', gameId: 'uno' })
  const lobby = await host.state()
  assert.deepEqual(lobby.uno, defaults)
  assert.equal(lobby.settingsVersion, 1)
  host.send({ type: 'start' })
  assert.match((await host.take('error')).message, /2 至 10/)
  const member = await enter('小鱼', { type: 'join', code: host.code })
  member.send({ type: 'settings', uno: custom })
  assert.match((await member.take('error')).message, /房主/)
  for (const uno of [
    null, [], {}, { mode: 'classic', timed: true }, { ...custom, mode: 'custom' },
    { ...custom, challenge: 1 }, { ...custom, timed: 'false' }, { ...custom, hidden: true },
  ]) {
    host.send({ type: 'settings', uno })
    assert.match((await host.take('error')).message, /设置无效/)
  }
  member.send({ type: 'ready', ready: true, settingsVersion: 1 })
  await host.state(r => r.players[1].ready)
  host.send({ type: 'settings', uno: defaults })
  const same = await host.state()
  assert.equal(same.settingsVersion, 1)
  assert.equal(same.players[1].ready, true)
  host.send({ type: 'settings', uno: custom })
  const changed = await member.state(r => r.settingsVersion === 2)
  assert.deepEqual(changed.uno, custom)
  assert.deepEqual(changed.players.map(p => p.ready), [true, false])
  for (const settingsVersion of [undefined, 0, 1, '2']) {
    member.send({ type: 'ready', ready: true, settingsVersion })
    assert.match((await member.take('error')).message, /规则已更新/)
  }
  host.send({ type: 'settings', uno: defaults, settingsVersion: 0 })
  assert.match((await host.take('error')).message, /规则已更新/)
  host.send({ type: 'start', settingsVersion: 2 })
  assert.match((await host.take('error')).message, /准备/)
  member.send({ type: 'ready', ready: true, settingsVersion: 2 })
  await host.state(r => r.players[1].ready)
  host.send({ type: 'start', settingsVersion: 0 })
  assert.match((await host.take('error')).message, /规则已更新/)
  host.send({ type: 'settings', uno: defaults, settingsVersion: 2 })
  const reverted = await member.state(r => r.settingsVersion === 3)
  assert.deepEqual(reverted.uno, defaults)
  assert.equal(reverted.players[1].ready, false)
})

test('UNO 规则传入牌局，倒计时结算后重赛及回大厅重开都保留规则和轮庄', async t => {
  const { enter, advance } = await fixture(t)
  const host = await enter('房主', { type: 'create', gameId: 'uno' })
  const rules = { mode: 'classic', challenge: false, timed: true }
  host.send({ type: 'settings', uno: rules })
  await host.state(r => r.settingsVersion === 1)
  const member = await enter('成员', { type: 'join', code: host.code })
  assert.deepEqual(member.room.uno, rules)
  async function deal(prepare) {
    if (prepare) {
      member.send({ type: 'ready', ready: true, settingsVersion: 1 })
      await host.state(r => r.players[1].ready)
    }
    host.send({ type: 'start', settingsVersion: 1 })
    const room = await host.state(r => !!r.game && r.game.phase !== 'ended')
    assert.equal(room.game.clockMs,room.game.phase==='color'?5000:15_000)
    assert.equal(room.game.decision,0)
    assert.equal(room.game.expired,undefined)
    assert.equal(room.settingsVersion, 1)
    assert.deepEqual(room.uno, rules)
    const { mode, challenge, timed, dealerId } = room.game
    assert.deepEqual({ mode, challenge, timed }, rules)
    assert.ok(room.players.some(p => p.id === dealerId))
    // A wild opening card requires a color choice before the round timer starts.
    if (room.game.phase === 'color') {
      const actor = room.game.turnId === host.id ? host : member
      // A phone stamps its own match/decision. The host can receive the new
      // deal before a different phone has received the same broadcast.
      if (actor === member) await member.state(r => r.game?.match === room.game.match)
      actor.send({ type: 'act', action: { type: 'color', color: 'red', seq: room.game.seq } })
      await host.state(r => r.game?.phase === 'play')
    }
    return dealerId
  }
  const first = await deal(true)
  host.send({ type: 'settings', uno: { ...rules, mode: 'party' } })
  assert.match((await host.take('error')).message, /等待区/)
  // The next action has 17 seconds left in the timed match. The extension
  // must reflect only the time actually added, not the requested 15 seconds.
  advance(283_000)
  const {game:late}=await host.state(r=>r.game?.expired)
  const extra=late.roundEnd-late.deadline
  assert.ok(extra>0&&extra<15_000)
  const actor=late.turnId===host.id?host:member
  actor.send({type:'extend',deadline:late.deadline})
  const {game:atLimit}=await host.state(r=>r.game.deadline===late.roundEnd)
  assert.equal(atLimit.decision,late.decision)
  assert.equal(atLimit.clockMs,late.clockMs+extra)
  assert.equal(atLimit.clockMs,17_000)
  assert.equal(atLimit.canExtend,false)
  advance(18_000)
  const {game:ended}=await host.state(r=>r.game.phase==='ended')
  assert.equal(ended.expired,true)
  assert.equal(ended.decision,late.decision+1)
  assert.equal(ended.clockMs,undefined)
  const second = await deal(false)
  assert.notEqual(first, second)
  host.send({ type: 'lobby' })
  await host.state(r => !r.game)
  assert.equal(await deal(true), first)
})

test('UNO 发牌员退房后直接重赛，原顺时针下一席发牌，旁观者可入座', async t => {
  const { start, enter, advance } = await fixture(t)
  const players = await start('uno', 4, { mode: 'party', challenge: true, timed: true })
  const { game } = players[0].room
  const dealer = players.findIndex(p => p.id === game.dealerId)
  if (game.phase === 'color') {
    const actor = players.find(p => p.id === game.turnId)
    actor.send({ type: 'act', action: { type: 'color', color: 'red', seq: game.seq } })
    await actor.state(r => r.game.phase === 'play')
  }
  const visitor = await enter('旁观', { type: 'join', code: players[0].code })
  visitor.send({type:'seat',choice:'play'})
  await visitor.state(r=>r.players.at(-1).ready)
  advance(301_000)
  await visitor.state(r => r.game.phase === 'ended')
  players[dealer].send({ type: 'leave' })
  await players[dealer].take('left')
  const host = players.find(p => p.id !== game.dealerId)
  await host.state(r => r.players.length === 4 && r.game.phase === 'ended' && r.hostId === host.id)
  host.send({ type: 'start' })
  const next = await visitor.state(r => r.game.phase !== 'ended')
  assert.equal(next.game.dealerId, players[(dealer + 1) % players.length].id)
  assert.ok(next.players.find(p => p.id === visitor.id).playing)
})

test('UNO 回大厅后发牌员和相邻玩家离线，重开跳过两人并按原座次轮庄', async t => {
  const { start, enter, advance } = await fixture(t)
  const players = await start('uno', 4)
  const dealer = players.findIndex(p => p.id === players[0].room.game.dealerId)
  players[0].send({ type: 'lobby' })
  await Promise.all(players.map(p => p.state(r => !r.game)))
  const absent = [players[dealer], players[(dealer + 1) % players.length]]
  const [host, member] = players.filter(p => !absent.includes(p))
  for (const player of absent) player.socket.close()
  await host.state(r => r.players.filter(p => !p.online).length === 2)
  advance(31_000)
  const guest = await enter('新成员', { type: 'join', code: host.code })
  assert.equal(guest.room.hostId, host.id)
  for (const player of [member, guest]) player.send({ type: 'ready', ready: true, settingsVersion: 0 })
  await host.state(r => r.players.length === 5 && r.players.every(p => !p.online || p.ready))
  host.send({ type: 'start' })
  const next = await host.state(r => !!r.game)
  assert.equal(next.game.players.length, 3)
  assert.equal(next.game.dealerId, players[(dealer + 2) % players.length].id)
})

test('UNO 十人开局，旁观与操作权限隔离，重连恢复手牌且不延长回合', async t => {
  const { start, enter, advance } = await fixture(t)
  const players = await start('uno', 10)
  const [host] = players
  const { game } = host.room
  assert.equal(game.players.length, 10)
  assert.ok(game.players.every(p => !p.hand && !p.cards))
  assert.equal(game.deck, undefined)
  assert.equal(game.mode, 'party')
  assert.equal(game.timed, false)
  const actor = players.find(p => p.id === game.turnId)
  assert.ok(actor.room.game.hand.length)
  const visitor = await enter('来客', { type: 'join', code: host.code })
  assert.equal(visitor.room.players.at(-1).playing, false)
  assert.deepEqual(visitor.room.game.hand, [])
  assert.deepEqual(visitor.room.game.playableIds, [])
  visitor.send({ type: 'act', action: { type: 'draw', seq: game.seq } })
  assert.match((await visitor.take('error')).message, /观战/)
  actor.send({ type: 'act', action: { type: 'draw', seq: game.seq - 1 } })
  assert.match((await actor.take('error')).message, /牌局已更新/)
  actor.socket.close()
  await visitor.state(r => !r.players.find(p => p.id === actor.id).online)
  advance(2000)
  const resumed = await enter('重连', { type: 'resume', code: host.code, token: actor.token })
  assert.equal(resumed.id, actor.id)
  assert.equal(resumed.room.game.deadline, game.deadline)
  assert.deepEqual(resumed.room.game.hand, actor.room.game.hand)
  const action = game.phase === 'color' ? { type: 'color', color: 'red' } : { type: 'draw' }
  resumed.send({ type: 'act', action: { ...action, seq: game.seq } })
  const moved = await visitor.state(r => r.game.seq === game.seq + 1)
  assert.deepEqual(moved.game.hand, [])
  const owner = actor === host ? resumed : host
  owner.send({ type: 'lobby' })
  await owner.state(r => !r.game)
  owner.send({ type: 'start' })
  assert.match((await owner.take('error')).message, /没有准备/)
})

const spyPack = { type: 'spySave', name: '山海小队暗号', pairs: [['竹蜻蜓', '纸风车'], ['天文台', '气象站']] }
const spyFilter = (settingsVersion, patch) => ({
  type: 'spySettings', theme: '', packId: '', settingsVersion, ...patch,
})

async function applySpyFilter(host, version, patch) {
  host.send(spyFilter(version, patch))
  await host.take('spyApplied')
  return host.state()
}

async function saveSpyPack(host) {
  host.send(spyPack)
  const { saved, catalog } = await host.take('spyCatalog')
  assert.ok(saved)
  assert.deepEqual(catalog.packs, [{ id: saved, name: spyPack.name, count: spyPack.pairs.length }])
  return saved
}

test('卧底仅房主能按主题筛选，换主题需重新准备，旧版 level 不改变准备或版本', async t => {
  const { enter } = await fixture(t)
  const host = await enter('房主', { type: 'create', gameId: 'spy' })
  const one = await enter('同学甲', { type: 'join', code: host.code })
  const two = await enter('同学乙', { type: 'join', code: host.code })
  const filter = { theme: '自然万象' }
  const pairs = builtinWords.filter(w => w.theme === filter.theme)
  assert.deepEqual(host.room.spySettings, { theme: '', packId: '', packName: '', count: 400, custom: false })
  for (const request of [
    { type: 'spyCatalog' }, spyPack, { type: 'spyRemove', packId: 'abc' }, spyFilter(0, filter),
    spyFilter(0, { ...filter, level: 1 }),
  ]) {
    one.send(request)
    assert.match((await one.take('error')).message, /房主/)
  }
  host.send({ type: 'spyCatalog' })
  const { catalog } = await host.take('spyCatalog')
  assert.deepEqual(new Set(catalog.themes), new Set(builtinWords.map(w => w.theme)))
  assert.deepEqual(catalog.packs, [])
  assert.equal(catalog.words.length, catalog.themes.length)
  for (const theme of catalog.themes) {
    const count = builtinWords.filter(w => w.theme === theme).length
    assert.deepEqual(catalog.words.find(w => w.theme === theme), { theme, count })
  }
  for (const invalid of [{ theme: null }, { packId: 1 }, { theme: '不存在的主题' }]) {
    host.send(spyFilter(0, invalid))
    await host.take('error')
  }
  const ready = version => ({ type: 'ready', ready: true, settingsVersion: version })
  one.send(ready(0))
  await host.state(r => r.players[1].ready)
  const defaults = await applySpyFilter(host, 0, { level: 3 })
  assert.deepEqual(defaults.spySettings, host.room.spySettings)
  assert.equal(defaults.settingsVersion, 0)
  assert.ok(defaults.players[1].ready)
  const changed = await applySpyFilter(host, 0, filter)
  assert.equal(changed.settingsVersion, 1)
  assert.deepEqual(changed.players.map(p => p.ready), [true, false, false])
  const shared = await one.state(r => r.settingsVersion === 1)
  assert.deepEqual(changed.spySettings, { ...host.room.spySettings, ...filter, count: pairs.length })
  assert.deepEqual(shared.spySettings, changed.spySettings)
  for (const version of [undefined, 0, '1']) {
    one.send(ready(version))
    assert.match((await one.take('error')).message, /规则已更新/)
  }
  host.send(spyFilter(0))
  assert.match((await host.take('error')).message, /规则已更新/)
  for (const member of [one, two]) member.send(ready(1))
  await host.state(r => r.players.every(p => p.ready))
  for (const level of [undefined, 0, 1, 2, 3, null, '旧版', { value: 1 }]) {
    const same = await applySpyFilter(host, 1, { ...filter, level })
    assert.equal(same.settingsVersion, 1)
    assert.deepEqual(same.spySettings, changed.spySettings)
    assert.ok(same.players.every(p => p.ready))
  }
  host.send({ type: 'start', settingsVersion: 0 })
  assert.match((await host.take('error')).message, /规则已更新/)
  host.send({ type: 'start', settingsVersion: 1 })
  const rooms = await Promise.all([host, one, two].map(p => p.state(r => !!r.game)))
  const words = new Set(rooms.map(r => r.game.word))
  assert.equal(words.size, 2)
  assert.ok(pairs.some(({ a, b }) => words.has(a) && words.has(b)))
  for (const request of [{ type: 'spyCatalog' }, spyPack, spyFilter(1)]) {
    host.send(request)
    assert.match((await host.take('error')).message, /等待区|大厅/)
  }
})

test('自定义卧底词包隐藏名称、编号和未发词，连续开局只在所选范围随机抽取，停用后才可删', async t => {
  const { enter } = await fixture(t)
  const host = await enter('房主', { type: 'create', gameId: 'spy' })
  const one = await enter('玩家甲', { type: 'join', code: host.code })
  const two = await enter('玩家乙', { type: 'join', code: host.code })
  const [a, b] = spyPack.pairs[0]
  host.send({ ...spyPack, pairs: [[a, b], [b, a]] })
  await host.take('error')
  const packId = await saveSpyPack(host)
  const lobby = await applySpyFilter(host, 0, { packId, level: 2 })
  assert.deepEqual(lobby.spySettings, {
    theme: '', packId, packName: spyPack.name, count: 2, custom: true,
  })
  function checkPrivacy(room, isOwner = false) {
    const payload = JSON.stringify(room)
    if (!isOwner) assert.ok(!payload.includes(packId) && !payload.includes(spyPack.name))
    for (const word of spyPack.pairs.flat()) {
      if (word !== room.game?.word) assert.ok(!payload.includes(word), word)
    }
  }
  checkPrivacy(lobby, true)
  const shared = await one.state(r => r.settingsVersion === 1)
  checkPrivacy(shared)
  assert.deepEqual(shared.spySettings, { theme: '', packId: '', packName: '', count: 2, custom: true })
  host.send({ type: 'spyRemove', packId })
  await host.take('error')
  for (let round = 0; round < 3; round++) {
    for (const member of [one, two]) member.send({ type: 'ready', ready: true, settingsVersion: 1 })
    await host.state(r => r.players.every(p => p.ready))
    host.send({ type: 'start', settingsVersion: 1 })
    const rooms = await Promise.all([host, one, two].map(p => p.state(r => r.game?.handNumber === round + 1)))
    const words = new Set(rooms.map(r => r.game.word))
    assert.equal(words.size, 2)
    const pair = spyPack.pairs.find(([left, right]) => words.has(left) && words.has(right))
    assert.ok(pair)
    assert.ok(rooms.every(r => pair.includes(r.game.word)))
    checkPrivacy(rooms[0], true)
    checkPrivacy(rooms[1])
    checkPrivacy(rooms[2])
    if (round === 0) {
      const observer = await enter('观众', { type: 'join', code: host.code })
      assert.equal(observer.room.game.word, null)
      checkPrivacy(observer.room)
      observer.send({ type: 'leave' })
      await observer.take('left')
    }
    host.send({ type: 'lobby' })
    await host.state(r => !r.game)
  }
  const defaults = await applySpyFilter(host, 1)
  assert.deepEqual(defaults.spySettings, host.room.spySettings)
  host.send({ type: 'spyRemove', packId })
  const removed = await host.take('spyCatalog')
  assert.equal(removed.removed, true)
  assert.deepEqual(removed.catalog.packs, [])
  host.send(spyFilter(2, { packId }))
  await host.take('error')
})

test('转让卧底房主时撤下私人词包，接任者不能读取、选用或删除原房主的词包', async t => {
  const { enter } = await fixture(t)
  const host = await enter('原房主', { type: 'create', gameId: 'spy' })
  const next = await enter('接任者', { type: 'join', code: host.code })
  const packId = await saveSpyPack(host)
  await applySpyFilter(host, 0, { packId })
  host.send({ type: 'transfer', id: next.id })
  const transferred = await next.state(r => r.hostId === next.id)
  assert.deepEqual(transferred.spySettings, host.room.spySettings)
  assert.equal(transferred.settingsVersion, 2)
  assert.deepEqual(transferred.players.map(p => p.ready), [false, true])
  next.send({ type: 'spyCatalog' })
  assert.deepEqual((await next.take('spyCatalog')).catalog.packs, [])
  for (const request of [spyFilter(2, { packId }), { type: 'spyRemove', packId }]) {
    next.send(request)
    await next.take('error')
  }
  next.send({ type: 'transfer', id: host.id })
  await host.state(r => r.hostId === host.id && r.settingsVersion >= 2)
  host.send({ type: 'spyCatalog' })
  assert.equal((await host.take('spyCatalog')).catalog.packs[0].id, packId)
})

test('卧底陪练只可选内置主题，不能上传、移除或选用私人词包', async t => {
  const { enter } = await fixture(t)
  const host = await enter('练习者', { type: 'create', gameId: 'spy', practice: true })
  host.send({ type: 'lobby' })
  await host.state(r => !r.game)
  const packId = '0123456789abcdef'
  for (const request of [spyPack, { type: 'spyRemove', packId }, spyFilter(0, { packId })]) {
    host.send(request)
    assert.match((await host.take('error')).message, /真人房间/)
  }
  const filter = { theme: '动物世界' }
  const lobby = await applySpyFilter(host, 0, filter)
  assert.ok(lobby.players.every(p => p.ready))
  host.send({ type: 'start', settingsVersion: 1 })
  const { game } = await host.state(r => !!r.game)
  assert.ok(game.practice)
  assert.ok(builtinWords.some(w => w.theme === filter.theme && [w.a, w.b].includes(game.word)))
})

test('卧底词只发给本人，旁观者不可代玩，房主可终止游戏', async t => {
  const { start, enter, advance } = await fixture(t)
  const players = await start('spy', 3)
  const [host] = players
  assert.equal(new Set(players.map(p => p.room.game.word)).size, 2)
  const visitor = await enter('迟到', { type: 'join', code: host.code })
  const { game } = visitor.room
  assert.equal(game.word, null)
  assert.equal(game.spyWord, undefined)
  assert.equal(game.civilianWord, undefined)
  assert.ok(game.players.every(p => !p.role && !p.word))
  assert.deepEqual(visitor.room.players.map(p => p.playing), [true, true, true, false])
  visitor.send({ type: 'act', id: host.id, action: { type: 'confirm' } })
  assert.match((await visitor.take('error')).message, /观战/)
  assert.equal(game.clockMs,45_000)
  advance(8000)
  host.send({type:'act',action:{type:'confirm'}})
  const {game:partial}=await visitor.state(r=>r.game.players[0].confirmed)
  assert.equal(partial.decision,game.decision)
  assert.equal(partial.deadline,game.deadline)
  assert.equal(partial.clockMs,45_000)
  for (const p of players.slice(1)) p.send({ type: 'act', action: { type: 'confirm' } })
  let current=(await visitor.state(r => r.game.phase === 'speak')).game
  assert.equal(current.decision,game.decision+1)
  for(let i=0;i<players.length;i++){
    assert.equal(current.clockMs,40_000)
    const speaker=players.find(p=>p.id===current.turnId)
    await speaker.state(r=>r.game?.decision===current.decision)
    advance(1000)
    speaker.send({type:'act',action:{type:'done'}})
    current=(await visitor.state(r=>r.game.decision===current.decision+1)).game
  }
  assert.equal(current.phase,'vote')
  assert.equal(current.clockMs,30_000)
  await host.state(r=>r.game?.phase==='vote')
  advance(5000)
  host.send({type:'act',action:{type:'vote',targetId:players[1].id}})
  const {game:voted}=await visitor.state(r=>r.game.players[0].voted)
  assert.equal(voted.decision,current.decision)
  assert.equal(voted.deadline,current.deadline)
  assert.equal(voted.clockMs,current.clockMs)
  assert.equal(voted.expired,undefined)
  host.send({ type: 'switch', gameId: 'poker' })
  assert.match((await host.take('error')).message, /大厅/)
  host.send({ type: 'lobby' })
  const room = await visitor.state(r => !r.game)
  assert.ok(room.players.every(p => !p.playing))
  assert.deepEqual(room.players.map(p => p.ready), [true, false, false, false])
})

test('德州仅见自己的底牌，弃牌结算后可直接重赛，换庄且旁观者仍观战', async t => {
  const { start, enter } = await fixture(t)
  const players = await start('poker', 2)
  const [host] = players
  for (const p of players) {
    const { game } = p.room
    assert.equal(game.players.find(q => q.id === p.id).cards.length, 2)
    assert.deepEqual(game.players.find(q => q.id !== p.id).cards, [])
    assert.equal(game.deck, undefined)
  }
  const visitor = await enter('来客', { type: 'join', code: host.code })
  assert.ok(visitor.room.game.players.every(p => !p.cards.length))
  const actor = players.find(p => p.room.game.turnId === p.id)
  actor.send({ type: 'act', action: { type: 'fold' } })
  await host.state(r => r.game.phase === 'ended')
  host.send({ type: 'start' })
  const next = await visitor.state(r => r.game.handNumber === 2)
  assert.equal(next.game.players.length, 2)
  assert.notEqual(next.game.dealerId, host.room.game.dealerId)
  assert.equal(next.players.at(-1).playing,false)
  assert.ok(next.game.players.every(p=>!p.cards.length))
})

test('自动托管推进牌局，重连恢复原席位，超过宽限时间转交房主', async t => {
  const { start, enter, advance } = await fixture(t)
  const [host, member, third] = await start('poker', 3)
  const { code, token } = host
  assert.equal(host.room.game.turnId, host.id)
  host.socket.close()
  const offline = await member.state(r => !r.players[0].online)
  assert.equal(offline.hostId, host.id)
  assert.equal(offline.game.clockMs,30_000)
  assert.equal(offline.game.expired,undefined)
  advance(31_000)
  const moved = await member.state(r => r.hostId === member.id)
  assert.ok(moved.game.deadline > member.room.game.deadline)
  assert.equal(moved.game.clockMs,30_000)
  assert.equal(moved.game.decision,offline.game.decision+1)
  assert.equal(moved.game.expired,true)
  assert.equal(moved.game.players[0].folded, true)
  const resume = await enter('冒名', { type: 'resume', code, token })
  assert.equal(resume.id, host.id)
  assert.equal(resume.room.hostId, member.id)
  assert.equal(resume.room.game.decision,moved.game.decision)
  assert.equal(resume.room.game.deadline,moved.game.deadline)
  assert.equal(resume.room.game.expired,true)
  assert.equal(resume.room.players[0].name, '队长')
  assert.deepEqual(resume.room.game.players[0].cards, host.room.game.players[0].cards)
  // A reconnect repeats the same decision. The next manual move must clear
  // the previous timeout marker instead of reporting a second timeout.
  const actor=[member,third].find(p=>p.id===moved.game.turnId)
  const turn=await actor.state(r=>r.game.decision===moved.game.decision&&r.players[0].online)
  actor.send({type:'act',action:{type:turn.game.legal.check?'check':'call'}})
  const manual=await member.state(r=>r.game.decision===moved.game.decision+1)
  assert.equal(manual.game.expired,undefined)
  assert.equal(manual.game.clockMs,30_000)
  resume.send({ type: 'leave' })
  await resume.take('left')
  const after = await member.state(r => r.players.length === 2)
  assert.equal(after.game.players.length, 3)
  resume.send({ type: 'resume', code, token })
  assert.equal((await resume.take('error')).reason, 'expired')
})

test('互动仅能由本桌真人发起，保留真实来源并限制频率，不推进游戏', async t=>{
  const {start,enter,advance}=await fixture(t)
  const [host,guest]=await start('poker',2)
  const visitor=await enter('旁观者',{type:'join',code:host.code})
  const other=await enter('其他桌',{type:'create',gameId:'spy'})
  const clap={type:'react',kind:'clap',targetId:guest.id}
  for (const [sender,request] of [[host,{...clap,kind:'invalid'}],[visitor,clap],[host,{...clap,targetId:other.id}]]){
    sender.send(request)
    await sender.take('error')
  }
  host.send({...clap,id:guest.id,text:'not forwarded'})
  for(const player of [host,guest,visitor])assert.deepEqual(await player.take('react'),{...clap,id:host.id})
  host.send(clap)
  await host.take('error')
  advance(2000)
  host.send(clap)
  for(const peer of [host,guest,visitor])await peer.take('react')
  const original=host.room.game
  const player=original.turnId===host.id?host:guest
  const otherPlayer=player===host?guest:host
  const extend={type:'extend',deadline:original.deadline}
  otherPlayer.send(extend)
  await otherPlayer.take('error')
  player.send(extend)
  const after=await player.state(r=>r.game.deadline!==original.deadline)
  assert.equal(after.game.deadline,original.deadline+15000)
  assert.equal(after.game.clockMs,45_000)
  assert.equal(after.game.decision,original.decision)
  assert.equal(after.game.expired,undefined)
  assert.equal(after.game.canExtend,false)
  assert.equal(after.game.turnId,original.turnId)
  player.send({...extend,deadline:after.game.deadline})
  await player.take('error')
})

test('战绩只在结算时累计，提前结束不计分，原房换游戏后分别保存',async t=>{
  const {start}=await fixture(t)
  const [host,guest]=await start('poker',2)
  const first=host.room.game.turnId===host.id?host:guest
  first.send({type:'act',action:{type:'fold'}})
  const final=await host.state(r=>r.game?.phase==='ended')
  const totals=final.players.map(p=>p.score)
  assert.deepEqual(totals,final.game.players.map(p=>p.stack-1000))
  assert.equal(totals.reduce((n,m)=>n+m,0),0)
  assert.deepEqual(final.players.map(p=>p.played),[1,1])
  host.send({type:'start'})
  await host.state(r=>r.game?.handNumber===2)
  host.send({type:'lobby'})
  const lobby=await host.state(r=>!r.game)
  assert.deepEqual(lobby.players.map(p=>p.score),totals)
  host.send({type:'switch',gameId:'uno'})
  const switched=await host.state(r=>r.gameId==='uno')
  assert.deepEqual(switched.players.map(p=>p.score),[0,0])
  host.send({type:'switch',gameId:'poker'})
  const restored=await host.state(r=>r.gameId==='poker')
  assert.deepEqual(restored.players.map(p=>p.score),totals)
})

test('同座位仅允许一个连接，房主移交、踢人、过期清理均收回旧权限', async t => {
  const { enter, advance } = await fixture(t)
  const host = await enter('房主', { type: 'create', gameId: 'poker' })
  const { code, token } = host
  const member = await enter('成员', { type: 'join', code })
  const newHost = await enter('', { type: 'resume', code, token })
  assert.equal((await host.take('left')).reason, 'replaced')
  host.send({ type: 'kick', id: member.id })
  await host.take('error')
  newHost.send({ type: 'transfer', id: member.id })
  await member.state(r => r.hostId === member.id)
  member.send({ type: 'kick', id: newHost.id })
  assert.equal((await newHost.take('left')).reason, 'kicked')
  newHost.send({ type: 'resume', code, token })
  assert.equal((await newHost.take('error')).reason, 'expired')
  const observer = await enter('旁观', { type: 'join', code })
  member.socket.close()
  await observer.state(r => !r.players[0].online)
  advance(301_000)
  const cleaned = await observer.state(r => r.players.length === 1)
  assert.equal(cleaned.hostId, observer.id)
  host.send({ type: 'resume', code, token: member.token })
  assert.equal((await host.take('error')).reason, 'expired')
})

test('八人房切到三人桌，排队真人替补负方，本局手牌和积分不移交', async t=>{
  const {enter,advance}=await fixture(t)
  const host=await enter('队长',{type:'create',gameId:'spy'})
  const people=[host]
  for(let i=1;i<8;i++)people.push(await enter('队员'+i,{type:'join',code:host.code}))
  host.send({type:'switch',gameId:'ddz',settingsVersion:0})
  const lobbies=await Promise.all(people.map(p=>p.state(r=>r.gameId==='ddz')))
  assert.equal(lobbies[0].players.length,8)
  assert.deepEqual(lobbies[0].players.map(p=>p.seated),[true,true,true,false,false,false,false,false])
  const [a,b,c,d,e]=people
  b.send({type:'ready',ready:true,settingsVersion:0})
  assert.match((await b.take('error')).message,/规则已更新/)
  a.send({type:'rotation',enabled:true,settingsVersion:1})
  for (const p of [b,c])p.send({type:'ready',ready:true,settingsVersion:1})
  await a.state(r=>r.rotation && r.players.slice(0,3).every(p=>p.ready))
  a.send({type:'start',settingsVersion:1})
  let frames=await Promise.all(people.map(p=>p.state(r=>!!r.game)))
  assert.ok(frames.slice(3).every(r=>!r.game.hand.length))
  d.send({type:'seat',choice:'play'})
  await d.state(r=>r.players[3].queue===1)
  e.send({type:'seat',choice:'play'})
  await e.state(r=>r.players[4].queue===2)
  e.send({type:'seat',choice:'watch'})
  await e.state(r=>!r.players[4].queue)
  const landlord=frames[0].game.turnId
  let g=frames[0].game
  assert.equal(g.clockMs,45_000)
  assert.equal(g.decision,0)
  while(g.phase!=='ended'){
    const i=people.findIndex(p=>p.id===g.turnId)
    const act=g.phase==='bid'?{type:'bid',score:3}:g.turnId===landlord?
      {type:'play',ids:[frames[i].game.hand[0].id]}:{type:'pass'}
    advance(150)
    people[i].send({type:'act',action:{...act,seq:g.seq}})
    frames=await Promise.all(people.map(p=>p.state(r=>r.game?.seq===g.seq+1)))
    assert.ok(frames.every(({game})=>game.decision===g.decision+1&&game.expired===undefined))
    g=frames[0].game
    assert.equal(g.clockMs,g.phase==='ended'?undefined:45_000)
  }
  const end=frames[0]
  assert.equal(end.partyCount,1)
  const seat=end.players.find(p=>p.id===d.id)
  assert.ok(!seat.playing && seat.seated && seat.ready)
  assert.equal(seat.played,undefined)
  assert.equal(end.players.find(p=>p.queue).score,-6)
  assert.equal(end.players.find(p=>p.id===landlord).score,12)
  host.send({type:'start',settingsVersion:1})
  const next=await d.state(r=>r.game?.handNumber===2)
  assert.equal(next.game.hand.length,17)
  assert.equal(next.players.filter(p=>p.playing).length,3)
  assert.equal(next.players.length,8)
  assert.equal(next.players[4].playing,false)
  const old=people.find(p=>p.id===end.players.find(q=>q.queue).id)
  assert.deepEqual((await old.state(r=>r.game.handNumber===2)).game.hand,[])
})

test('两人德州大盲连点不能越过翻牌再过牌，旧局号和缺少版本的操作被拒绝',async t=>{
  const {start}=await fixture(t)
  const [a,b]=await start('poker',2)
  a.send({type:'act',action:{type:'call'}})
  const before=await b.state(r=>r.game?.turnId===b.id)
  const check={type:'act',action:{type:'check'},match:before.game.match,decision:before.game.decision}
  b.send(check)
  b.send(check)
  const after=await b.state(r=>r.game.phase==='flop')
  assert.equal(after.game.turnId,b.id)
  assert.match((await b.take('error')).message,/已更新/)
  for (const match of [undefined,before.game.match-1]){
    b.send({...check,match,decision:after.game.decision})
    assert.match((await b.take('error')).message,/已更新/)
  }
  b.send({type:'act',action:{type:'check'}})
  const moved=await b.state(r=>r.game.turnId===a.id)
  assert.equal(moved.game.phase,'flop')
})

test('零票作废不计战绩，真人来客接受邀请前不上桌，卧底房主可观战',async t=>{
  const {start,enter,advance}=await fixture(t)
  const [a]=await start('spy',3)
  const guest=await enter('来客',{type:'join',code:a.code})
  let r=guest.room
  for(let i=0;i<6;i++){
    advance(46000)
    const previous=r.game.decision
    r=await guest.state(q=>q.game.decision>r.game.decision)
    assert.equal(r.game.decision,previous+1)
    assert.equal(r.game.expired,true)
    assert.equal(r.game.clockMs,r.game.phase==='speak'?40_000:
      r.game.phase==='vote'?(r.game.retry?20_000:30_000):undefined)
    if(r.game.phase==='ended')break
  }
  assert.ok(r.game.voided)
  assert.equal(r.partyCount,0)
  assert.ok(r.players.every(p=>!p.played))
  a.send({type:'inviteSeat',id:guest.id})
  const invited=await guest.state(r=>r.players.at(-1).invited)
  assert.equal(invited.players.at(-1).seated,false)
  guest.send({type:'seat',choice:'play'})
  await a.state(r=>r.players.at(-1).seated)
  a.send({type:'seat',choice:'watch'})
  await a.state(r=>!r.players[0].seated)
  a.send({type:'start'})
  const watching=await a.state(r=>r.game.handNumber===2)
  assert.equal(watching.game.clockMs,45_000)
  assert.equal(watching.game.decision,0)
  assert.equal(watching.game.expired,undefined)
  assert.equal(watching.game.players.length,3)
  assert.ok(!watching.game.word && !watching.players[0].playing)
  guest.send({type:'seat',choice:'watch',serial:1})
  assert.match((await guest.take('error')).message,/牌局已更新/)
})
