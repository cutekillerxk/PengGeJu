import test from 'node:test'
import assert from 'node:assert/strict'
import {create,view,act} from '../server/games/fuse.js'
import {fuseFrame} from '../client/fuse-physical.js'
import {fuse} from '../client/fuse.js'
import {painter} from '../client/draw.js'
import {updateMotion,beginCardFrame} from '../client/card-motion.js'

const players=['a','b','c','d'].map((id,avatar)=>({id,name:id,avatar}))
const pose=x=>({x,y:500,w:65,h:81})
function start(){
  const s=create(players,{},0)
  s.players[0].hand=['kit','scan','skip','skip']
  s.players[2].hand=['kit','scan','shuffle','reverse']
  return s
}
function render(ui,g,id='a',locked=false){
  const seen=[]
  const noop=()=>{}
  const ctx=new Proxy({fillText:v=>seen.push(v),measureText:v=>({width:String(v).length*11})},
    {get:(obj,key)=>obj[key]??noop})
  const u=Object.assign(painter(ctx,{}),ui,{width:296,height:514,now:1,seats:new Map()})
  u.seat=(id,x,y)=>u.seats.set(id,{x,y})
  const height=fuse(u,g,id,noop,{hideFuse:locked},noop,{})
  assert.ok(height<=514)
  return {seen,buttons:u.targets.map(v=>v.label),slots:u.slots}
}

test('首发从零开始，手牌到位才可点，同名卡落在相同槽位后才叠到第二张',()=>{
  const g=view(start(),'a'),ui={}
  updateMotion(ui,null,g,0,false)
  const {starts,flight}=ui.motion
  const at=i=>starts.get('a')[i]+flight
  beginCardFrame(ui,0,false)
  const none=render(ui,g)
  assert.ok(!none.buttons.some(label=>label.startsWith('手牌 ')))
  assert.equal(fuseFrame(ui,g,'a',true).count(g.players[0]),0)
  beginCardFrame(ui,at(2)+1,false)
  const three=render(ui,g)
  assert.ok(three.buttons.includes('手牌 跳过'))
  assert.ok(!three.seen.includes('×2'))
  const frame=fuseFrame(ui,g,'a',true)
  assert.equal(frame.count(g.players[0]),3)
  assert.ok(frame.flights.some(v=>v.to==='a:skip'&&v.kind==='skip'))
  assert.ok(frame.flights.filter(v=>['b','d'].includes(v.to)).every(v=>!v.kind))
  beginCardFrame(ui,at(3)+1,false)
  const four=render(ui,g)
  assert.equal(fuseFrame(ui,g,'a',true).count(g.players[0]),4)
  assert.equal(four.buttons.filter(v=>v==='手牌 跳过').length,1)
  assert.ok(four.seen.includes('×2'))
  assert.deepEqual(three.slots.get('a:skip'),four.slots.get('a:skip'))
})

test('抽牌从牌堆进入实际槽，搭档同步，观众和盖牌始终只见未翻开的牌背',()=>{
  const s=start()
  s.deck.unshift('skip')
  const old=view(s,'a')
  act(s,'a',{type:'draw',seq:0},1)
  for(const [id,open] of [['a',true],['c',true],['guest',false],['a',false]]){
    const g=view(s,id)
    const ui={motion:{old,elapsed:600,duration:900}}
    const frame=fuseFrame(ui,g,id,open)
    assert.equal(frame.count(g.players[0]),4)
    assert.equal(frame.flights[0].from,'stock')
    assert.equal(frame.flights[0].to,open?'a:skip':'a')
    assert.equal(frame.flights[0].kind,open?'skip':null)
    const mid=render(ui,g,id,!open)
    assert.equal(mid.slots.has('a:skip'),open)
    if(!open)assert.ok(!mid.seen.includes('跳过'))
    ui.motion.elapsed=830
    const landed=fuseFrame(ui,g,id,open)
    assert.equal(landed.count(g.players[0]),5)
    assert.equal(landed.flights.length,0)
    assert.equal(landed.drawn,open?'skip':null)
  }
})

test('已打出的牌从原位置离手，余牌按原槽滑移，查看只翻给同队',()=>{
  const s=start(),old=view(s,'a')
  act(s,'a',{type:'scan',seq:0},1)
  const g=view(s,'a')
  const oldSlots=new Map([['a:scan',pose(50)],['a:skip',pose(100)]])
  const ui={motion:{old,elapsed:180,duration:900,oldSlots}}
  const f=fuseFrame(ui,g,'a',true)
  assert.equal(f.shown,false)
  assert.equal(f.flights[0].from,'a:scan')
  assert.equal(f.flights[0].to,'pile')
  const x=f.place('a','skip',pose(70),2).at.x
  assert.ok(x>70&&x<100)
  ui.motion.elapsed=550
  assert.ok(fuseFrame(ui,g,'a',true).flights.some(v=>v.from==='stock'&&v.to==='peek0'))
  assert.deepEqual(fuseFrame(ui,g,'a',false).peek,[])
  assert.equal(fuseFrame(ui,view(s,'guest'),'guest',false).flights.length,0)
  ui.reducedMotion=true
  const quiet=fuseFrame(ui,g,'a',true)
  assert.equal(quiet.flights.length,0)
  assert.equal(quiet.place('a','skip',pose(70),2).at.x,70)
})

test('赠送两张同名牌时，一张去桌面一张进搭档手牌，旁观者不知道送了什么',()=>{
  const s=start()
  s.players[0].hand=['gift','gift','kit']
  const old=view(s,'a')
  act(s,'a',{type:'gift',card:'gift',seq:0},1)
  const ui={motion:{old,elapsed:300,duration:900}}
  const f=fuseFrame(ui,view(s,'a'),'a',true)
  assert.deepEqual(f.flights.map(v=>[v.from,v.to]),[['a:gift','pile'],['a:gift','c:gift']])
  assert.equal(f.count(view(s,'a').players[2]),4)
  const other=fuseFrame(ui,view(s,'b'),'b',true)
  assert.ok(other.flights.some(v=>v.from==='a'&&v.to==='c'&&!v.kind))
})

test('触雷后先抽炸弹再消耗拆弹牌，放回时卡背朝上且不暴露具体位置',()=>{
  const s=start(),old=view(s,'a')
  s.deck[0]='alarm'
  act(s,'a',{type:'draw',seq:0},1)
  const g=view(s,'a')
  const ui={motion:{old,elapsed:160,duration:900}}
  const early=fuseFrame(ui,g,'a',true)
  assert.equal(early.flights[0].kind,'alarm')
  assert.equal(early.count(g.players[0]),4)
  ui.motion.elapsed=480
  assert.equal(fuseFrame(ui,g,'a',true).flights[0].from,'a:kit')
  act(s,'a',{type:'route',slot:'middle',seq:1},2)
  ui.motion.old=g
  const returned=fuseFrame(ui,view(s,'b'),'b',true)
  assert.equal(returned.flights[0].to,'stock')
  assert.equal(returned.flights[0].flip,-1)
})
