import test from 'node:test'
import assert from 'node:assert/strict'
import * as engine from '../server/games/ddz.js'
import {ddz} from '../client/ddz.js'
import {painter} from '../client/draw.js'
import {beginCardFrame,updateMotion} from '../client/card-motion.js'

const noop=()=>{}
const players=['a','b','c'].map((id,avatar)=>({id,name:id,avatar,online:true}))
function desk(width=366,height=790){
  const state=engine.create(players,{},0)
  const id=state.turnId
  const points=[]
  const ctx=new Proxy({
    measureText:v=>({width:String(v).length*10}),
    translate:(x,y)=>points.push([x,y]),
    createLinearGradient:()=>({addColorStop:noop})
  },{get:(o,k)=>o[k]??noop})
  const ui=Object.assign(painter(ctx,{}),{width,height,drag:noop,seat:noop})
  const local={}
  let g
  function send(now,action){
    if(action)engine.act(state,id,{...action,seq:state.seq},now)
    const next=engine.view(state,id)
    updateMotion(ui,g,next,now)
    g=next
    return next
  }
  function draw(now){
    points.length=0
    ui.targets=[]
    ui.now=now
    beginCardFrame(ui,now,ui.reducedMotion)
    ddz(ui,g,id,noop,local,noop,{}, {players})
    return ui.targets.filter(v=>v.label.startsWith('选牌 '))
  }
  return {ui,local,points,send,draw}
}

test('斗地主逐张入手，可点的牌数和实际牌槽一致，地主三张底牌依次合入',()=>{
  for(const dims of [[296,514],[366,790],[824,344]]){
    const {ui,draw,send}=desk(...dims)
    send(0)
    assert.equal(draw(0).length,0)
    for(let i=0;i<17;i++){
      const n=draw(335+57+i*85.2).length
      assert.equal(n,i+1)
      assert.equal(ui.slots.size,n)
    }
    assert.equal(draw(1800).length,17)
    const g=send(1900,{type:'bid',score:3})
    assert.equal(draw(2280).length,17)
    for(let i=0;i<3;i++){
      assert.equal(draw(2401+80*i).length,18+i)
      assert.ok(ui.slots.has(g.bottom[i].id))
    }
    assert.equal(draw(2850).length,20)
  }
})

test('出对子从两张牌抬起后的位置起飞，余牌只画一次，盖牌后不可选',()=>{
  const {ui,local,points,send,draw}=desk()
  send(0)
  draw(2000)
  const g=send(2100,{type:'bid',score:3})
  draw(3100)
  const i=g.hand.findIndex((c,j)=>g.hand[j+1]?.rank===c.rank)
  const ids=g.hand.slice(i,i+2).map(c=>c.id)
  const y=ui.slots.get(ids[0]).y
  local.selected=ids
  draw(3120)
  draw(3240)
  const origins=ids.map(id=>ui.slots.get(id))
  assert.ok(origins[0].y<y)
  send(3300,{type:'play',ids})
  draw(3300)
  assert.equal(ui.slots.size,18)
  assert.ok(ids.every(id=>!ui.slots.has(id)))
  for(const origin of origins)assert.ok(points.some(([x,y])=>x===origin.x&&y===origin.y))
  assert.equal(draw(3800).length,18)
  local.hideDdz=true
  assert.equal(draw(3801).length,0)
  assert.equal(ui.slots.size,0)
})

test('减弱动效在收包首帧直接完成发牌，保留手动选牌',()=>{
  const {ui,send,draw}=desk()
  ui.reducedMotion=true
  send(0)
  assert.equal(draw(0).length,17)
  assert.equal(ui.motion,null)
})
