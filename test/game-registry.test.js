import assert from 'node:assert/strict'
import test from 'node:test'
import { games, deal } from '../server/game-registry.js'
import { gameSpecs } from '../server/game-specs.js'
import { planBots, runBots } from '../server/bot-scheduler.js'
import { applyAction, canExtend, advance } from '../server/room-turns.js'
import { chooseBotAction } from '../server/bots/index.js'

const now = 1_800_000_000_000
const specs = [
  ['spy', '谁是卧底', 3, 12, 5],
  ['uno', 'UNO', 2, 10, 4],
  ['ddz', '斗地主', 3, 3, 3],
  ['poker', '德州扑克', 2, 9, 6],
  ['fuse', '拆弹搭档', 4, 10, 4],
  ['sync', '默契大考验', 3, 12, 6],
  ['dice', '吹牛骰子', 2, 8, 4],
  ['sketch', '你画我猜', 2, 12, 2],
  ['tianji', '田忌赛马', 2, 8, 2],
]

test('大厅描述与服务器注册项一致，公共元数据不包含引擎或策略', () => {
  assert.equal(games.size, specs.length)
  assert.equal(gameSpecs.length, specs.length)
  for (const [id, title, min, max, practiceSize] of specs) {
    const expected = { id, title, min, max, practiceSize }
    assert.deepEqual(gameSpecs.find(g => g.id === id), expected)
    const game = games.get(id)
    for (const [key, value] of Object.entries(expected)) assert.equal(game[key], value)
    assert.ok(Object.isFrozen(game))
  }
})

// The host watches so every randomized opener can exercise the real bot path.
// Only the selected seats are passed to deal. The room retains private fields.
function table(gameId) {
  const adapter = games.get(gameId)
  const host = { id: 'watcher', uid: 'host-uid', client: {}, name: '房主', avatar: 7 }
  const seated = Array.from({length: adapter.practiceSize}, (_, i) => ({
    id: 'p' + i, name: '机·' + i, avatar: i, bot: true, tokenHash: 'private', scores: {},
  }))
  if(gameId==='sketch'||gameId==='tianji')seated[1].bot=false
  const previous = { dealerId: 'gone', seats: ['p0', 'gone', 'p1', 'p2'] }
  const room = {
    gameId, hostId: host.id, players: [host, ...seated], seats: new Set(seated.map(p => p.id)),
    botLevel: 'easy', decision: 0, extended: new Set(), match: { uids: new Map() },
    meter: { modelPlays: 0, rulePlays: 0, finishPlays: 0, aiFallbacks: 0 },
    spyPractice: true, spySettings: { theme: '水果' },
    library: { draw(input) {
      assert.deepEqual(input, { owner: host.uid, settings: { theme: '水果' } })
      return ['西瓜', '冬瓜']
    } },
    uno: { mode: 'classic', challenge: false, timed: true }, lastUnoHand: previous,
    smallBlind: 50, lastPokerHand: previous,
    fuseOrder: ['p0', 'p2', 'p1', 'p3'],
  }
  if (gameId === 'poker') room.bankroll = new Map([['p0', { balance: 1460, entries: 1, history: [] }]])
  for (const seat of adapter.roster(room, seated)) {
    const keys = ['avatar', 'bot', 'id', 'name']
    if (gameId === 'poker') keys.push('stack')
    assert.deepEqual(Object.keys(seat).sort(), keys)
  }
  const g = room.game = deal(room, seated, 4, now)
  adapter.started?.(room)
  g.clockMs = g.deadline - now
  assert.equal(g.botLevel, 'easy')
  assert.deepEqual(new Set(g.players.map(p => p.id)), room.seats)
  assert.ok(g.players.every(p => !('tokenHash' in p) && !('scores' in p)))
  planBots(room, now)
  return room
}

test('开局适配保留卧底词源、轮庄、房规、筹码、盲注和双人分队', () => {
  const spy = table('spy').game
  assert.deepEqual(new Set([spy.spyWord, spy.civilianWord]), new Set(['西瓜', '冬瓜']))
  assert.equal(spy.practice, true)
  const uno = table('uno')
  assert.equal(uno.game.mode, 'classic')
  assert.equal(uno.game.challenge, false)
  assert.equal(uno.game.timed, true)
  assert.equal(uno.game.dealerId, 'p1')
  assert.deepEqual(uno.lastUnoHand, { dealerId: 'p1', seats: [...uno.seats] })
  const poker = table('poker')
  assert.equal(poker.game.dealerId, 'p1')
  assert.equal(poker.game.smallBlind, 50)
  assert.equal(poker.game.players[0].startStack, 1460)
  for (let i = 1; i < poker.game.players.length; i++) {
    applyAction(poker, poker.game.turnId, { type: 'fold' }, now + i)
  }
  assert.equal(poker.game.phase, 'ended')
  games.get('poker').settled(poker)
  assert.deepEqual(poker.lastPokerHand, { dealerId: 'p1', seats: [...poker.seats] })
  assert.equal(poker.bankroll.get('p3').balance, 1050)
  poker.bankroll.get('p0').balance = 0
  assert.throws(() => deal(poker, poker.players.slice(1), 5, now), /补码/)
  const fuse = table('fuse')
  const team = id => fuse.game.players.find(p => p.id === id).team
  assert.equal(team('p0'), team('p1'))
  assert.notEqual(team('p0'), team('p2'))
  assert.throws(() => deal(fuse, fuse.players.slice(1,4), 5, now), /双人组队/)
})

test('胜场、斗地主净分与德州实际带入额分开计算，平局不触发负方让位', () => {
  const hand = { winnerIds: ['p0'] }
  for (const id of ['spy', 'uno', 'fuse', 'sync', 'dice', 'sketch', 'tianji']) {
    const game = games.get(id)
    const changes = ['p0','p1'].map(id => game.score(hand, { id }))
    assert.deepEqual(changes, [1, 0])
    assert.deepEqual(changes.map(change => game.lost(change, hand)), [false, true])
  }
  const ddz = games.get('ddz'), poker = games.get('poker')
  for (const change of [0, -100, 100]) {
    assert.equal(ddz.score(hand, { delta: change }), change)
    assert.equal(poker.score(hand, { startStack: 1460, stack: 1460 + change }), change)
    assert.equal(ddz.lost(change), change < 0)
    assert.equal(poker.lost(change), change < 0)
  }
})

test('各游戏共用计时与机器人调度，按首位机器人截止时间仅执行一次，不误记模型回退', () => {
  const times = { spy: 45000, uno: 15000, ddz: 45000, poker: 30000, fuse: 20000, sync: 25000, dice: 20000, sketch: 12000, tianji: 45000 }
  for (const [id] of specs) {
    const room = table(id)
    const g = room.game
    assert.equal(g.clockMs, g.phase === 'color' ? 5000 : times[id])
    const [job] = room.botJobs
    assert.ok(job && room.seats.has(job.id) && job.at > now && job.at < g.deadline, id)
    assert.equal(canExtend(room, job.id, now), !['spy','sync','sketch','tianji'].includes(id))
    assert.equal(canExtend(room, room.hostId, now), false)
    assert.equal(canExtend(room, job.id, g.deadline), false)
    const original = room.botJobs
    // An unrelated flag on non-DDZ jobs or a bid must never count as a fallback.
    job.requested = true
    assert.equal(runBots(room, job.at - 1, applyAction), false)
    assert.equal(runBots(room, job.at, applyAction), true, id)
    if(id==='tianji')assert.equal(room.botJobs, original)
    else assert.notEqual(room.botJobs, original)
    if (id === 'spy') {
      assert.equal(room.decision, 0)
      assert.equal(g.players.filter(p => p.confirmed).length, 1)
    } else if(id==='sync'||id==='tianji'){
      assert.equal(room.decision,0)
      assert.equal(g.players.filter(p=>p.done).length,1)
    } else assert.equal(room.decision, 1)
    assert.equal(room.meter.aiFallbacks, 0)
    const { deadline } = g
    assert.equal(advance(room, deadline - 1), false)
    assert.equal(advance(room, deadline), true)
    assert.equal(room.timeoutDecision, room.decision)
    assert.equal(g.clockMs, g.deadline - deadline)
  }
  assert.equal(games.get('spy').allowExtend({phase:'speak'}), false)
  assert.equal(games.get('uno').allowExtend({phase:'uno'}), false)
  assert.equal(games.get('fuse').allowExtend({phase:'rescue'}), false)
  assert.equal(chooseBotAction('spy', {practice:false}, 'p0'), null)
  assert.equal(chooseBotAction('poker', {phase:'ended'}, 'p0'), null)
})

test('斗地主仅在已请求模型、未获可用结果且实际采用规则出牌时计一次回退', () => {
  // Supply job results directly so these checks work with or without ONNX.
  for (const kind of ['rules', 'missing', 'stale', 'model', 'finish']) {
    const room = table('ddz')
    const g = room.game
    applyAction(room, g.turnId, {type:'bid', score:3, seq:g.seq}, now + 2000)
    assert.equal(g.phase, 'play')
    const [job] = room.botJobs
    const me = g.players.find(p => p.id === job.id)
    if (kind === 'missing') {
      // A discarded job for another seat never gets to play a fallback.
      const other = g.players.find(p => p.id !== job.id)
      room.botJobs.unshift({ id: other.id, requested: true, at: job.at - 1 })
      assert.equal(runBots(room, job.at - 1, applyAction), false)
      assert.equal(room.meter.aiFallbacks, 0)
    }
    if (kind === 'finish') me.hand = me.hand.slice(-1)
    job.requested = kind !== 'rules'
    if (['stale','model','finish'].includes(kind)) {
      job.action = { type:'play', ids:[me.hand.at(-1).id], seq:g.seq - Number(kind === 'stale'), source:kind }
    }
    assert.equal(runBots(room, job.at, applyAction), true)
    assert.equal(g.history.length, 1)
    assert.equal(runBots(room, job.at, applyAction), false)
    const fallback = kind === 'missing' || kind === 'stale'
    assert.deepEqual(room.meter, {
      aiFallbacks: Number(fallback), rulePlays: Number(kind !== 'model'),
      modelPlays: Number(kind === 'model'), finishPlays: Number(kind === 'finish'),
    }, kind)
  }
})
