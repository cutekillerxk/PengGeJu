import test from 'node:test'
import assert from 'node:assert/strict'
import {seating,rotate} from '../server/seating.js'
test('负方让位跳过暂离或未准备的队首，保留其位置',()=>{
  const players=Array.from({length:6},(_,i)=>({id:String(i),order:i+1,ready:i!==4,client:i!==3}))
  const room={players,tail:6,rotation:true}
  rotate(room,new Set(['0','1']),3)
  const {seated,queue}=seating(room,3)
  assert.deepEqual([...seated],['5','1','2'])
  assert.deepEqual([...queue.keys()],['3','4','0'])
})
