import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { openAccounts } from '../server/accounts.js'
import { sqlite } from '../server/sqlite.js'

function fixture(t) {
  const dir=mkdtempSync(join(tmpdir(),'pgj-labels-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true,maxRetries:3}))
  return join(dir,'accounts.sqlite')
}
function seed(db, n) {
  return Array.from({length:n},(_,i)=>{
    const {uid,token}=db.create({name:'同名',avatar:1})
    const {createdAt}=db.report({uid}).user
    return {uid,token,createdAt}
  })
}
function entry({uid,createdAt},label='test') { return {uid,createdAt,label} }

test('旧库升级保留用户、登录、战绩；离线导入精确匹配 18+7，再执行不覆盖人工修改', t=>{
  const filename=fixture(t)
  const a=openAccounts(filename)
  const players=seed(a,38)
  const {uid,token}=players[0]
  a.record('round','spy','friends',players.slice(0,3).map((p,i)=>({uid:p.uid,change:Number(!i)})),100)
  const original=a.read(uid)
  a.close()
  const legacy=sqlite(filename)
  legacy.exec('DROP TABLE account_label_history; DROP TABLE account_label_batches; DROP TABLE account_labels; DROP TABLE account_looks; DROP TABLE account_achievements; DROP TABLE account_gatherings; PRAGMA user_version=1')
  legacy.close()
  const plan={batch:'synthetic-1',rows:players.slice(0,25).map((v,i)=>entry(v,i<18?'test':'suspect'))}
  const run=()=>spawnSync(process.execPath,['deploy/friends/label-import.js',filename],
    {input:JSON.stringify(plan),encoding:'utf8',windowsHide:true})
  const first=run()
  assert.equal(first.status,0,first.stderr)
  const outcome=JSON.parse(first.stdout)
  assert.equal(outcome.applied,25)
  assert.deepEqual(outcome.counts,{test:18,suspect:7,normal:13})
  assert.ok(!first.stdout.includes(token)&&!first.stdout.includes(uid))
  const b=openAccounts(filename)
  assert.equal(b.authenticate(token),uid)
  assert.deepEqual(b.read(uid),original)
  assert.equal(b.report({scope:'all'}).summary.matches,1)
  assert.equal(b.report().summary.matches,0)
  assert.equal(b.report({uid}).user.version,1)
  assert.equal(b.setLabel({uid,label:'normal',version:1}).ok,true)
  b.close()
  const second=run()
  assert.equal(second.status,0,second.stderr)
  assert.equal(JSON.parse(second.stdout).alreadyApplied,true)
  const after=openAccounts(filename)
  assert.equal(after.report({uid}).user.label,'normal')
  assert.equal(after.report({uid}).user.version,2)
  assert.deepEqual(after.read(uid),original)
  assert.equal(after.report().summary.matches,1)
  assert.throws(()=>after.importLabels({...plan,rows:plan.rows.slice(1)}))
  after.close()
  const log=sqlite(filename,{readOnly:true})
  try {
    assert.equal(log.get('SELECT count(*) AS n FROM account_label_history',[]).n,26)
    const records=log.all('SELECT previous,label,source FROM account_label_history WHERE uid=? ORDER BY version',[uid])
    assert.deepEqual(records.map(r=>[r.previous,r.label,r.source]),[['normal','test','synthetic-1'],['test','normal','admin']])
    assert.equal(log.get('SELECT count(*) AS n FROM account_label_batches',[]).n,1)
  } finally { log.close() }
})

test('离线导入遇到同名不同 UID、注册时间不符、已有标签或无效名单时整批撤销', t=>{
  const db=openAccounts(':memory:')
  t.after(()=>db.close())
  const [first,second]=seed(db,2).sort((a,b)=>a.uid.localeCompare(b.uid))
  const valid=entry(first)
  const batch=rows=>db.importLabels({batch:'trial',rows})
  for(const invalid of [valid,entry(second,'normal'),entry(second,'other'),
    {...entry(second),uid:'0'}, {...entry(second),createdAt:second.createdAt+1},
    {...entry(second),version:0}, {...entry(second),uid:String(Number(second.uid)+1)}]){
    assert.throws(()=>batch([valid,invalid]))
    assert.equal(db.report({label:'test'}).total,0)
  }
  db.setLabel({uid:second.uid,version:0,label:'suspect'})
  assert.throws(()=>batch([valid,entry(second)]))
  assert.equal(db.report({uid:first.uid}).user.version,0)
  assert.equal(db.report({uid:second.uid}).user.label,'suspect')
  assert.equal(batch([valid]).applied,1)
})

test('分类只接受精确单条记录，冲突不覆盖，同值不重复记账，公开玩家资料无内部标签', t=>{
  const db=openAccounts(':memory:')
  t.after(()=>db.close())
  const [{uid}]=seed(db,1)
  const item={uid,label:'suspect',version:0}
  for(const value of [null,[],{}, {...item,uid:42},{...item,version:-1},{...item,version:'0'},
    {...item,label:'all'},{...item,score:20},{...item,version:0.5}]){
    assert.equal(db.setLabel(value).reason,'invalid')
  }
  assert.deepEqual(db.setLabel(item),{...item,ok:true,version:1})
  assert.equal(db.setLabel({...item,label:'normal'}).reason,'conflict')
  assert.equal(db.setLabel({...item,version:1}).version,1)
  db.update(uid,{name:'新名字',avatar:2})
  assert.equal(db.report({uid}).user.label,'suspect')
  assert.deepEqual(Object.keys(db.read(uid)).sort(),['avatar','growth','name','recent','stats','uid'])
  assert.equal(db.profile(uid).label,undefined)
})
