import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openAccounts } from '../server/accounts.js'

test('文件数据库重开后保留身份和已结算战绩，恢复码与设备令牌仅存摘要', t => {
  const dir = mkdtempSync(join(tmpdir(),'penggeju-accounts-'))
  const path = join(dir,'accounts.sqlite')
  let db = openAccounts(path)
  t.after(() => {
    db?.close()
    rmSync(dir,{recursive:true,force:true,maxRetries:3})
  })
  const {uid,token} = db.create({name:'奶糖',avatar:2})
  assert.match(uid,/^[1-9]\d{7}$/)
  const other = db.create({name:'奶糖',avatar:2})
  assert.notEqual(other.uid,uid)
  db.update(uid,{name:'星星',avatar:5})
  const old = db.issueKey(uid)
  const key = db.issueKey(uid)
  db.record('hand-1','ddz','friends',[{uid,change:-2},{uid:other.uid,change:1}],1000)
  db.close()
  db = null
  const file = readFileSync(path)
  for (const secret of [token,old,key]) assert.ok(!file.includes(secret))

  const reopened = db = openAccounts(path)
  assert.equal(reopened.authenticate(token),uid)
  assert.equal(reopened.authenticate(uid),null)
  assert.equal(reopened.recover(old),null)
  const restored = reopened.recover(key.toLowerCase().match(/.{4}/g).join(' '))
  assert.equal(restored.uid,uid)
  assert.equal(reopened.recover(key),null)
  assert.equal(reopened.authenticate(restored.token),uid)
  reopened.record('hand-1','ddz','friends',[{uid,change:200}],5000)
  const account = reopened.read(uid)
  assert.equal(account.name,'星星')
  assert.equal(account.avatar,5)
  assert.equal(account.stats[0].score,-2)
  assert.equal(account.recent.length,1)
  assert.equal(reopened.read(other.uid).stats[0].score,1)
})

test('一局的所有成绩一起提交，最近十局按模式独立截取，累计数据不截断', t => {
  const db = openAccounts(':memory:')
  t.after(() => db.close())
  const {uid}=db.create({name:'小兔',avatar:0})
  assert.throws(()=>db.record('bad','poker','friends',[{uid,change:5},{uid:'missing',change:-5}],0))
  assert.equal(db.read(uid).stats.length,0)
  for (const mode of ['practice','friends']) {
    for (let i=0;i<12;i++) db.record(mode+i,'poker',mode,[{uid,change:i-5}],i)
  }
  const account = db.read(uid)
  assert.equal(account.stats.length,2)
  for (const row of account.stats) {
    assert.equal(row.score,6)
    assert.equal(row.played,12)
    assert.equal(row.won,6)
    const recent=account.recent.filter(r=>r.mode===row.mode)
    assert.equal(recent.length,10)
    assert.equal(recent[0].at,11)
    assert.equal(recent.at(-1).at,2)
    assert.equal(recent.find(r=>r.change===0).won,false)
  }
})
