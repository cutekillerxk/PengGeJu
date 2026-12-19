import test from 'node:test'
import assert from 'node:assert/strict'
import { create, act, view } from '../server/games/uno.js'
import { unoAction } from '../server/bots/uno.js'

const players = n => Array.from({ length: n }, (_, i) => ({ id: i, name: '座位' + i, avatar: i % 8 }))
const colors = { r: 'red', b: 'blue', y: 'yellow', g: 'green' }
let serial = 0
function card(face) {
  const black = face === 'wild' || face === 'draw4'
  return { id: 'fixture' + serial++, color: black ? 'black' : colors[face[0]], value: black ? face : face.slice(1) }
}

function table(hand, counts, options = {}) {
  const s = create(players(counts.length + 1), options, 0)
  s.players[0].hand = hand.split(' ').map(card)
  counts.forEach((n, i) => { s.players[i + 1].hand = s.players[i + 1].hand.slice(0, n) })
  s.phase = 'play'
  s.color = 'red'
  s.direction = 1
  s.top = card('r5')
  s.turnId = 0
  s.deadline = 15000
  s.deck = ['g2', 'b3', 'y4', 'y1', 'b3', 'g9'].map(card)
  return s
}

function move(s, now = 100) {
  const g = view(s, s.turnId)
  const action = unoAction(g, s.turnId, () => .4)
  assert.ok(action)
  act(s, s.turnId, { ...action, seq: g.seq }, now)
  return action
}

test('扇子可清手时立即获胜，也能保留万能牌并预报 UNO', () => {
  const all = table('r7 r0 rskip rfan rdraw2', [1, 1])
  move(all)
  assert.equal(all.top.value, 'fan')
  assert.deepEqual(all.winnerIds, [0])
  const one = table('rfan r7 r8 wild', [5, 4])
  move(one)
  assert.equal(one.top.value, 'fan')
  assert.equal(one.phase, 'play')
  assert.equal(one.players[0].hand[0].value, 'wild')
  for (const last of ['r0', 'r7', 'draw4', 'wild']) {
    const s = table(last, [1, 2])
    const action = move(s)
    assert.deepEqual(s.winnerIds, [0])
    assert.equal(action.targetId, undefined)
    assert.equal(action.color, undefined)
  }
})

test('不把能直接接出的末张交给下家，刚摸到危险的 7 和 0 可以保留', () => {
  for (const transfer of ['r7', 'r0']) {
    const s = table(transfer + ' r9', [1])
    move(s)
    assert.equal(s.top.value, '9')
    assert.equal(s.players[0].hand[0].value, transfer[1])
    const drawn = table('r9', [1])
    drawn.deck.push(card(transfer))
    act(drawn, 0, { type: 'draw', seq: drawn.seq }, 30)
    assert.equal(move(drawn).type, 'keep')
    assert.equal(drawn.players[0].hand.length, 2)
    const bad = table(transfer + ' g1', [6, 5])
    assert.equal(move(bad).type, 'draw')
  }
})

test('同为一张时，交给下家无法立刻出的牌可阻止对方结束；同等目标优先打断下家', () => {
  const swap = table('r7 b9', [1])
  assert.equal(move(swap).targetId, 1)
  assert.equal(swap.turnId, 1)
  assert.deepEqual(view(swap, 1).playableIds, [])
  const interrupt = table('r7 r9 g4 b2', [1, 1, 5])
  assert.equal(move(interrupt).targetId, 1)
  assert.equal(interrupt.players[0].hand.length, 1)
  assert.equal(interrupt.players[1].hand.length, 3)
})

test('0 按实际方向接收上家的牌，经典局的 0 和 7 不换手', () => {
  const clockwise = table('r0 b3 g4 r6 r9', [1, 6])
  const reverse = structuredClone(clockwise)
  reverse.direction = -1
  move(clockwise)
  assert.notEqual(clockwise.top.value, '0')
  move(reverse)
  assert.equal(reverse.top.value, '0')
  assert.deepEqual(reverse.players.map(p => p.hand.length), [1, 6, 4])
  for (const face of ['r0', 'r7']) {
    const classic = table(face + ' b6', [7], { mode: 'classic' })
    const action = move(classic)
    assert.equal(action.type, 'play')
    assert.equal(action.targetId, undefined)
    assert.equal(classic.players[0].hand.length, 1)
  }
})

test('双人桌优先连续出完，多人桌避免让另一名只剩一张的玩家接牌', () => {
  for (const special of ['rskip', 'rreverse', 'rdraw2']) {
    const s = table('r9 ' + special, [3], { mode: 'classic' })
    move(s)
    assert.equal(s.top.value, special.slice(1))
    assert.equal(s.turnId, 0)
    move(s)
    assert.deepEqual(s.winnerIds, [0])
  }
  const s = table('rskip rreverse r3', [1, 1, 5])
  move(s)
  assert.equal(s.top.value, 'reverse')
  assert.equal(s.turnId, 3)
})

test('保留万能作为末张，必须变色时为余牌衔接，叠加时优先交出 +2', () => {
  const save = table('wild r4', [5, 4])
  move(save)
  assert.equal(save.top.value, '4')
  const switchColor = table('wild b4', [4])
  assert.equal(move(switchColor).color, 'blue')
  const stack = table('rdraw2 b1 g2', [2, 3])
  stack.players[1].hand = [card('draw4'), card('bdraw2')]
  move(stack)
  assert.equal(stack.phase, 'penalty')
  move(stack)
  assert.equal(stack.top.value, 'draw2')
  assert.equal(stack.penalty.count, 4)
  assert.equal(stack.players[1].hand[0].value, 'draw4')
})

test('同色 +4 有风险时改出彩色牌或保留，关质疑时可用来阻击下家', () => {
  const risk = table('draw4 r6', [1])
  move(risk)
  assert.equal(risk.top.value, '6')
  const drawn = table('r6', [1])
  drawn.deck.push(card('draw4'))
  act(drawn, 0, { type: 'draw', seq: drawn.seq }, 30)
  assert.equal(move(drawn).type, 'keep')
  const safe = table('draw4 r6', [1], { challenge: false })
  assert.equal(move(safe).color, 'red')
  assert.equal(safe.top.value, 'draw4')
})

test('只读取本人的可见视图，决策不会改写快照', () => {
  const s = table('r7 r8 r3 wild draw4', [2, 5, 1])
  const g = view(s, 0)
  const before = JSON.stringify(g)
  for (const p of g.players) {
    Object.defineProperty(p, 'hand', { get() { throw new Error('不应读取隐藏手牌') } })
  }
  assert.equal(unoAction(g, 0, () => .2).targetId, 3)
  assert.equal(JSON.stringify(g), before)
  assert.equal(unoAction(view(s, 1), 1), null)
})

test('2–10 人两套规则各档质疑开关真实发牌，所有操作均可执行并正常结算', () => {
  for (const mode of ['classic', 'party']) {
    for (const challenge of [false, true]) {
      for (let n = 2; n <= 10; n++) {
        const s = create(players(n), { mode, challenge }, 0)
        for (let t = 1; t <= 4000 && s.phase !== 'ended'; t++) move(s, t)
        assert.equal(s.phase, 'ended')
        assert.ok(s.winnerIds.length > 0)
        const cards = [...s.deck, ...s.discard, s.top, ...s.players.flatMap(p => p.hand)]
        assert.equal(cards.length, mode === 'classic' ? 108 : 112)
        assert.equal(new Set(cards.map(c => c.id)).size, cards.length)
      }
    }
  }
})
