import test from 'node:test'
import assert from 'node:assert/strict'
import { create, act, tick, view } from '../server/games/uno.js'

const seats = n => Array.from({ length: n }, (_, i) => ({
  id: 'ABCDEFGHIJX'[i], name: '玩家' + i, avatar: i % 8, token: 'secret'
}))
const colors = { r: 'red', y: 'yellow', b: 'blue', g: 'green' }
let serial = 0
function card(face) {
  const black = face === 'wild' || face === 'draw4'
  return { id: 'test' + serial++, color: black ? 'black' : colors[face[0]], value: black ? face : face.slice(1) }
}

// Keep specific interactions deterministic without adding a production option
// to supply a custom deck. Draws in fixtures are listed in chronological order.
function table(hands, { top = 'r5', deck, direction = 1, ...options } = {}) {
  const s = create(seats(hands.length), options, 0)
  s.players.forEach((p, i) => { p.hand = hands[i].split(' ').map(card) })
  s.top = card(top)
  s.color = s.top.color
  s.deck = (deck ?? Array(25).fill('g3')).map(card).reverse()
  s.phase = 'play'
  s.turnId = 'A'
  s.deadline = 15_000
  s.roundEnd = s.timed ? 300_000 : null
  s.direction = direction
  return s
}

const counts = s => s.players.map(p => p.hand.length)
const send = (s, id, action, now = 100) => act(s, id, { seq: s.seq, ...action }, now)
function play(s, options = {}, now = 100) {
  const first = s.players.find(p => p.id === s.turnId).hand[0]
  return send(s, s.turnId, { type: 'play', cardId: first.id, ...options }, now)
}
function reject(s, id, action, now = 100) {
  const before = structuredClone(s)
  assert.throws(() => send(s, id, action, now))
  assert.deepEqual(s, before)
}

test('两种预设、牌量、人数、首翻和复赛发牌座位', () => {
  assert.throws(() => create(seats(1)))
  assert.throws(() => create(seats(11)))
  assert.throws(() => create(seats(3), { mode: 'unknown' }))
  assert.throws(() => create(seats(3), { challenge: 'false' }))
  const def = create(seats(2))
  assert.deepEqual([def.mode, def.challenge, def.timed], ['party', true, false])
  for (const mode of ['party', 'classic']) {
    const s = create(seats(10), { mode, previousDealerId: 'J' }, 0)
    assert.equal(s.dealerId, 'A')
    const rematch = create(seats(10), { mode, handNumber: 2, previousDealerId: s.dealerId }, 0)
    assert.equal(rematch.dealerId, 'B')
    const all = [s.top, ...s.deck, ...s.players.flatMap(p => p.hand)]
    assert.equal(all.length, mode === 'classic' ? 108 : 112)
    assert.equal(new Set(all.map(c => c.id)).size, all.length)
    for (const color of Object.values(colors)) {
      const values = all.filter(c => c.color === color).map(c => c.value)
      assert.equal(values.filter(v => v === '0').length, 1)
      assert.equal(values.filter(v => v === 'fan').length, mode === 'classic' ? 0 : 1)
      for (const face of [...'123456789', 'reverse', 'skip', 'draw2']) {
        assert.equal(values.filter(v => v === face).length, 2)
      }
    }
    for (const value of ['wild', 'draw4']) {
      assert.equal(all.filter(c => c.color === 'black' && c.value === value).length, 4)
    }
  }
})

test('首翻效果不触发叠加或换手，首翻万能选色后才开始五分钟', () => {
  // Exercise the shuffled opening contract over both two- and multi-seat games.
  for (let i = 0; i < 250; i++) {
    const n = i % 2 ? 2 : 5
    const s = create(seats(n), { timed: true, previousDealerId: seats(n).at(-1).id }, 50)
    assert.ok(!['fan', 'draw4'].includes(s.top.value))
    assert.ok(s.players.every(p => p.hand.length === (s.top.value === 'draw2' && p.id === 'B' ? 9 : 7)))
    assert.equal(s.direction, s.top.value === 'reverse' ? -1 : 1)
    if (s.top.value === 'wild') {
      assert.equal(s.phase, 'color')
      assert.equal(s.turnId, 'B')
      assert.equal(s.roundEnd, null)
      assert.equal(s.deadline, 5050)
      reject(s, 'A', { type: 'color', color: 'red' })
      reject(s, 'B', { type: 'color', color: 'black' })
      reject(s, 'B', { type: 'draw' })
      const copy = structuredClone(s)
      tick(copy, copy.deadline)
      assert.ok(Object.values(colors).includes(copy.color))
      assert.equal(copy.roundEnd, 305050)
      send(s, 'B', { type: 'color', color: 'green' }, 200)
      assert.equal(s.color, 'green')
      assert.equal(s.roundEnd, 300200)
      assert.equal(s.turnId, 'B')
    } else {
      assert.equal(s.roundEnd, 300050)
      assert.equal(s.deadline, 15050)
      const skipped = ['draw2', 'skip'].includes(s.top.value)
      const first = s.top.value === 'reverse' ? 'A' : skipped ? (n === 2 ? 'A' : 'C') : 'B'
      assert.equal(s.turnId, first)
    }
    assert.equal(s.phase, 'play')
  }
})

test('主动摸牌后只能打刚摸到的牌，也可以保留；不可出时自动交棒', () => {
  const s = table(['r8 y9', 'g2'], { deck: ['b5'] })
  const seq = s.seq
  send(s, 'A', { type: 'draw' })
  assert.equal(s.phase, 'drawn')
  assert.equal(s.deadline, 5100)
  const own = view(s, 'A')
  assert.deepEqual(own.playableIds, [own.hand.at(-1).id])
  assert.equal(own.drawnId, own.hand.at(-1).id)
  assert.equal(own.canPass, true)
  assert.equal(view(s, 'B').drawnId, null)
  reject(s, 'A', { type: 'play', cardId: own.hand[0].id })
  reject(s, 'A', { type: 'draw' })
  reject(s, 'A', { type: 'keep', seq })
  reject(s, 'B', { type: 'keep' })
  const keep = structuredClone(s)
  // Deck exhausted: B cannot play, so A gets the next turn.
  send(keep, 'A', { type: 'keep' })
  assert.equal(keep.turnId, 'A')
  assert.equal(keep.drawnId, null)
  assert.equal(keep.players[0].hand.length, 3)
  assert.equal(view(keep, 'A').canDraw, false)
  reject(keep, 'A', { type: 'draw' })
  play(s, { cardId: own.drawnId })
  assert.equal(s.top.value, '5')
  assert.equal(s.color, 'blue')
  assert.equal(s.turnId, 'B')
  const miss = table(['r2', 'y6'])
  send(miss, 'A', { type: 'draw' })
  assert.equal(miss.turnId, 'B')
  assert.equal(miss.phase, 'play')
})

test('按颜色、数字或符号接牌，万能可选原色，禁止及反转支持双人', () => {
  const s = table(['wild r6 g8', 'b2'])
  reject(s, 'A', { type: 'play', cardId: s.players[0].hand[0].id })
  reject(s, 'A', { type: 'play', cardId: s.players[0].hand[2].id })
  play(s, { color: 'red' })
  assert.equal(s.color, 'red')
  for (const value of ['skip', 'reverse']) {
    for (const n of [2, 3]) {
      const s = table(['b' + value + ' r1 y3', 'g5', 'b9'].slice(0, n), { top: 'r' + value })
      const seq = s.seq
      play(s)
      assert.equal(s.direction, value === 'skip' ? 1 : -1)
      assert.equal(s.color, 'blue')
      assert.equal(s.turnId, n === 2 ? 'A' : 'C')
      reject(s, 'A', { type: 'draw', seq })
      reject(s, 'A', { type: 'draw', seq: undefined })
    }
  }
})

test('首发 +4 质疑只看出牌当时的有效颜色，结果不泄露手牌', () => {
  for (const mode of ['party', 'classic']) {
    for (const original of ['b3', 'g8']) {
      const risk = original === 'b3'
      const s = table(['draw4 ' + original + ' wild', 'draw4 y1', 'r2'], { mode, top: 'b8' })
      assert.equal(view(s, 'A').riskyDraw4, risk)
      assert.equal(view(s, 'B').riskyDraw4, false)
      play(s, { color: 'red' })
      const victim = view(s, 'B')
      assert.equal(victim.previousColor, 'blue')
      assert.equal(victim.canChallenge, true)
      assert.equal(victim.canAccept, true)
      assert.equal(victim.playableIds.length, mode === 'party' ? 1 : 0)
      assert.equal(victim.sourceId, 'A')
      assert.equal(victim.drawCount, 4)
      assert.equal(victim.deadline, 8100)
      assert.equal(view(s, 'C').canChallenge, false)
      const watcher = view(s, 'X')
      assert.deepEqual(watcher.hand, [])
      assert.deepEqual(watcher.playableIds, [])
      assert.equal(watcher.riskyDraw4, false)
      assert.ok(!('penalty' in watcher || 'hadColor' in victim || 'deck' in victim))
      assert.ok(victim.players.every(p => !('hand' in p || 'token' in p) && p.score === null))
      reject(s, 'C', { type: 'challenge' })
      reject(s, 'B', { type: 'draw' })
      send(s, 'B', { type: 'challenge' })
      assert.equal(s.color, 'red')
      assert.deepEqual(counts(s), risk ? [6, 2, 1] : [2, 8, 1])
      assert.equal(s.turnId, risk ? 'B' : 'C')
      assert.equal(s.phase, 'play')
      assert.equal(view(s, 'B').canAccept, false)
      reject(s, 'B', { type: 'challenge' })
    }
  }
})

test('经典局 +2 直接生效，关闭质疑的 +4 不等待，欢乐局仍可叠加', () => {
  for (const face of ['rdraw2', 'draw4']) {
    const s = table([face + ' r2 r3', 'draw4'], { mode: 'classic', challenge: face !== 'draw4' })
    assert.equal(view(s, 'A').riskyDraw4, false)
    play(s, { color: 'blue' })
    assert.equal(s.phase, 'play')
    assert.equal(s.turnId, 'A')
    assert.equal(s.deadline, 15100)
    assert.equal(s.players[1].hand.length, face === 'rdraw2' ? 3 : 5)
  }
  for (const challenge of [false, true]) {
    const s = table(['draw4 r1 g1', 'draw4 b8 b3', 'y7'], { challenge })
    play(s, { color: 'blue' })
    assert.equal(view(s, 'B').canChallenge, challenge)
    if (!challenge) reject(s, 'B', { type: 'challenge' })
    assert.equal(view(s, 'B').riskyDraw4, false)
    play(s, { color: 'green' })
    assert.equal(view(s, 'C').drawCount, 8)
    assert.equal(view(s, 'C').canChallenge, false)
    assert.equal(view(s, 'C').deadline, 8100)
    reject(s, 'B', { type: 'challenge' })
    reject(s, 'C', { type: 'challenge' })
    send(s, 'C', { type: 'accept' })
    assert.equal(s.turnId, 'A')
    assert.equal(s.players[2].hand.length, 9)
  }
})

test('欢乐局 +2、+2、+4、+4 累计 12 张，只有最后指定颜色生效', () => {
  const s = table(['rdraw2 r1 y5', 'bdraw2 g3 y1', 'draw4 ydraw2 b1', 'draw4 rdraw2 wild rskip rreverse rfan'])
  play(s)
  play(s)
  assert.equal(view(s, 'C').playableIds.length, 2)
  play(s, { color: 'red' })
  const d = view(s, 'D')
  assert.equal(d.stacked, true)
  assert.equal(d.drawCount, 8)
  assert.equal(d.canChallenge, false)
  assert.deepEqual(d.playableIds, [d.hand[0].id])
  for (const c of d.hand.slice(1)) reject(s, 'D', { type: 'play', cardId: c.id, color: 'red' })
  reject(s, 'D', { type: 'challenge' })
  play(s, { color: 'green' })
  assert.equal(view(s, 'A').drawCount, 12)
  send(s, 'A', { type: 'accept' })
  assert.equal(s.color, 'green')
  assert.equal(s.turnId, 'B')
  assert.deepEqual(counts(s), [14, 2, 2, 5])
})

test('末张罚牌先收取整笔累计罚摸，清手独赢，即使其他人也剩 0 分', () => {
  const s = table(['rdraw2 y0', 'draw4', 'r1', 'g0'], { deck: Array(6).fill('g1') })
  play(s, { uno: true })
  play(s)
  assert.equal(s.phase, 'ended')
  assert.equal(s.endReason, 'empty')
  assert.deepEqual(s.winnerIds, ['B'])
  assert.deepEqual(counts(s), [1, 0, 7, 1])
  assert.deepEqual(s.players.map(p => p.score), [0, 0, 7, 0])
  assert.deepEqual(s.players.map(p => p.rank), [2, 1, 4, 2])
  assert.equal(s.deadline, null)
  assert.equal(tick(s, 40_000), false)
  reject(s, 'C', { type: 'challenge' })
})

test('扇子按色或同符号出，不触发附带牌的效果，保留黑牌并检查报牌', () => {
  for (const top of ['r5', 'bfan']) {
    const s = table(['rfan r7 rreverse rdraw2 rskip wild', 'g2', 'b2'], { top })
    play(s)
    assert.equal(s.top.value, 'fan')
    assert.equal(s.color, 'red')
    assert.equal(s.phase, 'uno')
    assert.equal(s.discard.length, 5)
    assert.equal(s.players[0].hand[0].value, 'wild')
    assert.equal(s.direction, 1)
    tick(s, s.deadline)
    assert.equal(s.turnId, 'B')
    assert.deepEqual(counts(s), [1, 1, 1])
  }
  const clear = table(['rfan r0 rdraw2', 'b2'])
  play(clear)
  assert.deepEqual(clear.winnerIds, ['A'])
  assert.deepEqual(counts(clear), [0, 1])
})

test('欢乐局 7 必须选另一人，逆向 0 同时传牌，换来单张系统代报', () => {
  const s = table(['r7 b2', 'y1 y2', 'b4'])
  for (const targetId of [undefined, 'A', 'X']) {
    reject(s, 'A', { type: 'play', cardId: s.players[0].hand[0].id, targetId })
  }
  play(s, { targetId: 'C' })
  assert.equal(s.phase, 'play')
  assert.equal(s.turnId, 'B')
  assert.equal(view(s, 'A').hand[0].value, '4')
  assert.equal(view(s, 'C').hand[0].value, '2')
  const rotated = table(['r0 y1', 'y2', 'y3', 'y4'], { direction: -1 })
  play(rotated)
  assert.equal(rotated.turnId, 'D')
  assert.deepEqual(rotated.players.map(p => p.hand[0].value), ['2', '3', '4', '1'])
  for (const face of ['r7', 'r0']) {
    const last = table([face, 'b1 b2 b3'])
    play(last)
    assert.deepEqual(last.winnerIds, ['A'])
    assert.deepEqual(counts(last), [0, 3])
    const regular = table([face + ' g1 g2', 'b1'], { mode: 'classic' })
    play(regular)
    assert.deepEqual(counts(regular), [2, 1])
  }
})

test('漏报的两秒窗口中先到先得，旁观者、本人自抓、重复请求均无效', () => {
  const s = table(['r8 r1', 'b2', 'g3'])
  play(s)
  const seq = s.seq
  assert.deepEqual([s.phase, s.turnId, s.deadline], ['uno', 'A', 2100])
  assert.equal(view(s, 'A').canCallUno, true)
  assert.equal(view(s, 'A').canCatch, false)
  assert.equal(view(s, 'B').canCatch, true)
  assert.equal(view(s, 'X').canCatch, false)
  reject(s, 'X', { type: 'catch' })
  reject(s, 'A', { type: 'catch' })
  reject(s, 'B', { type: 'uno' })
  reject(s, 'B', { type: 'draw' })
  reject(s, 'B', { type: 'catch' }, 2100)
  const late = structuredClone(s)
  const called = structuredClone(s)
  send(s, 'B', { type: 'catch' }, 2099)
  reject(s, 'C', { type: 'catch', seq }, 2099)
  reject(s, 'C', { type: 'catch' }, 2100)
  assert.deepEqual(counts(s), [3, 1, 1])
  assert.equal(s.turnId, 'B')
  send(called, 'A', { type: 'uno' })
  reject(called, 'B', { type: 'catch', seq })
  assert.equal(called.players[0].hand.length, 1)
  assert.equal(tick(late, 2099), false)
  assert.equal(tick(late, 2100), true)
  assert.equal(late.players[0].hand.length, 1)
  assert.equal(late.turnId, 'B')
})

test('漏报窗口超时后不再显示旧的未报事件，经典局能看见已执行的罚摸', () => {
  const s = table(['rdraw2 b1', 'b2', 'g3'], { mode: 'classic' })
  play(s)
  assert.match(view(s, 'B').lastEvent.text, /尚未报/)
  tick(s, s.deadline)
  const g = view(s, 'B')
  assert.equal(g.turnId, 'C')
  assert.equal(g.canCatch, false)
  assert.equal(g.hand.length, 3)
  assert.equal(g.lastEvent, null)
  assert.match(g.message, /玩家1 摸 2 张并跳过/)
})

test('先抓漏报，后处理 +4；补摸的原色牌不能改变质疑依据', () => {
  const s = table(['draw4 y1', 'b3', 'r7'], { top: 'b8', deck: ['b3', 'b4', ...Array(8).fill('r9')] })
  play(s, { color: 'red' })
  assert.equal(view(s, 'B').canChallenge, false)
  reject(s, 'B', { type: 'challenge' })
  send(s, 'B', { type: 'catch' }, 600)
  assert.equal(s.deadline, 8600)
  assert.equal(view(s, 'B').canChallenge, true)
  assert.equal(s.players[0].hand[1].color, 'blue')
  send(s, 'B', { type: 'challenge' }, 900)
  assert.equal(s.turnId, 'C')
  assert.deepEqual(counts(s), [3, 7, 1])
  const direct = table(['rdraw2 g1', 'b3', 'r7'], { mode: 'classic' })
  play(direct)
  assert.equal(direct.phase, 'uno')
  send(direct, 'C', { type: 'catch' })
  assert.deepEqual(counts(direct), [3, 3, 1])
  assert.equal(direct.turnId, 'C')
})

test('断线视图保持倒计时，回应、刚摸牌和托管各自按时推进', () => {
  const s = table(['draw4 r1 b2', 'draw4', 'g9'])
  play(s, { color: 'yellow' })
  const before = view(s, 'B')
  assert.equal(tick(s, 5100), false)
  assert.deepEqual(view(s, 'B'), before)
  assert.equal(tick(s, 8100), true)
  assert.deepEqual(counts(s), [2, 5, 1])
  assert.equal(s.turnId, 'C')
  reject(s, 'B', { type: 'challenge', seq: before.seq }, 8200)
  const held = table(['g4', 'y1'], { deck: ['r3', 'b1'] })
  send(held, 'A', { type: 'draw' })
  assert.equal(held.phase, 'drawn')
  tick(held, held.deadline)
  assert.equal(held.turnId, 'B')
  assert.equal(held.drawnId, null)
  const auto = table(['g4', 'y1'], { deck: ['r3', 'b1'] })
  tick(auto, auto.deadline)
  assert.equal(auto.turnId, 'B')
  assert.equal(auto.phase, 'play')
  assert.deepEqual(counts(auto), [2, 1])
})

test('托管数字优先，其次彩色功能、普通万能、合法 +4，按多数色选色并自动报牌', () => {
  const cases = [
    ['draw4 wild rskip y5 r1', '5', 'yellow'],
    ['draw4 wild rskip rreverse', 'skip', 'red'],
    ['draw4 wild b1 g2 b3', 'wild', 'blue'],
    ['draw4 y1 g2 b3', 'draw4', 'yellow'],
    ['draw4 wild', 'wild', 'red']
  ]
  for (const [cards, value, color] of cases) {
    const s = table([cards, 'b5', 'g7'])
    assert.equal(tick(s, 14999), false)
    tick(s, 15000)
    assert.equal(s.top.value, value)
    assert.equal(s.color, color)
    assert.notEqual(s.phase, 'uno')
  }
  const swap = table(['r7 b2', 'g1', 'y4 y5'], { direction: -1 })
  tick(swap, 15000)
  assert.equal(swap.turnId, 'C')
  assert.deepEqual(counts(swap), [2, 1, 1])
  assert.equal(swap.players[2].hand[0].value, '2')
})

test('限时结束按剩牌分排名，同分并列，未抓的漏报不追罚，已摸的牌保留', () => {
  const s = table(['r1 g3 r5', 'bskip', 'g2 b7', 'rfan wild draw4 y0'], { timed: true })
  tick(s, 300000)
  assert.equal(s.endReason, 'time')
  assert.deepEqual(s.players.map(p => p.score), [9, 20, 9, 120])
  assert.deepEqual(s.players.map(p => p.rank), [1, 3, 1, 4])
  assert.deepEqual(s.winnerIds, ['A', 'C'])
  const held = table(['r2', 'b4'], { timed: true, deck: ['b5'] })
  held.roundEnd = 1200
  send(held, 'A', { type: 'draw' })
  assert.equal(held.deadline, 1200)
  reject(held, 'A', { type: 'play', cardId: held.drawnId }, 1200)
  tick(held, 1200)
  assert.deepEqual(held.winnerIds, ['B'])
  assert.equal(held.players[0].score, 7)
  const leak = table(['r1 g2', 'g8'], { timed: true })
  leak.roundEnd = 500
  play(leak)
  tick(leak, 500)
  assert.equal(leak.players[0].score, 2)
  assert.deepEqual(leak.winnerIds, ['A'])
})

test('限时结束仍需结清发出的罚牌，包括正处于补报窗口或叠加响应期间', () => {
  const s = table(['rdraw2 r1 y2', 'draw4 y1', 'g9'], { timed: true })
  s.roundEnd = 900
  play(s)
  play(s, { color: 'blue' })
  assert.equal(s.phase, 'uno')
  const copy = structuredClone(s)
  send(copy, 'B', { type: 'uno' }, 200)
  assert.equal(copy.phase, 'penalty')
  for (const game of [s, copy]) {
    assert.equal(game.deadline, 900)
    assert.equal(tick(game, 900), true)
    assert.equal(game.endReason, 'time')
    assert.deepEqual(counts(game), [2, 1, 7])
    assert.equal(game.players[2].score, 27)
    assert.deepEqual(game.winnerIds, ['B'])
  }
})

test('牌堆用完只回收弃牌，罚摸不足不欠牌，一圈均无可出牌则结算', () => {
  const s = table(['wild y1 g2', 'g3'], { deck: [] })
  play(s, { color: 'blue' })
  assert.equal(s.deck.length, 1)
  assert.equal(s.deck[0].value, '5')
  assert.equal(s.top.value, 'wild')
  assert.equal(s.color, 'blue')
  send(s, 'B', { type: 'draw' })
  assert.equal(s.endReason, 'blocked')
  assert.deepEqual(s.winnerIds, ['A'])
  assert.equal(s.players[1].score, 8)
  const short = table(['draw4', 'g1'], { deck: ['g2'] })
  play(short)
  assert.equal(short.endReason, 'empty')
  assert.equal(short.players[1].score, 8)
  assert.deepEqual(counts(short), [0, 3])
})

test('2–10 人托管整局，阶段序号递增，每张牌均只存在于一处', () => {
  for (let n = 2; n <= 10; n++) {
    for (const mode of ['classic', 'party']) {
      const s = create(seats(n), { mode }, 0)
      for (let i = 0; i < 1000 && s.phase !== 'ended'; i++) {
        const seq = s.seq
        assert.equal(tick(s, s.deadline), true)
        assert.equal(s.seq, seq + 1)
      }
      assert.equal(s.phase, 'ended')
      const cards = [s.top, ...s.deck, ...s.discard, ...s.players.flatMap(p => p.hand)]
      assert.equal(cards.length, mode === 'classic' ? 108 : 112)
      assert.equal(new Set(cards.map(c => c.id)).size, cards.length)
      assert.ok(s.winnerIds.length)
    }
  }
})
