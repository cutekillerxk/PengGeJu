import test from 'node:test'
import assert from 'node:assert/strict'
import { act, create, view } from '../server/games/poker.js'
import { encodePoker } from '../server/bots/fullhouse-features.js'

// Distinguishable fixture values for every cell, independent of model assets.
const tables = {
  paired: Float32Array.from({ length: 13 }, (_, i) => (i + 1) / 16),
  suited: Float32Array.from({ length: 169 }, (_, i) => (i + 1) / 512),
  offsuit: Float32Array.from({ length: 169 }, (_, i) => (i + 257) / 512)
}
const table = (n = 6, handNumber = 1) => create(Array.from({ length: n }, (_, i) =>
  ({ id: 'p' + i, name: '玩家' + i, avatar: i })), { handNumber }, 0)
const play = (s, type, amount) => act(s, s.turnId, { type, amount }, 10)
const encode = s => encodePoker(view(s, s.turnId), s.turnId, tables)

function withCards(hole, board = '') {
  const s = table()
  s.players[3].cards = hole.split(' ')
  s.board = board ? board.split(' ') : []
  s.phase = ['preflop', null, null, 'flop', 'turn', 'river'][s.board.length]
  return encode(s).features
}

function assertMenu(s) {
  const before = structuredClone(s)
  const { features, actions } = encode(s)
  assert.deepEqual(s, before)
  assert.equal(features.length, 51)
  assert.ok(features.every(Number.isFinite))
  assert.equal(actions.length, 5)
  assert.deepEqual([...features.slice(46)], actions.map(a => Number(a !== null)))
  for (const action of actions) {
    if (action) act(structuredClone(s), s.turnId, action, 100)
  }
  return actions
}

test('六人翻牌前的完整 51 维向量按 100 个大盲归一化，筹码和动作仍用本桌单位', () => {
  const s = table()
  s.players[3].cards = ['Ks', 'As']
  const { features } = encode(s)
  assert.deepEqual(features, Float32Array.from([
    (12 * 13 + 11 + 1) / 512, 0, 0, 0, 0, 0, 0, 1, 11 / 12, 1, 0, 0, 0, 0, 0, 0, 0,
    1, 0, 0, 0, 0, 0, 0, 1, 0, 0,
    30 / 2000, 0.5, 1, 20 / 50, 0.5, 0.5, 0.5, 990 / 2000, 980 / 2000,
    0, 0, 0, 0, 0, 20 / 30, 20 / 1000, 20 / 2000, 20 / 2000, 1,
    1, 1, 1, 1, 0
  ]))
  assert.deepEqual(assertMenu(s), [
    { type: 'fold' }, { type: 'call' }, { type: 'raise', amount: 45 },
    { type: 'raise', amount: 70 }, null
  ])
  assert.equal(withCards('6h 6d')[0], tables.paired[4])
  assert.equal(withCards('3c Qs')[0], tables.offsuit[10 * 13 + 1])
  assert.equal(withCards('Qs 3c')[0], tables.offsuit[10 * 13 + 1])
  assert.equal(withCards('6h 6d')[10], 1)
  assert.equal(withCards('3c Qs')[11], Math.fround(8 / 12))
})

test('eval7 分数按类别和逐级踢脚编码，覆盖九类、轮子顺与皇家同花顺', () => {
  const cases = [
    ['Ac Jh', '8h 7d 5h 4d 2c', 0x000c9653],
    ['Ac Jh', '8h 7d 7h 4d 2c', 0x0105c960],
    ['Ac 7h', '7d Jh Jd 4d 2c', 0x02095c00],
    ['Ac 7h', '7s 7d Jh 4d 2c', 0x0305c900],
    ['Ac 2d', '3h 4c 5d 5s 9h', 0x04030000],
    ['Ac Jc', '8c 7c 5c 4c 2d', 0x050c9653],
    ['Ac As', 'Ad 7c 7d 7h 2d', 0x060c5000],
    ['Ac 8s', '7s 7c 7d 7h 2d', 0x0705c000],
    ['As 2s', '3s 4s 5s 6d 7d', 0x08030000],
    ['As Ks', 'Qs Js Ts', 0x080c0000]
  ]
  for (const [hole, board, value] of cases) {
    assert.equal(withCards(hole, board)[1], Math.fround(value / 135004160), hole + ' ' + board)
  }
})

test('听牌、花色最大牌、公共牌成对和连通度，河牌清零听牌特征', () => {
  const draw = withCards('8s 9d', '6s 7s Ks')
  assert.deepEqual(draw.slice(2, 7), Float32Array.from([1, 1, 0, 15 / 20, 0]))
  assert.deepEqual(draw.slice(12, 17), Float32Array.from([0, 1, 1 / 5, 1 / 3, 0]))
  const wheel = withCards('As 5s', '2s 3s 4h')
  assert.deepEqual(wheel.slice(2, 7), Float32Array.from([1, 0, 1, 12 / 20, 1]))
  assert.deepEqual([...wheel.slice(12, 17)], [0, 0, 0, 1, 1])
  const turn = withCards('Jh Qd', 'As 2c 3h 3s')
  assert.deepEqual(turn.slice(12, 17), Float32Array.from([1, 0, 1 / 5, 3 / 6, 1]))
  const river = withCards('8s 9d', '6s 7s Ks 2h 3h')
  assert.deepEqual([...river.slice(2, 7)], [0, 0, 0, 0, 0])
  assert.deepEqual([...river.slice(17, 21)], [0, 0, 0, 1])
})

test('庄家轮转与本轮完整加注统计，换街清零但保留本手投入', () => {
  const s = table(6, 5)
  assert.equal(s.dealerId, 'p4')
  assert.equal(s.turnId, 'p1')
  assert.equal(encode(s).features[24], 1)
  play(s, 'raise', 60)
  play(s, 'raise', 100)
  const publicState = view(s, 'spectator')
  assert.equal(publicState.raiseCount, 2)
  assert.equal(publicState.lastRaiserId, 'p2')
  assert.deepEqual([...encode(s).features.slice(36, 39)], [0.5, 1, 0])
  play(s, 'fold')
  assert.equal(encode(s).features[45], Math.fround(5 / 6))
  assert.equal(encode(s).features[35], 0)
  for (let i = 0; i < 4; i++) play(s, 'call')
  assert.equal(s.phase, 'flop')
  assert.equal(s.turnId, 'p5')
  const f = encode(s).features
  assert.deepEqual([...f.slice(17, 27)], [0, 1, 0, 0, 0, 1, 0, 0, 0, 0])
  assert.deepEqual([...f.slice(36, 41)], [0, 0, 0, 0, Math.fround(100 / 2000)])
  assert.equal(f[44], Math.fround(100 / 2000))
  assert.equal(f[29], Math.fround(900 / 500 / 10))
  assert.deepEqual(assertMenu(s), [
    null, { type: 'check' }, { type: 'raise', amount: 250 },
    { type: 'raise', amount: 500 }, { type: 'allIn' }
  ])
  const many = table()
  for (const amount of [40, 60, 80, 100, 120]) play(many, 'raise', amount)
  assert.equal(many.raiseCount, 5)
  assert.equal(encode(many).features[36], 1)
})

test('不足一次完整加注的全下不会抹去上次加注者或重开放注', () => {
  const s = table()
  s.players[4].stack = 120
  play(s, 'raise', 100)
  play(s, 'allIn')
  for (let i = 0; i < 4; i++) play(s, 'call')
  assert.equal(s.turnId, 'p3')
  assert.equal(s.raiseCount, 1)
  assert.equal(s.lastRaiserId, 'p3')
  assert.equal(encode(s).features[29], 0)
  assert.deepEqual([...encode(s).features.slice(36, 39)], [0.25, 1, 1])
  assert.deepEqual(assertMenu(s), [{ type: 'fold' }, { type: 'call' }, null, null, null])
})

test('半池取最近偶数，SPR 边界与全下不重复计入常规加注', () => {
  for (const [amount, expected] of [[41, 117], [43, 123]]) {
    const s = table()
    play(s, 'raise', amount)
    play(s, 'call')
    // With two equal wagers in the pot the half-pot increment ends in .5.
    assert.equal(assertMenu(s)[2].amount, expected)
  }
  for (const stack of [120, 119, 70, 45]) {
    const s = table()
    s.players[3].stack = stack
    const actions = assertMenu(s)
    assert.equal(!!actions[4], stack < 120)
    assert.equal(!!actions[3], stack > 70)
    assert.equal(!!actions[2], stack > 45)
  }
})

test('仅对当前行动座位编码，忽略对手底牌与文字日志', () => {
  const s = table()
  const id = s.turnId
  const g = view(s, id)
  const before = encodePoker(g, id, tables)
  for (const p of g.players) {
    if (p.id !== id) Object.defineProperty(p, 'cards', { get() { throw new Error('读取对手手牌') } })
  }
  g.log = []
  assert.deepEqual(encodePoker(g, id, tables), before)
  assert.throws(() => encodePoker(view(s, 'visitor'), id, tables))
  assert.throws(() => encodePoker(g, 'p4', tables))
  assert.throws(() => encode(table(5)))
  assert.throws(() => encode(table(7)))
})
