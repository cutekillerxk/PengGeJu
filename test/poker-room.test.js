import test from 'node:test'
import assert from 'node:assert/strict'
import {once,on} from 'node:events'
import {createServer} from 'node:http'
import WebSocket from 'ws'
import {attachRooms} from '../server/rooms.js'
import {openAccounts} from '../server/accounts.js'
import {pokerHistory} from '../server/poker-table.js'

// Every command crosses a real private WebSocket and is acknowledged by all
// connected phones. The store hook fixes the first deal before anyone sees it,
// so the bust and rebuy checks don't occasionally hit a board tie.
async function table(t,{winner}={}){
  let now=1_800_000_000_000, privateRoom, firstDeal
  const accounts=openAccounts(':memory:')
  const server=createServer()
  const store={
    load:()=>[],remove(){},flush(){},close(){},
    mark(room){
      privateRoom=room
      if(winner==null || firstDeal || !room.game || room.gameId!=='poker')return
      firstDeal=room.game
      firstDeal.players[winner].cards=['Ac','Ah']
      firstDeal.players[1-winner].cards=['Kc','Kh']
      firstDeal.deck=['4c','2s','3d','7h','5c','8c','6c','9s'].reverse()
    }
  }
  const stop=attachRooms(server,{games:['poker','uno'],accounts,store,clock:()=>now})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const phones=[]
  t.after(()=>{stop();server.close();accounts.close()})
  async function sync(){
    await Promise.all(phones.map(async p=>{
      p.room=(await p.take('state')).room
      assert.ok(!('bankroll' in p.room))
      assert.equal(p.room.game?.aggression,undefined)
    }))
    return phones[0].room
  }
  async function enter(name,credential){
    const ws=new WebSocket('ws://127.0.0.1:'+server.address().port+'/ws')
    await once(ws,'open')
    const frames=on(ws,'message',{signal:AbortSignal.timeout(10_000)})
    t.after(()=>frames.return())
    const send=request=>{now+=150;ws.send(JSON.stringify(request))}
    const take=async type=>{
      const frame=JSON.parse((await frames.next()).value[0].toString())
      assert.equal(frame.type,type,frame.message)
      return frame
    }
    send({type:'account',name,token:credential,avatar:1})
    const {account,token}=await take('account')
    send(phones.length?{type:'join',code:phones[0].room.code}:{type:'create',gameId:'poker'})
    const {id}=await take('session')
    const p={id,uid:account.uid,token:credential??token,send,take}
    phones.push(p)
    await sync()
    return p
  }
  const host=await enter('同桌甲')
  const guest=await enter('同桌乙')
  async function request(p,type,fields={}){
    const {serial,settingsVersion}=p.room
    p.send({type,serial,settingsVersion,...fields})
    if(type==='leave'){
      await p.take('left')
      phones.splice(phones.indexOf(p),1)
    }
    return sync()
  }
  async function play(type,amount){
    const {match,decision,turnId}=host.room.game
    return request(phones.find(p=>p.id===turnId),'act',{match,decision,action:{type,amount}})
  }
  async function reject(p,type,fields={}){
    p.send({type,serial:p.room.serial,settingsVersion:p.room.settingsVersion,...fields})
    return (await p.take('error')).message
  }
  const history=()=>pokerHistory(privateRoom)
  const stats=p=>accounts.read(p.uid).stats.find(row=>row.gameId==='poker'&&row.mode==='friends')
  await request(guest,'ready',{ready:true})
  await request(host,'start')
  return {host,guest,enter,request,play,reject,history,stats}
}

test('德州输光自动观战，手动补码仅增加可用筹码；下一手按实际盈亏记账',async t=>{
  const {host,guest,play,request,reject,history,stats}=await table(t,{winner:0})
  const shoved=await play('allIn')
  assert.deepEqual(shoved.players.map(p=>p.chips),[1000,1000])
  assert.deepEqual(history().map(p=>p.shoves),[0,0])
  const end=await play('call')
  assert.equal(end.game.phase,'ended')
  assert.deepEqual(end.players.map(p=>p.chips),[2000,0])
  assert.deepEqual(end.players.map(p=>p.score),[1000,-1000])
  assert.equal(end.players[1].busted,true)
  assert.equal(end.players[1].seated,false)
  assert.match(await reject(guest,'seat',{choice:'play'}),/补码/)
  assert.match(await reject(guest,'rebuy',{serial:0}),/更新/)
  assert.match(await reject(host,'rebuy'),/筹码/)
  const funded=await request(guest,'rebuy')
  const b=funded.players[1]
  assert.deepEqual([b.chips,b.buyIns,b.score,b.ready,b.seated,b.busted],[1000,2,-1000,true,true,false])
  assert.match(await reject(guest,'rebuy'),/筹码/)
  assert.equal(stats(guest).played,1)
  assert.equal(stats(guest).score,-1000)
  const next=await request(host,'start')
  assert.equal(next.game.dealerId,guest.id)
  assert.deepEqual(next.game.players.map(p=>p.startStack),[2000,1000])
  assert.deepEqual(next.game.players.map(p=>p.stack),[1980,990])
  assert.deepEqual(history(),[{id:host.id,hands:1,shoves:1},{id:guest.id,hands:1,shoves:0}])
  const second=await play('fold')
  assert.deepEqual(second.players.map(p=>p.chips),[2010,990])
  assert.deepEqual(second.players.map(p=>p.change),[10,-10])
  assert.deepEqual(second.players.map(p=>p.score),[1010,-1010])
  for(const [i,p] of [host,guest].entries()){
    assert.equal(stats(p).played,2)
    assert.equal(stats(p).score,second.players[i].score)
  }
  host.send({type:'party'})
  const {report}=await host.take('party')
  assert.equal(report.total,2)
  assert.deepEqual(report.players.map(p=>p.stats[0].score),[1010,-1010])
  host.send({type:'recap',matchId:report.recent[0].matchId})
  const {recap}=await host.take('recap')
  assert.deepEqual(recap.players.map(p=>p.change),[10,-10])
})

test('牌桌改盲注时撤回未决借款，须重新确认',async t=>{
  const {host,guest,play,request,reject}=await table(t,{winner:0})
  await play('allIn')
  await play('call')
  await request(host,'lobby')
  const before=await request(guest,'borrow',{id:host.id,amount:100})
  const changed=await request(host,'blinds',{smallBlind:100})
  assert.deepEqual(changed.loans,[])
  assert.match(await reject(host,'loanReply',{loanId:before.loans[0].loanId,accept:true}),/失效/)
  assert.equal(guest.room.players[1].chips,0)
  assert.equal(guest.room.players[1].ready,false)
})

test('当前行动人主动离开时立即弃牌，按原 UID 结算',async t=>{
  const {host,guest,request,stats}=await table(t)
  const leaving=host.room.game.turnId===host.id?host:guest
  const next=await request(leaving,'leave')
  assert.equal(next.game.phase,'ended')
  assert.equal(next.partyCount,1)
  assert.equal(stats(leaving).score,-10)
})

test('德州退出重进和原房换游戏不刷新额度、不免除补码，未完成的下注不落账',async t=>{
  const {host,guest,play,request,reject,history,stats,enter}=await table(t,{winner:0})
  await play('allIn')
  await play('allIn')
  await request(host,'lobby')
  await request(guest,'leave')
  const back=await enter('同桌乙',guest.token)
  assert.notEqual(back.id,guest.id)
  assert.equal(back.uid,guest.uid)
  assert.equal(back.room.players[1].chips,0)
  assert.equal(back.room.players[1].busted,true)
  assert.match(await reject(back,'ready',{ready:true}),/补码/)
  const other=await request(host,'switch',{gameId:'uno'})
  assert.ok(other.players.every(p=>p.chips==null))
  const restored=await request(host,'switch',{gameId:'poker'})
  assert.equal(restored.players[1].seated,false)
  assert.equal(restored.players[1].score,-1000)
  await request(back,'rebuy')
  const next=await request(host,'start')
  assert.deepEqual(next.game.players.map(p=>p.startStack),[2000,1000])
  assert.deepEqual(history().map(p=>[p.hands,p.shoves]),[[1,1],[1,0]])
  await play('allIn')
  const stopped=await request(host,'lobby')
  assert.deepEqual(stopped.players.map(p=>p.chips),[2000,1000])
  assert.equal(stats(back).played,1)
  assert.equal(stats(back).score,-1000)
  assert.equal(stopped.partyCount,1)
})

test('德州公开全下倾向按最近 12 手结算滚动，未被跟注的主动全下也计入',async t=>{
  const {host,play,request,history}=await table(t)
  await play('allIn')
  let r=await play('fold')
  assert.equal(r.players[0].chips,1020)
  assert.equal(history()[0].shoves,1)
  for(let i=2;i<=13;i++){
    await request(host,'start')
    r=await play('fold')
    assert.equal(r.partyCount,i)
    assert.equal(history()[0].hands,Math.min(i,12))
    assert.equal(history()[0].shoves,i<=12?1:0)
  }
})

test('房主输光可继续主持，新人接座后按顺序轮庄，观战补码仅在下一手入局',async t=>{
  const {host,guest,play,request,enter,stats}=await table(t,{winner:1})
  await play('allIn')
  const end=await play('call')
  assert.equal(end.hostId,host.id)
  assert.equal(end.players[0].busted,true)
  const third=await enter('同桌丙')
  await request(third,'seat',{choice:'play'})
  const watch=await request(host,'start')
  assert.equal(watch.game.dealerId,guest.id)
  assert.deepEqual(watch.game.players.map(p=>p.startStack),[2000,1000])
  assert.ok(watch.game.players.every(p=>p.cards.length===0))
  const funded=await request(host,'rebuy')
  assert.equal(funded.players[0].seated,true)
  assert.equal(funded.players[0].playing,false)
  assert.deepEqual(funded.game,watch.game)
  await play('fold')
  const next=await request(host,'start')
  assert.equal(next.game.dealerId,third.id)
  assert.deepEqual(next.game.players.map(p=>p.startStack),[1000,1990,1010])
  assert.equal(stats(host).played,1)
  assert.equal(stats(host).score,-1000)
})

test('只剩 5 分的玩家下一手自动全下，发牌即摊牌也只结算一次',async t=>{
  const {host,guest,play,request,stats}=await table(t)
  await play('raise',995)
  await play('allIn')
  const start=await play('fold')
  assert.deepEqual(start.players.map(p=>p.chips),[5,1995])
  const end=await request(host,'start')
  assert.equal(end.game.phase,'ended')
  assert.equal(end.game.board.length,5)
  assert.equal(end.game.pot,10)
  assert.deepEqual(end.game.players.map(p=>p.total),[5,5])
  assert.equal(end.partyCount,2)
  await request(host,'lobby')
  for(const [i,p] of [host,guest].entries()){
    assert.equal(stats(p).played,2)
    assert.equal(stats(p).score,end.game.players[i].stack-1000)
  }
})

test('德州房主只在等待区能调整盲注，高手为默认档，下一手执行新的盲注',async t=>{
  const {host,guest,request,reject}=await table(t)
  assert.equal(host.room.botLevel,'hard')
  assert.equal(host.room.game.botLevel,'hard')
  assert.equal(host.room.smallBlind,10)
  assert.match(await reject(host,'blinds',{smallBlind:50}),/等待区/)
  await request(host,'lobby')
  assert.match(await reject(guest,'blinds',{smallBlind:50}),/房主/)
  assert.match(await reject(host,'blinds',{smallBlind:20}),/盲注/)
  const previous=host.room.settingsVersion
  const lobby=await request(host,'blinds',{smallBlind:100})
  assert.equal(lobby.smallBlind,100)
  assert.equal(lobby.settingsVersion,previous+1)
  assert.match(await reject(host,'blinds',{smallBlind:50,settingsVersion:previous}),/等待区|更新/)
  await request(guest,'ready',{ready:true})
  const next=await request(host,'start')
  assert.equal(next.game.smallBlind,100)
  assert.equal(next.game.bigBlind,200)
  assert.equal(next.game.pot,300)
  assert.equal(next.game.players.find(p=>p.id===next.game.bigBlindId).stack,800)
})

test('亮牌广播给全桌，观战者看不到另一张牌，行动序号、倒计时和战绩不变',async t=>{
  const {host,guest,play,request,reject,enter,stats}=await table(t)
  const watcher=await enter('同桌丙')
  const before=host.room.game
  const card=guest.room.game.players[1].cards[0]
  assert.match(await reject(watcher,'showCard',{index:0}),/未上桌/)
  assert.match(await reject(guest,'showCard',{index:0,serial:0}),/更新/)
  const show=await request(guest,'showCard',{index:0})
  assert.equal(show.game.decision,before.decision)
  assert.equal(show.game.deadline,before.deadline)
  assert.equal(show.game.turnId,before.turnId)
  for(const p of [host,guest,watcher]){
    const warning=await p.take('warning')
    assert.deepEqual(warning,{type:'warning',serial:show.serial,id:guest.id,card,text:'警告一次'})
    const shown=p.room.game.players[1]
    assert.equal(shown.shownCard,card)
    assert.equal(shown.cards.length,p===guest?2:0)
  }
  assert.match(await reject(guest,'showCard',{index:1}),/一张/)
  await play('fold')
  await request(host,'showCard',{index:1})
  for(const p of [host,guest,watcher])await p.take('warning')
  assert.equal(stats(host).played,1)
  assert.ok(watcher.room.game.players.every(p=>!p.cards.length&&p.shownCard))
})

test('好友局借还需本人确认，账户战绩不受影响，原房换游戏及换座重连仍可还款',async t=>{
  const {host,guest,play,request,reject,enter,stats}=await table(t,{winner:0})
  assert.match(await reject(guest,'borrow',{id:host.id,amount:300}),/两手之间/)
  await play('allIn')
  await play('call')
  const third=await enter('同桌丙')
  assert.match(await reject(guest,'borrow',{id:host.id,amount:300,serial:0}),/更新/)
  const pending=await request(guest,'borrow',{id:host.id,amount:300})
  const [{loanId}]=pending.loans
  assert.deepEqual(third.room.loans,[])
  assert.deepEqual(pending.loans,guest.room.loans)
  assert.match(await reject(third,'loanReply',{loanId,accept:true}),/无权/)
  assert.match(await reject(host,'loanReply',{loanId,accept:true,settingsVersion:-1}),/更新/)
  const active=await request(host,'loanReply',{loanId,accept:true})
  assert.deepEqual(active.players.map(p=>p.chips),[1700,300,1000])
  assert.deepEqual(active.players.map(p=>p.score),[1000,-1000,0])
  assert.equal(active.players[1].seated,true)
  assert.equal(active.players[1].ready,true)
  assert.equal(active.players[0].lent,300)
  assert.equal(active.players[1].borrowed,300)
  assert.equal(active.loans[0].status,'active')
  assert.match(await reject(host,'loanReply',{loanId,accept:true}),/已处理/)
  await request(host,'lobby')
  await request(guest,'leave')
  const other=await request(host,'switch',{gameId:'uno'})
  assert.equal(other.loans,undefined)
  await request(host,'switch',{gameId:'poker'})
  const back=await enter('同桌乙',guest.token)
  assert.equal(back.room.loans[0].borrowerId,back.id)
  const paid=await request(back,'repay',{loanId})
  assert.deepEqual(paid.loans,[])
  assert.deepEqual(paid.players.map(p=>p.chips),[2000,1000,0])
  assert.equal(paid.players[2].seated,false)
  assert.equal(stats(back).played,1)
  assert.equal(stats(back).score,-1000)
  assert.equal(stats(host).score,1000)
  assert.equal(paid.partyCount,1)
})
