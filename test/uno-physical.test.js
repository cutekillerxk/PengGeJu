import test from 'node:test'
import assert from 'node:assert/strict'
import {painter} from '../client/draw.js'
import {uno} from '../client/uno.js'
import {transfers} from '../client/uno-physical.js'
import {updateMotion,beginCardFrame} from '../client/card-motion.js'
import {create,act,view} from '../server/games/uno.js'

const card=(id,value='5',color='red')=>({id,value,color})
const hand=(n,prefix='c')=>Array.from({length:n},(_,i)=>card(prefix+i,String(i%10)))
function game(n=3){
  const s=create(Array.from({length:n},(_,i)=>({id:'p'+i,name:'玩家'+i,avatar:i%8})),{},0)
  s.players.forEach((p,i)=>{p.hand=hand(7,i+'.')})
  Object.assign(s,{top:card('table'),turnId:'p0',direction:1,color:'red',phase:'play',penalty:null,deadline:15000})
  return s
}
function phone(id='p0',width=366,height=740){
  const texts=[],origins=[],noop=()=>{}
  const ctx=new Proxy({fillText:t=>texts.push(t),measureText:t=>({width:String(t).length*7}),
    translate:(x,y)=>{assert.ok(Number.isFinite(x+y));origins.push([x,y])}}, {get:(o,k)=>o[k]??noop})
  const ui=painter(ctx,{})
  const local={}
  const set=(before,g,skip=false)=>updateMotion(ui,before,g,0,skip)
  function render(g,ms=0){
    ui.targets=[]
    texts.length=origins.length=0
    Object.assign(ui,{width,height,tween:1,seats:new Map(),now:ms})
    ui.seat=(id,x,y)=>ui.seats.set(id,{x,y})
    beginCardFrame(ui,ms,false)
    uno(ui,g,id,noop,local,noop,{}, {players:g.players})
    return ui.targets
  }
  const slot=id=>ui.slots.get('uno.card.'+id)
  return {ui,local,texts,origins,set,render,slot}
}

test('UNO 开局逐张从牌堆发出，首帧无手牌，座位计数到达时增加，关闭动效则立即显示',()=>{
  for(const n of [2,4,10]){
    const s=game(n),g=view(s,'p0')
    const {set,render,ui,slot}=phone()
    set(null,g)
    assert.equal(render(g,0).filter(t=>t.label.startsWith('选牌')).length,0)
    assert.ok(g.hand.every(c=>!slot(c.id)))
    const start=transfers(ui,g,g.players[0])
    assert.equal(start.moves.length,7*n+1)
    assert.equal(start.deckCount,g.deckCount+7*n+1)
    assert.deepEqual([...start.counts.values()],Array(n).fill(0))
    render(g,240)
    assert.ok(slot('0.0').hidden)
    assert.ok(slot('0.0').y>ui.cardOrigin.y)
    assert.equal(transfers(ui,g,g.players[0]).counts.get('p0'),0)
    render(g,401)
    assert.equal(transfers(ui,g,g.players[0]).counts.get('p0'),1)
    assert.equal(slot('0.0').hidden,false)
    render(g,1500)
    assert.ok(g.hand.every(c=>slot(c.id)&&!slot(c.id).hidden))
    set(null,g,true)
    render(g,0)
    assert.ok(g.hand.every(c=>slot(c.id)&&!slot(c.id).hidden))
  }
})

test('UNO 出牌从选中槽出发，余牌从上一帧滑动到新位置，旧桌牌保持到新牌落桌',()=>{
  const s=game(),before=view(s,'p0')
  const {set,render,ui,slot,origins}=phone()
  render(before).find(t=>t.label.startsWith('选牌')&&t.label.endsWith('#4')).fn()
  render(before)
  const selected=slot('0.3'),first=slot('0.0')
  act(s,'p0',{type:'play',cardId:'0.3',seq:s.seq},1)
  const g=view(s,'p0')
  set(before,g)
  render(g)
  assert.ok(origins.some(([x,y])=>x===selected.x&&y===selected.y))
  assert.equal(slot('0.0').x,first.x)
  assert.equal(slot('0.3'),undefined)
  render(g,160)
  const middle=slot('0.0')
  assert.ok(middle.lift>0)
  render(g,500)
  assert.ok(middle.x>first.x&&middle.x<slot('0.0').x)
  assert.ok(ui.cardDest.x>ui.cardOrigin.x)
})

test('UNO 摸牌先背后翻，盖住时全程无私有牌面、选牌或对手牌面',()=>{
  const s=game(),before=view(s,'p0')
  s.deck.push(card('new','9','blue'))
  act(s,'p0',{type:'draw',seq:s.seq},1)
  const g=view(s,'p0')
  const {set,render,ui,slot,local,texts}=phone()
  render(before)
  set(before,g)
  render(g,80)
  assert.ok(slot('new').hidden)
  render(g,325)
  assert.equal(slot('new').hidden,false)
  assert.ok(texts.includes('蓝色'))
  local.hideUno=true
  for(const ms of [80,325,600]){
    const buttons=render(g,ms)
    assert.ok(slot('new').hidden)
    assert.ok(!texts.includes('蓝色'))
    assert.ok(!buttons.some(t=>t.label.startsWith('选牌')))
  }
  const spectator=phone('guest')
  const watch=view(s,'guest')
  spectator.set({...before,hand:[]},watch)
  spectator.render(watch,325)
  assert.equal(spectator.slot('new'),undefined)
  assert.ok(!spectator.texts.includes('蓝色'))
  assert.ok(transfers(spectator.ui,watch).moves.every(v=>v.card===null))
  assert.equal(transfers(ui,g,g.players[0]).counts.get('p0'),8)
})

test('UNO 质疑或叠罚后按实际张数入手，小屏进入新增牌所在页，可继续翻页',()=>{
  const s=game()
  s.phase='penalty'
  s.penalty={count:6,stacked:true,sourceId:'p1',previousColor:'green'}
  s.top=card('penalty','draw2')
  s.deck=hand(6,'extra')
  const before=view(s,'p0')
  const {set,render,ui,slot}=phone('p0',296,480)
  render(before)
  act(s,'p0',{type:'accept',seq:s.seq},1)
  const g=view(s,'p0')
  set(before,g)
  render(g,200)
  assert.ok(slot('extra5').hidden)
  assert.equal(transfers(ui,g,g.players[0]).counts.get('p0'),7)
  render(g,420)
  assert.equal(transfers(ui,g,g.players[0]).counts.get('p0'),8)
  const buttons=render(g,800)
  assert.equal(transfers(ui,g,g.players[0]).counts.get('p0'),13)
  assert.ok(s.deck.length===0)
  assert.ok(g.hand.slice(7).every(c=>slot(c.id)))
  buttons.find(t=>t.label==='上页').fn()
  render(g,850)
  assert.ok(slot('0.0'))
  assert.equal(slot('extra5'),undefined)
})

test('UNO 双向换手与逆时针传递逐张完成，旁观者只看到公开打出的那一张',()=>{
  for(const value of ['7','0']){
    const s=game(4)
    s.direction=-1
    s.players[0].hand[0]=card('move',value)
    s.players[1].hand=hand(4,'one')
    const old=view(s,'p0'),observer=view(s,'guest')
    act(s,'p0',{type:'play',cardId:'move',targetId:'p1',seq:s.seq},1)
    const g=view(s,'p0'),watch=view(s,'guest')
    const {ui,set,render,slot}=phone()
    render(old)
    set(old,g)
    render(g,100)
    const {moves}=transfers(ui,g,g.players[0])
    const sent=moves.filter(v=>v.from==='p0'&&v.to!==null)
    assert.equal(sent.length,6)
    assert.ok(sent.every(v=>v.to===(value==='7'?'p1':'p3')))
    assert.equal(moves.filter(v=>v.to==='p0').length,4)
    assert.ok(!slot('one0'))
    render(g,370)
    assert.ok(slot('one0').hidden)
    render(g,875)
    assert.equal(slot('one0').hidden,false)
    assert.deepEqual([...transfers(ui,g,g.players[0]).counts.values()],g.players.map(p=>p.count))
    const anon=phone('guest')
    anon.set(observer,watch)
    anon.render(watch,390)
    assert.deepEqual(transfers(anon.ui,watch).moves.filter(m=>m.card).map(m=>m.card.id),['move'])
  }
})

test('UNO 开局加摸能收到第九张，提前摸牌也不会令其余手牌提前瞬现',()=>{
  const s=game()
  s.players[0].hand.push(card('eighth'),card('ninth'))
  const before=view(s,'p0')
  const {ui,render,set,slot}=phone()
  set(null,before)
  render(before,160)
  assert.equal(slot('ninth'),undefined)
  s.deck.push(card('extra','6','green'))
  act(s,'p0',{type:'draw',seq:s.seq},1)
  const g=view(s,'p0')
  updateMotion(ui,before,g,160,false)
  render(g,165)
  assert.equal(slot('ninth'),undefined)
  assert.ok(slot('extra').hidden)
  assert.equal(transfers(ui,g,g.players[0]).counts.get('p0'),0)
  render(g,1059)
  assert.ok(slot('ninth')&&!slot('ninth').hidden)
  render(g,1070)
  assert.ok(g.hand.every(c=>slot(c.id)&&!slot(c.id).hidden))
})

test('UNO 扇子带走同色余牌，持牌者看得到离手牌面，其他人只见扇子',()=>{
  const s=game()
  s.players[0].hand=[card('fan','fan'),card('red'),card('blue','3','blue'),card('green','0','green')]
  const mine=view(s,'p0'),other=view(s,'p1')
  act(s,'p0',{type:'play',cardId:'fan',seq:s.seq},1)
  for(const [id,before] of [['p0',mine],['p1',other]]){
    const g=view(s,id),screen=phone(id)
    screen.render(before)
    screen.set(before,g)
    screen.render(g,80)
    const {moves}=transfers(screen.ui,g,g.players.find(p=>p.id===id))
    assert.deepEqual(moves.map(m=>m.card?.id),[id==='p0'?'red':undefined,'fan'])
    screen.render(g,800)
    assert.equal(screen.slot('fan'),undefined)
    assert.equal(screen.slot('red'),undefined)
  }
})
