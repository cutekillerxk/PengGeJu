import test from 'node:test'
import assert from 'node:assert/strict'
import {turnClock,timeoutText,clockCue} from '../client/turn-clock.js'

const players=[{id:'me',alive:true},{id:'other',alive:true}]
const frame={players,turnId:'me',phase:'play',deadline:30000,match:1,decision:8,canExtend:true}
function clock(id,ms,overrides={},me='me'){
  const game={...frame,...overrides}
  return turnClock(id,game,me,game.deadline-ms)
}

test('进度采用服务器实际分配的时间，重连不补满，时钟偏差不越界',()=>{
  assert.equal(clock('ddz',9000).ratio,.2)
  assert.equal(clock('fuse',6000,{clockMs:24000}).ratio,.25)
  assert.equal(clock('fuse',23000).ratio,1)
  assert.equal(clock('poker',-200).ratio,0)
  assert.equal(clock('poker',10).seconds,1)
  assert.equal(clock('poker',0).extra,0)
  assert.equal(clock('poker',10001).extra,0)
  assert.equal(clock('poker',10000).extra,15)
  assert.equal(clock('poker',2000,{canExtend:false}).extra,0)
  assert.equal(clock('uno',2000,{roundEnd:32000}).extra,2)
  const capped=clock('uno',2000,{roundEnd:30000})
  assert.equal(capped.extra,0)
  assert.match(capped.ending,/整局结算/)
  assert.equal(clock('poker',1000,{phase:'ended'}),null)
  assert.equal(turnClock('spy',null,'me',0),null)
})

test('不同操作的超时提示跟随牌局，短窗口直接进入提醒状态',()=>{
  for(const [id,opts,ending] of [
    ['fuse',{phase:'rescue',rescuerId:'me',canRescue:true},'后搭档出局'],
    ['fuse',{phase:'route'},'后随机放回'],
    ['uno',{phase:'color'},'后随机选色'],
    ['uno',{phase:'penalty'},'后接受罚摸'],
    ['uno',{phase:'drawn'},'后自动保留'],
    ['ddz',{phase:'bid'},'后自动不叫'],
    ['ddz',{lead:{}},'后自动不出'],
    ['ddz',{},'后出最小单牌'],
    ['poker',{legal:{check:true}},'后自动过牌'],
    ['poker',{legal:{call:20}},'后自动弃牌'],
    ['spy',{phase:'vote',turnId:null},'后结束投票'],
  ])assert.equal(clock(id,2500,opts).ending,ending)
  assert.equal(clock('uno',7950,{phase:'penalty'}).warn,true)
  assert.equal(clock('fuse',7001).warn,false)
  assert.equal(clock('fuse',7000).warn,true)
  assert.equal(clock('ddz',10001).warn,false)
  assert.equal(clock('ddz',3001).hot,false)
  assert.equal(clock('ddz',3000).hot,true)
})

test('只对有权操作的人给强提醒，抓漏报是自选动作',()=>{
  const rescue={phase:'rescue',rescuerId:'other'}
  assert.equal(clock('fuse',4000,rescue).active,false)
  assert.equal(clock('fuse',4000,rescue,'other').active,false)
  assert.equal(clock('fuse',4000,{...rescue,canRescue:true},'other').active,true)
  assert.equal(clock('spy',4000,{phase:'vote',turnId:null,players:[{...players[0],voted:true}]}).active,false)
  assert.equal(clock('spy',4000,{phase:'reveal',turnId:null,players:[{...players[0],confirmed:true}]}).active,false)
  const opts={phase:'uno',canCatch:true,canExtend:false}
  const state={}
  assert.equal(clock('uno',1900,opts,'viewer').active,false)
  const catchCue=clockCue(state,clock('uno',1900,opts,'other'))
  assert.ok(catchCue.sound&&!catchCue.buzz)
  assert.equal(clockCue(state,clock('uno',900,opts,'other')),null)
  assert.equal(clockCue({},clock('uno',2000,{phase:'uno'})).sound,'urgent')
})

test('跳帧、切后台、同次抽牌用技能均不会补播一串倒数声',()=>{
  const state={}
  const step=(ms,opts,silent)=>clockCue(state,clock('fuse',ms,{turn:1,...opts}),silent)
  assert.ok(step(12000).buzz)
  assert.equal(step(4200).sound,'urgent')
  assert.equal(step(4100),null)
  assert.equal(step(2800).sound,'tick')
  assert.equal(step(2700),null)
  assert.equal(step(800,{},true),null)
  assert.equal(step(700),null)
  const more={decision:9,deadline:35500,clockMs:25500}
  assert.equal(step(6000,more),null)
  assert.equal(step(1900,more).sound,'tick')
  assert.equal(step(0,more),null)
  assert.ok(step(20000,{turn:2}).buzz)
})

test('只有服务器确认的相邻超时才提示结果，换局、重连和旁观不推断超时',()=>{
  const next={...frame,turnId:'other',decision:9,expired:true}
  assert.equal(timeoutText('ddz',frame,next,'me'),'已出最小单牌')
  assert.equal(timeoutText('ddz',frame,next,'other'),'')
  for(const override of [{match:2},{decision:10},{decision:8},{expired:false}])
    assert.equal(timeoutText('ddz',frame,{...next,...override},'me'),'')
  assert.equal(timeoutText('fuse',frame,{...next,lastEvent:{type:'draw',alarm:true}},'me'),'自动抽到炸弹')
  assert.equal(timeoutText('uno',frame,{...next,lastEvent:{type:'draw'}},'me'),'已自动摸牌')
  assert.equal(timeoutText('uno',frame,{...next,endReason:'time'},'me'),'时间到，整局结算')
  assert.equal(timeoutText('uno',{...frame,phase:'uno'},next,'me'),'补报窗口结束')
})
