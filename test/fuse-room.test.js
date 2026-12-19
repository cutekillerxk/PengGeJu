import test from 'node:test'
import assert from 'node:assert/strict'
import {once,on} from 'node:events'
import {createServer} from 'node:http'
import WebSocket from 'ws'
import {attachRooms} from '../server/rooms.js'
import {sender} from '../test-support/protocol.js'
import {fuseAction} from '../server/bots/fuse.js'

async function table(t,{practice=false,store}={}){
  let now=1_800_000_000_000
  const phones=[],server=createServer()
  const stop=attachRooms(server,{games:['fuse'],clock:()=>now,store})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>{stop();server.close()})
  async function sync(){
    await Promise.all(phones.map(async p=>{p.room=(await p.read('state')).room}))
    return phones[0].room
  }
  async function connect(name,request){
    const ws=new WebSocket('ws://127.0.0.1:'+server.address().port+'/ws')
    await once(ws,'open')
    const messages=on(ws,'message',{signal:AbortSignal.timeout(10000)})
    t.after(()=>messages.return())
    const transmit=sender(ws)
    const read=async type=>{
      const message=JSON.parse((await messages.next()).value[0].toString())
      assert.equal(message.type,type,message.message)
      return message
    }
    function send(type,fields={}){
      now+=150
      transmit({type,...fields})
    }
    send(request.type,{name,avatar:0,...request})
    const {id,code,token}=await read('session')
    const p={id,code,token,send,read}
    const index=phones.findIndex(q=>q.id===id)
    if(index<0)phones.push(p)
    else{
      assert.equal((await phones[index].read('left')).reason,'replaced')
      phones[index]=p
    }
    await sync()
    return p
  }
  async function change(p,type,fields={}){
    p.send(type,{settingsVersion:p.room.settingsVersion,...fields})
    return sync()
  }
  async function reject(p,type,fields={}){
    p.send(type,{settingsVersion:p.room.settingsVersion,...fields})
    return (await p.read('error')).message
  }
  const host=await connect('甲',{type:'create',gameId:'fuse',practice})
  const join=name=>connect(name,{type:'join',code:host.code})
  const resume=p=>connect('',{type:'resume',code:p.code,token:p.token})
  return {host,phones,join,resume,change,reject,sync,clock:()=>now,advance:ms=>{now+=ms}}
}

test('拆弹搭档联网开局须为双人组，随机及手动调队重置准备，拒绝过期、漏席与越权设置',async t=>{
  const {host,join,change,reject}=await table(t)
  assert.match(await reject(host,'start'),/4 至 10/)
  const b=await join('乙')
  const c=await join('丙')
  const d=await join('丁')
  const order=[host.id,c.id,b.id,d.id]
  for(const p of [b,c,d])await change(p,'ready',{ready:true})
  assert.match(await reject(b,'teams',{order}),/房主/)
  for(const list of [order.slice(1),[...order.slice(1),c.id],[...order.slice(1),'guest']]){
    assert.match(await reject(host,'teams',{order:list}),/变化/)
  }
  const before=host.room.settingsVersion
  const random=await change(host,'teams',{random:true})
  assert.equal(random.settingsVersion,before+1)
  assert.deepEqual(random.players.map(p=>p.team).sort(),[1,1,2,2])
  assert.deepEqual(random.players.map(p=>p.ready),[true,false,false,false])
  assert.match(await reject(host,'teams',{settingsVersion:before,order}),/分组|更新/)
  assert.match(await reject(b,'ready',{ready:true,settingsVersion:before}),/更新/)
  assert.match(await reject(host,'start'),/准备/)
  const manual=await change(host,'teams',{order})
  assert.deepEqual(manual.players.map(p=>p.team),[1,1,2,2])
  const e=await join('戊')
  for(const p of [b,c,d,e])await change(p,'ready',{ready:true})
  assert.match(await reject(host,'start'),/组队|双人/)
  assert.match(await reject(host,'teams',{random:true}),/两人/)
  await change(e,'seat',{choice:'watch'})
  const played=await change(host,'start')
  assert.deepEqual(played.game.players.map(p=>p.id),order)
  assert.deepEqual(e.room.game.hand,[])
})

test('拆弹搭档联网私密情报、同队信号、重连、观战、整局结算与下一局',async t=>{
  const {host,phones,join,resume,change,reject,clock,advance}=await table(t)
  let mate=await join('搭档')
  const c=await join('丙'),d=await join('丁')
  const order=[host.id,c.id,mate.id,d.id]
  await change(host,'teams',{order})
  for(const p of [mate,c,d])await change(p,'ready',{ready:true})
  const {serial,game}=await change(host,'start')
  assert.equal(game.clockMs,20_000)
  assert.equal(game.decision,0)
  assert.equal(game.expired,undefined)
  assert.equal(game.partnerId,mate.id)
  assert.deepEqual(game.partnerHand,mate.room.game.hand)
  assert.deepEqual(game.players.map(p=>p.id),order)
  assert.match(await reject(host,'teams',{random:true}),/等待区/)
  const watcher=await join('旁观')
  assert.match(await reject(watcher,'act',{action:{type:'draw',seq:game.seq}}),/观战/)
  const signal={kind:'danger',serial}
  host.send('teamSignal',signal)
  // All other phones must get their own replies next. Reading the frames in
  // order catches a signal accidentally broadcast to an opponent or spectator.
  for(const p of [host,mate]){
    assert.deepEqual(await p.read('teamSignal'),{type:'teamSignal',id:host.id,...signal})
  }
  assert.match(await reject(c,'teamSignal',{...signal,serial:serial-1}),/小队/)
  assert.match(await reject(d,'teamSignal',{...signal,kind:'bad'}),/信号/)
  assert.match(await reject(watcher,'teamSignal',signal),/信号/)
  assert.match(await reject(host,'teamSignal',signal),/稍后/)
  // A late scan guarantees six seconds to act, without restarting the draw.
  advance(game.deadline-clock()-3000)
  const scanned=await change(host,'act',{action:{type:'scan',seq:game.seq}})
  const extra=scanned.game.deadline-game.deadline
  assert.ok(extra>0&&extra<6000)
  assert.equal(scanned.game.deadline-clock(),6000)
  assert.equal(scanned.game.clockMs,game.clockMs+extra)
  assert.equal(scanned.game.turn,game.turn)
  assert.equal(scanned.game.decision,game.decision+1)
  assert.equal(scanned.game.expired,undefined)
  assert.equal(scanned.game.peek.length,3)
  assert.deepEqual(mate.room.game.peek,scanned.game.peek)
  for(const p of [c,d,watcher])assert.deepEqual(p.room.game.peek,[])
  mate=await resume(mate)
  assert.deepEqual(mate.room.game.peek,scanned.game.peek)
  assert.deepEqual(mate.room.game.partnerHand,scanned.game.hand)
  assert.equal(mate.room.game.clockMs,scanned.game.clockMs)
  assert.equal(mate.room.game.deadline,scanned.game.deadline)
  const extended=await change(host,'extend',{deadline:scanned.game.deadline})
  assert.equal(extended.game.decision,scanned.game.decision)
  assert.equal(extended.game.clockMs,scanned.game.clockMs+15_000)
  assert.equal(extended.game.deadline,scanned.game.deadline+15_000)
  assert.equal(extended.game.canExtend,false)
  await change(mate,'seat',{choice:'watch'})
  assert.deepEqual(host.room.players.map(p=>p.team),[1,1,2,2,null])
  await change(mate,'seat',{choice:'play'})
  assert.match(await reject(host,'act',{action:{type:'draw',seq:game.seq}}),/更新/)
  const find=id=>phones.find(p=>p.id===id)
  let g=host.room.game
  while(g.phase!=='ended'){
    assert.ok(g.seq<128)
    for(const p of phones){
      const v=p.room.game
      assert.equal(v.seq,g.seq)
      assert.equal(v.decision,g.decision)
      assert.equal(v.clockMs,g.clockMs)
      assert.equal(v.deadline,g.deadline)
      assert.equal(v.expired,undefined)
      assert.ok(!('deck' in v||'lastDraw' in v||'piles' in v))
      assert.ok(v.players.every(q=>!('token' in q||'hand' in q)))
      if(p===watcher){
        assert.deepEqual([v.hand,v.partnerHand,v.peek],[[],[],[]])
        assert.equal(v.drawn,null)
      }else{
        const other=find(v.partnerId).room.game
        assert.deepEqual(v.partnerHand,other.hand)
        assert.deepEqual(v.peek,other.peek)
      }
    }
    const actor=find(g.rescuerId??g.turnId)
    const action=fuseAction(actor.room.game,actor.id)
    assert.ok(action)
    const old=g
    g=(await change(actor,'act',{action})).game
    assert.equal(g.decision,old.decision+1)
    if(old.phase==='play'&&g.phase==='play'&&g.turn===old.turn){
      assert.equal(g.deadline,old.deadline)
      assert.equal(g.clockMs,old.clockMs)
    }else assert.equal(g.clockMs,{play:20_000,rescue:6000,route:10_000}[g.phase])
  }
  assert.equal(g.winnerIds.length,2)
  for(const p of host.room.players){
    const won=Number(g.winnerIds.includes(p.id))
    assert.equal(p.score,won)
    assert.equal(p.won??0,won)
    assert.equal(p.played,p.id===watcher.id?undefined:1)
  }
  assert.match(await reject(host,'teamSignal',signal),/小队/)
  host.send('party')
  const {report}=await host.read('party')
  assert.equal(report.total,1)
  assert.equal(report.recent[0].winners.length,2)
  const next=await change(host,'start')
  assert.equal(next.game.decision,0)
  assert.equal(next.game.clockMs,20_000)
  assert.equal(next.game.expired,undefined)
  assert.equal(next.game.handNumber,2)
  assert.equal(next.game.turnId,c.id)
  assert.equal(next.game.partnerId,mate.id)
  assert.deepEqual(next.game.peek,[])
  assert.match(await reject(host,'teamSignal',signal),/小队/)
})

test('单人陪练只调度触雷者自己的机器人搭档，自动救援、放回、交还行动权',async t=>{
  // Fix one draw before any phone sees the first deal.
  let prepared=false
  const store={load:()=>[],flush(){},close(){},remove(){},mark(room){
    if(prepared||!room.game)return
    prepared=true
    const {players,deck}=room.game
    players[0].hand[0]='skip'
    const i=deck.indexOf('alarm')
    ;[deck[0],deck[i]]=[deck[i],deck[0]]
  }}
  const {host,change,sync,advance}=await table(t,{practice:true,store})
  assert.equal(host.room.game.players.filter(p=>p.bot).length,3)
  const {game}=await change(host,'act',{action:{type:'draw',seq:0}})
  assert.equal(game.phase,'rescue')
  assert.equal(game.clockMs,6000)
  assert.equal(game.canExtend,false)
  assert.equal(game.rescuerId,game.partnerId)
  advance(2000)
  const rescued=(await sync()).game
  assert.equal(rescued.phase,'route')
  assert.equal(rescued.clockMs,10_000)
  assert.equal(rescued.decision,game.decision+1)
  assert.equal(rescued.expired,undefined)
  assert.equal(rescued.turnId,game.partnerId)
  assert.equal(rescued.lastEvent.type,'rescue')
  assert.equal(rescued.lastEvent.targetId,host.id)
  advance(2000)
  const after=(await sync()).game
  assert.equal(after.clockMs,20_000)
  assert.equal(after.decision,rescued.decision+1)
  assert.equal(after.expired,undefined)
  assert.equal(after.turnId,game.players[1].id)
  assert.equal(after.lastEvent.type,'route')
  assert.equal(after.danger,3)
})
