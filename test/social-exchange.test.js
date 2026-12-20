import test from 'node:test'
import assert from 'node:assert/strict'
import {handleReaction,flushReactions} from '../server/reaction-service.js'
import {offerDuration,responseCooldown} from '../server/reaction-types.js'
import {exchangeHighlights} from '../server/social-record.js'

function table(){
  const messages=[[],[],[],[]],display=[]
  const players=messages.map((events,i)=>({
    id:'s'+i,name:'玩家'+i,avatar:i,client:{readyState:1,bufferedAmount:0,send:text=>events.push(JSON.parse(text))}
  }))
  const screens={react:(_room,...fields)=>display.push(fields)}
  const room={gameId:'poker',serial:3,players,seats:new Set(players.slice(0,3).map(p=>p.id)),
    game:{phase:'flop',players:players.slice(0,3).map(p=>({id:p.id,alive:true})),deadline:25000}}
  const send=(i,request,ts=0)=>handleReaction(room,players[i],{serial:room.serial,...request},ts,screens)
  const invite=(i,j,kind,ts=0)=>send(i,{type:'react',kind,targetId:players[j]?.id??null,offer:true},ts)
  const answer=(i,ticket,ts=1)=>send(i,{type:'reactReply',ticket},ts)
  const ticket=i=>messages[i].findLast(m=>m.type==='reactOffer')?.ticket
  const last=i=>messages[i].at(-1)
  const flush=ts=>flushReactions(room,ts,screens)
  return {room,players,messages,display,send,invite,answer,ticket,last,flush}
}

test('互动邀请仅目标收到，回应由服务端确定，旁观者只收公开结果',()=>{
  for(const [kind,answerKind] of [['toast','pairedToast'],['highfive','pairedFive'],['egg','egg'],['tomato','tomato']]){
    const t=table(),oldGame=structuredClone(t.room.game)
    t.invite(0,1,kind)
    const ticket=t.ticket(1)
    assert.equal(typeof ticket,'string')
    for(const i of [0,2,3]){
      assert.equal(t.messages[i].length,1)
      assert.deepEqual(t.last(i),{type:'react',id:'s0',kind,targetId:'s1'})
    }
    assert.equal(t.last(1).expires,offerDuration)
    assert.throws(()=>t.answer(0,ticket),/失效/)
    assert.throws(()=>t.answer(2,ticket),/失效/)
    assert.throws(()=>t.answer(3,ticket),/观战/)
    assert.throws(()=>table().answer(1,ticket),/失效/)
    t.send(1,{type:'reactReply',ticket,kind:'joinedToast',id:'s2',targetId:'s2',count:99})
    const expected={type:'react',id:'s1',targetId:'s0',kind:answerKind}
    if(kind===answerKind)expected.counter=true
    for(let i=0;i<4;i++)assert.deepEqual(t.last(i),expected)
    assert.deepEqual(t.display,[[kind,'s0','s1'],[answerKind,'s1','s0']])
    assert.equal(exchangeHighlights(t.room).length,1)
    assert.throws(()=>t.answer(1,ticket,2000),/失效/)
    assert.deepEqual(t.room.game,oldGame)
  }
})

test('全桌干杯只邀请可互动座位，独立票据，人数从发起者累加',()=>{
  const t=table()
  t.invite(0,null,'roundToast')
  assert.notEqual(t.ticket(1),t.ticket(2))
  for(const i of [0,3])assert.equal(t.ticket(i),undefined)
  assert.throws(()=>t.invite(2,null,'roundToast'),/已经有人/)
  assert.throws(()=>t.answer(1,t.ticket(2)),/失效/)
  for(const i of [1,2]){
    t.answer(i,t.ticket(i))
    assert.deepEqual(t.last(0),{type:'react',id:'s'+i,kind:'joinedToast',targetId:'s0',count:i+1})
    assert.throws(()=>t.answer(i,t.ticket(i),2000),/失效/)
  }
  assert.throws(()=>t.invite(1,2,'joinedToast'),/请选择/)
  assert.throws(()=>t.invite(1,2,'pairedFive'),/请选择/)
  assert.throws(()=>t.invite(1,2,'roundToast'),/无需指定/)
})

test('已过期、重连、换局、换桌、离座或卧底投票时撤销邀请',()=>{
  for(const change of [
    t=>{t.room.serial++},
    t=>{t.room.game=null},
    t=>{t.room.game.phase='ended'},
    t=>{t.room.gameId='ddz'},
    t=>{t.players[0].client=null},
    t=>{t.players[1].client={...t.players[1].client}},
    t=>{t.room.seats.delete('s0')},
    t=>{t.room.seats.delete('s1')},
  ]){
    const t=table()
    t.invite(0,1,'toast')
    change(t)
    assert.throws(()=>t.answer(1,t.ticket(1)),/失效|观战/)
  }
  const t=table()
  t.invite(0,1,'tomato')
  assert.throws(()=>t.answer(1,t.ticket(1),offerDuration),/失效/)
  const spy=table()
  spy.room.gameId='spy'
  spy.room.game.phase='speak'
  spy.invite(0,1,'egg')
  spy.room.game.phase='vote'
  assert.throws(()=>spy.answer(1,spy.ticket(1)),/投票/)
  assert.throws(()=>spy.invite(2,null,'roundToast'),/投票/)
  spy.flush(50)
  spy.room.game.phase='speak'
  assert.throws(()=>spy.answer(1,spy.ticket(1)),/失效/)
})

test('接收方可立即回礼，但不能连续反击，不会循环自动发出邀请',()=>{
  const t=table()
  t.invite(0,1,'tomato')
  t.invite(1,0,'salute')
  t.answer(1,t.ticket(1))
  assert.equal(t.ticket(0),undefined)
  t.invite(2,1,'highfive')
  assert.throws(()=>t.answer(1,t.ticket(1),responseCooldown),/稍等/)
  t.answer(1,t.ticket(1),responseCooldown+1)
  assert.equal(t.last(0).kind,'pairedFive')
  for(const kind of ['confetti','smirk','shock','blank','cry']){
    const p=table()
    p.invite(0,1,kind)
    assert.equal(p.last(1).kind,kind)
    assert.equal(p.ticket(1),undefined)
  }
})

test('机器人延迟回应且不刷战报，过期、换局的互动不会重播',()=>{
  for(const kind of ['toast','roundToast','egg']){
    const t=table()
    t.players[1].bot=true;t.players[1].client=null
    t.invite(0,kind==='roundToast'?null:1,kind)
    t.flush(400)
    assert.equal(t.messages[0].length,1)
    t.flush(1700)
    assert.equal(t.messages[0].length,2)
    assert.equal(t.last(0).id,'s1')
    assert.equal(t.last(0).targetId,'s0')
    assert.deepEqual(exchangeHighlights(t.room),[])
    t.flush(2000)
    t.invite(0,1,'highfive',3200)
    t.room.serial++
    t.flush(4700)
    assert.equal(t.messages[0].length,3)
  }
})
