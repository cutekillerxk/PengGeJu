import test from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter, once, on} from 'node:events'
import {createServer} from 'node:http'
import {setTimeout as wait} from 'node:timers/promises'
import WebSocket from 'ws'
import {startDouzero, stopDouzero, requestDouzero, hasDouzero} from '../server/bots/douzero.js'
import {attachRooms} from '../server/rooms.js'
import {sender} from '../test-support/protocol.js'

async function worker(t, send) {
  const child = Object.assign(new EventEmitter(), {
    connected:true, send, unref(){}, channel:{unref(){}},
    disconnect(){ this.connected=false; this.emit('disconnect') },
  })
  const ready = startDouzero(() => child)
  child.emit('message', {ready:true})
  assert.equal(await ready, true)
  t.after(stopDouzero)
  return child
}

const view = {phase:'play', turnId:'bot', botLevel:'normal', seq:8}
test('DouZero 超时释放请求，迟到或重复的回复不能影响后续操作', async t => {
  const sent = []
  const child = await worker(t, msg => sent.push(msg))
  const expired = requestDouzero(view,'bot')
  assert.equal(await expired,null)
  const next = requestDouzero({...view,seq:9},'bot')
  const valid={seq:9,type:'pass'}
  child.emit('message',{key:sent[0].key,action:{seq:8,type:'pass'}})
  child.emit('message',{key:sent[1].key,action:valid})
  child.emit('message',{key:sent[1].key,action:null})
  assert.deepEqual(await next,valid)
  assert.ok(hasDouzero())
})

test('DouZero 同步发送错误、异步错误、进程断开都安全回退', async t => {
  const child=await worker(t,()=>{throw Error('模拟发送失败')})
  assert.equal(await requestDouzero(view,'bot'),null)
  child.send=(_,done)=>queueMicrotask(()=>done(Error('模拟异步错误')))
  assert.equal(await requestDouzero(view,'bot'),null)
  child.send=()=>{}
  const pending=Array.from({length:24},()=>requestDouzero(view,'bot'))
  assert.equal(await requestDouzero(view,'bot'),null)
  child.disconnect()
  assert.equal(hasDouzero(),false)
  assert.deepEqual(await Promise.all(pending),Array(24).fill(null))
})

test('斗地主模型无回复时按时走规则出牌，另一桌继续联机', {timeout:12000}, async t => {
  let now=1800000000000
  const jobs=[]
  await worker(t,msg=>jobs.push(msg))
  const server=createServer()
  const stop=attachRooms(server,{games:['ddz','poker'],clock:()=>now})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>{stop();server.close()})
  async function enter(gameId){
    const ws=new WebSocket('ws://127.0.0.1:'+server.address().port+'/ws')
    await once(ws,'open')
    const messages=on(ws,'message',{signal:AbortSignal.timeout(9000)})
    t.after(()=>messages.return())
    const send=sender(ws)
    async function read(type){
      const msg=JSON.parse((await messages.next()).value[0])
      assert.equal(msg.type,type,msg.message)
      return msg
    }
    send({type:'create',gameId,practice:gameId==='ddz',botLevel:'hard',name:'玩家',avatar:1})
    const {id}=await read('session')
    const state=async()=>(await read('state')).room.game
    return {id,send,read,state,game:await state()}
  }
  const table=await enter('ddz')
  const other=await enter('poker')
  let g=table.game
  for(let i=0;!jobs.length&&i<18;i++){
    if(g.turnId===table.id){
      const action=g.phase==='bid'?{type:'bid',score:3}:g.lead?{type:'pass'}:{type:'play',ids:[g.hand.at(-1).id]}
      table.send({type:'act',action:{...action,seq:g.seq}})
    }else now+=2200
    g=await table.state()
  }
  assert.ok(jobs.length)
  assert.equal(g.phase,'play')
  assert.notEqual(g.turnId,table.id)
  await wait(820)
  other.send({type:'ping',time:345})
  assert.equal((await other.read('pong')).time,345)
  now+=1200
  const next=await table.state()
  assert.equal(next.rulePlays,g.rulePlays+1)
  assert.equal(next.decision,g.decision+1)
  assert.equal(next.modelPlays,0)
  other.send({type:'bots',count:1})
  assert.equal(await other.state(),null)
})
