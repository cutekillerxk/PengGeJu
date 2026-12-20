import test from 'node:test'
import assert from 'node:assert/strict'
import { on, once } from 'node:events'
import { createServer } from 'node:http'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, rmdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { serialize } from 'node:v8'
import WebSocket from 'ws'
import { sender } from '../test-support/protocol.js'
import { sqlite } from '../server/sqlite.js'
import { openAccounts } from '../server/accounts.js'
import { openSpyLibrary } from '../server/spy-library.js'
import { roomStore } from '../server/room-store.js'
import { attachRooms } from '../server/rooms.js'

function temporary(t, close) {
  const root = resolve(tmpdir())
  const dir = mkdtempSync(join(root,'penggeju-snapshot-'))
  t.after(async () => {
    await close?.()
    assert.equal(dirname(resolve(dir)), root)
    rmSync(dir,{recursive:true,force:true,maxRetries:3})
  })
  return dir
}

function lock(file) {
  const db = sqlite(file)
  db.exec('BEGIN IMMEDIATE')
  return () => { db.exec('ROLLBACK'); db.close() }
}

// The timers and shutdown paths are real. Advancing the injected clock lets
// the replay/lock tests use deterministic cutoffs without long delays.
async function table(t) {
  const dir = temporary(t,async()=>{unlock();await shutdown()}), file = join(dir,'rooms.sqlite')
  let now = 1800000000000
  let server,accounts,store,stop,release
  async function boot() {
    accounts = openAccounts(join(dir,'accounts.sqlite'))
    store = roomStore(file)
    server = createServer()
    stop = attachRooms(server,{games:['poker'],accounts,store,clock:()=>now})
    server.listen(0,'127.0.0.1')
    await once(server,'listening')
  }
  async function shutdown() {
    if(!stop)return
    stop()
    await new Promise(resolve=>server.close(resolve))
    accounts.close()
    stop=null
  }
  function unlock() { release?.(); release=null }
  async function phone(name, credentials) {
    const ws = new WebSocket('ws://127.0.0.1:'+server.address().port+'/ws')
    const frames = on(ws,'message',{signal:AbortSignal.timeout(5000)})
    t.after(()=>frames.return())
    await once(ws,'open')
    const send = sender(ws)
    const take = async (type,match=()=>true)=>{
      for (;;) {
        const msg=JSON.parse((await frames.next()).value[0])
        if(msg.type===type&&match(msg))return msg
        assert.equal(msg.type,'state',msg.message)
      }
    }
    const state = async pred=>(await take('state',m=>!pred||pred(m.room))).room
    send({type:'account',token:credentials?.token,name,avatar:0})
    const {account,token}=await take('account')
    return {send,take,state,token,uid:account.uid}
  }
  await boot()
  const host=await phone('甲')
  host.send({type:'create',gameId:'poker'})
  const seat=await host.take('session')
  const guest=await phone('乙')
  guest.send({type:'join',code:seat.code})
  await guest.take('session')
  guest.send({type:'ready',ready:true})
  await host.state(r=>r.players.length===2&&r.players.every(p=>p.ready))
  host.send({type:'start'})
  await host.state(r=>r.game?.turnId===seat.id)
  assert.equal(store.flush(now),true)
  assert.equal(existsSync(file+'.pending'),false)
  return {
    file, host, store, at:now,
    hold(){release=lock(file)},
    unlock,advance(ms){now+=ms},
    scores(){return [host,guest].map(p=>accounts.read(p.uid).recent.map(e=>e.change))},
    async restart(){
      await shutdown()
      unlock()
      now+=10000
      await boot()
      const p=await phone('甲',host)
      p.send({type:'resume',token:seat.token,code:seat.code})
      return p
    },
  }
}

function checkResult(room) {
  assert.equal(room.game.phase,'ended')
  assert.deepEqual(room.players.map(p=>[p.chips,p.score,p.played]),[[990,-10,1],[1010,10,1]])
  assert.equal(room.partyCount,1)
}

test('房间库被锁时私有备用快照恢复终局，筹码、账号和战报多次重启只结算一次',async t=>{
  const x=await table(t)
  x.hold()
  const mark=x.store.mark
  // Crash point: the terminal engine state is saved, the account write
  // succeeds, but the post-settlement snapshot never reaches either route.
  x.store.mark=room=>{if(!room.scored)mark(room)}
  x.host.send({type:'act',action:{type:'fold'}})
  checkResult(await x.host.state())
  assert.deepEqual(x.scores(),[[-10],[10]])
  assert.ok(existsSync(x.file+'.pending'))
  for(let n=0;n<2;n++){
    const p=await x.restart()
    await p.take('session')
    checkResult(await p.state())
    assert.deepEqual(x.scores(),[[-10],[10]])
    p.send({type:'party'})
    const {report}=await p.take('party')
    assert.equal(report.recent.length,1)
    assert.equal(report.recent[0].at,x.at)
    assert.equal(existsSync(x.file+'.pending'),false)
  }
})

test('双写失败暂停结算和新开局，恢复后按原时间补记，不能用旧快照重打',async t=>{
  const x=await table(t)
  x.hold()
  const block=x.file+'.pending.tmp'
  mkdirSync(block)
  x.host.send({type:'act',action:{type:'fold'}})
  assert.match((await x.host.take('error')).message,/重试保存/)
  assert.equal((await x.host.state(r=>r.game?.phase==='ended')).settling,true)
  x.host.send({type:'lobby'})
  assert.match((await x.host.take('error')).message,/等待本局保存/)
  assert.deepEqual(x.scores(),[[],[]])
  x.unlock()
  x.advance(1100)
  checkResult(await x.host.state(r=>r.partyCount===1))
  x.host.send({type:'party'})
  assert.equal((await x.host.take('party')).report.recent[0].at,x.at)
  assert.deepEqual(x.scores(),[[-10],[10]])
  rmdirSync(block)
  const p=await x.restart()
  await p.take('session')
  checkResult(await p.state())
})

test('历史旧版本只剩已入账牌局的发牌快照，不恢复错误筹码，也不清空原记录',async t=>{
  const x=await table(t)
  // Simulate a legacy build that recorded the results while silently
  // dropping every snapshot after the initial preflop state.
  x.store.mark=()=>{}
  x.host.send({type:'act',action:{type:'fold'}})
  checkResult(await x.host.state())
  const p=await x.restart()
  assert.equal((await p.take('error')).reason,'expired')
  assert.deepEqual(x.scores(),[[-10],[10]])
  const reader=sqlite(x.file,{readOnly:true})
  try{
    assert.equal(reader.get('SELECT COUNT(*) n FROM snapshots',[]).n,1)
  }finally{reader.close()}
})

test('升级旧快照、同毫秒反复写入、备用文件遗留、锁中删除均不会恢复旧状态',t=>{
  const file=join(temporary(t),'rooms.sqlite')
  const now=20000,ttl=300000,code='100001'
  const data={code,players:[{id:'p',offlineAt:now}],serial:1}
  const legacy=sqlite(file)
  legacy.exec('CREATE TABLE snapshots(code TEXT PRIMARY KEY, saved INTEGER NOT NULL, payload TEXT NOT NULL)')
  legacy.run('INSERT INTO snapshots VALUES(?,?,?)',[code,now,serialize({format:1,data}).toString('base64')])
  legacy.close()
  let store=roomStore(file)
  assert.equal(store.load(now,ttl)[0].serial,1)
  let unlock=lock(file)
  store.mark({...data,serial:2})
  assert.equal(store.flush(now),true)
  const old=readFileSync(file+'.pending')
  mkdirSync(file+'.pending.tmp')
  store.mark({...data,serial:3})
  assert.equal(store.flush(now),false)
  assert.deepEqual(readFileSync(file+'.pending'),old)
  unlock()
  store.close(now)
  rmdirSync(file+'.pending.tmp')
  // Replay the window after COMMIT and before unlink, even if saved times tie.
  writeFileSync(file+'.pending',old)
  store=roomStore(file)
  assert.equal(store.load(now,ttl)[0].serial,3)
  unlock=lock(file)
  store.remove(code)
  store.close(now)
  unlock()
  store=roomStore(file)
  assert.deepEqual(store.load(now,ttl),[])
  store.close(now)
  assert.equal(existsSync(file+'.pending'),false)
})

test('同步写锁等待受限，账号、补记与词库不会占住整段反应时间',t=>{
  const dir=temporary(t,()=>{accounts.close();library.close()})
  const file=join(dir,'accounts.sqlite'),words=join(dir,'spy.sqlite')
  const accounts=openAccounts(file),library=openSpyLibrary(words)
  const {uid}=accounts.create({name:'甲',avatar:0})
  const record=()=>accounts.record('hand','poker','friends',[{uid,change:10}],1)
  const underLock=(path,operations)=>{
    const unlock=lock(path)
    try{
      for(const fn of operations){
        const start=performance.now()
        assert.throws(fn,/locked|busy/i)
        assert.ok(performance.now()-start<500,'不应等到旧的 2 秒超时')
      }
    }finally{unlock()}
  }
  underLock(file,[record,()=>accounts.update(uid,{name:'乙',avatar:1}),()=>accounts.issueKey(uid)])
  underLock(words,[()=>library.save(uid,{name:'新词库',pairs:[['香蕉','苹果']]})])
  const reader=sqlite(file,{readOnly:true})
  try{
    assert.equal(reader.get('PRAGMA busy_timeout',[]).timeout,15)
    assert.throws(()=>reader.exec('DELETE FROM users'),/read.?only/i)
    if(process.getBuiltinModule?.('node:sqlite')){
      reader.exec('BEGIN')
      assert.equal(reader.get('SELECT COUNT(*) n FROM results',[]).n,0)
      record()
      assert.equal(accounts.read(uid).recent.length,1)
      assert.equal(reader.get('SELECT COUNT(*) n FROM results',[]).n,0)
      reader.exec('COMMIT')
      assert.equal(reader.get('SELECT COUNT(*) n FROM results',[]).n,1)
    }
  }finally{reader.close()}
})
