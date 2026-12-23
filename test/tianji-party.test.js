import test from 'node:test'
import assert from 'node:assert/strict'
import { beginStage, festivalView } from '../server/festival.js'
import { createPartyService } from '../server/party.js'
import { predict, predictionView } from '../server/prediction.js'
import { canSpectateReact, nudgeTarget } from '../server/reaction-types.js'
import { settle } from '../server/room-settlement.js'
import { screenIds, screenRoom } from '../server/screen-view.js'
import * as game from '../server/games/tianji.js'

const secret = 'PRIVATE_'
const guest = {id:secret+'observer', uid:secret+'guest', name:'观众', avatar:7, client:{}}
const duel = ['9c Th Qd 6s 7s 8s', 'Ah 5d 4h 5s 6c 7d']

function table(hands=duel) {
  const seats = hands.map((_,i) => ({
    id:secret+'seat'+i, uid:secret+'account'+i, name:'甲乙丙丁'[i], avatar:i, client:{}, order:i+1,
  }))
  const room = {
    players:[...seats,guest], gameId:'tianji', hostId:seats[0].id, serial:2, decision:7,
    seats:new Set(seats.map(p=>p.id)), game:game.create(seats,{},0), party:createPartyService(),
    match:{id:secret+'match',mode:'friends',uids:new Map(seats.map(p=>[p.id,p.uid]))},
    nextIds:['tianji','dice'],
    festival:{mode:'league',phase:'ready',round:1,completed:0,skipped:[],plan:['tianji']},
  }
  room.game.players.forEach((p,i)=>{p.cards=hands[i].split(' ')})
  room.party.start(room,0)
  beginStage(room)
  const pairing = {ids:screenIds()}
  const tv = () => {
    const view=screenRoom(room,pairing)
    assert.ok(!JSON.stringify(view).includes(secret))
    return view
  }
  const lock = i => game.act(room.game,seats[i].id,{type:'lock',cards:room.game.players[i].cards},20)
  const open = i => {
    const now=room.game.deadline-1000
    game.act(room.game,seats[i].id,{type:'open',lane:room.game.revealed},now)
    room.party.observe(room,now)
  }
  const step = () => {
    const now=room.game.deadline
    assert.ok(game.tick(room.game,now))
    room.party.observe(room,now)
    room.party.observe(room,now)
    if(room.game.phase==='ended')settle(room,now)
  }
  const finish = () => {
    while(room.game.phase!=='ended')step()
    const summary=room.party.view(room).recent[0]
    return room.party.detail(room,summary.matchId)
  }
  const guess = (i,p=guest) => predict(room,p,{decision:room.decision,serial:room.serial,choice:seats[i].id},10)
  return {room,tv,lock,open,step,finish,guess,seats}
}

test('田忌大屏按道揭晓，锁定不泄牌，已公开道也不透传私有字段或未来积分',()=>{
  const {room,tv,lock,open,step}=table()
  const first=room.game.players[0]
  lock(0)
  assert.deepEqual(tv().game.players.map(p=>p.done),[true,false])
  assert.ok(tv().game.players.every(p=>!('cards' in p)&&!p.lanes.length&&!p.points))
  assert.equal(canSpectateReact(room),false)
  assert.equal(nudgeTarget(room,first.id,9000),null)
  lock(1)
  assert.equal(canSpectateReact(room),true)
  assert.deepEqual(tv().game.laneValues,[1,2,3])
  assert.ok(tv().game.players.every(p=>!p.lanes.length&&!p.points))
  open(0)
  const original=structuredClone(first)
  first.lanes[0].extra=secret
  first.lanes[0].cards.push(secret)
  first.lanes[0].label=secret
  first.lanes[0].won=true
  first.lanes.push({cards:[secret,secret],label:secret,won:true})
  first.points=3
  const front=tv().game
  assert.deepEqual(front.players[1].lanes,[])
  assert.deepEqual(front.players[0].lanes,[{cards:['9c'],label:'9',won:false}])
  assert.equal(front.players[0].points,0)
  front.players[0].lanes[0].cards[0]='XX'
  assert.equal(first.lanes[0].cards[0],'9c')
  Object.assign(first,original)
  for(const n of [1,2,3]){
    if(n>1)open(0)
    const waiting=tv().game
    assert.equal(waiting.phase,'show')
    assert.equal(waiting.revealed,n-1)
    assert.deepEqual(waiting.players.map(p=>p.lanes.length),[n,n-1])
    assert.equal(waiting.players[0].lanes[n-1].won,false)
    assert.deepEqual(waiting.players.map(p=>p.points),[[0,0],[0,1],[2,1]][n-1])
    open(1)
    const view=tv().game
    assert.equal(view.phase,'scored')
    assert.equal(view.revealed,n)
    assert.deepEqual(view.players.map(p=>p.points),[[0,1],[2,1],[5,1]][n-1])
    assert.deepEqual(view.winnerIds,[])
    assert.deepEqual(view.players[0].lanes.flatMap(l=>l.cards),first.cards.slice(0,[0,1,3,6][n]))
    assert.ok(view.players.every(p=>!('cards' in p)&&p.lanes.length===n))
    step()
  }
  const end=tv()
  assert.deepEqual(end.game.winnerIds,[end.players[0].id])
  assert.ok(end.game.players.every(p=>!('cards' in p)))
  assert.equal(canSpectateReact(room),false)
  // A retained v0.28.0 result used one point per lane.
  delete room.game.laneValues
  assert.deepEqual(tv().game.players.map(p=>p.points),[2,1])
  room.game.voided=true
  assert.ok(tv().game.players.every(p=>!p.lanes.length&&!p.points))
})

test('排牌期间限观众预测一次，开牌后不收新预测，逆转战报和聚会积分只结算一次',()=>{
  const {room,tv,guess,lock,finish,seats}=table()
  assert.deepEqual(predictionView(room,guest).options.map(p=>p.label),['甲','乙'])
  assert.throws(()=>guess(0,{...guest,uid:seats[0].uid}),/观战/)
  guess(0)
  assert.throws(()=>guess(1),/一次/)
  lock(0)
  lock(1)
  const other={...guest,id:'watch2',uid:'guest2'}
  assert.equal(predictionView(room,other),undefined)
  assert.throws(()=>guess(1,other),/更新/)
  assert.deepEqual(predictionView(room,guest),{pick:{id:seats[0].id,label:'甲'}})
  const report=finish()
  settle(room,90000)
  assert.equal(room.party.count(room),1)
  assert.equal(report.events.length,5)
  assert.deepEqual(report.players.map(p=>p.roundScore),[5,1])
  assert.deepEqual(report.events.slice(1,4).map(e=>e.text),[
    '前道高牌 · 乙 得 1 分','中道十点半 · 甲 得 2 分','后道炸金花 · 甲 得 3 分',
  ])
  assert.equal(report.title,'胜出 · 5 分')
  assert.equal(report.moments[0].title,'后来居上')
  // A random match ID may contain e.g. "9c" inside a longer hex string.
  assert.doesNotMatch(JSON.stringify(report),/\b[2-9TJQKA][shdc]\b|"(?:cards|lanes|mine)":/)
  assert.equal(predictionView(room,guest).hit,true)
  const screen=tv()
  assert.equal(screen.highlights[0].title,'后来居上')
  assert.deepEqual(screen.festival.ranking.map(p=>p.points),[9,2,1])
  assert.equal(screen.festival.awards.find(a=>a.kind==='tianji').title,'排兵布阵')
  assert.equal(screen.festival.awards.find(a=>a.kind==='prediction').players[0].name,'观众')
  assert.ok(!JSON.stringify(screen).includes('guesses'))
})

test('三道全胜得特别分，并列获胜无单局 MVP，全桌平局无人猜中',()=>{
  const sweep=table(['Ac Th Qd 6s 7s 8s','Kh 5d 4h 5s 6c 7d'])
  const moment=sweep.finish().moments[0]
  assert.equal(moment.title,'三道全胜')
  assert.match(moment.text,/6 分/)
  assert.deepEqual(festivalView(sweep.room).ranking[0].breakdown,{attendance:2,win:5,mvp:2,special:1,prediction:0})
  const joint=table(['Ah Th Qd 6s 7s 8s','Ac Ts Jd 6h 7h 8h','9c 2d 4h 2s 3s 4d'])
  joint.guess(1)
  assert.deepEqual(joint.finish().winners,['甲','乙'])
  assert.equal(predictionView(joint.room,guest).hit,true)
  assert.deepEqual(joint.tv().festival.ranking.map(p=>p.points),[8,8,2,1])
  const tie=table(['Ah Th 8d 6s 7s 8s','Ac Ts 9d 6h 7h 8h'])
  tie.guess(0)
  const report=tie.finish()
  assert.match(report.title,/平局/)
  assert.match(report.events[2].text,/全桌爆牌/)
  assert.deepEqual(report.winners,[])
  assert.equal(predictionView(tie.room,guest).hit,false)
  assert.deepEqual(tie.tv().festival.ranking.map(p=>p.points),[2,2])
})

test('后道 3 分能独胜但不算三道全胜，前中道合计 3 分可以逼平后道',()=>{
  const late=table(['9c 2h 5s 6s 7s 8s','Ah 5d 4h 4s 6c 7d','Ks Th Qd 2d 2s 3h'])
  const report=late.finish()
  assert.deepEqual(report.players.map(p=>p.roundScore),[3,1,2])
  assert.equal(report.moments[0].title,'后道逆袭')
  assert.equal(festivalView(late.room).ranking[0].breakdown.special,0)
  assert.equal(late.room.party.view(late.room).players.some(p=>p.honors.includes('三道全胜')),false)
  const raceAward=late.tv().festival.awards.find(a=>a.kind==='tianji')
  assert.equal(raceAward.players.length,3)
  assert.match(raceAward.reason,/1 道/)

  const equal=table(['9c 2h 5s 6s 7s 8s','Ah Th Qd 4s 6c 7d'])
  const draw=equal.finish()
  assert.deepEqual(draw.players.map(p=>p.roundScore),[3,3])
  assert.deepEqual(draw.winners,[])
  assert.equal(draw.moments[0].title,'不分高下')
  assert.ok(festivalView(equal.room).ranking.every(p=>p.breakdown.special===0))
  assert.deepEqual(equal.tv().festival.awards.find(a=>a.kind==='tianji').players.map(p=>p.name),['乙'])
})

test('旧房间在中道后恢复，沿用原开牌时间并按新分值更新未完成的战报',()=>{
  const {room,lock,step,finish}=table()
  lock(0)
  lock(1)
  step()
  step()
  step()
  const middle=room.partyData.current.events[2]
  const at=middle.at
  middle.text='中道十点半 · 甲 得 1 分'
  delete room.game.laneValues
  room.game.phase='show'
  room.game.players[0].points=1
  game.restore(room.game,room.game.deadline)
  const report=finish()
  assert.equal(report.events.length,5)
  assert.deepEqual(report.events[2],{at,text:'中道十点半 · 甲 得 2 分'})
  assert.equal(report.players[0].roundScore,5)
})
