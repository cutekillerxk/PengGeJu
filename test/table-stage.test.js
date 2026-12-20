import test from 'node:test'
import assert from 'node:assert/strict'
import {stageChange,drawStage,tokenPose} from '../client/table-stage.js'
import {scheduleReply,flushReply} from '../server/bots/personality.js'
import {persona} from '../server/bot-traits.js'
import {chooseDdzAction} from '../server/bots/ddz.js'

const lobby={code:'test',serial:1,gameId:'poker',players:[{id:'a',online:true,seated:true}]}
const guest={id:'b',online:true,seated:true}
const state={online:true,room:lobby,local:{}}

test('入座与准备只反馈一次，观战偏好、切房、减少动效和重连不播放',()=>{
  const ui={}
  const entered={...lobby,players:[...lobby.players,guest]}
  const ready={...entered,players:[...lobby.players,{...guest,ready:true}]}
  assert.equal(stageChange(ui,state,lobby,entered,1),'welcome')
  assert.equal(stageChange(ui,state,entered,ready,50),'ready')
  stageChange(ui,state,ready,ready,60)
  assert.deepEqual(ui.stage.map(s=>s.kind),['join','ready'])
  assert.equal(drawStage(ui,state,840),false)
  stageChange(ui,state,lobby,{...lobby,code:'another'},900)
  stageChange(ui,state,entered,ready,950,true)
  stageChange(ui,{...state,reducedMotion:true},lobby,entered,1050)
  assert.deepEqual(ui.stage,[])
})

function view(decision,total,ended=false){
  return {...lobby,game:{match:3,handNumber:7,phase:ended?'ended':'flop',decision,
    players:[{id:'a',total:80},{id:'b',total,cards:['private']}],
    winners:ended?[{id:'a',amount:80},{id:'b',amount:80}]:[]}}
}
test('德州按每人投入增量推筹码，先收最后跟注再分池，不携带任何底牌',()=>{
  const ui={}
  const before=view(2,40),after=view(3,80,true)
  stageChange(ui,state,before,after,100)
  assert.deepEqual(ui.stage.filter(s=>s.amount).map(s=>[s.kind,s.id,s.amount]),
    [['bet','b',40],['pot','a',80],['pot','b',80]])
  assert.ok(ui.stage[0].at<ui.stage[1].at)
  assert.ok(!JSON.stringify(ui.stage).includes('private'))
  stageChange(ui,state,after,after,200)
  assert.equal(ui.stage.length,5)
  assert.equal(drawStage(ui,{...state,modal:{type:'invite'}},250),false)
  assert.equal(ui.stage.length,0)
  stageChange(ui,state,before,view(6,110),300)
  stageChange(ui,{...state,local:{hidePoker:true}},before,after,300)
  assert.equal(ui.stage.length,0)
})
test('筹码按顺序沿弧线抵达真实座位，渲染不改动操作或计时热区',()=>{
  const from={x:10,y:35},to={x:150,y:165}
  const first=tokenPose(from,to,.25,0,5),last=tokenPose(from,to,.25,4,5)
  assert.equal(last.u,0)
  assert.ok(first.u>last.u&&first.y<from.y+(to.y-from.y)*.5)
  assert.equal(tokenPose(from,to,1,4,5).y,to.y)
  const noop=()=>{}
  let depth=0,dots=0,bounds
  const ui={screenWidth:320,safeTop:10,safeBottom:655,clockRect:{y:250},
    seats:new Map([['a',to],['b',from]]),potPoint:{x:170,y:114},targets:['跟注'],
    ctx:{save(){depth++},restore(){depth--},rect(...a){bounds=a},beginPath:noop,
      globalAlpha:1,clip:noop,scale:noop,rotate:noop,translate:noop},line:noop,icon:noop,dot(){dots++}}
  stageChange(ui,state,view(1,30),view(2,50),50)
  assert.equal(drawStage(ui,state,290),true)
  assert.deepEqual(bounds,[0,10,320,240])
  assert.ok(dots>0)
  assert.equal(depth,0)
  assert.deepEqual(ui.targets,['跟注'])
})
test('拆弹淘汰只按公开存活状态触发，救援不误报爆炸',()=>{
  const room=(alive,seq,type)=>({...lobby,gameId:'fuse',game:{seq,decision:seq,phase:seq===1?'rescue':'play',
    players:[{id:'a',alive}],lastEvent:{type,targetId:'a'}}})
  const ui={}
  assert.equal(stageChange(ui,state,room(true,1),room(false,2,'decline'),1),'pop')
  assert.equal(ui.stage[0].kind,'out')
  assert.equal(stageChange(ui,state,room(true,1),room(true,2,'rescue'),801),undefined)
  assert.equal(ui.stage[0].kind,'saved')
})
test('人机只对定向道具作延迟回应，每桌限频，换局或发送人离线后不补发',()=>{
  const frames=[]
  const sender={id:'a',client:{readyState:1,bufferedAmount:0,send:s=>frames.push(JSON.parse(s))}}
  const bot={id:'b',bot:true,avatar:1}
  const room={...view(0,10),players:[sender,bot],seats:new Set(['a','b'])}
  const msg={targetId:'b',kind:'flower'}
  scheduleReply(room,msg,sender,0)
  flushReply(room,600)
  assert.equal(frames.length,0)
  flushReply(room,persona(bot).delay)
  assert.deepEqual(frames,[{type:'react',id:'b',targetId:'a',kind:'cheer'}])
  scheduleReply(room,msg,sender,2000)
  flushReply(room,3200)
  scheduleReply(room,msg,sender,6000)
  room.serial++
  flushReply(room,7200)
  scheduleReply(room,msg,sender,9000)
  sender.client=null
  flushReply(room,10200)
  assert.equal(frames.length,1)
})
test('标准难度的主动型机器人优先出顺子，手里只剩一组则直接打完',()=>{
  const hand=Array.from({length:7},(_,id)=>({id,rank:id+3}))
  const g={turnId:'a',phase:'play',landlordId:'a',seq:1,botLevel:'normal',
    players:[{id:'a',bot:true,avatar:1},{id:'b',count:9},{id:'c',count:8}],hand,hints:[[0],[0,1,2,3,4]]}
  assert.deepEqual(chooseDdzAction(g,'a',()=>.9).ids,g.hints[1])
  g.hints.push(hand.map(c=>c.id))
  assert.deepEqual(chooseDdzAction(g,'a',()=>.9).ids,g.hints[2])
})
