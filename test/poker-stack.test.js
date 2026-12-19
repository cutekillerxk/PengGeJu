import test from 'node:test'
import assert from 'node:assert/strict'
import {act,create,showCard,view} from '../server/games/poker.js'
import {painter} from '../client/draw.js'
import {poker} from '../client/poker.js'

const seats = stacks => stacks.map((stack,i)=>({id:'p'+i,name:'同桌'+i,avatar:i,stack}))
const deal = stacks => create(seats(stacks),{},0)
const move = (s,type,amount) => act(s,s.turnId,{type,amount},0)
const active = s => view(s,s.turnId)

test('三档盲注同步首轮最小加注、后续街起注和短码上限',()=>{
  for(const smallBlind of [10,50,100]){
    const big=smallBlind*2
    const s=create(seats([1000,1000]),{smallBlind},0)
    assert.equal(active(s).smallBlind,smallBlind)
    assert.equal(active(s).bigBlind,big)
    assert.equal(active(s).legal.call,smallBlind)
    assert.equal(active(s).legal.minRaise,2*big)
    assert.equal(s.pot,big+smallBlind)
    assert.throws(()=>move(s,'raise',2*big-1))
    move(s,'call')
    move(s,'check')
    for(const phase of ['flop','turn','river']){
      assert.equal(s.phase,phase)
      assert.equal(active(s).legal.minRaise,big)
      move(s,'check')
      move(s,'check')
    }
    balance(s)
    const short=create(seats([1000,smallBlind-1]),{smallBlind},0)
    assert.equal(short.phase,'ended')
    assert.equal(short.pot,2*(smallBlind-1))
    balance(short)
  }
  for(const smallBlind of [-1,0,1,20,'50',null,NaN,200]) {
    assert.throws(()=>create(seats([1000,1000]),{smallBlind}),/盲注/)
  }
})

test('主动亮牌不占行动、不改时间，每人限亮一张，弃牌及结算后仍可以亮',()=>{
  const s=deal([1000,1000,1000,1000])
  const before=structuredClone(s)
  assert.throws(()=>showCard(s,'spectator',0))
  for(const index of [-1,2,'0',1.5,null,undefined])assert.throws(()=>showCard(s,'p1',index))
  assert.deepEqual(s,before)
  showCard(s,'p1',0)
  assert.throws(()=>showCard(s,'p1',1))
  before.players[1].shownCard=before.players[1].cards[0]
  assert.deepEqual(s,before)
  assert.equal(view(s,'spectator').players[1].shownCard,s.players[1].cards[0])
  assert.deepEqual(view(s,'p1').players[1].cards,s.players[1].cards)
  move(s,'fold')
  showCard(s,'p3',1)
  move(s,'fold')
  move(s,'fold')
  assert.equal(s.phase,'ended')
  showCard(s,'p2',1)
  assert.throws(()=>showCard(s,'p1',1))
  const publicSeats=view(s,'spectator').players
  assert.ok(publicSeats.every(p=>!p.cards.length&&!p.handName))
  assert.deepEqual(publicSeats.map(p=>p.shownCard),[null,s.players[1].cards[0],s.players[2].cards[1],s.players[3].cards[1]])
  assert.ok(create(s.players).players.every(p=>p.shownCard===null))
})

function balance(s){
  const chips=s.players.reduce((sum,p)=>sum+p.stack,0)
  const start=s.players.reduce((sum,p)=>sum+p.startStack,0)
  assert.equal(chips+(s.phase==='ended'?0:s.pot),start)
  for(const p of s.players){
    assert.ok(p.stack>=0)
    assert.equal(p.stack-p.startStack,p.won-p.total)
  }
  if(s.phase==='ended')assert.equal(s.players.reduce((sum,p)=>sum+p.won,0),s.pot)
}

test('按开局筹码结算，玩家增减后按留桌庄家顺时针轮庄',()=>{
  const s=deal([700,900,1400])
  assert.deepEqual(active(s).players.map(p=>p.startStack),[700,900,1400])
  move(s,'fold')
  move(s,'fold')
  balance(s)
  assert.deepEqual(s.players.map(p=>p.stack),[700,890,1410])
  const next=create([s.players[0],s.players[2],{id:'guest',name:'新客'}],{previousDealerId:s.dealerId,handNumber:8},0)
  assert.equal(next.dealerId,'p2')
  assert.deepEqual(active(next).players.map(p=>p.startStack),[700,1410,1000])
  assert.deepEqual(next.players.map(p=>p.stack),[680,1410,990])
  assert.ok(next.players.every(p=>p.shoved===false))
  for(const invalid of [0,-2,NaN,null,2.5,Infinity,'20',Number.MAX_SAFE_INTEGER]){
    assert.throws(()=>deal([invalid,1000]),/筹码/)
  }
})

test('盲注不足只投剩余筹码，两人已匹配时直接摊牌并退回多余盲注',()=>{
  for(const stacks of [[1,900],[10,30],[15,2],[5,4],[1,1],[10,10]]){
    const s=deal(stacks)
    assert.equal(s.phase,'ended')
    assert.equal(s.turnId,null)
    assert.equal(s.board.length,5)
    assert.equal(s.pot,Math.min(...stacks)*2)
    assert.ok(s.players.every(p=>!p.shoved))
    balance(s)
  }
  const s=deal([2000,17])
  assert.equal(active(s).legal.call,7)
  assert.equal(active(s).legal.allIn,false)
  assert.equal(active(s).contestablePot,34)
  move(s,'call')
  assert.equal(s.phase,'ended')
  assert.equal(s.pot,34)
  balance(s)
})

test('多人短大盲保留正常起注，多出的盲注无人跟随时不要求小盲补分',()=>{
  const s=deal([2000,900,6])
  assert.equal(active(s).legal.call,20)
  assert.equal(active(s).legal.minRaise,40)
  move(s,'fold')
  assert.equal(s.phase,'ended')
  assert.equal(s.pot,12)
  assert.deepEqual(s.players.map(p=>p.total),[0,6,6])
  balance(s)
})

test('短码跟注只显示可争底池，区分主动全下和被动跟注，边池按上限分配',()=>{
  const s=deal([1000,500,100])
  s.players[0].cards=['Qc','Qh']
  s.players[1].cards=['Kc','Kh']
  s.players[2].cards=['Ac','Ah']
  s.deck=['4c','2s','3d','7h','5c','8c','6c','9s'].reverse()
  move(s,'raise',1000)
  assert.equal(active(s).legal.call,490)
  assert.equal(active(s).contestablePot,1020)
  assert.equal(view(s,'guest').contestablePot,null)
  move(s,'allIn')
  assert.equal(active(s).legal.call,80)
  assert.equal(active(s).contestablePot,300)
  assert.equal(s.pot,1520)
  move(s,'call')
  assert.equal(s.phase,'ended')
  assert.equal(s.pot,1100)
  assert.deepEqual(s.players.map(p=>p.shoved),[true,false,false])
  assert.deepEqual(s.players.map(p=>p.won),[0,800,300])
  assert.deepEqual(s.players.map(p=>p.stack),[500,800,300])
  balance(s)
})

test('不同人数和筹码连续独立发牌，逐次比对手前手后与底池',()=>{
  const chips=[1,3,10,11,19,20,21,32,53,85,387,1660]
  let seed=934
  const pick=values=>values[(seed=(1664525*seed+1013904223)>>>0)%values.length]
  for(let i=0;i<240;i++){
    const s=deal(Array.from({length:2+i%8},()=>pick(chips)))
    balance(s)
    for(let j=0;s.phase!=='ended';j++){
      assert.ok(j<150)
      const {legal}=active(s)
      const options=['fold',legal.check?'check':'call']
      if(legal.minRaise!==null)options.push('raise')
      if(legal.allIn)options.push('allIn')
      move(s,pick(options),legal.minRaise)
      balance(s)
    }
  }
})

function phone(s,width,id=s.turnId){
  const g=view(s,id)
  const texts=[], actions=[], dialogs=[], local={}
  const noop=()=>{}
  const ctx=new Proxy({measureText:v=>({width:String(v).length*8}),fillText:v=>texts.push(v)},{
    get:(obj,key)=>obj[key]??noop,
  })
  const ui=painter(ctx,{})
  Object.assign(ui,{width,height:width===296?514:790,tween:1,now:1})
  const render=()=>{
    ui.targets=[]
    texts.length=0
    poker(ui,g,id,v=>actions.push(v),local,noop,{open:name=>dialogs.push(name)}, {players:g.players})
    return new Map(ui.targets.map(t=>[t.label,t]))
  }
  return {texts,actions,dialogs,render,ui}
}

test('亮牌只打开确认框，手牌显隐不影响已公开的牌，动画坐标均为局部坐标',()=>{
  for(const width of [296,366]){
    const s=deal([1000,1000])
    const {actions,dialogs,ui,render}=phone(s,width)
    render().get('亮牌').fn()
    assert.deepEqual(dialogs,['showCard'])
    assert.deepEqual(actions,[])
    for(const point of [ui.cardOrigin,ui.cardDest,ui.handPos]){
      assert.ok(point.x>0&&point.x<ui.width&&point.y>0&&point.y<ui.height)
    }
    showCard(s,'p0',1)
    const exposed=phone(s,width)
    exposed.render().get('盖住手牌').fn()
    assert.equal(exposed.render().has('亮牌'),false)
    assert.ok(exposed.texts.includes('已亮牌'))
    assert.ok(exposed.texts.includes('公开'))
    move(s,'fold')
    assert.equal(phone(s,width,'p1').render().has('亮牌'),true)
    assert.equal(phone(s,width,'guest').render().has('亮牌'),false)
  }
})

test('小屏全下跟注先展示可争底池和保本比例，确认按钮避开原点击位置',()=>{
  for(const width of [296,366]){
    const s=deal([5000,100])
    move(s,'allIn')
    const {texts,actions,render}=phone(s,width)
    const call=render().get('全下跟注 80')
    assert.ok(texts.includes('可争 200 · 保本约 40%'))
    call.fn()
    const buttons=render()
    const confirm=buttons.get('确认全下')
    assert.ok(confirm.x+confirm.w<call.x)
    buttons.get('取消').fn()
    assert.equal(actions.length,0)
    render().get('全下跟注 80').fn()
    render().get('确认全下').fn()
    assert.deepEqual(actions,[{type:'call'}])
  }
})

test('短码直接全下和加注面板全下都需要手动确认',()=>{
  for(const stack of [21,40,2100]){
    const s=deal([stack,1500])
    const {render,actions}=phone(s,296)
    if(stack>40)render().get('加注').fn()
    render().get('全下').fn()
    assert.equal(actions.length,0)
    render().get('确认全下').fn()
    assert.deepEqual(actions,[{type:'allIn'}])
    act(s,s.turnId,actions[0],0)
    assert.equal(s.players[0].stack,0)
    assert.equal(s.players[0].shoved,true)
    balance(s)
  }
})
