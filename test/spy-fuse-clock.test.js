import assert from 'node:assert/strict'
import test from 'node:test'
import {spy} from '../client/spy.js'
import {fuse} from '../client/fuse.js'
import {create,view} from '../server/games/fuse.js'
import {painter} from '../client/draw.js'
const players=n=>Array.from({length:n},(_,i)=>({id:'p'+i,name:'玩家'+i,avatar:i%8,alive:true,playing:true,voted:false,confirmed:false}))
function draw(fn,g,{width=296,height=514,local={},active=true,id='p0',deal=false}={}){
  const labels=[],clocks=[]
  const ctx=new Proxy({fillText:v=>labels.push(v),measureText:v=>({width:[...String(v)].length*12})},
    {get:(o,k)=>o[k]??(()=>{})})
  const ui=painter(ctx,{})
  Object.assign(ui,{width,height,now:100,tween:1,allowReact:true,seats:new Map(),slots:new Map(),
    seat:(id,x,y,r)=>ui.seats.set(id,{x,y,r}),clock:{active,seconds:4},
    actionClock:(x,y,w,h)=>clocks.push({x,y,w,h})})
  if(deal)ui.motion={deal:true,starts:new Map(g.players.map(p=>[p.id,[300,500,700,900]])),elapsed:2,duration:1300,flight:400}
  const used=fn(ui,g,id,()=>{},local,()=>{},{},{players:g.players})
  return {used,clocks,labels,targets:ui.targets}
}
function spyRound(phase,n=12,practice=false){
  const people=players(n)
  return {phase,practice,players:people,round:2,deadline:4100,turnId:phase==='speak'?'p0':null,spyCount:2,
    candidateIds:people.map(p=>p.id),winnerIds:[],clues:[],word:'聚会',message:'准备下一轮'}
}
function bombRound(phase,n=10){
  const g=view(create(players(n),{},0),'p0')
  return {...g,phase,deadline:4100,rescuerId:phase==='rescue'?'p0':null,turnId:phase==='rescue'?'p'+n/2:'p0',canRescue:phase==='rescue'}
}
const all=['kit','skip','double','bottom','gift','scan','reverse','shuffle']

function verifyClock({clocks,labels,targets},height,below){
  assert.equal(clocks.length,1)
  const c=clocks[0]
  assert.ok(c.h>=32&&c.x>=0&&c.y>=0&&c.y+c.h<=height&&c.x+c.w<=296)
  assert.ok(!labels.some(label=>/\d+s/.test(label)),'操作时不再显示顶部秒数')
  for(const t of targets)assert.ok(t.y+t.h<=c.y||t.y>=c.y+c.h,'遮住了 '+t.label)
  if(below){
    const t=targets.find(t=>t.label===below)
    assert.ok(t&&t.y>=c.y+c.h&&t.y-c.y-c.h<=12,below+' 上方应显示倒计时')
  }
}
test('拆弹搭档首发、抽牌、选牌、救援和盖牌都在操作区显示唯一倒计时',()=>{
  for(const height of [452,485,514,620,790])for(const phase of ['play','rescue','route']){
    const g=bombRound(phase)
    g.hand=g.partnerHand=all
    const table=draw(fuse,g,{height})
    assert.ok(table.used<=height)
    verifyClock(table,height,{play:'抽一张',rescue:'拆弹救搭档',route:'牌顶'}[phase])
    verifyClock(draw(fuse,g,{height,local:{hideFuse:true}}),height,'查看我的手牌')
    if(phase==='play'){
      verifyClock(draw(fuse,g,{height,deal:true}),height)
      verifyClock(draw(fuse,g,{height,local:{fuse:{seq:g.seq,tool:'skip'}}}),height,'使用跳过')
    }
  }
})
test('拆弹搭档非行动方和缺少拆弹牌时只展示普通时间',()=>{
  const g=bombRound('rescue')
  g.canRescue=false
  g.hand=[]
  const out=draw(fuse,g,{active:false})
  assert.equal(out.clocks.length,0)
  assert.ok(out.labels.includes('没有拆弹牌，无法救援'))
  assert.ok(out.labels.includes('4s'))
  const waiting=draw(fuse,bombRound('play'),{id:'p1',active:false})
  assert.equal(waiting.clocks.length,0)
  assert.ok(waiting.labels.includes('4s'))
})
test('卧底十二人小屏看词、发言、匿名投票及重投都保留完整按钮和计时区',()=>{
  for(const height of [452,514,620,790])for(const phase of ['reveal','speak','vote']){
    const g=spyRound(phase)
    g.retry=phase==='vote'
    const local={spyPhase:phase,spyRound:g.round,spyRetry:g.retry,spyTurn:g.turnId,readWord:true,peek:true,voteTarget:'p1'}
    const screen=draw(spy,g,{height,local})
    assert.ok(screen.used<=height)
    verifyClock(screen,height,{reveal:'记住了，盖好词卡',speak:'我说完了',vote:'确认投给 玩家1'}[phase])
    if(phase==='reveal')verifyClock(draw(spy,g,{height,deal:true}),height)
  }
})
test('卧底陪练短列表提示紧邻确认键，长列表在第一条线索前显示提示',()=>{
  const g=spyRound('vote',5,true)
  const local={spyPhase:'vote',spyRound:g.round,spyTurn:null,voteTarget:'p1'}
  const small=draw(spy,g,{local})
  assert.ok(small.used<=514)
  verifyClock(small,514,'确认投给 玩家1')
  const long=draw(spy,spyRound('vote',12,true))
  verifyClock(long,514)
  assert.ok(long.clocks[0].y<long.targets.find(t=>t.label==='选择玩家1').y)
})
test('卧底已确认、已投票、非当前发言人或已出局都不催，阶段进度仍可见',()=>{
  for(const phase of ['reveal','speak','vote']){
    const g=spyRound(phase)
    if(phase==='reveal')g.players[0].confirmed=true
    if(phase==='vote')g.players[0].voted=true
    if(phase==='speak')g.turnId='p1'
    const table=draw(spy,g,{active:false})
    assert.equal(table.clocks.length,0)
    assert.ok(table.labels.some(v=>v.includes('4s')))
    if(phase!=='speak')assert.ok(table.labels.some(v=>v.includes('1 / 12')))
    g.players[0].alive=false
    assert.equal(draw(spy,g).clocks.length,0)
  }
})
