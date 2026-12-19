import assert from 'node:assert/strict'
import test from 'node:test'
import * as holdEm from '../server/games/poker.js'
import * as landlord from '../server/games/ddz.js'
import {painter} from '../client/draw.js'
import {poker} from '../client/poker.js'
import {ddz} from '../client/ddz.js'
import {beginCardFrame,updateMotion} from '../client/card-motion.js'

const noop=()=>{}
const seats=n=>Array.from({length:n},(_,i)=>({id:'p'+i,name:'同桌'+i,avatar:i%8,online:true,score:i-2}))
const phones=[[296,420],[296,452],[296,514],[351,610],[366,790]]
function screen(render,width,height){
  const local={},texts=[],arcs=[],clocks=[]
  const ctx=new Proxy({
    measureText:v=>({width:String(v).length*8}),
    createLinearGradient:()=>({addColorStop:noop}),
    fillText:value=>texts.push(String(value)),arc:(...p)=>arcs.push(p),
  },{get:(obj,key)=>obj[key]??noop})
  const ui=Object.assign(painter(ctx,{}),{
    width,height,drag:noop,seat:noop,tween:1,
    clock:{active:true,seconds:13,ratio:.71},
    actionClock:(x,y,w,h,opt)=>clocks.push({x,y,w,h,opt})
  })
  function draw(g,id,now=3000){
    ui.now=now
    ui.targets=[]
    clocks.length=texts.length=arcs.length=0
    beginCardFrame(ui,now,false)
    render(ui,g,id,noop,local,noop,{react:noop},{players:g.players})
    if(!ui.clock?.active||!ui.actionClock){
      assert.equal(clocks.length,0)
      return
    }
    assert.equal(clocks.length,1)
    const {x,y,w,h,opt}=clocks[0]
    assert.ok(x>=0&&y>=0&&x+w<=width&&w>=220&&h>=32&&h<=46)
    assert.equal(!!opt?.dark,render===ddz)
    assert.ok(y+h<=height)
    for(const target of ui.targets){
      const overlap=target.x<x+w&&target.x+target.w>x&&target.y<y+h&&target.y+target.h>y
      assert.ok(!overlap,`${width}×${height} 计时条挡住了${target.label}`)
    }
  }
  function button(label){
    const t=ui.targets.find(v=>v.label===label)
    assert.ok(t,'未找到 '+label)
    return t
  }
  function action(label){
    const t=button(label),c=clocks[0]
    assert.ok(t.y>=c.y+c.h&&t.y+t.h<=height,`${width}×${height} ${label}按钮位置${t.y} 高度${t.h}`)
    return t
  }
  return {ui,local,texts,arcs,draw,button,action}
}

test('德州发牌、盖牌、记录和加注操作共用一条倒计时，小屏九人桌保留确认按钮',()=>{
  for(const dims of phones)for(const n of [2,6,9]){
    const s=holdEm.create(seats(n),{},0)
    const id=s.turnId,g=holdEm.view(s,id)
    const {ui,draw,button,action}=screen(poker,...dims)
    updateMotion(ui,null,g,0)
    draw(g,id,100)
    draw(g,id)
    action('弃牌')
    button('盖住手牌').fn()
    draw(g,id)
    button('查看手牌')
    action('加注').fn()
    draw(g,id)
    action('全下').fn()
    draw(g,id)
    action('确认全下')
    g.log=Array(12).fill('上一手行动记录')
    button('展开记录').fn()
    draw(g,id)
    action('确认全下')
    ui.clock.active=false
    draw(holdEm.view(s,'visitor'),'visitor')
  }
})

test('德州面对全下，跟注确认界面仍提供计时条，兼容旧绘制器',()=>{
  const s=holdEm.create(seats(2),{},0)
  holdEm.act(s,s.turnId,{type:'allIn'},1)
  const id=s.turnId,g=holdEm.view(s,id)
  const {ui,draw,action}=screen(poker,296,452)
  draw(g,id)
  action('全下跟注 980').fn()
  draw(g,id)
  action('确认全下')
  delete ui.actionClock
  delete ui.clock
  draw(g,id)
})

test('斗地主横竖屏发牌、叫分、收底牌、选牌、盖牌均有操作区时钟，旁观时只保留当前玩家头像进度',()=>{
  for(const dims of [...phones,[548,253],[647,295],[824,344]]){
    const s=landlord.create(seats(3),{},0)
    const id=s.turnId
    const {ui,draw,texts,arcs,button,action}=screen(ddz,...dims)
    const bid=landlord.view(s,id)
    updateMotion(ui,null,bid,0)
    draw(bid,id,300)
    draw(bid,id,1900)
    action('3分')
    assert.ok(!texts.includes('13'))
    landlord.act(s,id,{type:'bid',score:3,seq:s.seq},2)
    const g=landlord.view(s,id)
    updateMotion(ui,bid,g,2000)
    draw(g,id,2100)
    draw(g,id)
    action('提示').fn()
    draw(g,id,3200)
    action('出牌')
    button('盖住手牌').fn()
    draw(g,id,3400)
    action('查看手牌').fn()
    landlord.act(s,id,{type:'play',ids:[g.hand[0].id],seq:s.seq},3)
    draw(landlord.view(s,s.turnId),s.turnId,3600)
    action('不出')
    ui.clock.active=false
    draw(landlord.view(s,'guest'),'guest')
    assert.ok(arcs.some(v=>Math.abs(v[4]-(2*.71-.5)*Math.PI)<1e-7))
    assert.ok(texts.includes('13s'))
    delete ui.clock
    delete ui.actionClock
    draw(g,id)
  }
})
