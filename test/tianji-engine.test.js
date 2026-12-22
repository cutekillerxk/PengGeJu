import test from 'node:test'
import assert from 'node:assert/strict'
import { serialize, deserialize } from 'node:v8'
import { create, act, tick, view } from '../server/games/tianji.js'
import { compareScores, laneScore, laneLabel } from '../server/games/tianji-rules.js'
import { tianjiAction } from '../server/bots/tianji.js'
import { applyAction, advance } from '../server/room-turns.js'
import { planBots, runBots } from '../server/bot-scheduler.js'

const fresh = n => create(Array.from({length:n}, (_,i) => ({
  id:'p'+i, name:'玩家'+i, avatar:i, bot:false, secret:'private',
})), {}, 0)
const cards = line => line.split(' ')

function dealt(...hands) {
  const g = fresh(hands.length)
  hands.forEach((line,i) => { g.players[i].cards = cards(line) })
  assert.equal(new Set(g.players.flatMap(p => p.cards)).size, hands.length * 6)
  return g
}

test('田忌赛马 · 2–8 人共用无王牌堆，个人仅见本人手牌，旁观者无私有字段', () => {
  for (const n of [0,1,9]) assert.throws(() => fresh(n), /2–8/)
  for (let n = 2; n <= 8; n++) {
    const g = fresh(n)
    const dealt = g.players.flatMap(p => p.cards)
    assert.equal(new Set(dealt).size, n*6)
    assert.ok(dealt.every(c => /^[2-9TJQKA][shdc]$/.test(c)))
    const spectator = view(g, 'guest')
    assert.ok(!('mine' in spectator) && !('winnerIds' in spectator))
    assert.ok(spectator.players.every(p => !('secret' in p) && !('cards' in p) &&
      !p.lanes.length && !p.points && !p.done && !p.auto))
    for (const p of g.players) {
      const {mine, ...publicView} = view(g, p.id)
      assert.deepEqual(publicView, spectator)
      assert.deepEqual(mine, p.cards)
      mine.pop()
      assert.equal(p.cards.length, 6)
    }
  }
})

test('高牌 A 最大，十点半 A 计 1、JQK 各半点，穷举全部 1326 组双牌', () => {
  const ranks = '23456789TJQKA'
  const deck = [...ranks].flatMap(r => [...'cdhs'].map(s => r+s))
  const value = card => ({T:10, J:0.5, Q:0.5, K:0.5, A:1}[card[0]] ?? Number(card[0]))
  for (const [i,a] of deck.entries()) {
    assert.deepEqual(laneScore(0,[a]), [ranks.indexOf(a[0])+2])
    assert.equal(laneLabel(0,[a]), a[0] === 'T' ? '10' : a[0])
    for (const b of deck.slice(i+1)) {
      const sum = value(a) + value(b)
      assert.deepEqual(laneScore(1,[a,b]), [sum > 10.5 ? 0 : sum])
      assert.equal(laneLabel(1,[b,a]), sum > 10.5 ? '爆牌' : sum+' 点')
    }
  }
  assert.equal(laneLabel(1,['As']), '')
  assert.equal(laneLabel(2,['As',null,'Ac']), '')
})

test('炸金花 · 穷举 22100 组，顺子边界、同型踢脚、散牌 235 与花色不破平', () => {
  const deck = [...'23456789TJQKA'].flatMap(r => [...'cdhs'].map(s => r+s))
  const counts = {}
  for (let i=0; i<50; i++) for (let j=i+1; j<51; j++) for (let k=j+1; k<52; k++) {
    const hand = [deck[i], deck[k], deck[j]]
    const label = laneLabel(2, hand)
    counts[label] = (counts[label] || 0) + 1
  }
  assert.deepEqual(counts, {散牌:16440, 对子:3744, 顺子:720, 同花:1096, 同花顺:48, 豹子:52})
  const score = line => laneScore(2, cards(line))
  const increasing = [
    '2s 3h 5c', '2d 3c 6h', 'Ac Ks 2d', 'Ks Ac 3d', 'Jh Ac Kd',
    '2s 2h 3c', '2d 2c 4h', '3s 3h 2c', 'Ac As Kh',
    '3h 2c As', '4h 2s 3c', 'Js Kh Qd', 'Qs Ah Kd',
    '2s 3s 5s', 'As Ks Js', '3c Ac 2c', '4s 2s 3s', 'Kh Ah Qh', '2s 2d 2c', 'Ac As Ah',
  ].map(score)
  for (let i=1; i<increasing.length; i++) assert.ok(compareScores(increasing[i-1], increasing[i]) < 0)
  assert.equal(compareScores(score('Qs Ah Kd'),score('Ks Qd Ac')), 0)
  assert.equal(compareScores(score('As 3s 4s'),score('3h Ah 4h')), 0)
})

test('排牌和锁定只能用本人六张牌，拒绝重复、替换、恶意载荷及锁后改牌', () => {
  const g = fresh(2)
  const hand = g.players[0].cards
  const before = structuredClone(g)
  for (const type of ['arrange','lock']) {
    for (const invalid of [null, 0, {}, hand.join(''), [], hand.slice(1), [...hand,hand[0]],
      [hand[1], ...hand.slice(1)], [g.players[1].cards[0], ...hand.slice(1)], Array(6)]) {
      assert.throws(() => act(g, 'p0', {type, cards:invalid}, 12), /6 张/)
    }
    assert.throws(() => act(g, 'guest', {type, cards:hand}, 10))
    assert.throws(() => act(g, 'p0', {type, cards:hand}, g.deadline))
  }
  assert.throws(() => act(g, 'p0', {type:'show', cards:hand}, 13))
  assert.deepEqual(g, before)
  const draft = [...hand].reverse()
  act(g, 'p0', {type:'arrange', cards:draft}, 100)
  assert.deepEqual(view(g, 'p1'), view(before, 'p1'))
  act(g, 'p0', {type:'lock', cards:draft}, 102)
  draft.pop()
  assert.deepEqual(view(g, 'p0').mine, [...hand].reverse())
  assert.throws(() => act(g, 'p0', {type:'arrange', cards:hand}, 103), /锁定/)
  assert.throws(() => act(g, 'p0', {type:'lock', cards:hand}, 104), /锁定/)
})

test('同道并列各赢一分，每道公开 4 秒，恢复现场后只展示已揭牌道，第三道结束才发布共同赢家', () => {
  let g = dealt('As Ts Js 2d 2h 2s', 'Ah 8c 9c Qc Qh Qd', 'Ks 5h 5s 3d 6s 7s')
  g.players.forEach(p => act(g, p.id, {type:'lock', cards:p.cards}, 500))
  for (let lane=1; lane<=3; lane++) {
    g = deserialize(serialize(g))
    const visible = view(g, 'guest')
    assert.equal(visible.phase, 'show')
    assert.equal(visible.deadline, 500 + lane * 4000)
    assert.equal(visible.revealed, lane)
    assert.ok(!('winnerIds' in visible))
    assert.deepEqual(visible.players.map(p => p.points), [[1,1,0],[2,1,0],[2,2,0]][lane-1])
    for (const [i,p] of visible.players.entries()) {
      assert.ok(!('cards' in p) && p.done && !p.auto)
      assert.equal(p.lanes.length, lane)
      assert.equal(p.lanes.filter(l => l.won).length, p.points)
      assert.deepEqual(p.lanes.flatMap(l => l.cards), g.players[i].cards.slice(0, [0,1,3,6][lane]))
      p.lanes[0].cards.pop()
      assert.equal(g.players[i].lanes[0].cards.length, 1)
    }
    assert.equal(tick(g, g.deadline - 1), false)
    assert.equal(tick(g, g.deadline), true)
  }
  assert.deepEqual(view(g, 'guest').winnerIds, ['p0','p1'])
  assert.equal(g.deadline, null)
  assert.equal(tick(g, 99999), false)
})

test('各道全员相同、十点半全爆均不给分，三道总分相同为平局', () => {
  for (const [g,expected] of [
    [dealt('As Th Js 2s 3s 4s', 'Ah Td Qc 2d 3d 4d'), [0,0]],
    [dealt('As Ts 8s 2s 3s 4s', 'Kh 9d 8c 7d 7h 7s'), [1,1]],
  ]) {
    for (let i=0; i<4; i++) assert.ok(tick(g, g.deadline))
    assert.deepEqual(g.players.map(p => p.points), expected)
    assert.ok(g.players.every(p => !p.lanes[1].won && p.auto))
    assert.deepEqual(g.winnerIds, [])
  }
})

test('8 人桌快速换牌不推迟机器人或其他玩家，超时仅锁未提交者，以最后草稿开牌', () => {
  const game = fresh(8)
  for (const p of game.players.slice(2)) p.bot = true
  game.clockMs = game.deadline
  const room = {gameId:'tianji', game, players:[{client:{}}], decision:0}
  planBots(room, 0)
  const pending = room.botJobs[0]
  const draft = [...game.players[0].cards].reverse()
  for (let i=1; i<=5; i++) applyAction(room, 'p0', {type:'arrange', cards:draft}, i)
  assert.equal(room.botJobs[0], pending)
  applyAction(room, 'p1', {type:'lock', cards:game.players[1].cards}, 8)
  for (let i=0; i<6; i++) assert.ok(runBots(room, room.botJobs[0].at, applyAction))
  assert.equal(room.decision, 0)
  assert.equal(game.clockMs, 45000)
  assert.equal(game.deadline, 45000)
  assert.deepEqual(room.botJobs, [])
  assert.ok(advance(room, game.deadline))
  assert.equal(room.decision, 1)
  assert.equal(game.clockMs, 4000)
  assert.deepEqual(game.players.filter(p => p.auto).map(p => p.id), ['p0'])
  assert.deepEqual(game.players[0].lanes[0].cards, draft.slice(0,1))
  for (let i=0; i<3; i++) assert.ok(advance(room, game.deadline))
  assert.deepEqual(game.players[0].lanes.flatMap(l => l.cards), draft)
  assert.equal(game.phase, 'ended')
})

test('陪练只看自己的牌，优先不爆，所有组合都爆也能出牌', () => {
  for (const level of ['easy','normal','hard']) {
    const g = dealt('As 2s Ks Ts 9s 8s', 'Td 9d 8d 7d 6d 6h')
    g.botLevel = level
    assert.equal(tianjiAction(view(g,'guest'),'guest'), null)
    for (const p of g.players) {
      const snapshot = view(g, p.id)
      const action = tianjiAction(snapshot, p.id)
      assert.equal(action.type, 'lock')
      assert.deepEqual(new Set(action.cards), new Set(p.cards))
      assert.equal(laneScore(1, action.cards.slice(1,3))[0] > 0, p.id === 'p0')
      act(g, p.id, action, 1200)
      assert.equal(tianjiAction(view(g,p.id), p.id), null)
    }
  }
})
