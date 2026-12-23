import test from 'node:test'
import assert from 'node:assert/strict'
import {create,view,act} from '../server/games/dice.js'
import {dice} from '../client/dice.js'
import {painter} from '../client/draw.js'

const noop=()=>{}
const start=n=>create(Array.from({length:n},(_,avatar)=>({id:'p'+avatar,name:'玩家'+avatar,avatar})),{},0)
function render(game,local,id=game.turnId) {
  const labels=[], actions=[], gestures={}, sounds=[]
  const ctx=new Proxy({
    fillText:s=>labels.push(s), measureText:s=>({width:s.length*13})
  },{get:(obj,key)=>obj[key]??noop})
  const ui=Object.assign(painter(ctx,{}),{
    width:296,height:514,now:1,seat:noop,reducedMotion:true,lowFx:true,
    drag:(label,x,y,w,h,gesture)=>{gestures[label]=gesture},
    sound:kind=>sounds.push(kind),
    actionClock:(x,y,w,h)=>{ui.clockRect={x,y,w,h}}
  })
  const height=dice(ui,view(game,id),id,a=>actions.push(a),local,noop,{})
  const buttons=new Map(ui.targets.map(t=>[t.label,t]))
  return {height,buttons,gestures,labels,actions,sounds,clock:ui.clockRect}
}

test('吹牛骰子 · 按住才显示，松手和取消都盖回，拖动不发指令也不改变点数',()=>{
  const game=start(4),local={}
  const original=structuredClone(game)
  const {gestures,sounds,actions}=render(game,local)
  const cup=gestures['摇骰盅']
  cup.start(60,200)
  cup.move(135,200)
  cup.end()
  assert.deepEqual(sounds,['rattle'])
  assert.ok(render(game,local).labels.includes('按住看骰'))
  for(const finish of ['end','cancel']){
    const hold=gestures['按住看骰']
    hold.start()
    assert.ok(render(game,local).labels.includes('松手盖回'))
    hold[finish]()
    assert.ok(!render(game,local).labels.includes('松手盖回'))
  }
  assert.deepEqual(game,original)
  assert.deepEqual(actions,[])
  assert.deepEqual(render(game,{},'guest').gestures,{})
})

test('吹牛骰子 · 320 像素八人桌所有叫骰和开盅操作在首屏内，时钟紧邻操作区',()=>{
  const game=start(8)
  act(game,game.turnId,{type:'bid',round:1,count:9,face:4},1)
  const {height,buttons,clock}=render(game,{})
  assert.ok(height<=514)
  assert.ok(clock.y+clock.h<=buttons.get('增加颗数').y)
  for(const [label,{x,y,w,h}] of buttons){
    assert.ok(x>=0&&y>=0&&x+w<=296&&y+h<=514,label)
  }
  assert.ok(buttons.has('开盅')&&buttons.has('叫 9 颗 5 点'))
  for(let i=1;i<=6;i++)assert.ok(buttons.has('选择 '+i+' 点'))
})

test('吹牛骰子 · 叫低点数自动提高颗数，降回上家数量时自动改到更高点，最大叫法仅能开盅',()=>{
  const game=start(2),local={}
  act(game,game.turnId,{type:'bid',round:1,count:8,face:5},1)
  render(game,local).buttons.get('选择 3 点').fn()
  const bumped=render(game,local)
  assert.ok(bumped.buttons.has('叫 9 颗 3 点'))
  bumped.buttons.get('减少颗数').fn()
  const raised=render(game,local)
  raised.buttons.get('叫 8 颗 6 点').fn()
  act(game,game.turnId,raised.actions[0],2)
  act(game,game.turnId,{type:'bid',round:1,count:10,face:6},3)
  const last=render(game,{})
  assert.ok(![...last.buttons.keys()].some(label=>label.startsWith('叫 ')))
  last.buttons.get('开盅').fn()
  act(game,game.turnId,last.actions[0],4)
  assert.equal(game.phase,'uncup')
  const caller=game.bid.id
  const waiting=render(game,{},caller)
  waiting.buttons.get('开！').fn()
  act(game,caller,waiting.actions[0],5)
  assert.equal(game.phase,'show')
})

test('八人逐盅开，点按和上滑均可，取消与下滑不误开，已开和旁观者只读',()=>{
  const game=start(8)
  act(game,game.turnId,{type:'bid',round:1,count:9,face:5},1)
  const challenger=game.turnId
  act(game,challenger,{type:'challenge',round:1},2)
  const {buttons,gestures,actions,height,clock}=render(game,{},game.bid.id)
  assert.ok(height<=514)
  const open=buttons.get('开！')
  assert.ok(open.y>=clock.y+clock.h&&open.y+open.h<=514)
  const gesture=gestures['上滑开盅']
  gesture.start(120,250)
  gesture.move(120,226)
  gesture.cancel()
  gesture.start(120,250)
  gesture.end(120,290)
  assert.deepEqual(actions,[])
  gesture.start(120,250)
  gesture.end(120,226)
  assert.deepEqual(actions,[{type:'open',round:1}])
  act(game,game.bid.id,actions[0],3)
  for(const id of ['guest',challenger,game.bid.id]){
    const {buttons,labels}=render(game,{},id)
    assert.ok(!buttons.has('开！')&&!buttons.has('上滑开盅'))
    assert.ok(labels.includes('已开 2 / 8 盅'))
    assert.ok(labels.includes('已中 '+game.openCount+' 颗'))
  }
})
