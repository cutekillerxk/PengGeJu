import test from 'node:test'
import assert from 'node:assert/strict'
import {painter} from '../client/draw.js'
import {dice} from '../client/dice.js'
import {sketch} from '../client/sketch.js'
import * as cups from '../server/games/dice.js'
import * as pads from '../server/games/sketch.js'
import {pen,point} from '../server/games/sketch-ink.js'

const noop=()=>{}
const players=Array.from({length:8},(_,avatar)=>({id:'p'+avatar,name:'朋友'+avatar,avatar}))
function render(engine,game,id,local={},options={}){
  const labels=[],drags={},responses=[]
  const ctx=new Proxy({
    globalAlpha:1,fillText:t=>labels.push(t),measureText:t=>({width:t.length*10})
  },{get:(obj,name)=>obj[name]??noop})
  const ui=Object.assign(painter(ctx,{}),{
    width:296,height:514,now:100,seat:noop,actionClock:noop,allowReact:id!=='guest',
    drag:(label,x,y,w,h,gesture)=>{drags[label]=gesture},...options
  })
  const draw=engine===cups?dice:sketch
  const height=draw(ui,engine.view(game,id),id,noop,local,noop,{react:p=>responses.push(p)})
  const buttons=new Map(ui.targets.map(t=>[t.label,t]))
  return {labels,height,drags,buttons,responses,moving:!!ui.animating}
}

function called(count,face){
  const game=cups.create(players,{},0)
  game.players.forEach(p=>{p.dice=[1,3,2,4,5]})
  cups.act(game,game.turnId,{type:'bid',round:1,count,face},1)
  return game
}

test('看骰计数仅在本人按住期间出现，开盅后八人桌可核对本点与万能',()=>{
  const game=called(9,3),id=game.turnId,local={}
  const peek=()=>render(cups,game,id,local,{width:366,height:790,reducedMotion:true})
  const clue='按当前叫法，你有 2 颗'
  const hold=peek().drags['按住看骰']
  hold.start()
  assert.ok(peek().labels.includes(clue))
  assert.ok(!render(cups,game,'guest',{}, {width:366,height:790}).labels.includes(clue))
  hold.cancel()
  assert.ok(!peek().labels.includes(clue))
  cups.act(game,id,{type:'challenge',round:1},2)
  for(const p of game.players)if(!p.opened)cups.act(game,p.id,{type:'open',round:1},3)
  assert.ok(render(cups,game,id,local).moving)
  const still=render(cups,game,id,local,{reducedMotion:true})
  assert.ok(!still.moving&&still.height<=514)
  for(const label of ['实际 16 颗','多 7 颗','3 点 ×8 + 万能 ×8'])assert.ok(still.labels.includes(label))
})

test('叫过 1 后按本点核算，差一颗与刚好够分开显示',()=>{
  for(const enough of [false,true]){
    const game=called(9,1)
    if(enough)game.players[0].dice[0]=3
    cups.act(game,game.turnId,{type:'bid',round:1,count:9,face:3},2)
    cups.act(game,game.turnId,{type:'challenge',round:1},3)
    for(const p of game.players)if(!p.opened)cups.act(game,p.id,{type:'open',round:1},4)
    const {labels,moving}=render(cups,game,'guest',{},{lowFx:true})
    assert.ok(!moving)
    assert.ok(labels.includes(enough?'刚好够':'差 1 颗'))
    assert.ok(!labels.some(label=>label.includes('万能')))
  }
})

function started(){
  const g=pads.create(players.slice(0,3),{},0)
  pads.act(g,'p0',{type:'choose',index:0,round:1},1)
  return g
}
const stroke=(g,chunk=pen(1,1)+point(10,23))=>pads.act(g,'p0',{type:'ink',round:1,base:g.rev,chunk},2)

test('笔尖仅跟随新增公开笔迹，静止、撤销、重连和减弱动效均收起',()=>{
  const g=started(),local={}
  const draw=options=>render(pads,g,'p1',local,options)
  assert.ok(!draw().moving)
  stroke(g)
  assert.ok(draw().moving)
  assert.ok(!render(pads,g,'p1').moving)
  assert.ok(!draw({now:461}).moving)
  stroke(g,point(30,38))
  assert.ok(draw({now:470}).moving)
  pads.act(g,'p0',{type:'undo',base:g.rev,round:1},3)
  assert.ok(!draw({now:480}).moving)
  stroke(g)
  assert.ok(!draw({reducedMotion:true}).moving)
})

test('猜中分数即时可见但不显示答案，揭晓作品上的互动分别指向画手和首位猜中者',()=>{
  const g=started(),local={}
  stroke(g)
  const guess=()=>render(pads,g,'p1',local)
  guess()
  pads.act(g,'p1',{type:'guess',text:g.word,round:1},4)
  const solved=guess()
  assert.ok(solved.moving&&solved.labels.includes('猜中 +3')&&!solved.labels.includes(g.word))
  const other=render(pads,g,'p2')
  assert.ok(other.buttons.has('输入答案')&&other.labels.includes('1 人猜中'))
  assert.ok(!other.labels.includes(g.word))
  const artist=render(pads,g,'p0',{hideSketch:true})
  assert.ok(artist.labels.includes('画手 +1')&&!artist.labels.includes(g.word))
  pads.act(g,'p2',{type:'pass',round:1},5)
  const shown=render(pads,g,'p2',{},{reducedMotion:true})
  assert.ok(!shown.moving&&shown.labels.includes(g.word))
  assert.ok(shown.buttons.get('下一题').y+44<=514)
  shown.buttons.get('回应画手 朋友0').fn()
  shown.buttons.get('回应最先猜中者 朋友1').fn()
  assert.deepEqual(shown.responses,['p0','p1'])
  assert.equal(render(pads,g,'guest').buttons.size,0)
})
