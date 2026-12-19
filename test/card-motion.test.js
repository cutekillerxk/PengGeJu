import test from 'node:test'
import assert from 'node:assert/strict'
import {beginCardFrame,updateMotion,clearMotion} from '../client/card-motion.js'
import {dealAt,path,paintCard} from '../client/physical.js'

const state=(counts,more={})=>({
  match:7,phase:'play',decision:0,seq:0,
  players:counts.map((count,i)=>({id:'p'+i,count})),...more
})
test('五种牌桌发牌以每张每座为单位，含开局额外两张，不依赖帧数',()=>{
  for(const [g,counts] of [
    [state([17,17,17],{redeals:0}),[17,17,17]],
    [state([7,9,7,7]),[7,9,7,7]],
    [state(Array(10).fill(4)),Array(10).fill(4)],
    [state([null,null,null],{board:[],smallBlindId:'p1'}),[2,2,2]],
    [state([null,null,null,null],{phase:'reveal'}),[1,1,1,1]]
  ]){
    const ui={}
    updateMotion(ui,null,g,10)
    const m=ui.motion
    assert.equal(m.deal,true)
    const starts=[...m.starts.values()].flat()
    assert.equal(new Set(starts).size,counts.reduce((a,b)=>a+b))
    if(g.board)assert.equal(m.starts.get('p1')[0],0)
    for(let j=0;j<counts.length;j++){
      const player='p'+j
      assert.equal(m.starts.get(player).length,counts[j])
      for(let i=0;i<counts[j];i++){
        const start=m.starts.get(player)[i]
        m.elapsed=start
        assert.equal(dealAt(ui,player,i),0)
        m.elapsed+=m.flight/2
        assert.ok(Math.abs(dealAt(ui,player,i)-.5)<1e-8)
        m.elapsed+=m.flight/2+1
        assert.equal(dealAt(ui,player,i),1)
      }
    }
    beginCardFrame(ui,10+m.duration)
    assert.equal(ui.motion,null)
    assert.equal(dealAt(ui,'p0',0),1)
  }
})
test('牌位快照跨动作保存，心跳、加时、叫分、重复同步均不截断发牌',()=>{
  const ui={},g=state([17,17,17],{phase:'bid',redeals:0})
  updateMotion(ui,null,g,100)
  beginCardFrame(ui,420)
  const original=ui.motion
  updateMotion(ui,g,{...g,deadline:123},510)
  const bid={...g,seq:1,decision:1}
  updateMotion(ui,g,bid,520)
  assert.equal(ui.motion,original)
  beginCardFrame(ui,2000)
  const pose={x:212,y:401,w:56,h:85}
  ui.slots.set(9,pose)
  const landlord={...bid,seq:2,decision:2,phase:'play',landlordId:'p0'}
  updateMotion(ui,bid,landlord,2100)
  beginCardFrame(ui,2190)
  assert.equal(ui.motion.oldSlots.get(9),pose)
  assert.equal(ui.motion.elapsed,90)
  assert.equal(ui.slots.size,0)
  updateMotion(ui,landlord,landlord,2250)
  assert.equal(ui.motion.elapsed,90)
  beginCardFrame(ui,3000)
  assert.equal(ui.motion,null)
})
test('单张亮牌无需改变决策编号，看到同一张不重复，重连、邀请和减弱动效会清空旧帧',()=>{
  const g=state([null,null],{board:[]})
  const shown={...g,players:[g.players[0],{...g.players[1],shownCard:'Ac'}]}
  const ui={}
  updateMotion(ui,g,shown,100)
  assert.ok(ui.motion&&!ui.motion.deal)
  updateMotion(ui,shown,shown,150)
  assert.equal(ui.motion.at,100)
  beginCardFrame(ui,170,true)
  assert.equal(ui.motion,null)
  updateMotion(ui,null,g,180,true)
  assert.equal(ui.motion,null)
  ui.slots.set(1,{x:10})
  clearMotion(ui)
  assert.equal(ui.slots.size,0)
})
test('同一张牌从原来的抬起位置到目标牌槽，途中有弧线、阴影和翻面',()=>{
  const a={x:100,y:420,w:61,h:88,angle:-.05}
  const b={x:160,y:210,w:48,h:65,angle:.07}
  assert.deepEqual(path(a,b,0),{...a,lift:0})
  assert.deepEqual(path(a,b,1),{...b,lift:0})
  const c=path(a,b,.5)
  assert.ok(c.y<(a.y+b.y)/2)
  const events=[]
  const ctx=new Proxy({},{get:(_,k)=>(...v)=>events.push([k,...v])})
  paintCard({ctx,box:()=>events.push(['shadow'])},c,(w,h)=>events.push(['paint',w,h]),0)
  assert.equal(events.filter(([k])=>k==='paint').length,1)
  assert.ok(events.some(([k])=>k==='shadow'))
  assert.ok(events.find(([k])=>k==='scale')[1]<.05)
  assert.equal(events.at(-1)[0],'restore')
})
