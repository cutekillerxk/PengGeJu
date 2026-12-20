import test from 'node:test'
import assert from 'node:assert/strict'
import {frameBudget} from '../client/frame-budget.js'
import {chipLayers} from '../client/poker.js'
import {unanimous,revealTime,ballot} from '../client/poll-effects.js'

test('只在持续低帧率时简化特效，空闲和一次卡顿不误判，恢复时避免反复跳变',()=>{
  const check=frameBudget()
  assert.equal(check(0,true),false)
  assert.equal(check(65,true),false)
  assert.equal(check(99,false),false)
  assert.equal(check(1000,true),false)
  for(let i=1;i<=8;i++)check(1000+i*35,true)
  assert.equal(check(1300,true),true)
  assert.equal(check(1316,true),true)
  for(let i=1;i<=40;i++)check(1316+i*16,true)
  assert.equal(check(1972,true),false)
})

test('筹码堆按盲注变化且层数有上限',()=>{
  assert.deepEqual([0,1,20,80,1600,1e6].map(n=>chipLayers(n,20)),[0,1,2,3,6,6])
  assert.equal(chipLayers(200,100),chipLayers(40,20))
})

test('匿名投票揭晓只使用当轮汇总，断线回来与减弱动效直接展示结果',()=>{
  const labels=[]
  const ui={dot(){},box(){},icon(){},text:n=>labels.push(n),motion:{old:{phase:'vote',players:[{id:1,alive:true},{id:2,alive:false}]},elapsed:460}}
  for(const id of [1,2])ballot(ui,{id,votes:3},60,65,42)
  assert.deepEqual(labels,[2])
  assert.equal(revealTime(ui,'predict'),1)
  ui.reducedMotion=true
  assert.equal(revealTime(ui,'vote'),1)
  assert.equal(revealTime({},'vote'),1)
  const round={players:[{}, {}, {}], result:{counts:[0,3,0],votes:3}}
  assert.ok(unanimous(round))
  round.players.push({})
  assert.ok(!unanimous(round))
})
