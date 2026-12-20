import test from 'node:test'
import assert from 'node:assert/strict'
import {beginCardFrame,cardStep,clearMotion,updateMotion} from '../client/card-motion.js'
import {TOUCHDOWN,dealAt,paintCard,path,selectionLift,slide} from '../client/physical.js'
import {boardReady,community,pocket} from '../client/poker-physical.js'
import {transfers} from '../client/uno-physical.js'
import {fuseFrame} from '../client/fuse-physical.js'

const point=(x,y)=>({x,y,w:52,h:76,angle:0})
const noop=()=>{}
function table(){
  const calls=[]
  const ctx={save:noop,restore:noop,rotate:noop,scale:(...args)=>calls.push(['scale',...args]),
    translate:(...args)=>calls.push(['translate',...args])}
  return {ctx,calls,box:(...args)=>calls.push(['box',...args]),pokerDeck:point(105,140),
    pokerFlights:[],slots:new Map()}
}

test('发牌、平移和回弹分开计算，落桌时钟与音效共用，轨迹只携带几何信息',()=>{
  const a=point(30,240),b=point(330,240)
  const source={...a,word:'仅本人',code:'Ks',hidden:true}
  assert.deepEqual(path(source,b,-1),{...a,lift:0})
  assert.deepEqual(path(source,b,2),{...b,lift:0})
  const high=path(source,b,TOUCHDOWN/2),land=path(source,b,TOUCHDOWN)
  const bounce=path(source,b,(1+TOUCHDOWN)/2)
  assert.ok(high.lift>.9&&high.y<land.y)
  assert.equal(land.lift,0)
  assert.equal(path({...a,lift:1},b,TOUCHDOWN).lift,0)
  assert.ok(bounce.lift>0&&bounce.lift<high.lift*.1)
  assert.ok(bounce.x>land.x&&bounce.y<land.y)
  assert.ok(slide(a,b,.5).lift<high.lift*.2)
  assert.notEqual(path(a,b,.5,-1).y,path(a,b,.5,1).y)
  for(let i=0;i<=100;i++){
    const frame=path(source,b,i/100)
    assert.ok(Object.values(frame).every(Number.isFinite))
    assert.deepEqual(frame,path(source,b,i/100))
  }
})

test('牌边在翻转 90° 时仍有厚度，投影随高度伸展，牌面只绘制一次，旧画布可运行',()=>{
  const p=point(12,43),ui=table()
  let drawn=0
  paintCard(ui,{...p,lift:1},()=>drawn++,0)
  assert.equal(drawn,1)
  const scale=ui.calls.findIndex(([k])=>k==='scale')
  const edge=ui.calls[scale-1]
  assert.ok(edge[0]==='box'&&edge[3]>1&&edge[3]<p.w*.1)
  assert.ok(ui.calls[scale][1]<.05)
  const height=lift=>{
    const t=table()
    paintCard(t,{...p,lift},noop)
    return t.calls.filter(([k])=>k==='translate')[1][2]
  }
  assert.ok(height(.9)>height(.2))
})

test('选牌连点反向从现有高度出发，减弱动效立即就位并清空上次飞行',()=>{
  const ui={now:0},state={}
  assert.equal(selectionLift(ui,state,'c',8),0)
  ui.now=40
  const h=selectionLift(ui,state,'c',8)
  assert.ok(h>0&&h<8)
  assert.equal(selectionLift(ui,state,'c',0),h)
  ui.now=65
  assert.ok(selectionLift(ui,state,'c',0)<h)
  ui.reducedMotion=true
  assert.equal(selectionLift(ui,state,'c',8),8)
  ui.motion={at:0,elapsed:0,tracks:new Map(),duration:900}
  beginCardFrame(ui,66)
  assert.equal(ui.motion,null)
  assert.equal(cardStep(ui,'c',5,400),1)
})

test('德州底牌发至半途收到亮牌，公共牌翻到一半收到弃牌，仍沿原位置和角度继续',()=>{
  const ui=table(),target=point(214,384)
  const players=[{id:'me',cards:['Ad','3h']},{id:'other',cards:[null,null]}]
  const g={match:1,phase:'preflop',board:[],players,smallBlindId:'me'}
  updateMotion(ui,null,g,0)
  const pocketAt=(g,ms,hidden=false)=>{
    beginCardFrame(ui,ms)
    for(let i=0;i<2;i++)pocket(ui,g,g.players[0],i,target,noop,{mine:true,hidden})
    return ui.slots.get('hole:me:0')
  }
  const inAir=pocketAt(g,160)
  assert.ok(inAir.lift>0)
  const shown={...g,players:[players[0],{...players[1],shownCard:'Ks'}]}
  updateMotion(ui,g,shown,160)
  assert.deepEqual(pocketAt(shown,160),inAir)
  assert.equal(dealAt(ui,'me',1),0)
  assert.equal(pocketAt(shown,400,true).up,0)
  assert.equal(pocketAt(shown,860).up,1)
  assert.ok([...ui.motion.tracks.values()].every(v=>Object.values(v).every(Number.isFinite)))
  const flop={...shown,board:['Kc','4d','7s']}
  updateMotion(ui,shown,flop,1200)
  const boardAt=(g,ms)=>{
    beginCardFrame(ui,ms)
    for(let i=0;i<3;i++)community(ui,g,i,target,noop)
    return ui.slots.get('board:0')
  }
  const turning=boardAt(flop,1560)
  assert.ok(turning.up>0&&turning.up<1)
  const fold={...flop,players:[players[0],{...shown.players[1],folded:true}]}
  updateMotion(ui,flop,fold,1560)
  assert.deepEqual(boardAt(fold,1560),turning)
  assert.equal(boardReady(ui,fold),false)
  assert.ok(boardAt(fold,1590).up>turning.up)
  boardAt(fold,2000)
  assert.equal(boardReady(ui,fold),true)
  clearMotion(ui)
  assert.equal(ui.slots.size,0)
})

test('UNO 摸牌后马上收到下一动作，已飞出的牌不闪现，未发完的牌不会多算或丢失',()=>{
  const ui=table()
  const hand=[{id:'a'},{id:'b'}],players=[{id:'me',count:2},{id:'away',count:4}]
  const g={match:1,phase:'play',players,hand,seq:0,deckCount:30}
  const draw={...g,seq:1,hand:[...hand,{id:'c'},{id:'d'}],players:[{id:'me',count:4},players[1]]}
  const next={...draw,seq:2,players:[draw.players[0],{id:'away',count:5}]}
  updateMotion(ui,g,draw,100)
  beginCardFrame(ui,260)
  const first=transfers(ui,draw,draw.players[0])
  updateMotion(ui,draw,next,260)
  beginCardFrame(ui,260)
  const continued=transfers(ui,next,next.players[0])
  assert.deepEqual(continued.moves.filter(m=>m.to==='me'),first.moves)
  assert.equal(continued.counts.get('me'),2)
  assert.ok(continued.moves.filter(m=>m.to==='away').every(m=>m.card===null))
  beginCardFrame(ui,805)
  assert.equal(transfers(ui,next,next.players[0]).counts.get('me'),4)
})

test('拆弹同名两张牌，打出的第一张从手指离开，赠送的第二张仍从原牌叠出发',()=>{
  const ui=table(),carry={...point(64,212),lift:1},home=point(64,420)
  const players=[{id:'me',alive:true},{id:'mate',alive:true}]
  ui.motion={old:{players},elapsed:0,duration:900,oldSlots:new Map([['me:gift',home],['carry:me:gift',carry]])}
  const g={players,hand:[],partnerId:'mate',partnerHand:['gift'],
    lastEvent:{id:'me',type:'gift',targetId:'mate'}}
  ui.slots.set('pile',point(190,194))
  ui.slots.set('mate:gift',point(188,140))
  const flight=()=>fuseFrame(ui,g,'me',true).paint(noop,noop)
  flight()
  assert.ok(ui.calls.some(([k,x,y])=>k==='translate'&&x===carry.x&&y===carry.y))
  ui.calls.length=0
  ui.motion.elapsed=.171*900
  flight()
  assert.ok(ui.calls.some(([k,x,y])=>k==='translate'&&Math.abs(x-home.x)<2&&Math.abs(y-home.y)<2))
})

test('拆弹下一人立即行动时抽牌继续，盖牌时尚未落桌的牌只显示卡背',()=>{
  const ui=table()
  const seats=count=>[{id:'me',alive:true,count},{id:'other',alive:true,count:2}]
  const initial={phase:'play',seq:0,players:seats(1),hand:['kit']}
  const draw={...initial,seq:1,players:seats(2),hand:['kit','skip'],drawn:'skip',
    lastEvent:{type:'draw',id:'me'}}
  const next={...draw,seq:2,drawn:null,lastEvent:{type:'skip',id:'other'}}
  updateMotion(ui,initial,draw,200)
  beginCardFrame(ui,480)
  const previous=fuseFrame(ui,draw,'me',true).flights[0]
  assert.equal(previous.kind,'skip')
  updateMotion(ui,draw,next,480)
  beginCardFrame(ui,480)
  const mid=fuseFrame(ui,next,'me',true)
  assert.deepEqual(mid.flights.find(v=>v.from==='stock'),previous)
  assert.equal(mid.count(next.players[0]),1)
  const covered=fuseFrame(ui,next,'me',false)
  assert.ok(!covered.flights.find(v=>v.from==='stock').kind)
  assert.equal(covered.pending.size,0)
  beginCardFrame(ui,1000)
  assert.equal(fuseFrame(ui,next,'me',true).count(next.players[0]),2)
})
