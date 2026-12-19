import test from 'node:test'
import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import { act, botView, create, tick, view } from '../server/games/ddz.js'
import { classify, beats } from '../server/games/ddz-combo.js'

const seats = ['a', 'b', 'c'].map(id => ({ id, name: id, token: 'private' }))
function cards(faces, offset = 0) {
  return [...faces].map((ch, i) => ({ id: offset + i, rank: '3456789TJQKA2xy'.indexOf(ch) + 3 }))
}
function send(s, type, args = {}) {
  act(s, s.turnId, { type, seq: s.seq, ...args }, s.deadline - 10_000)
}
function table(faces) {
  const s = create(seats, {}, 0)
  s.turnId = 'a'
  send(s, 'bid', { score: 3 })
  s.players[0].hand = cards(faces).sort((a, b) => b.rank - a.rank)
  return s
}

test('公开历史排除叫分、非法动作，含两家不出和最终一手；真人及观战视图不附加机器人字段', () => {
  const s = create(seats, {}, 0)
  const first = s.history
  assert.deepEqual(first, [])
  for (const score of [0, 0, 0]) send(s, 'bid', { score })
  assert.equal(s.redeals, 1)
  assert.notEqual(s.history, first)
  for (const score of [1, 2, 0]) {
    const g = botView(s, s.turnId)
    assert.deepEqual(g.history, [])
    assert.deepEqual(g.options, [])
    assert.deepEqual(g.bottom, [])
    send(s, 'bid', { score })
  }
  assert.deepEqual(s.history, [])
  const leader = s.turnId
  const seat = s.players.find(p => p.id === leader)
  seat.hand = cards('K76543')
  assert.throws(() => send(s, 'pass'))
  assert.throws(() => send(s, 'play', { ids: [1, 1] }))
  assert.throws(() => send(s, 'play', { ids: [2, 3] }))
  const before = botView(s, leader)
  send(s, 'play', { ids: [3, 2, 4, 1, 5] })
  assert.deepEqual(before.history, [])
  const second = s.turnId
  assert.throws(() => send(s, 'play', { ids: [s.players.find(p => p.id === second).hand[0].id] }))
  send(s, 'pass')
  const third = s.turnId
  tick(s, s.deadline)
  assert.equal(s.lead, null)
  const expected = [
    { id: leader, ranks: [3, 4, 5, 6, 7] }, { id: second, ranks: [] }, { id: third, ranks: [] },
  ]
  const snapshot = botView(s, leader)
  assert.deepEqual(snapshot.history, expected)
  snapshot.history[0].ranks.reverse()
  assert.deepEqual(s.history, expected)
  tick(s, s.deadline)
  assert.equal(s.phase, 'ended')
  expected.push({ id: leader, ranks: [13] })
  for (const id of ['a', 'b', 'c', 'spectator']) {
    const { history, options, ...ordinary } = botView(s, id)
    assert.deepEqual(history, expected)
    assert.deepEqual(options, [])
    assert.deepEqual(ordinary, view(s, id))
    assert.ok(!('history' in ordinary) && !('options' in ordinary))
  }
})

test('候选动作只取决于本席手牌与明牌，不改变真人提示', () => {
  const s = table('333456xy')
  const sample = view(s, 'a')
  const v = botView(s, 'a')
  const threePlusOne = ids => classify(v.hand.filter(c => ids.includes(c.id)))?.type === 'tripleSingle'
  assert.equal(sample.hints.filter(threePlusOne).length, 1)
  assert.equal(v.options.filter(threePlusOne).length, 5)
  assert.deepEqual(v.hints, sample.hints)
  for (const id of ['b', 'c', 'guest']) assert.deepEqual(botView(s, id).options, [])
  s.players[1].hand = cards('33334444555566667', 20)
  s.players[2].hand = cards('88889999TTTTJJJJQ', 37)
  assert.deepEqual(botView(s, 'a'), v)
  assert.deepEqual(view(s, 'a'), sample)
  assert.ok(v.players.every(p => !('hand' in p) && !('token' in p)))
})

// Independent oracle: enumerate all rank multiplicities, including subsets that
// do not form legal shapes. Equivalent suits share one canonical rank key.
function enumerate(hand) {
  const ranks = [...new Set(hand.map(c => c.rank))].sort((a, b) => a - b)
  const groups = ranks.map(r => hand.filter(c => c.rank === r))
  const combos = new Map()
  const stack = []
  function walk(i) {
    if (i === groups.length) {
      const c = classify(stack)
      if (c) combos.set(stack.map(x => x.rank).join(','), c)
      return
    }
    walk(i + 1)
    for (const card of groups[i]) {
      stack.push(card)
      walk(i + 1)
    }
    stack.length -= groups[i].length
  }
  walk(0)
  return combos
}

test('候选逐项对照点数穷举，覆盖同点异花去重、所有带牌组合、压制和王炸', () => {
  const leads = ['', '5', '77', '333', '3335', '33355', '34567', '334455', '333444',
    '33344457', '3334445577', '333345', '33334455', '3333', '2222', 'xy']
  for (const faces of ['333444555666778899xy', '33334444555566667777', '3456789TJQKA2xy',
    '44455566677789TJQKA2', '445566778899TTJJQQKK', '33344455566677788822']) {
    const s = table(faces)
    const hand = s.players[0].hand
    const all = enumerate(hand)
    const ranks = new Map(hand.map(c => [c.id, c.rank]))
    for (const prev of leads) {
      s.lead = prev ? classify(cards(prev)) : null
      if (prev) assert.ok(s.lead)
      const expected = new Set([...all].filter(([, combo]) => beats(combo, s.lead)).map(([key]) => key))
      const { options, hints } = botView(s, 'a')
      const key = ids => ids.map(id => ranks.get(id)).sort((a, b) => a - b).join(',')
      const actual = new Set()
      for (const ids of options) {
        assert.ok(ids.length && ids.every(id => ranks.has(id)))
        assert.equal(new Set(ids).size, ids.length)
        actual.add(key(ids))
      }
      assert.equal(actual.size, options.length)
      assert.deepEqual(actual, expected, faces + ' vs ' + prev)
      assert.ok(hints.every(ids => actual.has(key(ids))))
    }
  }
})

test('20 张手牌的完整候选生成不随花色子集指数增长', t => {
  const s = table('3334445556789TJQKA2x')
  const count = botView(s, 'a').options.length
  assert.ok(count > 150)
  const start = performance.now()
  for (let i = 0; i < 100; i++) assert.equal(botView(s, 'a').options.length, count)
  t.diagnostic('20 张牌 · ' + count + ' 组候选，100 次共 ' + Math.round(performance.now() - start) + ' ms')
})
