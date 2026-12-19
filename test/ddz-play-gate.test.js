import test from 'node:test'
import assert from 'node:assert/strict'
import * as ddz from '../server/games/ddz.js'

// The expected verdicts below are fixed examples, independent of the pattern
// recognizer, hint generator and bot. T = 10, x = small joker, y = big joker.
const names = ['A', 'B', 'C']
const order = '3456789TJQKA2xy'
const rankOf = face => order.indexOf(face) + 3
const sorted = values => [...values].sort((a, b) => a - b)

function send(s, action) {
  ddz.act(s, s.turnId, { seq: s.seq, ...action }, s.deadline - 40_000)
}

function rejected(s, action, actor = s.turnId, now = s.deadline - 40_000) {
  const before = structuredClone(s)
  assert.throws(() => ddz.act(s, actor, { seq: s.seq, ...action }, now),
    error => error.constructor === Error, JSON.stringify(action))
  assert.deepEqual(s, before, '拒绝动作后，手牌、轮次、倍数、历史等均应保持原样')
}

// Bid through the public engine, then redistribute those same 54 cards to
// reserve specific faces. This keeps real card IDs, suits and 20/17/17 counts.
function deal(...faces) {
  const s = ddz.create(names.map(id => ({ id, name: id })), {}, 0)
  s.turnId = 'A'
  send(s, { type: 'bid', score: 3 })
  const pack = s.players.flatMap(p => p.hand).sort((a, b) => a.id - b.id)
  const picks = faces.map(str => [...str].map(face => {
    const at = pack.findIndex(card => card.rank === rankOf(face))
    assert.notEqual(at, -1, '测试用牌超出一副牌的数量 ' + faces)
    return pack.splice(at, 1)[0]
  }))
  s.players.forEach((p, i) => {
    const selected = picks[i] || []
    const needed = p.hand.length - selected.length
    assert.ok(needed >= 0)
    p.hand = selected.concat(pack.splice(pack.length - needed))
      .sort((a, b) => b.rank - a.rank || a.id - b.id)
  })
  assert.equal(pack.length, 0)
  s.bottom = s.players[0].hand.slice(0, 3)
  return { s, ids: picks.map(group => group.map(card => card.id)) }
}

function play(s, ids) {
  const actor = s.turnId
  const player = s.players.find(p => p.id === actor)
  const remaining = player.hand.filter(c => !ids.includes(c.id))
  const seq = s.seq
  send(s, { type: 'play', ids })
  assert.equal(s.seq, seq + 1)
  assert.equal(s.lead.id, actor)
  assert.deepEqual(sorted(s.lead.cards.map(c => c.id)), sorted(ids))
  assert.deepEqual(player.hand, remaining)
  assert.equal(s.lastAction.auto, false)
  assert.equal(s.turnId, remaining.length ? names[(names.indexOf(actor) + 1) % 3] : null)
}

const accepted = [
  ['3', 'single', 3], ['y', 'single', 17], ['22', 'pair', 15], ['222', 'triple', 15],
  ['222x', 'tripleSingle', 15], ['222AA', 'triplePair', 15],
  ['34567', 'straight', 7], ['Q8JT9', 'straight', 12], ['TJQKA', 'straight', 14],
  ['3456789TJQKA', 'straight', 14],
  ['334455', 'pairs', 5], ['QQKKAA', 'pairs', 14], ['33445566778899TTJJQQ', 'pairs', 12],
  ['333444', 'plane', 4], ['KKKAAA', 'plane', 14], ['999TTTJJJQQQKKKAAA', 'plane', 14],
  ['33344456', 'planeSingle', 4], ['33344422', 'planeSingle', 4], ['KKKAAA2y', 'planeSingle', 14],
  ['333444555667', 'planeSingle', 5], ['3334445556667778899x', 'planeSingle', 7],
  ['3334445566', 'planePair', 4], ['KKKAAA2233', 'planePair', 14],
  ['333444555666778899TT', 'planePair', 6],
  ['333345', 'fourSingles', 3], ['AAAA22', 'fourSingles', 14], ['22223x', 'fourSingles', 15],
  ['44445566', 'fourPairs', 4], ['3333', 'bomb', 3], ['2222', 'bomb', 15], ['yx', 'rocket', 17],
]
const malformed = [
  '34', '334', '33345',
  '3456', '34456', '34568', 'JQKA2', 'QKA2x', 'A2345', '23456',
  '3344', '334456', '335566', 'KKAA22', 'AA22xy',
  '333555', 'AAA222', '3334445', '3334445556', '33344455xy', '333444xy',
  '3334445567', '3334445678', '333444555777', '33344455566677788899',
  '33334', '3333xy', '3333444', '33334444', '3333444A', '33334567', '3333445x', '3333444555',
]

test('实际出牌入口接受合法首出，含顺子、连对、飞机边界及完整 20 张的出完结算', () => {
  for (const [faces, type, rank] of accepted) {
    const { s, ids: [ids] } = deal(faces)
    play(s, ids)
    assert.equal(s.lead.type, type, faces)
    assert.equal(s.lead.rank, rank, faces)
    assert.equal(s.lead.size, faces.length)
    assert.equal(s.multiplier, faces.length === 20 || type === 'bomb' || type === 'rocket' ? 2 : 1, faces)
    assert.deepEqual(s.history, [{ id: 'A', ranks: sorted([...faces].map(rankOf)) }])
    if (faces.length === 20) {
      assert.equal(s.phase, 'ended')
      assert.deepEqual(s.winnerIds, ['A'])
      assert.equal(s.spring, '春天')
      rejected(s, { type: 'pass' }, 'B')
    }
  }
})

test('实际出牌入口拒绝断连、跨 2、混搭翅膀、双王带牌、四张拆作两对等非法选择', () => {
  for (const faces of malformed) {
    const { s, ids: [ids] } = deal(faces)
    rejected(s, { type: 'play', ids })
  }
})

const wins = [
  ['3', '4'], ['2', 'x'], ['x', 'y'], ['33', '22'], ['333', '222'],
  ['333y', '4445'], ['55522', '66633'], ['34567', '45678'], ['334455', '445566'],
  ['333444', '555666'], ['333444KA', '55566677'], ['333444AA22', '5556667788'],
  ['3333KQ', '444455'], ['3333AA22', '44445566'],
  ['y', '3333'], ['34567', '8888'], ['3333', '4444'], ['2222', 'xy'], ['KKKAAA', 'yx'],
]
const losses = [
  ['3', '3'], ['33', '33'], ['444', '333'], ['4445', '333y'], ['55566', '44422'],
  ['34567', '34567'], ['34567', '456789'], ['334455', '55667788'],
  ['333444', '555666777'], ['333444', '556677'], ['33344456', '5556667788'],
  ['55566678', '333444AA'], ['5556668899', '333444AA22'],
  ['555544', '3333Ay'], ['33334455', '666677'], ['333345', '6789TJ'],
  ['3333', '444456'], ['3333', 'KKKy'], ['2222', 'AAAA'], ['xy', '2222'],
]

test('跟牌须同牌型、同长度且主体更大，炸弹可跨型，王炸不可压', () => {
  for (const [cases, canBeat] of [[wins, true], [losses, false]]) {
    for (const [lead, reply] of cases) {
      const { s, ids: [a, b] } = deal(lead, reply)
      play(s, a)
      if (canBeat) play(s, b)
      else {
        rejected(s, { type: 'play', ids: b })
        send(s, { type: 'pass' })
        assert.equal(s.lead.id, 'A')
      }
    }
  }
})

test('前一人不出后仍可再次跟牌，连续两人不出才清轮，重新领出不得跳过', () => {
  const { s, ids: [a, b, c] } = deal('33', '556', '44')
  rejected(s, { type: 'pass' })
  play(s, a)
  send(s, { type: 'pass' })
  assert.equal(s.lead.id, 'A')
  assert.equal(s.turnId, 'C')
  play(s, c)
  send(s, { type: 'pass' })
  assert.equal(s.lead.id, 'C')
  play(s, b.slice(0, 2))
  send(s, { type: 'pass' })
  assert.equal(s.lead.id, 'B')
  send(s, { type: 'pass' })
  assert.equal(s.lead, null)
  assert.equal(s.turnId, 'B')
  assert.ok(s.players.every(p => p.last === null))
  rejected(s, { type: 'pass' })
  rejected(s, { type: 'play', ids: [b[0]] })
  play(s, [b[2]])
  assert.equal(s.lead.type, 'single')
})

test('越权、过期、重复或虚构牌号一律拒绝，不修改手牌、历史、倍数、倒计时及结算', () => {
  const { s, ids: [a, b] } = deal('334', '55')
  const valid = { type: 'play', ids: a.slice(0, 2) }
  rejected(s, valid, 'B')
  rejected(s, { ...valid, id: 'A' }, 'observer')
  rejected(s, valid, 'A', s.deadline)
  rejected(s, { ...valid, seq: s.seq - 1 })
  rejected(s, { ...valid, seq: undefined })
  rejected(s, { type: 'bid', score: 1 })
  for (const ids of [undefined, null, [], {}, a[0], [null], [String(a[0])], [[a[0]]],
    [a[0], a[0]], [a[0], b[0]], [b[0]], [-1], [54], Array(21).fill(a[0])]) {
    rejected(s, { type: 'play', ids })
  }
  rejected(s, { type: 'play', ids: [a[0], a[2]], rank: 17, typeName: 'rocket' })
  play(s, valid.ids)
})

test('提示只做推荐，允许手选其他搭配和同点数的不同花色', () => {
  const { s, ids: [a, b] } = deal('333456', '777789')
  const first = [...a.slice(0, 3), a[5]]
  const second = [...b.slice(1, 4), b[5]]
  for (const ids of [first, second]) {
    const hints = ddz.view(s, s.turnId).hints
    assert.ok(hints.length)
    assert.ok(!hints.some(h => h.length === ids.length && h.every(id => ids.includes(id))))
    play(s, ids)
    assert.equal(s.lead.type, 'tripleSingle')
  }
})
