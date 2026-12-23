import assert from 'node:assert/strict'
import test from 'node:test'
import {act,create,tick,view} from '../server/games/poker.js'
import {applyAction,advance,canExtend} from '../server/room-turns.js'
import {predict,predictionView} from '../server/prediction.js'
import {painter} from '../client/draw.js'
import {poker} from '../client/poker.js'
import {beginCardFrame,updateMotion} from '../client/card-motion.js'
import {characterFrame,characterPose} from '../client/characters.js'
import {stageChange,drawStage} from '../client/table-stage.js'

const seats=stacks=>stacks.map((stack,i)=>({id:'p'+i,name:'同桌'+i,avatar:i%8,stack}))
const deal=(stacks=[1000,1000])=>create(seats(stacks),{},0)
function play(s,type,runout=true){
  act(s,s.turnId,{type,runout},10)
}
function allIn(s){
  play(s,'allIn')
  while(s.turnId)play(s,'call')
  assert.equal(s.phase,'runout')
}
const open=(s,id='p0')=>act(s,id,{type:'runout',board:s.board.length},20)

test('德州只在下注全部结束后开牌，弃牌和旁观席无权操作，未来公共牌保密',()=>{
  const s=deal([1000,1000,1000])
  play(s,'allIn')
  assert.equal(s.phase,'preflop')
  assert.throws(()=>act(s,'p0',{type:'runout',board:0},11))
  play(s,'fold')
  play(s,'call')
  const before=view(s,'visitor')
  assert.equal(before.legal,null)
  assert.equal(before.turnId,null)
  assert.equal(before.deck,undefined)
  assert.deepEqual(before.board,[])
  assert.deepEqual(before.players.map(p=>p.cards.length),[0,0,0])
  for(const id of ['visitor','p1'])for(const type of ['tableCards','runout','fastRunout']){
    assert.throws(()=>act(s,id,{type,board:0},11))
  }
  assert.throws(()=>act(s,'p0',{type:'fold'},11))
  const deadline=s.deadline
  act(s,'p2',{type:'tableCards'},12)
  assert.equal(s.deadline,deadline)
  assert.throws(()=>act(s,'p2',{type:'tableCards'},13))
  assert.deepEqual(view(s,'visitor').players.map(p=>p.cards.length),[0,0,2])
  open(s)
  assert.deepEqual(view(s,'visitor').players.map(p=>p.cards.length),[2,0,2])
  assert.equal(s.board.length,3)
  assert.equal(s.openerId,'p2')
  assert.throws(()=>act(s,'p2',{type:'runout',board:0},21))
  open(s,'p2')
  assert.equal(s.board.length,4)
  assert.equal(s.openerId,'p0')
  open(s)
  assert.equal(s.phase,'ended')
  assert.equal(s.board.length,5)
  assert.equal(view(s,'visitor').players[1].cards.length,0)
  assert.throws(()=>open(s))
})

test('并行摊牌不作废他人的操作，不开放加时和观战预测，自动开牌不记超时',()=>{
  const game=deal()
  allIn(game)
  const room={game,gameId:'poker',serial:1,decision:7,players:seats([1000,1000]),
    seats:new Set(['p0','p1']),match:{uids:new Map([['p0','a'],['p1','b']])}}
  const observer={id:'p2',uid:'c'}
  assert.equal(predictionView(room,observer),undefined)
  assert.throws(()=>predict(room,observer,{serial:1,decision:7,choice:'p0'},20))
  const deadline=game.deadline
  for(const id of room.seats){
    assert.equal(canExtend(room,id,20),false)
    applyAction(room,id,{type:'tableCards'},20)
  }
  assert.equal(room.decision,7)
  assert.equal(game.deadline,deadline)
  applyAction(room,'p1',{type:'runout',board:0},21)
  assert.equal(room.decision,8)
  assert.equal(advance(room,game.deadline),true)
  assert.equal(room.decision,9)
  assert.equal(room.timeoutDecision,null)
  assert.equal(game.board.length,4)
})

test('开牌、秒开和自动发完与原本直接结算的牌序、分池和输赢完全一致',()=>{
  for(const stacks of [[5000,100],[480,845,290,2000],[100,100,100]]){
    for(const start of [0,3,4]){
      const s=deal(stacks)
      while(s.board.length<start)play(s,view(s,s.turnId).legal.check?'check':'call',false)
      const instant=structuredClone(s)
      play(instant,'allIn',false)
      while(instant.turnId)play(instant,'call',false)
      assert.equal(instant.phase,'ended')
      allIn(s)
      assert.equal(s.board.length,start)
      for(const method of ['manual','fast','auto','late']){
        const g=structuredClone(s)
        let now=10
        while(g.phase==='runout'){
          if(method==='manual')open(g)
          else if(method==='fast')act(g,'p1',{type:'fastRunout'},now)
          else{
            now=method==='late'?4010:g.deadline
            assert.equal(tick(g,g.deadline-1),false)
            assert.equal(tick(g,now),true)
            if(method==='late')assert.equal(g.phase,'ended')
          }
          assert.ok(now<=4010)
        }
        assert.deepEqual(g.deck,instant.deck)
        assert.deepEqual(g.board,instant.board)
        assert.deepEqual(g.winners,instant.winners)
        assert.deepEqual(g.players.map(p=>p.stack),instant.players.map(p=>p.stack))
        assert.equal(tick(g,10_000),false)
      }
    }
  }
})

test('无人跟注、河牌下注与普通过牌都不增加开牌阶段，人机只补位不额外等',()=>{
  const fold=deal()
  play(fold,'allIn')
  play(fold,'fold')
  assert.equal(fold.phase,'ended')
  assert.equal(fold.board.length,0)
  const river=deal()
  play(river,'call')
  while(river.phase!=='river')play(river,'check')
  play(river,'allIn')
  play(river,'call')
  assert.equal(river.phase,'ended')
  const players=seats([1000,1000])
  players[1].bot=true
  const bot=create(players,{},0)
  play(bot,'allIn')
  play(bot,'call',false)
  assert.equal(bot.openerId,'p0')
  assert.equal(view(bot,'p0').players[1].cards.length,2)
  open(bot)
  assert.equal(bot.openerId,'p0')
})

const noop=()=>{}
test('全下从玩家座位推入多叠筹码，未弃牌玩家回应，减弱动效不飞筹码',()=>{
  const s=deal([1000,1000,1000])
  play(s,'fold')
  const room=()=>({code:'test',serial:1,gameId:'poker',game:view(s,'p1')})
  const before=room(),state={room:before,bubbles:[]}
  const dots=[]
  const ui={screenWidth:320,safeTop:0,safeBottom:560,tween:0,
    seats:new Map([['p1',{x:65,y:116}]]),potPoint:{x:150,y:250},
    ctx:new Proxy({globalAlpha:1},{get:(obj,k)=>obj[k]??noop}),
    dot:(x,y,r)=>dots.push(r),line:noop}
  characterFrame(ui,state,10)
  play(s,'allIn')
  const after=state.room=room()
  ui.feedback={sound:'chip'}
  characterFrame(ui,state,20)
  assert.equal(characterPose(ui,'p0').mood,'down')
  assert.equal(characterPose(ui,'p1').mood,'shades')
  assert.equal(characterPose(ui,'p2').mood,'shock')
  stageChange(ui,state,before,after,20)
  assert.equal(drawStage(ui,state,320),true)
  assert.equal(dots.filter(r=>r===6).length,3)
  assert.equal(dots.filter(r=>r===8.2).length,11)
  ui.reducedMotion=true
  assert.equal(drawStage(ui,state,321),false)
  assert.deepEqual(ui.stage,[])
})

test('小屏九人桌能触达开牌区，向上拖动河牌可撤销，翻牌前始终只有背面',()=>{
  const s=deal(Array(9).fill(1000))
  allIn(s)
  const ctx=new Proxy({measureText:v=>({width:String(v).length*7})},{get:(obj,k)=>obj[k]??noop})
  const ui=Object.assign(painter(ctx,{}),{width:296,height:420,tween:1,seat:noop})
  const local={},requests=[]
  let old,drag
  ui.drag=(label,x,y,w,h,handlers)=>{if(label==='翻开河牌')drag=handlers}
  const paint=(now,id='p0')=>{
    const g=view(s,id)
    if(old)updateMotion(ui,old,g,now)
    old=g
    beginCardFrame(ui,now,false)
    ui.targets=[]
    ui.now=now
    poker(ui,g,id,v=>requests.push(v),local,noop,{}, {players:g.players})
    return new Map(ui.targets.map(t=>[t.label,t]))
  }
  const controls=paint(30)
  for(const label of ['开翻牌！','一键开完','摊牌']){
    const t=controls.get(label)
    assert.ok(t&&t.h>=44&&t.y+t.h<=ui.height,label)
  }
  open(s)
  open(s)
  paint(60)
  drag.start(10,50)
  drag.move(10,15)
  paint(90)
  const back=ui.slots.get('board:4')
  assert.ok(back.up>0&&back.up<.5&&back.lift>0)
  assert.equal(back.code,undefined)
  drag.cancel()
  assert.equal(requests.length,0)
  paint(120)
  drag.start(10,50)
  drag.move(10,15)
  drag.end(10,15)
  assert.deepEqual(requests,[{type:'runout',board:4}])
  assert.ok(!paint(150,'visitor').has('翻开河牌'))
})
