import test from 'node:test'
import assert from 'node:assert/strict'
import { questionLines } from '../client/sync.js'
import { turnClock } from '../client/turn-clock.js'
import { feedback } from '../client/feedback.js'
import { people,polls } from '../server/games/sync-prompts.js'

test('默契题干在窄屏按字宽均衡分行，标点不孤悬',()=>{
  const ctx={measureText:s=>({width:[...s].length*17})}
  for(const text of [...people,...polls.map(p=>p.split('|')[0])]){
    const lines=questionLines(ctx,text,252)
    assert.equal(lines.join(''),text)
    assert.ok(lines.every(line=>line.length<=14&&!/^[，。！？]/.test(line)))
    if(lines.length>1)assert.ok(Math.abs(lines[0].length-lines[1].length)<=3)
  }
})

test('独立操作区倒计时只给未提交的本人，反馈仅显示已完成的玩家',()=>{
  const g={phase:'answer',deadline:25000,players:[{id:'a',done:false},{id:'b',done:true}]}
  assert.ok(turnClock('sync',g,'a',0).due)
  for(const id of ['b','observer'])assert.ok(!turnClock('sync',g,id,0).active)
  const next={...g,phase:'predict'}
  assert.match(turnClock('sync',next,'a',13000).label,/票数/)
  assert.equal(feedback(g,next,'a').sound,'turn')
  const result={...next,phase:'result'}
  assert.ok(!turnClock('sync',result,'a',13000).active)
  assert.equal(feedback(next,result,'a').sound,'reveal')
})
