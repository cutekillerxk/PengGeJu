import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {createHash, randomBytes} from 'node:crypto'
import {createServer} from 'node:http'
import {mkdtempSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import WebSocket from 'ws'
import {openAccounts} from '../server/accounts.js'
import {sqlite} from '../server/sqlite.js'
import {makeViewer} from '../server/viewer.js'
import {attachRooms} from '../server/rooms.js'

test('管理端使用独立只读连接，查询结果一致，失败后仍能翻页和联机', {timeout:15000}, async t=>{
  const dir=mkdtempSync(join(tmpdir(),'pgj-report-'))
  const filename=join(dir,'accounts.sqlite')
  const accounts=openAccounts(filename)
  const key=randomBytes(32).toString('base64url')
  const viewer=makeViewer(createHash('sha256').update(key).digest('hex'),filename)
  const server=createServer()
  const stop=attachRooms(server,{games:['poker'],accounts,viewer,verifyClient:()=>true})
  t.after(async()=>{
    stop()
    await new Promise(resolve=>server.close(resolve))
    accounts.close()
    rmSync(dir,{recursive:true,force:true,maxRetries:4})
  })
  const players=Array.from({length:19},(_,i)=>accounts.create({name:'队员'+i,avatar:i%8}).uid)
  const uid=players[0]
  accounts.record('initial','poker','friends',[{uid,change:30}],1)
  const db=sqlite(filename,{readOnly:true})
  try{assert.throws(()=>db.run('UPDATE users SET avatar=? WHERE uid=?',[1,uid]))}
  finally{db.close()}
  const expected=accounts.report({sort:'played',page:2})
  accounts.report=()=>assert.fail('主线程不应调用同步报表')
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const url='ws://127.0.0.1:'+server.address().port+'/ws'
  async function query(params,started=()=>{}){
    const ws=new WebSocket(url,{headers:{Authorization:'Bearer '+key}})
    await once(ws,'open')
    const closed=once(ws,'close')
    const messages=[]
    ws.on('message',data=>messages.push(JSON.parse(data).report))
    ws.send(JSON.stringify(params))
    started()
    const [code]=await closed
    return {code,messages}
  }
  const seat=new WebSocket(url)
  await once(seat,'open')
  const pong=once(seat,'message')
  const page=query({sort:'played',page:2},()=>seat.send(JSON.stringify({type:'ping',time:47})))
  const [heartbeat,result]=await Promise.all([pong,page])
  assert.equal(JSON.parse(heartbeat[0]).time,47)
  assert.deepEqual(result,{code:1000,messages:[JSON.parse(JSON.stringify(expected))]})
  assert.deepEqual(await query({mode:'unknown'}),{code:1008,messages:[]})
  accounts.record('second','poker','friends',[{uid,change:-5}],2)
  const detail=await query({uid})
  assert.equal(detail.code,1000)
  assert.equal(detail.messages[0].stats[0].score,25)
  assert.equal(detail.messages[0].recent.length,2)
  seat.close()
})
