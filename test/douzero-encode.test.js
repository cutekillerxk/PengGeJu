import test from 'node:test'
import assert from 'node:assert/strict'
import { encodeDouzero } from '../server/bots/douzero-encode.js'
import { act, botView, create } from '../server/games/ddz.js'

const order = ['L', 'D', 'U']

function position(hand, moves, options) {
  const count = { L: 20, D: 17, U: 17 }
  const history = moves.map((ranks, i) => {
    const id = order[i % 3]
    count[id] -= ranks.length
    return { id, ranks }
  })
  const turnId = order[moves.length % 3]
  assert.equal(count[turnId], hand.length)
  return {
    phase: 'play', turnId, landlordId: 'L', history, highBid: 3, baseScore: 3, multiplier: 64,
    players: ['U', 'L', 'D'].map(id => ({ id, count: count[id] })),
    // Card IDs intentionally do not encode ranks.
    hand: hand.map((rank, id) => ({ rank, id })),
    canPass: !!(moves.at(-1)?.length || moves.at(-2)?.length), options,
  }
}

function bits(array, at, width = 54) {
  return Array.from(array.subarray(at, at + width)).flatMap((v, i) => v ? [i] : [])
}

function check(g, role) {
  const before = structuredClone(g)
  const result = encodeDouzero(g, g.turnId)
  const { actions, x, z } = result
  assert.deepEqual(g, before)
  assert.equal(result.role, role)
  assert.deepEqual(actions, g.canPass ? [...g.options, []] : g.options)
  const stride = role === 'landlord' ? 373 : 484
  assert.ok(x instanceof Float32Array && z instanceof Float32Array)
  assert.equal(x.length, stride * actions.length)
  assert.equal(z.length, 5 * 162)
  assert.ok(x.every(v => v === 0 || v === 1))
  assert.ok(z.every(v => v === 0 || v === 1))
  for (let i = 1; i < actions.length; i++) {
    assert.deepEqual(x.slice(i * stride, (i + 1) * stride - 54), x.slice(0, stride - 54))
  }
  assert.equal(bits(x, 54).length, g.players.reduce((n, p) => n + (p.id === g.turnId ? 0 : p.count), 0))
  return result
}

test('地主首攻完整特征，2 和双王、相同牌点的前缀位及候选顺序', () => {
  const g = position(
    [3, 3, 3, 3, 4, 4, 4, 5, 5, 6, 7, 8, 9, 10, 11, 14, 15, 15, 16, 17],
    [], [[17, 16], [19], [18], [19, 18], [2, 1, 0, 3], [6, 5, 4, 7, 8]])
  g.bottom = [g.hand[18], g.hand[19], g.hand[2]]
  const { x, z } = check(g, 'landlord')
  const row = new Float32Array(373)
  for (const bit of [0, 1, 2, 3, 4, 5, 6, 8, 9, 12, 16, 20, 24, 28, 32, 44, 48, 49, 52, 53])
    row[bit] = 1
  row.fill(1, 54, 108)
  for (const bit of [0, 1, 2, 3, 5, 6, 7, 10, 11, 15, 19, 23, 27, 31, 35, 47, 50, 51, 52, 53])
    row[54 + bit] = 0
  row[286] = row[303] = row[304] = 1
  const expected = [[48, 49], [53], [52], [52, 53], [0, 1, 2, 3], [4, 5, 6, 8, 9]]
  expected.forEach((action, i) => {
    row.fill(0, 319)
    for (const bit of action) row[319 + bit] = 1
    assert.deepEqual(x.slice(i * 373, (i + 1) * 373), row)
  })
  assert.ok(z.every(v => v === 0))
})

test('地主按上家、下家顺序读取已出牌和剩余张数，上一家不出仍跟前一手炸弹', () => {
  const g = position(
    [3, 4, 5, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 12, 13, 14, 16, 17],
    [[3], [4], [5], [6], [15, 15, 15, 15], []], [[17, 16]])
  const { x, z } = check(g, 'landlord')
  assert.deepEqual(bits(x, 108), [48, 49, 50, 51])
  assert.deepEqual(bits(x, 162), [8])
  assert.deepEqual(bits(x, 216), [4, 48, 49, 50, 51])
  assert.deepEqual(bits(x, 270, 49), [15, 17 + 11, 34 + 1])
  assert.deepEqual(bits(x, 319), [52, 53])
  assert.deepEqual(bits(x, 373 + 319), [])
  assert.deepEqual(bits(z, 0, z.length), [
    9 * 54, 10 * 54 + 4, 11 * 54 + 8, 12 * 54 + 12,
    13 * 54 + 48, 13 * 54 + 49, 13 * 54 + 50, 13 * 54 + 51,
  ])
})

test('地主上家分别记录地主和队友最近一次动作，队友刚不出时不能复用旧动作', () => {
  const g = position([3, 4, 5, 6, 7, 7, 8, 8, 9, 9, 10, 11, 12, 13, 14, 15],
    [[3], [4], [5], [6], []], [[15], [4]])
  const { x } = check(g, 'landlord_up')
  assert.deepEqual(bits(x, 108), [0, 12])
  assert.deepEqual(bits(x, 162), [4])
  assert.deepEqual(bits(x, 216), [12])
  assert.deepEqual(bits(x, 270), [12])
  assert.deepEqual(bits(x, 324), [])
  assert.deepEqual(bits(x, 378, 52), [17, 20 + 15, 37])
  assert.deepEqual(bits(x, 430), [48])
  assert.deepEqual(bits(x, 484 + 430), [16])
  assert.deepEqual(bits(x, 968 + 430), [])
})

test('地主下家能跟队友的牌，地主刚不出时最近动作是空', () => {
  const g = position([3, 4, 5, 6, 7, 7, 8, 8, 9, 9, 10, 11, 12, 13, 14, 17],
    [[3], [4], [5], []], [[15]])
  const { x } = check(g, 'landlord_down')
  assert.deepEqual(bits(x, 108), [0])
  assert.deepEqual(bits(x, 162), [8])
  assert.deepEqual(bits(x, 216), [8])
  assert.deepEqual(bits(x, 270), [])
  assert.deepEqual(bits(x, 324), [8])
  assert.deepEqual(bits(x, 378, 52), [18, 20 + 15, 37])
  assert.deepEqual(bits(x, 430), [53])
})

test('连续两次不出后重新领出，仅纯炸弹及王炸计数，四带二、底分和结算倍数不计', () => {
  const g = position([5, 5, 6, 7, 8, 8, 9, 9, 10, 10, 11, 12, 13, 14, 15],
    [[3, 3, 3, 3, 6, 7], [], [], [4, 4, 4, 4], [17, 16], [], []], [[0, 1]])
  const { x, z } = check(g, 'landlord_down')
  assert.deepEqual(bits(x, 108), [0, 1, 2, 3, 4, 5, 6, 7, 12, 16])
  assert.deepEqual(bits(x, 162, 216), [])
  assert.deepEqual(bits(x, 378, 52), [9, 20 + 16, 37 + 2])
  assert.deepEqual(bits(z, 12 * 54), [52, 53])
  assert.deepEqual(bits(z, 13 * 54, 108), [])
})

test('仅 z 截至最近 15 个动作，旧炸弹和已用牌仍保留在 x，无牌可跟时只返回 pass', () => {
  const run = Array.from({ length: 14 }, (_, i) => [i + 4])
  const g = position([4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14],
    [[3, 3, 3, 3], [], [], ...run, []], [])
  const { actions, x, z } = check(g, 'landlord')
  assert.deepEqual(actions, [[]])
  assert.deepEqual(bits(x, 54, 4), [])
  assert.deepEqual(bits(x, 108), [53])
  assert.deepEqual(bits(x, 304, 15), [1])
  assert.deepEqual(bits(x, 319), [])
  for (let i = 0; i < 14; i++)
    assert.deepEqual(bits(z, i * 54), [i < 12 ? (i + 1) * 4 : i + 40])
  assert.deepEqual(bits(z, 14 * 54), [])
})

test('真实对局逐手校验未知牌合计，只给机器人本人视图和公开记录', () => {
  const s = create(order.map(id => ({ id, name: id })), {}, 0)
  const history = []
  const move = action => act(s, s.turnId, { seq: s.seq, ...action }, 1)
  move({ type: 'bid', score: 3 })
  while (s.phase === 'play') {
    const id = s.turnId
    const g = botView(s, id)
    assert.deepEqual(g.history, history)
    const { actions, x } = check(g,
      ['landlord', 'landlord_down', 'landlord_up'][history.length % 3])
    const next = actions[0]
    const others = s.players.filter(p => p.id !== id).flatMap(p => p.hand)
    for (let rank = 3; rank <= 17; rank++) {
      const actual = rank < 16 ? bits(x, 54 + (rank - 3) * 4, 4) : bits(x, 106 + rank - 16, 1)
      assert.equal(actual.length, others.filter(c => c.rank === rank).length)
    }
    history.push({ id, ranks: g.hand.filter(c => next.includes(c.id)).map(c => c.rank).sort((a, b) => a - b) })
    move(next.length ? { type: 'play', ids: next } : { type: 'pass' })
  }
  assert.equal(s.phase, 'ended')
})
