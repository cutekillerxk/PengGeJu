import test from 'node:test'
import assert from 'node:assert/strict'
import { serialize,deserialize } from 'node:v8'
import { create,act,tick,view,applySyncSettings,syncSettingsView } from '../server/games/sync.js'
import { readQuestions,defaults } from '../server/games/sync-settings.js'
import { people,polls } from '../server/games/sync-prompts.js'
import { syncAction } from '../server/bots/sync.js'
import { applyAction,advance } from '../server/room-turns.js'

const roster=n=>Array.from({length:n},(_,i)=>({id:'p'+i,name:'小伙伴'+i,avatar:i%8,secret:'hidden'}))
const fresh=(n=3,config={})=>create(roster(n),config,0)
const submit=(g,i,index)=>act(g,'p'+i,{type:g.phase,round:g.round,index},g.deadline-1)
const all=(g,indices=[])=>g.players.forEach((_,i)=>submit(g,i,indices[i]))

test('内置 52 题与自编题目共用字数和选项约束；自编优先，缺题去重补齐',()=>{
  for(const [mode,items] of [['people',people],['poll',polls]]){
    assert.ok(items.length>=20)
    for(const custom of items)assert.equal(readQuestions({...defaults,mode,custom}).length,1)
    const repeated=items[0].split('|')[0]
    for(let i=0;i<25;i++){
      const g=fresh(12,{mode,custom:items[0]})
      assert.equal(new Set(g.questions.map(q=>q.question)).size,5)
      assert.equal(g.questions[0].question,repeated)
      if(mode==='people')assert.deepEqual(g.questions[0].options,g.players.map(p=>p.name))
    }
  }
  assert.throws(()=>fresh(2))
  assert.throws(()=>fresh(13))
  assert.deepEqual(readQuestions({...defaults,custom:'饭后｜散步｜甜点'}),[{question:'饭后',options:['散步','甜点']}])
  for(const custom of ['题','题|A','题|A|Ａ','题|A|B|C|D|E','题|A||B','|A|B','题|A|B\n题|b|c',
    '题|\u202eA|B','题|<A>|B','题|12345678901|B','题'.repeat(31)+'|a|b',polls.slice(0,6).join('\n')]){
    assert.throws(()=>readQuestions({...defaults,custom}))
  }
})

test('题目设置拒绝无效请求且不污染已生效配置，非房主永远拿不到自编原文',()=>{
  const room={hostId:'p0'}
  const settings={...defaults,custom:'去哪里？|山里|海边\n吃什么？|面条|米饭'}
  applySyncSettings(room,settings)
  for(const bad of [{mode:'fake'},{mode:'people'},{anonymous:0},{custom:4},{custom:'x|a'}]){
    assert.throws(()=>applySyncSettings(room,{...settings,...bad}))
    assert.deepEqual(room.syncSettings,settings)
  }
  assert.equal(syncSettingsView(room,'p0').custom,settings.custom)
  assert.deepEqual(syncSettingsView(room,'p1'),{anonymous:true,mode:'poll',count:2})
  room.game=fresh(3,settings)
  assert.ok(!('custom' in syncSettingsView(room,'p0')))
  assert.doesNotMatch(JSON.stringify(view(room.game,'p0')),/吃什么|米饭|hidden/)
})

test('私选、预测、公布结果三个阶段隔离。匿名时只返回个人选择与公开汇总，观战者没有个人数据',()=>{
  for(const anonymous of [true,false]){
    const g=fresh(3,{anonymous})
    submit(g,0,1)
    assert.equal(view(g,'p0').mine.answer,1)
    assert.equal(view(g,'p1').mine.answer,null)
    assert.ok(!('mine' in view(g,'watcher')))
    assert.ok(!('answer' in view(g,'p1').players[0]))
    submit(g,1,1)
    submit(g,2,0)
    submit(g,0,1)
    const v=view(g,'p1')
    assert.ok(!('result' in v))
    assert.ok(!('answer' in v.players[0]))
    assert.ok(!('guess' in v.players[0]))
    assert.ok(!('questions' in v))
    v.options[0]='修改客户端'
    assert.notEqual(g.questions[0].options[0],v.options[0])
    submit(g,1,0)
    submit(g,2,0)
    const shown=view(g,'watcher')
    assert.deepEqual(shown.result.leading,[1])
    assert.equal('answer' in shown.players[0],!anonymous)
    assert.ok(shown.players.every(p=>!('guess' in p)))
    assert.equal(shown.players[0].hits,1)
    all(g)
    const next=view(g,'p1')
    assert.equal(next.round,2)
    assert.deepEqual(next.mine,{answer:null,guess:null})
    assert.ok(!('result' in next))
  }
})

test('拒绝观战、过期、越界与重复操作；其他人同时提交不重置倒计时或抹掉决策',()=>{
  const g=fresh(), room={game:g,gameId:'sync',decision:0,botJobs:[]}
  g.clockMs=25000
  const send=(index,extra={})=>applyAction(room,'p0',{type:'answer',round:1,index,...extra},450)
  for(const i of [undefined,NaN,-1,0.25,'1',true,null,4,999])assert.throws(()=>send(i))
  assert.throws(()=>send(0,{type:'predict'}))
  assert.throws(()=>send(0,{round:2}))
  assert.throws(()=>act(g,'p0',{type:'answer',round:1,index:1},g.deadline))
  assert.throws(()=>act(g,'watcher',{type:'answer',round:1,index:1},400))
  send(0)
  assert.throws(()=>send(1))
  assert.equal(g.players[0].answer,0)
  applyAction(room,'p1',{type:'answer',round:1,index:1},500)
  assert.equal(room.decision,0)
  assert.equal(g.deadline,25000)
  assert.equal(g.clockMs,25000)
  applyAction(room,'p2',{type:'answer',round:1,index:1},750)
  assert.equal(room.decision,1)
  assert.equal(g.clockMs,15000)
  assert.equal(advance(room,15749),false)
  assert.equal(advance(room,15750),true)
  assert.equal(room.decision,2)
  assert.equal(g.clockMs,10000)
  assert.ok(g.players.every(p=>!p.hits&&!p.attempts))
})

test('并列第一都算命中，冠军可并列。每轮只记录一次匹配率，结果可经快照恢复',()=>{
  let g=fresh(4)
  for(let i=0;i<5;i++){
    all(g,[0,0,1,1])
    g=deserialize(serialize(g))
    submit(g,0,0)
    submit(g,1,1)
    assert.equal(tick(g,g.deadline),true)
    assert.deepEqual(g.result.leading,[0,1])
    assert.equal(g.players[0].hits,i+1)
    assert.equal(g.players[1].hits,i+1)
    assert.equal(g.players[2].attempts,0)
    all(g)
  }
  assert.equal(g.phase,'ended')
  assert.deepEqual(g.winnerIds,['p0','p1'])
  assert.equal(view(g,'p0').agreement,33)
  assert.equal(tick(g,Infinity),false)
  assert.throws(()=>submit(g,0,0))
})

test('超时弃权不会代投，单票不公布选项，无有效预测整局作废，全错不发胜分',()=>{
  const g=fresh(3,{anonymous:false})
  submit(g,0,1)
  tick(g,g.deadline)
  assert.equal(g.phase,'result')
  assert.deepEqual(g.result.leading,[])
  assert.ok(g.result.counts.every(n=>n===0))
  assert.ok(view(g,'p1').players.every(p=>!('answer' in p)))
  while(g.phase!=='ended')tick(g,g.deadline)
  assert.ok(g.voided)
  const missed=fresh()
  submit(missed,0,0)
  submit(missed,1,0)
  tick(missed,missed.deadline)
  assert.throws(()=>submit(missed,2,0))
  submit(missed,0,1)
  submit(missed,1,1)
  while(missed.phase!=='ended')tick(missed,missed.deadline)
  assert.equal(missed.voided,false)
  assert.deepEqual(missed.winnerIds,[])
  assert.equal(view(missed,'p0').agreement,100)
})

test('两种模式、三档陪练、最小至最大桌型，仅凭自己的公开视图走完五题，无超时',()=>{
  for(const mode of ['poll','people'])for(const level of ['easy','normal','hard'])for(let n=3;n<=12;n++){
    const g=fresh(n,{mode})
    g.botLevel=level
    let actions=0
    while(g.phase!=='ended'){
      assert.ok(++actions<=15*n)
      const {id}=g.players.find(p=>!p.done)
      const v=view(g,id)
      const action=syncAction(v,id)
      act(g,id,action,g.deadline-1)
    }
    assert.equal(actions,15*n)
    assert.ok(g.players.every(p=>p.attempts===5&&p.hits<=5))
    assert.equal(g.voided,false)
  }
})
