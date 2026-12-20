import test from 'node:test'
import assert from 'node:assert/strict'
import { act, create, evaluate, tick, view, winningMask } from '../server/games/poker.js'

function table(n, handNumber = 1) {
  const players = Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: '玩家' + i, avatar: i }))
  return create(players, { handNumber }, 0)
}

function play(s, type, amount) {
  act(s, s.turnId, { type, amount }, 100)
}

function deal(s, cards, board) {
  cards.forEach((pair, i) => { s.players[i].cards = pair.split(' ') })
  const [a, b, c, d, e] = board.split(' ')
  s.deck = ['4c', a, b, c, '5c', d, '6c', e].reverse()
}

function stacks(s, values) {
  // Unequal stacks exercise side pots and the rules for a short all-in.
  s.players.forEach((p, i) => { p.stack = values[i] - p.total })
}

function checkDown(s) {
  for (let i = 0; i < 36 && s.phase !== 'ended'; i++) play(s, 'check')
  assert.equal(s.phase, 'ended')
}

test('all hand categories, wheel, best kickers, double trips and three pairs', () => {
  const cases = [
    ['Ac Jh 8h 7d 5h 4d 2c', [0, 14, 11, 8, 7, 5]],
    ['Ac Jh 8h 7d 7h 4d 2c', [1, 7, 14, 11, 8]],
    ['Ac Jh Jd 7d 7h 4d 4c', [2, 11, 7, 14]],
    ['Ac Jh 7c 7d 7h 4d 2c', [3, 7, 14, 11]],
    ['Ac 2d 3h 4c 5d 5s 9h', [4, 5]],
    ['2c 3d 4h 5c 6d 7s 8h', [4, 8]],
    ['Ac Jc 8c 7c 5c 4c 2c', [5, 14, 11, 8, 7, 5]],
    ['Ac As Ad 7c 7d 7h 2d', [6, 14, 7]],
    ['Kc Ks 8d 7c 7d 7h 8c', [6, 7, 13]],
    ['Ac 8s 7s 7c 7d 7h 2d', [7, 7, 14]],
    ['As 2s 3s 4s 5s 6d 7d', [8, 5]],
    ['Ts Js Qs Ks As', [8, 14]]
  ]
  for (const [cards, expected] of cases) {
    assert.deepEqual(evaluate(cards.split(' ')).score, expected, cards)
  }
})

test('table limits, unique cards and clockwise dealer rotation', () => {
  assert.throws(() => table(1))
  assert.throws(() => table(10))
  const s = table(9, 18)
  assert.equal(s.dealerId, 'p8')
  assert.equal(s.smallBlindId, 'p0')
  assert.equal(s.bigBlindId, 'p1')
  assert.equal(s.turnId, 'p2')
  assert.equal(s.pot, 30)
  assert.equal(new Set([...s.deck, ...s.players.flatMap(p => p.cards)]).size, 52)
})

test('heads-up action order, blind option, full raises, and all streets', () => {
  const s = table(2)
  assert.equal(s.dealerId, s.smallBlindId)
  assert.equal(s.turnId, 'p0')
  assert.deepEqual(view(s, 'p0').legal, {
    check: false, call: 10, minRaise: 40, maxRaise: 1000, allIn: true
  })
  play(s, 'raise', 70)
  assert.equal(view(s, 'p1').legal.minRaise, 120)
  play(s, 'raise', 120)
  assert.equal(view(s, 'p0').legal.call, 50)
  play(s, 'call')
  assert.equal(s.pot, 240)
  for (const [phase, count] of [['flop', 3], ['turn', 4], ['river', 5]]) {
    assert.equal(s.phase, phase)
    assert.equal(s.board.length, count)
    assert.equal(s.turnId, 'p1')
    assert.equal(view(s, 'p1').legal.minRaise, 20)
    play(s, 'check')
    play(s, 'check')
  }
  assert.equal(s.phase, 'ended')
  assert.equal(s.turnId, null)
  assert.equal(s.deadline, null)
  assert.equal(s.players[0].stack + s.players[1].stack, 2000)
  assert.equal(view(s, 'p0').legal, null)
  assert.throws(() => play(s, 'fold'))
  const next = table(2, 2)
  assert.equal(next.dealerId, 'p1')
  play(next, 'call')
  assert.equal(next.phase, 'preflop')
  assert.equal(next.turnId, 'p0')
  assert.equal(view(next, 'p0').legal.check, true)
})

test('no out-of-turn actions, illegal raises, late moves or state changes on rejection', () => {
  const s = table(3)
  const snapshot = structuredClone(s)
  assert.throws(() => act(s, 'p1', { type: 'call' }, 1))
  assert.throws(() => act(s, 'guest', { type: 'call' }, 1))
  assert.throws(() => act(s, 'p0', { type: 'call' }, 30_000))
  assert.throws(() => play(s, 'unknown'))
  assert.throws(() => play(s, 'check'))
  for (const amount of [0, 39, 40.5, '50', undefined, NaN, Infinity, 1001]) {
    assert.throws(() => play(s, 'raise', amount))
  }
  assert.deepEqual(s, snapshot)
})

test('private views hide the deck and mucked hands, including an uncontested winner', () => {
  const s = table(3)
  const observer = view(s, 'guest')
  assert.equal(observer.legal, null)
  assert.equal('deck' in observer, false)
  assert.ok(observer.players.every(p => !p.cards.length && !p.handName))
  assert.deepEqual(view(s, 'p1').players.map(p => p.cards.length), [0, 2, 0])
  play(s, 'fold')
  play(s, 'fold')
  assert.equal(s.phase, 'ended')
  assert.equal(s.board.length, 0)
  assert.equal(s.pot, 20)
  assert.equal(s.winners[0].amount, 20)
  assert.deepEqual(s.players.map(p => p.stack), [1000, 990, 1010])
  assert.ok(view(s, 'guest').players.every(p => !p.cards.length))
})

test('timeouts check for free, otherwise fold, and never advance twice at one timestamp', () => {
  const s = table(2)
  play(s, 'call')
  const due = s.deadline
  assert.equal(tick(s, due - 1), false)
  assert.equal(tick(s, due), true)
  assert.equal(tick(s, due), false)
  assert.equal(s.phase, 'flop')
  assert.ok(s.log.some(message => message.includes('超时过牌')))
  act(s, s.turnId, { type: 'raise', amount: 120 }, due + 10)
  assert.equal(tick(s, s.deadline), true)
  assert.equal(s.phase, 'ended')
  assert.equal(s.winners[0].id, 'p1')
  assert.equal(tick(s, due + 90_000), false)
})

test('结算高亮恰好五张，兼容公牌成牌、A2345、两组三条与同花',()=>{
  for(const line of [
    'Ac 2d 3h 4c Ks 5c Qh','Kd Ks Kc 6h 6d 6s 5s','As Js 3c 8s 9s 4s 5s',
    '2c 3c 4c 5c 6c 6d 7h','Ac Ah Kh Ks Qs 2c 2d','Tc Jc Qc Kc Ac 5s Ad'
  ]){
    const cards=line.split(' ')
    const mask=winningMask(cards.slice(0,5),cards.slice(5))
    const chosen=cards.filter((_,i)=>mask&(1<<i))
    assert.equal(chosen.length,5)
    assert.deepEqual(evaluate(chosen),evaluate(cards))
  }
  assert.equal(winningMask([],[]),0)
})

test('all-in leaves a call decision, then deals the board and compares hands', () => {
  const s = table(2)
  deal(s, ['Ac Ah', 'Kc Kh'], '2s 3d 7h 8c 9s')
  play(s, 'allIn')
  assert.equal(s.phase, 'preflop')
  assert.equal(view(s, 'p1').legal.call, 980)
  assert.ok(view(s,'guest').players.every(p=>!('winningMask' in p)))
  assert.equal(view(s, 'p1').legal.minRaise, null)
  play(s, 'call')
  assert.equal(s.phase, 'ended')
  assert.deepEqual(s.board, ['2s', '3d', '7h', '8c', '9s'])
  assert.deepEqual(s.winners, [{ id: 'p0', amount: 2000, handName: '一对' }])
  assert.deepEqual(view(s,'guest').players.map(p=>p.winningMask),[124,undefined])
  assert.deepEqual(view(s, 'guest').players.map(p => p.cards.length), [2, 2])
})

test('folded chips count in the pot, a board tie splits it clockwise from the dealer', () => {
  const s = table(3)
  deal(s, ['2c 2h', '3h 3s', '7d 7h'], 'Ts Js Qs Ks As')
  play(s, 'raise', 41)
  play(s, 'call')
  play(s, 'call')
  play(s, 'raise', 20)
  play(s, 'call')
  play(s, 'fold')
  checkDown(s)
  assert.equal(s.pot, 163)
  assert.deepEqual(s.players.map(p => p.won), [0, 82, 81])
  assert.deepEqual(view(s, 'guest').players.map(p => p.cards.length), [0, 2, 2])
  assert.deepEqual(view(s, 'guest').players.map(p => p.handName), ['', '皇家同花顺', '皇家同花顺'])
  assert.deepEqual(view(s,'guest').players.map(p=>p.winningMask),[undefined,31,31])
})

test('main and side pots are awarded only to eligible hands', () => {
  const s = table(4)
  stacks(s, [120, 300, 1000, 1000])
  deal(s, ['Ac Ah', 'Kc Kh', 'Qc Qh', 'Jc Jh'], '2s 3d 7h 8c 9s')
  play(s, 'raise', 100)
  assert.equal(view(s, 'p0').legal.minRaise, null)
  assert.equal(view(s, 'p0').legal.allIn, true)
  play(s, 'allIn')
  play(s, 'allIn')
  play(s, 'call')
  play(s, 'fold')
  assert.equal(s.phase, 'ended')
  assert.equal(s.pot, 820)
  assert.deepEqual(s.players.map(p => p.won), [460, 360, 0, 0])
  assert.deepEqual(s.players.map(p => p.stack), [460, 360, 700, 900])
})

test('cumulative short all-ins must total a full raise to reopen the betting', () => {
  for (const size of [170, 180]) {
    const s = table(4)
    stacks(s, [130, size, 1000, 1000])
    play(s, 'raise', 100)
    play(s, 'allIn')
    play(s, 'allIn')
    play(s, 'call')
    const legal = view(s, 'p3').legal
    assert.equal(legal.call, size - 100)
    assert.equal(legal.minRaise, size === 180 ? 260 : null)
    assert.equal(legal.allIn, size === 180)
    if (size === 170) {
      assert.throws(() => play(s, 'allIn'))
      assert.throws(() => play(s, 'raise', 300))
    }
  }
})
