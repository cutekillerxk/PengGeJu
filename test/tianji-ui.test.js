import test from 'node:test'
import assert from 'node:assert/strict'
import {create,view,act,tick} from '../server/games/tianji.js'
import {painter} from '../client/draw.js'
import {tianji} from '../client/tianji.js'

const noop=()=>{}
const hand=['Ah','Td','Js','3d','4d','5d']
function start(n=8){
  const players=Array.from({length:n},(_,avatar)=>({id:'p'+avatar,name:'玩家'+avatar,avatar}))
  const game=create(players,{},0)
  game.players[0].cards=[...hand]
  return game
}

function render(game,local={},options={}){
  const {me='p0',width=296,height=514,reducedMotion=true,match=1}=options
  const labels=[],actions=[],reacted=[],gestures=new Map()
  const ctx=new Proxy({
    fillText:s=>labels.push(s),measureText:s=>({width:s.length*9})
  },{get:(obj,key)=>obj[key]??noop})
  const ui=Object.assign(painter(ctx,{}),{
    width,height,now:1,reducedMotion,allowReact:true,
    drag:(label,x,y,w,h,handlers)=>gestures.set(label,handlers),
    actionClock:(x,y,w,h)=>{ui.clockRect={x,y,w,h}}
  })
  const g={...view(game,me),match}
  const used=tianji(ui,g,me,a=>actions.push(a),local,noop,{react:id=>reacted.push(id)})
  const buttons=new Map(ui.targets.map(t=>[t.label,t]))
  const tap=label=>buttons.get(label).fn()
  const pos=i=>{
    const {x,y,w,h}=buttons.get('选牌 '+i)
    return [x+w/2,y+h/2]
  }
  return {used,buttons,tap,pos,gestures,labels,actions,reacted,clock:ui.clockRect,animating:ui.animating}
}

test('田忌赛马 · 预览跟随排阵，连续交换后旧回包不能覆盖最新草稿，锁定发送最终六张',()=>{
  const game=start(),local={}
  const first=render(game,local)
  assert.ok(first.labels.includes('10.5 点')&&first.labels.includes('同花顺'))
  first.tap('选牌 1')
  first.tap('选牌 2')
  const second=render(game,local)
  assert.ok(second.labels.includes('1.5 点'))
  second.tap('选牌 3')
  second.tap('选牌 6')
  act(game,'p0',first.actions[0],1)
  const third=render(game,local)
  assert.ok(third.labels.includes('6 点'))
  third.tap('锁定排阵')
  third.tap('锁定排阵')
  assert.deepEqual(third.actions,[{type:'lock',cards:['Td','Ah','5d','3d','4d','Js']}])
  act(game,'p0',second.actions[0],2)
  act(game,'p0',third.actions[0],3)
  const locked=render(game,local)
  assert.equal(locked.gestures.size,0)
  assert.equal(locked.clock,undefined)
  assert.ok(locked.labels.includes('等待其他玩家锁定'))
  const next=render(start(),local,{match:2})
  assert.ok(next.buttons.has('锁定排阵')&&next.labels.includes('10.5 点'))
})

test('田忌赛马 · 连续交换再复原，发牌顺序与新草稿相同时也不回滚',()=>{
  const game=start(2),local={}
  const first=render(game,local)
  for(let n=0;n<2;n++){
    first.tap('选牌 1')
    first.tap('选牌 2')
    render(game,local)
  }
  act(game,'p0',first.actions[0],1)
  const latest=render(game,local)
  latest.tap('锁定排阵')
  assert.deepEqual(latest.actions[0].cards,hand)
  assert.ok(render(game,{}).labels.includes('1.5 点'))
})

test('田忌赛马 · 拖动跨道交换，取消和丢到空白不发动作，超时亮出最后保存的牌',()=>{
  const game=start(2),local={}
  const {gestures,pos,actions}=render(game,local)
  const card=gestures.get('选牌 1')
  card.start(...pos(1))
  card.move(...pos(5))
  card.cancel()
  card.start(...pos(1))
  card.move(5,5)
  card.end(5,5)
  assert.deepEqual(actions,[])
  card.start(...pos(1))
  card.move(...pos(5))
  card.end(...pos(5))
  assert.deepEqual(actions,[{type:'arrange',cards:['4d','Td','Js','3d','Ah','5d']}])
  act(game,'p0',actions[0],1)
  tick(game,game.deadline)
  assert.deepEqual(game.players[0].lanes[0].cards,['4d'])
  assert.equal(card.continues({...view(game,'p0'),match:1}),false)
})

test('田忌赛马 · 盖牌立即隐藏牌面、预览和排阵操作，观战端不能翻看私牌',()=>{
  const game=start(2),local={}
  const initial=render(game,local)
  initial.tap('选牌 6')
  initial.tap('盖住手牌')
  const hidden=render(game,local)
  const guest=render(game,local,{me:'watch'})
  assert.ok(guest.used+52<=514,'观战时为上桌与预测控件留出首屏空间')
  for(const frame of [hidden,guest]){
    assert.ok(!frame.labels.some(t=>['A','10','J','10.5 点','同花顺'].includes(t)))
    assert.ok(!frame.buttons.has('锁定排阵'))
    assert.equal(frame.gestures.size,0)
  }
  assert.ok(!guest.buttons.has('查看手牌'))
  hidden.tap('查看手牌')
  assert.ok(render(game,local).labels.includes('同花顺'))
})

test('田忌赛马 · 八人手机首屏保留六个换牌触点、头像互动与操作区倒计时',()=>{
  for(const [width,height] of [[296,460],[296,514],[366,790],[520,880]]){
    const {used,buttons,gestures,tap,reacted,clock,animating}=render(start(),{},{width,height})
    assert.ok(used<=height)
    assert.equal(gestures.size,6)
    assert.ok(clock.y+clock.h<=buttons.get('锁定排阵').y)
    for(const [label,{x,y,w,h}] of buttons){
      assert.ok(x>=0&&y>=0&&x+w<=width&&y+h<=height&&w>=32&&h>=32,label)
    }
    tap('互动 玩家7')
    assert.deepEqual(reacted,['p7'])
    assert.ok(!animating)
  }
  assert.ok(render(start(),{},{reducedMotion:false}).animating)
})

test('田忌赛马 · 逐道揭晓只画公开牌，减弱动效直接显示，结算时全员六张可复盘',()=>{
  const game=start(2),local={}
  game.players[1].cards=['2s','Kh','Qd','7h','7d','7c']
  for(let reveal=1;reveal<=4;reveal++){
    tick(game,game.deadline)
    const {labels,gestures,buttons,animating}=render(game,local,{me:'watch'})
    assert.equal(gestures.size,0)
    assert.ok(!buttons.has('锁定排阵'))
    assert.ok(!animating)
    assert.ok(labels.includes('A'))
    assert.equal(labels.includes('10.5 点'),reveal>=2)
    assert.equal(labels.includes('豹子'),reveal>=3)
    assert.equal(labels.includes('同花顺'),reveal>=3)
    if(reveal<4)assert.ok(render(game,{},{reducedMotion:false}).animating)
    else assert.ok(labels.includes('已完赛'))
  }
})
