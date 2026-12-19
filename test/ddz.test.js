import test from 'node:test'
import assert from 'node:assert/strict'
import { classify, beats } from '../server/games/ddz-combo.js'
import { create, act, tick, view } from '../server/games/ddz.js'
import { chooseDdzAction } from '../server/bots/ddz.js'

const players = ['a', 'b', 'c'].map((id, avatar) => ({ id, avatar, name: id, token: 'private' }))
const cards = str => [...str].map((face, id) => ({ id, rank: '3456789TJQKA2xy'.indexOf(face) + 3 }))
const combo = str => classify(cards(str))
const send = (s, action, now = 100, id = s.turnId) => act(s, id, { seq: s.seq, ...action }, now)
const bid = (s, score) => send(s, { type: 'bid', score })
const play = (s, ...ids) => send(s, { type: 'play', ids })
const pass = s => send(s, { type: 'pass' })

function bidding() {
  const s = create(players, { handNumber: 3 }, 0)
  s.turnId = 'a'
  return s
}

// Use deterministic hands for edge cases, without adding a public deck override.
function table(a, b = 'A', c = '2', baseScore = 1) {
  const s = bidding()
  bid(s, baseScore)
  if (baseScore < 3) { bid(s, 0); bid(s, 0) }
  for (const [i, hand] of [a, b, c].entries()) s.players[i].hand = cards(hand)
  return s
}

function reject(s, action, now, id) {
  const before = structuredClone(s)
  assert.throws(() => send(s, action, now, id))
  assert.deepEqual(s, before)
}

test('斗地主牌型识别、顺子上限、飞机翅膀及四带二限制', () => {
  const valid = {
    'x': 'single', '22': 'pair', '222': 'triple', '333K': 'tripleSingle', '88833': 'triplePair',
    'KAQJT': 'straight', '3456789TJQKA': 'straight', '334455': 'pairs', 'QQKKAA': 'pairs',
    '333444': 'plane', '333444555666': 'plane', '33344455': 'planeSingle',
    '33344455567y': 'planeSingle', '3334445577': 'planePair', '444433': 'fourSingles',
    'AAAATx': 'fourSingles', '22224455': 'fourPairs', '2222': 'bomb', 'yx': 'rocket',
  }
  for (const [str, type] of Object.entries(valid)) {
    const result = combo(str)
    assert.equal(result?.type, type, str)
    assert.equal(result.size, str.length)
    assert.ok(result.label)
  }
  for (const str of [
    '', '33y4', '3456', '34557', 'JQKA2', '3344', '334477', 'KKAA22', 'AAA222',
    '33355567', '333444xy', '333444555777', '33334444', '3334x', '3333xy',
    '333444555566', '33333', 'xx',
  ]) assert.equal(combo(str), null, str)
  for (const rank of [NaN, -1, 2, 3.5, 18, '3']) assert.equal(classify([{ rank }]), null)
})

test('同型同张数比主体，附带牌不参与比较，炸弹与王炸例外', () => {
  for (const [a, b] of [
    ['y', 'x'], ['x', '2'], ['44433', '33322'], ['44455536', '333444K2'],
    ['444433', '3333AK'], ['45678', '34567'], ['3333', 'y'], ['AAAA', 'KKKK'], ['xy', '2222'],
  ]) {
    assert.ok(beats(combo(a), combo(b)))
    assert.ok(!beats(combo(b), combo(a)))
  }
  for (const [a, b] of [
    ['TT', 'TT'], ['AA', '3'], ['456789', '34567'], ['555666', '334455'], ['xy', 'yx'],
    ['4445556677', '33344456'], ['AAAA3344', '333345'],
  ]) assert.ok(!beats(combo(a), combo(b)))
  assert.equal(beats(null, null), false)
  assert.equal(beats(combo('3'), null), true)
})

test('54 张牌无重复，底牌仅在地主确定后公开，观战者局中看不到手牌、提示或凭据', () => {
  assert.throws(() => create(players.slice(0, 2)))
  assert.throws(() => create([...players, players[0]]))
  assert.throws(() => create([players[0], players[1], players[1]]))
  const s = bidding()
  const deck = [...s.bottom, ...s.players.flatMap(p => p.hand)]
  assert.equal(new Set(deck.map(c => c.id)).size, 54)
  assert.equal(new Set(deck.map(c => c.rank + c.suit)).size, 54)
  assert.deepEqual(deck.filter(c => !c.suit).map(c => c.rank).sort(), [16, 17])
  assert.equal(s.handNumber, 3)
  assert.equal(s.bottom.length, 3)
  for (const id of ['a', 'b', 'c', 'other']) {
    const g = view(s, id)
    assert.equal(g.hand.length, id === 'other' ? 0 : 17)
    assert.ok(g.hand.every((c, i) => !i || c.rank <= g.hand[i - 1].rank))
    assert.deepEqual(g.bottom, [])
    assert.deepEqual(g.hints, [])
    assert.ok(g.players.every(p => p.count === 17 && !('hand' in p)))
    assert.ok(!JSON.stringify(g).includes('private'))
  }
  for (const score of [1, 0, 0]) bid(s, score)
  assert.equal(s.turnId, 'a')
  assert.equal(s.landlordId, 'a')
  assert.equal(view(s, 'a').hand.length, 20)
  assert.deepEqual(view(s, 'other').bottom, s.bottom)
  assert.ok(s.bottom.every(c => view(s, 'a').hand.some(h => h.id === c.id)))
  assert.ok(view(s, 'a').hints.length)
  for (const id of ['b', 'c', 'other']) assert.deepEqual(view(s, id).hints, [])
})

test('只能不叫或叫更高的整数分，一人一次，拒绝越权、过时和非法叫分', () => {
  const s = bidding()
  const stale = s.seq
  assert.equal(s.highBid, 0)
  assert.equal(s.baseScore, 0)
  assert.deepEqual(view(s, 'other').players.map(p => p.bid), [null, null, null])
  reject(s, { type: 'bid', yes: true })
  for (const score of [undefined, null, '2', 1.5, true, false, -1, 4, NaN]) reject(s, { type: 'bid', score })
  reject(s, { type: 'pass' })
  reject(s, { type: 'bid', score: 3 }, 100, 'b')
  bid(s, 1)
  assert.equal(s.highBid, 1)
  assert.equal(s.bidderId, 'a')
  reject(s, { type: 'bid', score: 2, seq: stale })
  reject(s, { type: 'bid', score: 1 })
  bid(s, 2)
  const g = view(s, 'other')
  assert.equal(g.phase, 'bid')
  assert.equal(g.highBid, 2)
  assert.equal(g.bidderId, 'b')
  assert.equal(g.baseScore, 0)
  assert.deepEqual(g.players.map(p => p.bid), [1, 2, null])
  assert.deepEqual(g.bottom, [])
  for (const score of [1, 2]) reject(s, { type: 'bid', score })
  bid(s, 0)
  assert.equal(s.landlordId, 'b')
  assert.equal(s.baseScore, 2)
  assert.equal(s.multiplier, 1)
  assert.deepEqual(view(s, 'a').players.map(p => p.bid), [1, 2, 0])
  reject(s, { type: 'bid', score: 3 })
})

test('3 分立即定地主，未叫者保持空值；无人叫满时最后一人叫完即定', () => {
  for (const bids of [[3], [1, 3], [0, 3], [1, 2, 3], [0, 0, 1], [2, 0, 0], [0, 2, 0]]) {
    const s = bidding()
    for (const score of bids) bid(s, score)
    const g = view(s, 'other')
    const top = Math.max(...bids)
    const winner = bids.indexOf(top)
    assert.equal(g.phase, 'play')
    assert.equal(g.highBid, top)
    assert.equal(g.baseScore, top)
    assert.equal(g.multiplier, 1)
    assert.equal(g.forced, false)
    assert.equal(g.landlordId, players[winner].id)
    assert.equal(g.turnId, g.landlordId)
    assert.equal(g.bidderId, g.landlordId)
    assert.deepEqual(g.players.map(p => p.bid), players.map((_, i) => bids[i] ?? null))
    assert.deepEqual(g.players.map(p => p.count), players.map((_, i) => i === winner ? 20 : 17))
    assert.equal(g.bottom.length, 3)
  }
})

test('前两轮无人叫分轮换首家重发，第三轮全超时以首家 1 分开局，结算后才公开有序余牌', () => {
  const s = bidding()
  const stale = s.seq
  for (const opener of ['b', 'c']) {
    for (const score of [0, 0, 0]) bid(s, score)
    assert.equal(s.turnId, opener)
    assert.equal(s.phase, 'bid')
    assert.equal(s.highBid, 0)
    assert.equal(s.bidderId, null)
    assert.ok(s.players.every(p => p.bid === null && p.last === null && p.hand.length === 17))
    assert.equal(new Set([...s.bottom, ...s.players.flatMap(p => p.hand)].map(c => c.id)).size, 54)
  }
  assert.equal(s.redeals, 2)
  assert.equal(s.seq, stale + 6)
  reject(s, { type: 'bid', score: 3, seq: stale })
  for (let i = 0; i < 3; i++) assert.ok(tick(s, s.deadline))
  assert.equal(s.phase, 'play')
  assert.equal(s.landlordId, 'c')
  assert.equal(s.forced, true)
  assert.equal(s.highBid, 0)
  assert.equal(s.baseScore, 1)
  assert.deepEqual(s.players.map(p => p.bid), [0, 0, 0])
  const initial = s.players.map(p => [...p.hand])
  for (let i = 0; i < 58; i++) {
    assert.ok(view(s, 'other').players.every(p => !('hand' in p)))
    assert.ok(tick(s, s.deadline))
  }
  assert.equal(s.phase, 'ended')
  for (const id of ['a', 'b', 'c', 'other']) {
    const g = view(s, id)
    assert.deepEqual(g.players.map(p => p.hand), [initial[0], initial[1], []])
    assert.deepEqual(g.players.map(p => p.delta), [-2, -2, 4])
    for (const p of g.players) {
      assert.ok(p.hand.every((c, i) => !i || p.hand[i-1].rank > c.rank ||
        (p.hand[i-1].rank === c.rank && p.hand[i-1].id < c.id)))
    }
  }
})

test('拒绝非法、重复或过时动作，两家不出后上轮赢家重新领出', () => {
  const s = table('665', '443', '776')
  for (const ids of [[], [1, 1], [1, 2], [3], ['1'], null]) reject(s, { type: 'play', ids })
  reject(s, { type: 'play', ids: [1] }, 100, 'b')
  reject(s, { type: 'bid', score: 2 })
  reject(s, { type: 'pass' })
  const seq = s.seq
  play(s, 1, 0)
  assert.equal(s.lead.type, 'pair')
  assert.equal(s.lastAction.id, 'a')
  assert.equal(view(s, 'b').canPass, true)
  assert.equal(view(s, 'c').canPass, false)
  reject(s, { type: 'play', ids: [0, 1] })
  reject(s, { type: 'play', ids: [0] })
  pass(s)
  assert.equal(s.turnId, 'c')
  assert.equal(s.players[1].last.label, '不出')
  play(s, 0, 1)
  assert.equal(s.lead.id, 'c')
  reject(s, { type: 'pass', seq })
  pass(s)
  pass(s)
  assert.equal(s.turnId, 'c')
  assert.equal(s.lead, null)
  assert.ok(s.players.every(p => p.last === null))
  assert.equal(view(s, 'c').canPass, false)
  reject(s, { type: 'pass' })
  play(s, 2)
  assert.equal(s.phase, 'ended')
  assert.equal(s.turnId, null)
  assert.equal(s.deadline, null)
  assert.deepEqual(s.winnerIds, ['b', 'c'])
  reject(s, { type: 'pass' })
  assert.equal(tick(s, 1e6), false)
})

test('叫分底分只乘一次，炸弹、王炸、春天和反春叠乘，双方积分守恒', () => {
  const spring = table('44443', 'K', 'Q', 3)
  play(spring, 0, 1, 2, 3)
  pass(spring)
  pass(spring)
  play(spring, 4)
  assert.equal(spring.spring, '春天')
  assert.equal(spring.multiplier, 4)
  assert.deepEqual(spring.winnerIds, ['a'])
  assert.deepEqual(view(spring, 'other').players.map(p => p.delta), [24, -12, -12])

  const anti = table('33334', '4444A', 'xy', 2)
  play(anti, 0, 1, 2, 3)
  play(anti, 0, 1, 2, 3)
  play(anti, 0, 1)
  assert.equal(anti.spring, '反春')
  assert.equal(anti.multiplier, 16)
  assert.deepEqual(anti.players.map(p => p.delta), [-64, 32, 32])

  const normal = table('63', '54', '7')
  play(normal, 1)
  play(normal, 1)
  pass(normal)
  play(normal, 0)
  assert.equal(normal.spring, '')
  assert.deepEqual(normal.players.map(p => p.delta), [2, -1, -1])
})

test('超时前不代打，到期不叫、能过则过、领出只打一张最小牌', () => {
  const s = bidding()
  assert.equal(tick(s, 44_999), false)
  reject(s, { type: 'bid', score: 1 }, 45_000)
  assert.equal(tick(s, 45_000), true)
  assert.equal(s.lastAction.label, '不叫')
  send(s, { type: 'bid', score: 1 }, 45_001)
  assert.equal(tick(s, s.deadline), true)
  assert.equal(s.lastAction.label, '不叫')
  assert.equal(s.landlordId, 'b')
  const lowest = view(s, 'b').hand.at(-1)
  assert.equal(tick(s, s.deadline), true)
  assert.equal(s.lastAction.auto, true)
  assert.deepEqual(s.lead.cards, [lowest])
  assert.equal(tick(s, s.deadline), true)
  assert.equal(s.lastAction.label, '不出')
  assert.equal(s.turnId, 'a')
})

test('提示覆盖可打出的各主体和长度，跟牌只提示能压住的组合', () => {
  const key = c => [c.type, c.rank, c.size].join(':')
  for (const sample of ['3334445566xy', '33334444556', '3456789TJQKA', '445566778899', '333444555666']) {
    const s = table(sample)
    const hand = s.players[0].hand
    const shapes = new Map()
    for (let mask = 1; mask < 2 ** hand.length; mask++) {
      const c = classify(hand.filter((_, i) => mask & (1 << i)))
      if (c) shapes.set(key(c), c)
    }
    for (const previous of ['', '4', '33', '33344', '33344455', '5555', 'xy']) {
      s.lead = combo(previous)
      const hints = view(s, 'a').hints
      const expected = [...shapes.values()].filter(c => beats(c, s.lead)).map(key)
      const actual = hints.map(ids => key(classify(hand.filter(c => ids.includes(c.id)))))
      assert.deepEqual(actual.sort(), expected.sort(), sample + ' vs ' + previous)
    }
  }
})

test('陪练按自身牌力叫分，已有相同或更高分则不叫', () => {
  const g = view(bidding(), 'a')
  for (const [faces, bid] of [
    ['33445566778899TJQ', 0], ['334455667789TJ22y', 1],
    ['334455667789TJQxy', 2], ['334455667789T22xy', 3],
  ]) {
    const hand = cards(faces)
    assert.equal(hand.length, 17)
    for (const highBid of [0, 1, 2]) {
      const action = chooseDdzAction({ ...g, hand, highBid }, 'a')
      assert.deepEqual(action, { type: 'bid', score: bid > highBid ? bid : 0, seq: g.seq })
    }
  }
})

test('陪练只读取自己的视图，农民可配合队友，整局模拟不越权、不重复出牌', () => {
  const hold = table('7653', '64', '98')
  play(hold, 3)
  play(hold, 1)
  assert.equal(chooseDdzAction(view(hold, 'c'), 'c').type, 'pass')
  for (let i = 0; i < 120; i++) {
    const s = create(players, {}, 0)
    let steps = 0
    const used = new Set()
    while (s.phase !== 'ended') {
      assert.ok(++steps < 180)
      const id = s.turnId
      const g = view(s, id)
      assert.equal(chooseDdzAction(g, 'spectator'), null)
      const action = chooseDdzAction(g, id)
      assert.equal(action.seq, g.seq)
      if (action.type === 'play') {
        for (const cid of action.ids) {
          assert.ok(!used.has(cid))
          assert.ok(g.hand.some(c => c.id === cid))
          used.add(cid)
        }
      }
      act(s, id, action, steps * 1000)
      if (s.phase !== 'bid') assert.equal(used.size + s.players.reduce((n, p) => n + p.hand.length, 0), 54)
    }
    assert.equal(s.winnerIds.length, s.winnerIds.includes(s.landlordId) ? 1 : 2)
    assert.equal(s.players.reduce((n, p) => n + p.delta, 0), 0)
    assert.equal(chooseDdzAction(view(s, 'a'), 'a'), null)
  }
})
