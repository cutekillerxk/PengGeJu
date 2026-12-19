import test from 'node:test'
import assert from 'node:assert/strict'
import {buyIn,loanView,pokerInfo,pokerLoan,pokerRoster,restorePokerBots,savePoker} from '../server/poker-table.js'
import {seating} from '../server/seating.js'
import {roomStore} from '../server/room-store.js'

function table(){
  const [a,b,c,bot]=['甲','乙','丙','电脑'].map((name,i)=>({
    id:'seat'+i,name,order:i+1,ready:true,bot:i===3,
    uid:i===3?null:'account'+i,client:i===3?null:{readyState:1}
  }))
  const room={gameId:'poker',players:[a,b,c,bot],tail:4,game:null}
  const info=p=>pokerInfo(room,p)
  const ask=(p,other,amount)=>pokerLoan(room,p,{type:'borrow',id:other.id,amount})
  const reply=(p,loanId,accept=true)=>pokerLoan(room,p,{type:'loanReply',loanId,accept})
  const repay=(p,loanId)=>pokerLoan(room,p,{type:'repay',loanId})
  const list=p=>loanView(room,p)
  function settle(...changes){
    assert.equal(changes.reduce((n,d)=>n+d),0)
    const roster=pokerRoster(room,room.players.slice(0,changes.length),p=>({id:p.id}))
    room.game={phase:'ended',dealerId:a.id,
      players:roster.map(({id,stack},i)=>({id,startStack:stack,stack:stack+changes[i]}))}
    room.match={uids:new Map(room.players.map(p=>[p.id,p.uid]))}
    savePoker(room)
  }
  return {room,a,b,c,bot,info,ask,reply,repay,list,settle}
}

test('本房间每人每账号仅补一次，机器人补过再输光就观战',()=>{
  const {room,a,b,bot,settle,info}=table()
  settle(-1000,2000,0,-1000)
  assert.equal(info(bot).chips,1000)
  assert.equal(info(bot).buyIns,2)
  assert.equal(info(a).canRebuy,true)
  buyIn(room,a)
  settle(-1000,2000,0,-1000)
  assert.ok(bot.pokerOut)
  assert.equal(bot.ready,false)
  assert.equal(seating(room,9).seated.has(bot.id),false)
  assert.equal(info(b).score,4000)
  for(const p of [a,bot,{...a,id:'return'}]){
    assert.equal(info(p).score,-2000)
    assert.equal(info(p).busted,true)
    assert.equal(info(p).canRebuy,false)
    assert.throws(()=>buyIn(room,p),/一次/)
    assert.equal(info(p).chips,0)
  }
})

test('旧版快照中的机器人只在首次输光后补码，重复恢复不产生额外筹码',()=>{
  for(const entries of [1,2,3]){
    const {room,bot,info}=table()
    room.bankroll=new Map([[bot.id,{balance:0,entries,history:[]}]])
    restorePokerBots(room)
    restorePokerBots(room)
    assert.equal(info(bot).chips,entries===1?1000:0)
    assert.equal(info(bot).buyIns,Math.max(2,entries))
    assert.equal(info(bot).score,-1000*entries)
    assert.equal(seating(room,9).seated.has(bot.id),entries===1)
  }
})

test('好友确认才转账，双方仅看自己的借条，不能冒领、重放或替好友还款',()=>{
  const {room,a,b,c,settle,ask,reply,repay,info,list}=table()
  settle(-1000,1000)
  const before=[info(a),info(b)]
  ask(a,b,300)
  const [{loanId,status}]=list(b)
  assert.equal(status,'pending')
  assert.deepEqual(list(c),[])
  assert.deepEqual(list(a),list(b))
  assert.ok(!JSON.stringify(list(a)).includes(a.uid))
  assert.throws(()=>ask(a,c,100),/申请/)
  assert.throws(()=>reply(c,loanId))
  assert.throws(()=>reply(a,loanId))
  assert.throws(()=>reply(b,loanId,'yes'))
  assert.deepEqual([info(a),info(b)],before)
  reply(b,loanId)
  assert.equal(list(a)[0].status,'active')
  assert.equal(a.ready,true)
  assert.ok(a.order)
  assert.throws(()=>reply(b,loanId))
  assert.throws(()=>repay(b,loanId))
  assert.throws(()=>ask(a,b,300))
  assert.throws(()=>pokerLoan(room,a,{type:'cancelLoan',loanId}))
  assert.deepEqual(info(a),{...before[0],chips:300,busted:false,canRebuy:false,borrowed:300})
  assert.deepEqual(info(b),{...before[1],chips:1700,lent:300})
  repay(a,loanId)
  assert.throws(()=>repay(a,loanId))
  assert.deepEqual([info(a),info(b)],before)
  assert.deepEqual(list(a),[])
  assert.equal(a.order,0)
})

test('转账时复核余款及连接状态，拒绝透支、机器人、非整数、自己及牌局中的申请',()=>{
  const {room,a,b,c,bot,settle,ask,reply,repay,info,list}=table()
  assert.throws(()=>ask(a,b,1),/输光/)
  settle(-1000,2000,-1000)
  for(const amount of [0,1.5,-1,'100',null,Infinity,NaN,3000,3001])assert.throws(()=>ask(a,b,amount))
  assert.throws(()=>ask(a,a,1))
  assert.throws(()=>ask(a,bot,1))
  assert.throws(()=>ask(bot,b,1))
  b.client.readyState=3
  assert.throws(()=>ask(a,b,1))
  b.client.readyState=1
  room.game.phase='flop'
  assert.throws(()=>ask(a,b,1),/两手之间/)
  room.game.phase='ended'
  ask(a,b,2000)
  ask(c,b,2000)
  const [one,two]=list(b)
  a.client.readyState=3
  assert.throws(()=>reply(b,one.loanId))
  a.client.readyState=1
  reply(b,one.loanId)
  assert.throws(()=>reply(b,two.loanId),/保留/)
  reply(b,two.loanId,false)
  assert.equal(info(c).chips,0)
  assert.equal(info(b).chips,1000)
  room.game.phase='river'
  assert.throws(()=>repay(a,one.loanId),/两手之间/)
  assert.equal(info(a).borrowed,2000)
})

test('借入本金不计分，赢回后即便出借人离房也入原账户，拒绝超额归还',()=>{
  const {room,a,b,settle,ask,reply,repay,info,list}=table()
  settle(-1000,1000)
  ask(a,b,400)
  const [{loanId}]=list(a)
  reply(b,loanId)
  settle(-240,240)
  assert.throws(()=>repay(a,loanId),/不足/)
  assert.equal(info(a).score,-1240)
  assert.equal(info(b).score,1240)
  settle(500,-500)
  const returned={...a,id:'newA',name:'新甲'}
  room.players[0]=returned
  assert.equal(list(b)[0].borrowerId,returned.id)
  assert.equal(list(b)[0].borrowerName,'新甲')
  assert.throws(()=>repay(a,loanId))
  room.players.splice(1,1)
  assert.equal(list(returned)[0].lenderId,null)
  repay(returned,loanId)
  const lender={...b,id:'newB'}
  room.players.push(lender)
  assert.equal(info(returned).chips,260)
  assert.equal(info(returned).score,-740)
  assert.equal(info(lender).chips,1740)
  assert.equal(info(lender).score,740)
  assert.deepEqual(list(lender),[])
})

test('撤销、拒绝、补码或开新一手后均不能再同意旧申请',()=>{
  const {room,a,b,c,settle,ask,reply,list}=table()
  settle(-1000,1000)
  for(const way of ['cancel','reject','start','rebuy']){
    ask(a,b,200)
    const [{loanId}]=list(a)
    if(way==='cancel')pokerLoan(room,a,{type:'cancelLoan',loanId})
    if(way==='reject')reply(b,loanId,false)
    if(way==='start')pokerRoster(room,[b,c],p=>({id:p.id}))
    if(way==='rebuy')buyIn(room,a)
    assert.throws(()=>reply(b,loanId),/失效/)
    assert.deepEqual(list(a),[])
  }
})

test('牌桌快照保留欠款与补码次数，服务恢复后归还不会重复发筹码',t=>{
  const {room,a,b,settle,ask,reply,list}=table()
  settle(-1000,1000)
  buyIn(room,a)
  settle(-1000,1000)
  ask(a,b,120)
  const [{loanId}]=list(a)
  reply(b,loanId)
  room.code='706521'
  const store=roomStore(':memory:')
  t.after(()=>store.close(3000))
  store.mark(room)
  store.flush(1000)
  const [restored]=store.load(2000,60000)
  const [debtor,creditor]=restored.players
  debtor.client={readyState:1}
  assert.equal(loanView(restored,debtor)[0].loanId,loanId)
  assert.equal(pokerInfo(restored,debtor).borrowed,120)
  pokerLoan(restored,debtor,{type:'repay',loanId})
  assert.equal(pokerInfo(restored,creditor).chips,3000)
  assert.equal(pokerInfo(restored,debtor).chips,0)
  assert.equal(pokerInfo(restored,debtor).canRebuy,false)
  assert.throws(()=>buyIn(restored,debtor),/一次/)
})
