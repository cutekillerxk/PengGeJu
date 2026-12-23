import assert from 'node:assert/strict'
import test from 'node:test'
import {painter} from '../client/draw.js'
import {spy} from '../client/spy.js'
import {sync} from '../client/sync.js'
import {dice} from '../client/dice.js'
import {sketch} from '../client/sketch.js'

const noop=()=>{}
const people=n=>Array.from({length:n},(_,i)=>({
  id:'p'+i,name:i<2?'团建小队资深摄影师'+(i?'乙':'甲'):'小桃'+i,
  avatar:i%8,alive:true,online:true,done:false,hits:0,points:0,score:0
}))

// 320 × 568 phone, after outer margins and a single table header.
function render(draw,g,local={},id='p0',options={}){
  const labels=[],clocks=[],actions=[],gestures=new Map()
  const ctx=new Proxy({
    globalAlpha:1,fillText:t=>labels.push(t),
    measureText(t){
      const size=Number(this.font.match(/([0-9.]+)px/)[1])
      return {width:[...t].reduce((w,c)=>w+size*(c===' '?.27:c.codePointAt(0)<128?.55:1),0)}
    }
  },{get:(obj,key)=>obj[key]??noop})
  const ui=Object.assign(painter(ctx,{}),{
    width:296,height:514,now:10,seat:noop,tween:1,reducedMotion:true,...options,
    drag(label,x,y,w,h,handler){gestures.set(label,handler)},
    clock:{active:true},actionClock:(x,y,w,h)=>clocks.push({y,h})
  })
  const game={match:1,deadline:18000,round:1,total:5,winnerIds:[],...g}
  draw(ui,game,id,action=>actions.push(action),local,noop,{},{players:game.players})
  const buttons=new Map(ui.targets.map(t=>[t.label,t]))
  function check(label){
    const t=buttons.get(label)
    assert.ok(t,label)
    assert.equal(clocks.length,1)
    assert.ok(clocks[0].y+clocks[0].h<=t.y)
    assert.ok(t.y+t.h<=ui.height,label+' 超出首屏')
  }
  return {labels,buttons,actions,check,gestures}
}

test('卧底按住查看离开立即盖词，结束可手翻身份或自动揭晓，不阻止结算',()=>{
  const players=people(3)
  const g={phase:'reveal',players,spyCount:1,word:'保密词',turnId:null,candidateIds:players.map(p=>p.id)}
  const local={}
  const press=render(spy,g,local).gestures.get('查看我的词语')
  press.start()
  assert.ok(render(spy,g,local).labels.includes(g.word))
  press.move(0,0)
  assert.ok(!render(spy,g,local).labels.includes(g.word))
  press.cancel()
  const show=(now)=>render(spy,g,local,'p0',{now,reducedMotion:false})
  for(const tap of [false,true]){
    g.phase='vote'
    show(0)
    Object.assign(g,{phase:'ended',winner:'civilian',spyWord:'甲',civilianWord:'乙',message:'投票结束'})
    const covered=show(100)
    assert.ok(covered.buttons.has('翻开身份牌'))
    assert.ok(!covered.labels.includes('甲'))
    if(tap)covered.buttons.get('翻开身份牌').fn()
    const revealed=show(tap?620:2200)
    assert.ok(revealed.labels.includes('甲'))
    assert.deepEqual(revealed.actions,[])
  }
})

test('默契全员预测完可主动开票，下一题始终可点，匿名局不暴露同答案的玩家',()=>{
  for(const anonymous of [false,true]){
    const players=people(3)
    const g={phase:'result',mode:'poll',anonymous,players,question:'选哪个',options:['甲','乙'],
      mine:{answer:0,guess:0},result:{votes:3,counts:[2,1],leading:[0]}}
    if(!anonymous)players.forEach((p,i)=>p.answer=i%2)
    const local={}
    const show=now=>render(sync,g,local,'p0',{now,reducedMotion:false,motion:{old:{phase:'predict'},elapsed:now}})
    const start=show(0)
    assert.ok(start.buttons.has('下一题'))
    start.buttons.get('揭晓票数').fn()
    const revealed=show(640)
    assert.ok(revealed.labels.includes('2 票'))
    assert.equal(revealed.buttons.has('查看 A 的同桌'),!anonymous)
    assert.deepEqual(start.actions,[])
    revealed.buttons.get('下一题').fn()
    assert.deepEqual(revealed.actions,[{type:'result',round:1}])
    const pending=render(sync,g,{},'p0',{now:0,reducedMotion:false,motion:{old:{phase:'predict'}}})
    assert.ok(pending.buttons.has('揭晓票数'))
  }
})

test('多人投票保留同前缀昵称的尾字，选中后才可确认，词语始终盖住',()=>{
  const players=people(12)
  const g={phase:'vote',players,spyCount:2,word:'保密',turnId:null,candidateIds:players.map(p=>p.id)}
  const local={}
  const first=render(spy,g,local)
  assert.ok(first.labels.some(label=>label.endsWith('师乙')))
  assert.ok(!first.labels.includes('保密'))
  const name=players[1].name
  first.buttons.get('选择'+name).fn()
  const next=render(spy,g,local)
  next.check('确认投给 '+name)
  assert.ok(!next.labels.includes('保密'))
  next.buttons.get('确认投给 '+name).fn()
  assert.deepEqual(next.actions,[{type:'vote',targetId:'p1'}])
})

test('陪练当前发言只展示一份，发言结束后仍能从记录中找到',()=>{
  const players=people(5)
  players[1].bot=true
  const clue='它是白色的'
  const g={phase:'speak',practice:true,players,turnId:'p1',spyCount:1,spoken:true,
    candidateIds:players.map(p=>p.id),clues:[{id:'p1',round:1,text:clue}]}
  assert.equal(render(spy,g).labels.filter(label=>label===clue).length,1)
  g.turnId='p2'
  assert.ok(render(spy,g).labels.includes(clue))
})

test('默契 12 人长题干和十字昵称能区分，确认键与倒计时同屏',()=>{
  const players=people(12)
  const question='谁最有可能在一场热热闹闹的聚会后第二天早上准时起床准备早餐呢'
  for(const phase of ['answer','predict']){
    const g={phase,mode:'people',question,players,options:players.map(p=>p.name),anonymous:true}
    const local={}
    const first=render(sync,g,local)
    const copy=first.labels.join('')
    for(const label of [question,players[0].name,players[1].name])assert.ok(copy.includes(label))
    first.buttons.get((phase==='answer'?'选择 B ':'预测 B ')+players[1].name).fn()
    const selected=render(sync,g,local)
    selected.check(phase==='answer'?'锁定答案':'锁定预测')
  }
})

test('默契人数不足跳过时，不能把保密的答案标成未投票',()=>{
  const g={phase:'result',mode:'poll',question:'选哪个',options:['甲','乙'],
    players:people(3),anonymous:false,result:{votes:1,counts:[0,0],leading:[]}}
  const {labels}=render(sync,g)
  assert.ok(!labels.includes('未投票'))
  assert.ok(labels.some(t=>t.includes('本题跳过')))
})

test('吹牛骰子旁观不出现看骰操作，最新叫点只显示一次，上一家之外的记录可见',()=>{
  const players=people(8)
  players[1].lastBid={count:12,face:2}
  players[2].lastBid={count:11,face:5}
  const g={players,phase:'bid',turnId:'p0',bid:{id:'p1',...players[1].lastBid},wild:true}
  const watcher=render(dice,g,{},'guest')
  assert.equal(watcher.labels.filter(label=>label==='12 颗 2 点').length,1)
  assert.ok(watcher.labels.includes('11 颗 5 点'))
  assert.ok(!watcher.buttons.has('按住看骰'))
  const mine=render(dice,{...g,mine:[2,3,1,1,4]})
  mine.check('开盅')
  mine.check('叫 12 颗 3 点')
})

test('画手得分后隐藏画词仍可落笔，猜中者只看到一处本题奖励及保密提示',()=>{
  const players=people(3)
  players[0].gain=1
  Object.assign(players[1],{gain:3,solved:true,done:true})
  const g={players,phase:'draw',turnId:'p0',word:'冰糖葫芦',ink:'',rev:0,category:'美食',length:4}
  const local={}
  const artist=render(sketch,g,local)
  assert.ok(artist.labels.includes(g.word))
  artist.buttons.get('隐藏画词').fn()
  const hidden=render(sketch,g,local)
  assert.ok(hidden.labels.includes('画手 +1')&&!hidden.labels.includes(g.word))
  assert.ok(hidden.buttons.has('画板')&&hidden.buttons.has('点开看词'))
  const solved=render(sketch,{...g,word:undefined},{},'p1')
  assert.ok(solved.labels.includes('猜中 +3'))
  assert.ok(solved.labels.some(t=>t.includes('先保密')))
  assert.ok(!solved.labels.some(t=>t.includes('本题 +3')))
})
