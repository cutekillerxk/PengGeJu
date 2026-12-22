import test from 'node:test'
import assert from 'node:assert/strict'
import { gameSpecs } from '../server/game-specs.js'
import { games } from '../server/game-registry.js'
import { clearPoll, nextPlan } from '../server/next-round.js'
import { festivalRequest, festivalView, checkStage, beginStage, completeStage } from '../server/festival.js'

function setup(n, ids=gameSpecs.map(game=>game.id)){
  const players=Array.from({length:n},(_,i)=>({id:'p'+i,client:{},avatar:i%8,name:'朋友'+i,order:i+1,ready:true}))
  const room={hostId:'p0',players,serial:0,settingsVersion:0,nextIds:ids,gameId:'uno'}
  const view=()=>festivalView(room,nextPlan(room,games))
  const command=(action,options={},player=players[0])=>{
    const target=festivalRequest(room,player,{action,revision:room.festivalRevision||0,serial:room.serial,settingsVersion:room.settingsVersion,...options})
    if(target){
      // Production changeGame always resets the poll when it enters the lobby.
      clearPoll(room)
      Object.assign(room,{game:null,match:null,gameId:target})
    }
  }
  return {room,view,command}
}

test('推荐和随机模式遵循真实座位，六人避开三人桌、单数避开双人分组，满员优先全员同玩',()=>{
  for(const [n,valid] of [[2,['uno','poker','dice','sketch','tianji']],[5,['uno','poker','spy','sync','dice','sketch','tianji']],
    [6,['uno','poker','spy','sync','fuse','dice','sketch','tianji']],[12,['spy','sync','sketch']]]){
    const {view,command}=setup(n)
    const distinct=Math.min(7,valid.length)
    assert.equal(view().phase,'free')
    assert.equal(new Set(view().suggested).size,distinct)
    assert.ok(view().suggested.every(id=>valid.includes(id)))
    command('begin',{mode:'random',length:7})
    const {plan}=view()
    assert.equal(plan.length,7)
    assert.ok(plan.every((id,i)=>valid.includes(id)&&plan[i-1]!==id))
    assert.equal(new Set(plan.slice(0,distinct)).size,distinct)
    command('shuffle')
    assert.notEqual(view().plan[0],plan[0])
  }
})

test('仅房主能定制可用赛程，拒绝重复、无效、超长、过时和局中变动',()=>{
  const {room,view,command}=setup(3,['uno','ddz'])
  const args={mode:'league',length:3}
  room.nextVotes=new Map([['p0','uno']])
  assert.throws(()=>command('begin',args,room.players[1]),/房主/)
  for(const bad of [{mode:'bad'},{length:4},{plan:['ddz']},{plan:['uno','spy','ddz']},{plan:[{},null,null]}])
    assert.throws(()=>command('begin',{...args,...bad}))
  assert.equal(room.nextVotes.size,1)
  command('begin',args)
  assert.equal(room.nextVotes,undefined)
  assert.equal(view().phase,'ready')
  assert.throws(()=>command('begin',args),/已有/)
  for(const bad of [{serial:1},{settingsVersion:0},{revision:0}])
    assert.throws(()=>command('replace',{gameId:'ddz',...bad}),/更新/)
  assert.throws(()=>command('shuffle'),/随机/)
  assert.throws(()=>command('finish'),/完成/)
  assert.throws(()=>command('advance'),/完成/)
  assert.equal(view().revision,1)
  command('replace',{gameId:'ddz'})
  assert.equal(room.gameId,'ddz')
  for(let i=0;i<6;i++)command('add',{gameId:'uno'})
  assert.throws(()=>command('add',{gameId:'uno'}),/9/)
  room.game={phase:'play'}
  assert.equal(view().phase,'live')
  for(const action of ['skip','finish','replace','free','add'])assert.throws(()=>command(action),/本局/)
  room.game=null
  for(let i=0;i<8;i++)command('skip')
  assert.throws(()=>command('skip'),/完成/)
  assert.equal(view().round,9)
  assert.deepEqual(view().skipped,[1,2,3,4,5,6,7,8])
  command('free')
  assert.equal(view().phase,'free')
  assert.equal(view().completed,0)
  assert.equal(setup(3,['uno']).view(),undefined)
})

test('被取消、未结清、失效和更早的牌局不能消耗轮次；每轮一次有效结算，私人字段不进入大屏',()=>{
  const {room,view,command}=setup(3)
  command('begin',{mode:'league',length:3,plan:['uno','spy','uno']})
  const seats=room.players.map(p=>({...p,uid:'private-'+p.id,honors:new Set()}))
  room.match={id:'deal-old'}
  beginStage(room)
  room.match={id:'deal-new'}
  beginStage(room)
  const hand={id:room.match.id,gameId:'uno',seats:new Map(seats.map(p=>[p.id,p]))}
  const players=seats.map((p,i)=>({...p,won:i===0}))
  room.game={players,phase:'ended',voided:true}
  completeStage(room,hand,players)
  room.game.voided=false
  completeStage(room,{...hand,id:'deal-old'},players)
  assert.equal(view().completed,0)
  completeStage(room,hand,players)
  completeStage(room,hand,players)
  assert.equal(view().completed,1)
  assert.throws(()=>checkStage(room),/下一轮/)
  assert.equal(view().phase,'between')
  assert.deepEqual(view().ranking.map(p=>p.points),[9,2,2])
  command('advance')
  assert.equal(room.gameId,'spy')
  command('skip')
  command('skip')
  assert.equal(view().phase,'awards')
  const stage=festivalView(room,null,id=>'s'+id[1])
  assert.deepEqual(stage.skipped,[2,3])
  assert.equal(stage.awards[0].players[0].id,'s0')
  assert.doesNotMatch(JSON.stringify(stage),/private-|deal-new|p0|breakdown/)
  assert.throws(()=>checkStage(room),/颁奖/)
  command('free')
  command('begin',{mode:'league',length:3})
  assert.deepEqual(view().ranking,[])
})
