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
  return {room,tv,lock,step,finish,guess,seats}
}

test('田忌大屏按道揭晓，锁定不泄牌，已公开道也不透传私有字段或未来积分',()=>{
  const {room,tv,lock,step}=table()
  const first=room.game.players[0]
  lock(0)
  assert.deepEqual(tv().game.players.map(p=>p.done),[true,false])
  assert.ok(tv().game.players.every(p=>!('cards' in p)&&!p.lanes.length&&!p.points))
  assert.equal(canSpectateReact(room),false)
  assert.equal(nudgeTarget(room,first.id,9000),null)
  lock(1)
  assert.equal(canSpectateReact(room),true)
  const original=structuredClone(first)
  first.lanes[0].extra=secret
  first.lanes[0].cards.push(secret)
  first.lanes[0].label=secret
  first.lanes.push({cards:[secret,secret],label:secret,won:true})
  first.points=3
  const front=tv().game
  assert.deepEqual(front.players[0].lanes,[{cards:['9c'],label:'9',won:false}])
  assert.equal(front.players[0].points,0)
  front.players[0].lanes[0].cards[0]='XX'
  assert.equal(first.lanes[0].cards[0],'9c')
  Object.assign(first,original)
  for(const n of [1,2,3]){
    const view=tv().game
    assert.equal(view.revealed,n)
    assert.deepEqual(view.winnerIds,[])
    assert.deepEqual(view.players[0].lanes.flatMap(l=>l.cards),first.cards.slice(0,[0,1,3,6][n]))
    assert.ok(view.players.every(p=>!('cards' in p)&&p.lanes.length===n))
    step()
  }
  const end=tv()
  assert.deepEqual(end.game.winnerIds,[end.players[0].id])
  assert.ok(end.game.players.every(p=>!('cards' in p)))
  assert.equal(canSpectateReact(room),false)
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
  assert.deepEqual(report.players.map(p=>p.roundScore),[2,1])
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
  assert.equal(sweep.finish().moments[0].title,'三道全胜')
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
