import {test} from 'node:test'
import assert from 'node:assert/strict'
import {act, create, tick, view} from '../server/games/dice.js'
import {diceTotal, minimum} from '../server/games/dice-rules.js'
import {diceAction, probability} from '../server/bots/dice.js'

const start = n => create(Array.from({length:n}, (_,i) => ({
  id:'seat'+i, name:'玩家'+i, avatar:i, bot:i>0, uid:'secret'
})), {}, 0)
const call = (g,count,face) => act(g,g.turnId,{type:'bid',round:g.round,count,face},g.deadline-1000)
const challenge = g => act(g,g.turnId,{type:'challenge',round:g.round},g.deadline-1000)

test('吹牛骰子 · 私骰不发给其他人或观战者，公开后的快照彼此隔离', () => {
  for (const n of [1,9]) assert.throws(() => start(n),/2–8/)
  const g=start(8)
  for (const p of g.players) {
    assert.equal(p.dice.length,5)
    assert.ok(p.dice.every(d=>Number.isInteger(d)&&d>=1&&d<=6))
    const seat=view(g,p.id)
    assert.deepEqual(seat.mine,p.dice)
    assert.notEqual(seat.mine,p.dice)
    assert.ok(!seat.players.some(row=>'dice' in row || 'uid' in row))
    const {mine,...publicView}=seat
    assert.deepEqual(publicView,view(g,'guest'))
  }
  call(g,9,3)
  const before=view(g,g.turnId)
  challenge(g)
  const after=view(g,'guest')
  assert.equal(before.result,null)
  assert.ok(!before.players.some(p=>'dice' in p))
  assert.ok(!('mine' in after))
  assert.deepEqual(after.players.map(p=>p.dice),g.players.map(p=>p.dice))
  after.players[0].dice.fill(0)
  assert.ok(g.players[0].dice.every(d=>d>0))
  assert.equal(tick(g,g.deadline),true)
  assert.equal(g.round,2)
  assert.ok(!view(g,'guest').players.some(p=>'dice' in p||p.lastBid))
})

test('吹牛骰子 · 校验座位、顺序、边界与重复操作，非法叫法不影响牌桌', () => {
  const g=start(3), before=structuredClone(g)
  const move={type:'bid',round:g.round,count:4,face:3}
  for (const [id,a,now] of [
    ['guest',move,0], [g.turnId,move,g.deadline], [g.turnId,{...move,round:2},0],
    [g.turnId,null,0], [g.turnId,{...move,type:'shake'},0]
  ]) assert.throws(()=>act(g,id,a,now))
  assert.throws(()=>challenge(g))
  for (const count of [0,-1,3,4.5,16,'4',true,{},NaN,Infinity]) assert.throws(()=>call(g,count,1))
  for (const face of [0,7,2.5,'2',null]) assert.throws(()=>call(g,4,face))
  assert.deepEqual(g,before)
  call(g,4,3)
  assert.throws(()=>act(g,before.turnId,move,0))
  assert.throws(()=>call(g,4,2))
  assert.throws(()=>call(g,4,3))
  call(g,4,6)
  call(g,5,1)
  call(g,15,6)
  assert.equal(minimum(g,6),16)
  assert.throws(()=>call(g,15,6))
  challenge(g)
  assert.throws(()=>challenge(g))
  assert.throws(()=>call(g,5,2))
})

test('吹牛骰子 · 数量相等时叫家赢，叫过 1 后本轮不再替代其他点', () => {
  for (const lock of [false,true]) {
    const g=start(2)
    g.players[0].dice=[1,1,3,3,5]
    g.players[1].dice=[2,3,4,5,6]
    if (lock) call(g,3,1)
    call(g,4,2)
    const caller=g.turnId
    call(g,5,3)
    const opener=g.turnId
    assert.equal(g.wild,!lock)
    challenge(g)
    assert.deepEqual(g.result,{
      challengerId:opener, actual:lock ? 3 : 5, winnerId:lock ? opener : caller, loserId:lock ? caller : opener
    })
    assert.equal(g.players.find(p=>p.id===caller).points,lock ? -1 : 1)
    assert.equal(g.players.find(p=>p.id===opener).points,lock ? 1 : -1)
    assert.equal(tick(g,g.deadline),true)
    assert.equal(g.wild,true)
    assert.equal(g.bid,null)
  }
})

test('吹牛骰子 · 三轮自动推进，限时 20 秒，开盅 8 秒，下轮优先没出过手的人', () => {
  const g=start(3), initial=g.players.findIndex(p=>p.id===g.turnId)
  let now=0
  for (let i=0;i<3;i++) {
    assert.equal(g.turnId,g.players[(initial+2*i)%3].id)
    assert.equal(g.deadline,now+20000)
    assert.equal(tick(g,g.deadline-1),false)
    assert.equal(tick(g,now+=20000),true)
    assert.equal(g.bid.count,4)
    for (const p of g.players) p.dice.fill(g.bid.face)
    assert.equal(tick(g,now+=20000),true)
    assert.equal(g.result.actual,15)
    assert.equal(g.turnId,null)
    if (i<2) {
      assert.equal(g.phase,'show')
      assert.equal(g.deadline,now+8000)
      assert.equal(tick(g,now+=8000),true)
    }
  }
  assert.equal(g.phase,'ended')
  assert.equal(g.deadline,null)
  assert.deepEqual(g.winnerIds,[])
  assert.equal(tick(g,Infinity),false)
})

test('吹牛骰子 · 短局优先让未出手者起叫，允许并列第一，未参与质疑者保留分数', () => {
  const g=start(8),winners=[]
  const initial=g.players.findIndex(p=>p.id===g.turnId)
  for (let i=0;i<3;i++) {
    assert.equal(g.turnId,g.players[(initial+2*i)%8].id)
    call(g,diceTotal(g),6)
    g.players.forEach(p=>p.dice.fill(i===1 ? 6 : 3))
    challenge(g)
    winners.push(g.result.winnerId)
    if(i<2)tick(g,g.deadline)
  }
  assert.deepEqual(new Set(g.winnerIds),new Set(winners))
  assert.equal(g.winnerIds.length,3)
  assert.equal(g.players.filter(p=>p.points===0).length,2)
  assert.equal(g.players.filter(p=>p.turns===1).length,6)
})

test('吹牛骰子 · 出手次数相同时从上轮起叫者下家顺时针轮换', () => {
  const g=start(4), first=g.players.findIndex(p=>p.id===g.turnId)
  call(g,5,2)
  call(g,5,3)
  call(g,5,4)
  challenge(g)
  tick(g,g.deadline)
  assert.equal(g.turnId,g.players[(first+1)%4].id)
})

test('吹牛骰子 · 机器人只用本人骰点与公开信息，数量不可能时必开', () => {
  const g=start(2)
  g.players.forEach(p=>p.dice.fill(2))
  const visible=view(g,g.turnId)
  assert.equal(probability(visible,5,2),1)
  assert.ok(Math.abs(probability(visible,6,2) - (1-(2/3)**5))<1e-10)
  assert.ok(Math.abs(probability(visible,5,1) - (1/6)**5)<1e-10)
  call(g,10,4)
  assert.deepEqual(diceAction(view(g,g.turnId),g.turnId),{type:'challenge',round:1})
  assert.equal(diceAction(view(g,'guest'),'guest'),null)
  assert.equal(diceAction(view(g,g.bid.id),g.bid.id),null)
  challenge(g)
  assert.equal(diceAction(view(g,g.bid.id),g.bid.id),null)
})

test('吹牛骰子 · 各人数与难度的机器人可独立完成三轮，桌内得失守恒', () => {
  for (let n=2;n<=8;n++) for (const level of ['easy','normal','hard']) {
    const g=start(n)
    g.botLevel=level
    let limit=3*diceTotal(g)*6+6
    while(g.phase!=='ended') {
      assert.ok(--limit>0)
      if (g.phase==='show') tick(g,g.deadline)
      else act(g,g.turnId,diceAction(view(g,g.turnId),g.turnId),g.deadline-100)
      assert.equal(g.players.reduce((s,p)=>s+p.points,0),0)
    }
    assert.equal(g.round,3)
  }
})
