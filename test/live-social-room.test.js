import {createServer} from 'node:http'
import {on,once} from 'node:events'
import test from 'node:test'
import assert from 'node:assert/strict'
import WebSocket from 'ws'
import {attachRooms} from '../server/rooms.js'
import {sender} from '../test-support/protocol.js'
import {nudgeTarget} from '../server/reaction-types.js'

// Strict, ordered reads: any extra nudge, game snapshot, private field, or
// broadcast to the wrong socket will fail the next assertion.
test('联机实测三台手机与大屏：私下提醒、观战加油、同屏合声，原操作凭证仍有效',async t=>{
  let now=1800000000000
  const http=createServer()
  const stop=attachRooms(http,{clock:()=>now})
  http.listen(0,'127.0.0.1')
  await once(http,'listening')
  t.after(()=>{stop();http.close()})
  async function connect(screen=false){
    const ws=new WebSocket('ws://127.0.0.1:'+http.address().port+'/ws',screen?'pgj-screen-v1':[])
    await once(ws,'open')
    const stream=on(ws,'message',{signal:AbortSignal.timeout(8000)})
    t.after(()=>stream.return())
    const read=async type=>{
      const msg=JSON.parse((await stream.next()).value[0])
      assert.equal(msg.type,type,msg.message)
      return msg
    }
    return {send:sender(ws),read}
  }
  const phones=[]
  async function snapshot(){
    for(const p of phones)p.room=(await p.read('state')).room
  }
  async function phone(name,code){
    const p=await connect()
    p.send({type:code?'join':'create',code,name,avatar:phones.length,gameId:'poker'})
    Object.assign(p,await p.read('session'))
    phones.push(p)
    await snapshot()
    return p
  }
  const a=await phone('小青'),b=await phone('小蓝',a.code)
  b.send({type:'ready',ready:true,settingsVersion:b.room.settingsVersion})
  await snapshot()
  a.send({type:'start'})
  await snapshot()
  const watcher=await phone('朋友',a.code)
  const {serial,game}=a.room
  assert.equal(game.turnId,a.id)
  assert.equal(a.room.canCheer,undefined)
  assert.equal(watcher.room.canCheer,true)
  const tv=await connect(true)
  a.send({type:'screen',action:'open'})
  tv.send({type:'pair',code:(await a.read('screenStatus')).code})
  await tv.read('paired')
  await a.read('screenStatus')
  const display=(await tv.read('screenState')).room
  assert.equal(display.canCheer,undefined)
  const nudge={type:'nudge',serial,decision:game.decision,targetId:a.id}
  b.send(nudge)
  assert.match((await b.read('error')).message,/无法提醒/)
  now+=8000
  assert.equal(nudgeTarget(b.room,b.id,now).id,a.id)
  watcher.send(nudge)
  assert.match((await watcher.read('error')).message,/无法提醒/)
  b.send({...nudge,id:watcher.id,text:'不转发'})
  for(const p of [a,b])assert.deepEqual(await p.read('nudge'),{...nudge,id:b.id})
  b.send(nudge)
  assert.match((await b.read('error')).message,/已经提醒/)

  watcher.send({type:'react',serial,kind:'nice',targetId:b.id})
  assert.match((await watcher.read('error')).message,/观战/)
  for(const [i,p] of [watcher,b,a].entries()){
    p.send({type:'react',serial,kind:'nice',targetId:null,count:100,spectator:true,chorus:true,id:'fake'})
    const gesture={kind:'nice',targetId:null,...(i?{chorus:true,count:i+1}:{spectator:true})}
    for(const peer of phones)assert.deepEqual(await peer.read('react'),{type:'react',id:p.id,...gesture})
    const alias=display.players.find(q=>q.name===a.room.players.find(person=>person.id===p.id).name).id
    assert.notEqual(alias,p.id)
    assert.deepEqual(await tv.read('screenReact'),{type:'screenReact',serial,id:alias,...gesture})
  }
  a.send({type:'act',action:{type:'call'},match:serial,decision:game.decision})
  await snapshot()
  assert.equal(a.room.game.decision,game.decision+1)
  assert.equal(a.room.game.turnId,b.id)
  assert.equal((await tv.read('screenState')).room.game.deadline,now+game.clockMs)
  b.send(nudge)
  assert.match((await b.read('error')).message,/回合已更新/)
})
