import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openAccounts } from '../server/accounts.js'
import { createPartyService } from '../server/party.js'
import { sqlite } from '../server/sqlite.js'
import { publicFlair } from '../server/growth.js'

function fixture(t) {
  const dir=mkdtempSync(join(tmpdir(),'penggeju-growth-'))
  let db
  const file=join(dir,'accounts.sqlite')
  function reopen() {
    db?.close()
    return db=openAccounts(file)
  }
  t.after(()=>{
    db?.close()
    rmSync(dir,{recursive:true,force:true,maxRetries:3})
  })
  return {file,reopen,close(){db.close();db=null}}
}

test('旧账号升级后按历史结算计算经验，恢复、改名、重放不会覆盖装扮或重复解锁',t=>{
  const {file,reopen,close}=fixture(t)
  let db=reopen()
  const {uid,token}=db.create({name:'合成训练员',avatar:4})
  db.record('first','poker','friends',[{uid,change:-10}],1)
  db.record('second','poker','friends',[{uid,change:10}],2)
  db.record('third','sync','practice',[{uid,change:1}],3)
  close()
  const legacy=sqlite(file)
  legacy.exec('DROP TABLE account_looks; DROP TABLE account_achievements; DROP TABLE account_gatherings; PRAGMA user_version=2')
  legacy.close()
  db=reopen()
  assert.equal(db.authenticate(token),uid)
  const state=db.read(uid).growth
  assert.equal(state.level,2)
  assert.equal(state.xp,28)
  assert.equal(state.next,50)
  assert.equal(state.gatherings.length,0)
  assert.ok(db.equip(uid,{title:'starter',frame:'sun',theme:'sea'}))
  assert.ok(db.equip(uid,{fx:'stars',back:'tide'}))
  const look=db.read(uid).growth.look
  assert.deepEqual(look,{title:'starter',frame:'sun',theme:'sea',back:'tide',fx:'stars'})
  for(const patch of [null,[],{},JSON.parse('{"__proto__":"tide"}'),{theme:'lilac'}, {level:100}, {xp:1e9},
    {title:'collector'}, {title:'<i>hello</i>'}, {fx:[]}, {frame:'leaf',theme:{}}]) {
    assert.equal(db.equip(uid,patch),false)
  }
  db.record('second','poker','friends',[{uid,change:4000,feats:['hero']}],3)
  const key=db.issueKey(uid)
  db.update(uid,{name:'午后',avatar:3})
  db=reopen()
  assert.equal(db.recover(key,null).uid,uid)
  assert.deepEqual(db.read(uid).growth,{...state,look})
  assert.deepEqual(db.publicFlair(uid),{title:'开局搭子',frame:'sun'})
  assert.ok(db.equip(uid,{title:'',frame:''}))
  assert.equal(db.publicFlair(uid),null)
})

test('新账号不能伪造等级，查询限最近五场聚会，账号只看到自己的汇总',t=>{
  const {reopen}=fixture(t)
  const db=reopen()
  const {uid}=db.create({name:'搭子',avatar:1})
  const guest=db.create({name:'同桌',avatar:2}).uid
  assert.equal(db.equip(uid,{frame:'sun'}),false)
  assert.equal(db.equip(uid,{fx:'stars'}),false)
  assert.equal(db.equip(uid,{title:'starter'}),false)
  assert.equal(db.equip(uid,{title:'debut'}),true)
  for(let i=0;i<7;i++) {
    const key=String(i).padStart(20,'a')
    db.record('day'+i,'sync','friends',[{uid,change:1},{uid:guest,change:0}],100*i,key)
    db.record('other'+i,'spy','friends',[{uid,change:0}],100*i+10,key)
  }
  const {growth:g}=db.read(uid)
  assert.equal(g.gatherings.length,5)
  assert.deepEqual(g.gatherings[0],{firstAt:600,lastAt:610,played:2,won:1,games:['spy','sync']})
  assert.equal(g.gatherings[4].firstAt,200)
  assert.equal(db.read(guest).growth.gatherings[0].played,1)
  assert.equal(db.report({gameId:'sync'}).users.find(p=>p.uid===uid).scores.sync,7)
  assert.equal(publicFlair(g).title,'初来乍到')
  assert.ok(!JSON.stringify(g).includes(guest))
  assert.ok(!JSON.stringify(g).includes('aaaaaaaa'))
})

test('达成称号由真实结算判定，写入失败后脱敏补记，重启不重复入账',t=>{
  const {reopen}=fixture(t)
  let db=reopen()
  const {uid}=db.create({name:'好搭档',avatar:1})
  const other=db.create({name:'好朋友',avatar:4}).uid
  const service=createPartyService({accounts:db})
  const players=[{id:'A',name:'好搭档',uid,avatar:1},{id:'B',name:'好朋友',uid:other,avatar:4}]
  const room={players,gameId:'sync',game:{players:players.map((p,i)=>({...p,hits:i?1:5})),
    phase:'ended',total:5,winnerIds:['A'],seq:1},match:{id:'test-only-answer',mode:'friends',uids:new Map([['A',uid],['B',other]])}}
  service.start(room,5)
  db.record=()=>{throw Error('模拟写入延迟')}
  assert.ok(service.finish(room,[{uid,change:1},{uid:other,change:0}],10).pending)
  db=reopen()
  const resumed=createPartyService({accounts:db})
  resumed.tick(20)
  resumed.tick(30)
  const g=db.read(uid).growth
  assert.equal(g.xp,13)
  assert.equal(g.gatherings.length,1)
  assert.equal(db.equip(uid,{title:'prophet'}),true)
  assert.equal(db.equip(other,{title:'prophet'}),false)
  assert.equal(service.view(room).recent[0].title,'最高猜中 5 题')
})

test('战绩与称号在同一事务提交，失败回滚',t=>{
  const {reopen}=fixture(t)
  const db=reopen()
  const {uid}=db.create({name:'测试',avatar:1})
  assert.throws(()=>db.record('bad','spy','friends',[
    {uid,change:1,feats:['actor']},{uid:'missing',change:0}
  ],100,'b'.repeat(20)))
  assert.equal(db.read(uid).growth.xp,0)
  assert.equal(db.read(uid).growth.gatherings.length,0)
  assert.equal(db.equip(uid,{title:'actor'}),false)
})
