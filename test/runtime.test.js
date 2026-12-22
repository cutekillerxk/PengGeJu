import test from 'node:test'
import assert from 'node:assert/strict'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRuntime, MAINTENANCE_MS } from '../server/runtime.js'

function fixture(backupFile) {
  let t = 0
  const runtime = createRuntime({clock:()=>123456,monotonic:()=>t,backupFile})
  const params = {sockets:new Set(), rooms:new Map(), settlementRetry:new WeakMap(), pendingResults:2, aiFallbacks:3}
  return {runtime,params,advance:ms => {t+=ms}, read:()=>runtime.snapshot(params)}
}

test('管理统计排除管理连接和断开的房间，待补记包含离线牌桌且没有玩家资料', () => {
  const {runtime,params,read} = fixture()
  const guest = {readyState:1}, seat = {readyState:1}, viewer = {readyState:1}, closed = {readyState:3}
  for (const socket of [guest,seat,closed]) runtime.track(socket)
  params.sockets = [guest,seat,viewer,closed]
  const online = {uid:'12345678',client:seat}
  const offline = {gameId:'spy',players:[{client:closed},{bot:true}],game:{phase:'speak'}}
  params.rooms.set('123456',offline)
  params.rooms.set('654321',{gameId:'poker',players:[online],game:{phase:'preflop'}})
  params.rooms.set('987654',{gameId:'uno',players:[online],game:{phase:'ended'}})
  params.rooms.set('245623',{gameId:'fuse',players:[online]})
  params.settlementRetry.set(offline,42)
  const result=read()
  assert.deepEqual(result.games,{spy:0,uno:0,ddz:0,poker:1,fuse:0,sync:0,dice:0,sketch:0,tianji:0})
  assert.equal(result.online,2)
  assert.equal(result.rooms,3)
  assert.equal(result.active,1)
  assert.equal(result.aiFallbacks,3)
  assert.equal(result.pendingResults,2)
  assert.equal(result.pendingRooms,1)
  assert.ok(result.rssMiB>0)
  assert.equal(result.now,123456)
  assert.doesNotMatch(JSON.stringify(result),/12345678|654321|preflop|uid|players/)
})

test('倒计时调度只统计近一分钟的超时 P95，空窗口不显示伪零值', () => {
  const {runtime,advance,read}=fixture()
  assert.equal(read().loopP95Ms,null)
  for(let delay=1;delay<=20;delay++){
    advance(MAINTENANCE_MS+delay)
    runtime.sample()
  }
  assert.equal(read().loopP95Ms,19)
  advance(60_001)
  assert.equal(read().loopP95Ms,null)
})

test('仅传递备份时间戳，状态文件损坏和缺失不阻塞管理报告', t => {
  const dir=mkdtempSync(join(tmpdir(),'pgj-runtime-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const file=join(dir,'backup-status.json')
  const {read}=fixture(file)
  assert.equal(read().backupAt,null)
  writeFileSync(file,'{')
  assert.equal(read().backupFailedAt,null)
  writeFileSync(file,JSON.stringify({backupAt:999,backupFailedAt:1000,path:'/secret'}))
  assert.equal(read().backupAt,999)
  assert.equal(read().backupFailedAt,1000)
  assert.ok(!JSON.stringify(read()).includes('secret'))
  writeFileSync(file,JSON.stringify({backupAt:'bad',backupFailedAt:-5}))
  assert.equal(read().backupAt,null)
  assert.equal(read().backupFailedAt,null)
})
