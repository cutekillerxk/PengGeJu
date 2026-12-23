import test from 'node:test'
import assert from 'node:assert/strict'
import { serialize, deserialize } from 'node:v8'
import { create, act, tick, view, restore } from '../server/games/tianji.js'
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

test('分道手动开牌，遮住其他人的本道和后道，同道全部开完再按 1、2、3 分结算', () => {
  let g = dealt('As Ts Js 2d 2h 2s', 'Ah 8c 9c Qc Qh Qd', 'Ks 5h 5s 3d 6s 7s')
  const expected = [[0,0,0],[1,1,0],[3,1,0],[3,4,0]]
  let now = 500
  assert.throws(() => act(g, 'p0', {type:'open',lane:0}, now))
  g.players.forEach(p => act(g, p.id, {type:'lock', cards:p.cards}, now))
  for (let lane=0; lane<3; lane++) {
    const initial = view(g,'guest')
    assert.equal(initial.phase,'show')
    assert.deepEqual(initial.laneValues,[1,2,3])
    assert.equal(initial.deadline, now+10000)
    assert.equal(initial.revealed, lane)
    assert.ok(initial.players.every(p => p.lanes.length===lane))
    for (const invalid of [null, undefined, lane-1, lane+1, String(lane), true]) {
      assert.throws(() => act(g, 'p0', {type:'open',lane:invalid}, now))
    }
    assert.throws(() => act(g, 'guest', {type:'open',lane}, now))
    assert.throws(() => act(g, 'p0', {type:'open',lane}, g.deadline))
    assert.throws(() => act(g, 'p1', {type:'lock',cards:g.players[1].cards}, now))
    assert.deepEqual(view(g,'guest'),initial)
    const open = {type:'open',lane}
    act(g, 'p1', {...open,targetId:'p0',cards:['As']}, ++now)
    assert.throws(() => act(g, 'p1', open, now), /开过/)
    g = deserialize(serialize(g))
    const visible = view(g,'guest')
    assert.equal(visible.deadline,initial.deadline)
    assert.equal(visible.revealed,lane)
    assert.deepEqual(visible.players.map(p=>p.lanes.length),[lane,lane+1,lane])
    assert.deepEqual(visible.players.map(p=>p.points),expected[lane])
    assert.ok(!visible.players[1].lanes[lane].won)
    assert.deepEqual(visible.players[1].lanes[lane].cards,g.players[1].cards.slice([0,1,3][lane],[1,3,6][lane]))
    act(g, 'p2', open, ++now)
    assert.equal(g.phase,'show')
    act(g, 'p0', open, ++now)
    assert.throws(() => act(g,'p0',open,now))
    const scored = view(g,'guest')
    assert.equal(scored.revealed, lane+1)
    assert.equal(scored.phase, 'scored')
    assert.equal(scored.deadline, now+850)
    assert.ok(!('winnerIds' in scored))
    assert.deepEqual(scored.players.map(p=>p.points),expected[lane+1])
    for (const [i,p] of scored.players.entries()) {
      assert.ok(!('cards' in p) && p.done && !p.auto)
      assert.equal(p.lanes.length, lane+1)
      assert.equal(p.lanes.reduce((sum,l,j)=>sum+(l.won?j+1:0),0), p.points)
      assert.deepEqual(p.lanes.flatMap(l => l.cards), g.players[i].cards.slice(0, [1,3,6][lane]))
      p.lanes[0].cards.pop()
      assert.equal(g.players[i].lanes[0].cards.length, 1)
    }
    assert.equal(tick(g, g.deadline - 1), false)
    now = g.deadline
    assert.equal(tick(g, now), true)
  }
  assert.deepEqual(view(g,'guest').winnerIds,['p1'])
  assert.equal(g.deadline,null)
  assert.equal(tick(g,99999),false)
})

test('每道全员同牌、十点半全爆不给分，前中两道与后道可打成 3 比 3', () => {
  for (const [g,expected,winners] of [
    [dealt('As Th Js 2s 3s 4s', 'Ah Td Qc 2d 3d 4d'), [0,0], []],
    [dealt('As Ts 8s 2s 3s 4s', 'Kh 9d 8c 7d 7h 7s'), [1,3], ['p1']],
    [dealt('As Ts Js 2s 3s 4s', 'Kh 9d 8c 7d 7h 7s'), [3,3], []],
    [dealt('As Ts Js 2s 3s 4s', 'Kh 9d 8c 7d 7h 8s'), [6,0], ['p0']],
  ]) {
    for (let i=0; i<7; i++) assert.ok(tick(g,g.deadline))
    assert.equal(g.phase,'ended')
    assert.deepEqual(g.players.map(p => p.points), expected)
    assert.ok(g.players.every(p => p.auto))
    assert.deepEqual(g.winnerIds,winners)
  }
})

test('8 人并发交换、锁定与开牌保留同一截止时间，机器人并行，超时只补开缺牌者', () => {
  const game = fresh(8)
  for (const p of game.players.slice(2)) p.bot = true
  game.clockMs = game.deadline
  const room = {gameId:'tianji', game, players:[{client:{}}], decision:0}
  planBots(room, 0)
  const pending = room.botJobs
  const draft = [...game.players[0].cards].reverse()
  for (let i=1; i<=5; i++) applyAction(room, 'p0', {type:'arrange', cards:draft}, i)
  applyAction(room, 'p1', {type:'lock', cards:game.players[1].cards}, 8)
  assert.equal(room.botJobs,pending)
  assert.equal(pending.length,6)
  assert.ok(runBots(room,1500,applyAction))
  assert.equal(room.decision, 0)
  assert.equal(game.clockMs, 45000)
  assert.equal(game.deadline, 45000)
  assert.deepEqual(room.botJobs, [])
  assert.ok(advance(room, game.deadline))
  assert.equal(room.decision, 1)
  assert.equal(game.clockMs, 10000)
  assert.deepEqual(game.players.filter(p => p.auto).map(p => p.id), ['p0'])
  for (let lane=0; lane<3; lane++) {
    const before = room.decision
    const deadline = game.deadline
    const scheduled = room.botJobs
    assert.equal(scheduled.length,6)
    assert.ok(scheduled.every(j=>j.at<=deadline-8650))
    applyAction(room,'p0',{type:'open',lane},deadline-9900)
    assert.equal(room.botJobs,scheduled)
    assert.ok(runBots(room,deadline-8650,applyAction))
    assert.equal(game.players.filter(p=>p.lanes.length===lane+1).length,7)
    assert.equal(room.decision,before)
    assert.equal(game.deadline,deadline)
    assert.ok(advance(room, deadline))
    assert.equal(room.decision,before+1)
    assert.equal(room.timeoutDecision,room.decision)
    assert.equal(game.phase,'scored')
    assert.ok(game.players.every(p=>p.lanes.length===lane+1))
    assert.equal(game.clockMs,850)
    assert.ok(advance(room,game.deadline))
    assert.equal(room.timeoutDecision,null)
  }
  assert.deepEqual(game.players[0].lanes.flatMap(l => l.cards), draft)
  assert.equal(game.phase, 'ended')
})

test('旧局恢复保留已亮的牌和截止状态，已结算积分不重写', () => {
  const g = dealt('As Ts Js 2s 3s 4s', 'Kh 9d 8c 7d 7h 7s')
  for (let i=0;i<4;i++) tick(g,g.deadline)
  assert.equal(g.revealed,2)
  const cards = view(g,'guest').players.map(p=>p.lanes)
  delete g.laneValues
  g.players[0].points=2
  g.phase='show'
  restore(g,90000)
  assert.equal(g.phase,'scored')
  assert.equal(g.deadline,90850)
  assert.deepEqual(g.players.map(p=>p.points),[3,0])
  assert.deepEqual(view(g,'guest').players.map(p=>p.lanes),cards)
  tick(g,90850)
  act(g,'p1',{type:'open',lane:2},90860)
  const partial = view(g,'guest')
  restore(g,91000)
  assert.deepEqual(view(g,'guest'),partial)
  for (let i=0;i<2;i++) tick(g,g.deadline)
  assert.deepEqual(g.players.map(p=>p.points),[3,3])
  delete g.laneValues
  g.players[0].points=2
  g.players[1].points=1
  g.winnerIds=['p0']
  const old = view(g,'guest')
  restore(g,200000)
  assert.deepEqual(view(g,'guest'),old)
  assert.deepEqual(old.laneValues,[1,1,1])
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
      if(g.phase==='arrange')assert.equal(tianjiAction(view(g,p.id), p.id), null)
      else assert.deepEqual(tianjiAction(view(g,p.id), p.id), {type:'open',lane:0})
    }
  }
})

test('陪练优先保留后道豹子，已开的座位恢复后不会再次开牌', () => {
  const g = dealt('Ah As Ac 9d Qs 2d','Td 9s 8d 7d 6d 6h')
  g.botLevel='hard'
  const room={gameId:'tianji',game:g}
  for(const p of g.players){
    p.bot=true
    const action=tianjiAction(view(g,p.id),p.id)
    if(p.id==='p0'){
      assert.equal(action.cards[0],'2d')
      assert.equal(laneLabel(2,action.cards.slice(3)),'豹子')
    }
    act(g,p.id,action,500)
  }
  act(g,'p1',{type:'open',lane:0},510)
  planBots(room,530)
  assert.deepEqual(room.botJobs.map(job=>job.id),['p0'])
  assert.equal(tianjiAction(view(g,'p1'),'p1'),null)
})
