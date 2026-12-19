import assert from 'node:assert/strict'
import test from 'node:test'
import {once} from 'node:events'
import {createServer} from 'node:http'
import {createHash,randomBytes} from 'node:crypto'
import WebSocket from 'ws'
import {openAccounts} from '../server/accounts.js'
import {attachRooms} from '../server/rooms.js'
import {makeViewer} from '../server/viewer.js'

const digest = value=>createHash('sha256').update(value).digest('hex')
const token = ()=>randomBytes(32).toString('base64url')

test('没有独立分类配置时不允许复用只读权限', ()=>{
  const key=digest(token())
  assert.throws(()=>makeViewer(key,null,key))
  assert.throws(()=>makeViewer(key,null,'bad'))
})

test('只读、改分类、普通游戏连接互相隔离，过时页面不能覆盖另一次分类', {timeout:10000}, async t=>{
  const accounts=openAccounts(':memory:')
  const {uid}=accounts.create({name:'临时测试用户',avatar:1})
  const reader=token(), writer=token()
  const viewer=makeViewer(digest(reader),null,digest(writer))
  const http=createServer()
  const close=attachRooms(http,{accounts,viewer,verifyClient:()=>true})
  t.after(()=>{ close();http.close();accounts.close() })
  http.listen(0,'127.0.0.1')
  await once(http,'listening')
  const url='ws://127.0.0.1:'+http.address().port+'/ws'
  async function connect(key,headers={}) {
    const ws=new WebSocket(url,{headers:{...(key?{authorization:'Bearer '+key}:{}),...headers}})
    await once(ws,'open')
    return ws
  }
  async function request(key,query) {
    const ws=await connect(key)
    const replies=[]
    ws.on('message',raw=>replies.push(JSON.parse(raw)))
    const closed=once(ws,'close')
    ws.send(JSON.stringify(query))
    const [code]=await closed
    return {code,replies}
  }
  const edit={action:'setLabel',uid,label:'test',version:0}
  const reject={code:1008,replies:[]}
  await assert.rejects(connect(writer,{origin:'https://example.test'}),/401/)
  assert.deepEqual(await request(reader,edit),reject)
  for(const body of [{uid},{action:'importLabels',rows:[edit]},{...edit,label:'invalid'},
    {...edit,version:undefined},{...edit,name:'改动资料'},{...edit,score:3}])
    assert.deepEqual(await request(writer,body),reject)
  const player=await connect()
  const result=once(player,'message')
  player.send(JSON.stringify({type:'setLabel',...edit}))
  assert.equal(JSON.parse((await result)[0]).type,'error')
  player.close()
  assert.equal(accounts.report({uid}).user.label,'normal')
  const before=(await request(reader,{scope:'live',label:'normal'})).replies[0]
  assert.equal(before.report.total,1)
  assert.equal(before.canLabel,true)
  assert.deepEqual(await request(writer,edit),{code:1000,replies:[{report:{ok:true,uid,label:'test',version:1}}]})
  assert.deepEqual((await request(writer,{...edit,label:'suspect'})).replies,[{report:{ok:false,reason:'conflict'}}])
  const after=(await request(reader,{label:'test'})).replies[0]
  assert.equal(after.report.summary.users,0)
  assert.equal(after.report.users[0].version,1)
  assert.ok(!JSON.stringify(after).includes(writer))
  assert.equal((await request(reader,{scope:'all'})).replies[0].report.summary.users,1)
  assert.equal(accounts.read(uid).name,'临时测试用户')
})
