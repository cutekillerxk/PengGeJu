import {randomUUID} from 'node:crypto'
import {START} from './games/poker.js'
import {enroll, watch} from './seating.js'

// The room, not the game engine, owns the bankroll. The UID key survives
// leaving and rejoining. Only net change of a completed hand is ever scored.
const key = p=>p.uid || p.id
function wallet(room,p) {
  const table=room.bankroll ??= new Map()
  if(!table.has(key(p))) table.set(key(p), {balance:START,entries:1,history:[]})
  return table.get(key(p))
}

export function pokerInfo(room,p) {
  if(room.gameId!=='poker')return {}
  const w=wallet(room,p)
  let borrowed=0,lent=0
  for(const loan of room.pokerLoans?.values() ?? []) {
    if(loan.status!=='active')continue
    if(loan.borrower===key(p))borrowed+=loan.amount
    if(loan.lender===key(p))lent+=loan.amount
  }
  const busted=w.balance===0
  // A lent chip is still the lender's asset. Borrowed chips have an equal
  // debt, so accepting and repaying a loan never change anybody's score.
  return {chips:w.balance,buyIns:w.entries,busted,canRebuy:busted&&w.entries<2,
    borrowed,lent,score:w.balance+lent-borrowed-START*w.entries,
    played:w.played||0,won:w.won||0,change:w.change||0}
}

export function buyIn(room,p) {
  const w=wallet(room,p)
  if(w.balance!==0)throw Error('还有筹码，无需补码')
  if(w.entries>=2)throw Error('每桌只能补码一次')
  w.balance=START
  w.entries++
  clearPending(room,key(p))
}

// Loans are room-local. Only wallet keys survive a seat change. Neither the
// private account identifiers nor third parties' loan requests leave the server.
export function clearPending(room,borrower) {
  for(const [id,loan] of room.pokerLoans ?? []) {
    if(loan.status==='pending' && (borrower===undefined || loan.borrower===borrower))
      room.pokerLoans.delete(id)
  }
}

function participant(room,account) {
  return room.players.find(p=>!p.bot && key(p)===account)
}

export function loanView(room,player) {
  if(room.gameId!=='poker'||!player||player.bot)return []
  const loans=[]
  for(const [loanId,loan] of room.pokerLoans ?? []) {
    if(loan.borrower!==key(player) && loan.lender!==key(player))continue
    const borrower=participant(room,loan.borrower)
    const lender=participant(room,loan.lender)
    loans.push({loanId,amount:loan.amount,status:loan.status,
      borrowerId:borrower?.id??null,borrowerName:borrower?.name??loan.borrowerName,
      lenderId:lender?.id??null,lenderName:lender?.name??loan.lenderName})
  }
  return loans
}

const online=p=>p && !p.bot && !!p.client && (p.client.readyState??1)===1
function checkLoan(room,borrower,lender,amount) {
  if(!online(borrower)||!online(lender))throw Error('借筹码的双方都要是真人并在线')
  if(key(borrower)===key(lender))throw Error('请选择另一位好友')
  if(!Number.isSafeInteger(amount)||amount<1)throw Error('借入筹码必须是正整数')
  const from=wallet(room,lender)
  const to=wallet(room,borrower)
  if(to.balance!==0)throw Error('输光筹码才能申请借入')
  if(from.balance<=amount)throw Error('出借后至少要保留 1 分')
  return {from,to}
}

export function pokerLoan(room,player,request) {
  if(room.gameId!=='poker'||(room.game && room.game.phase!=='ended'))throw Error('请在德州两手之间操作')
  if(!room.players.includes(player)||!online(player))throw Error('仅限在线真人操作')
  const loans=room.pokerLoans ??= new Map()
  const actor=key(player)
  const {type,loanId,amount}=request
  if(type==='borrow') {
    for(const loan of loans.values()) {
      if(loan.borrower===actor)throw Error(loan.status==='pending'?'已有借入申请':'请先还清上次借款')
    }
    const lender=room.players.find(p=>p.id===request.id)
    checkLoan(room,player,lender,amount)
    loans.set(randomUUID(),{status:'pending',amount,borrower:actor,lender:key(lender),
      borrowerName:player.name,lenderName:lender.name})
    return
  }
  const loan=loans.get(loanId)
  if(!loan)throw Error('这笔借款已失效')
  if(type==='cancelLoan' && loan.status==='pending' && actor===loan.borrower) {
    loans.delete(loanId)
    return
  }
  if(type==='loanReply' && loan.status==='pending' && actor===loan.lender) {
    if(typeof request.accept!=='boolean')throw Error('请选择同意或拒绝')
    if(!request.accept) {
      loans.delete(loanId)
      return
    }
    const borrower=participant(room,loan.borrower)
    // An offer never reserves chips. Re-check both parties and the full
    // principal at acceptance, even when several friends asked at once.
    const {from,to}=checkLoan(room,borrower,player,loan.amount)
    from.balance-=loan.amount
    to.balance+=loan.amount
    loan.status='active'
    enroll(room,borrower)
    borrower.ready=true
    return
  }
  if(type==='repay' && loan.status==='active' && actor===loan.borrower) {
    // The creditor may be offline. Credit the original wallet and never
    // create a new starting stack as part of a repayment.
    const from=room.bankroll.get(actor)
    const to=room.bankroll.get(loan.lender)
    if(!to||!from||from.balance<loan.amount)throw Error('筹码不足，暂时无法还清')
    from.balance-=loan.amount
    to.balance+=loan.amount
    loans.delete(loanId)
    clearPending(room,loan.lender)
    if(from.balance===0)watch(player)
    return
  }
  throw Error('无权操作或借款已处理')
}

export function pokerRoster(room,players,toProfile) {
  clearPending(room)
  return players.map(p=>{
    const w=wallet(room,p)
    if(!w.balance)throw Error('筹码用尽，请先补码、借入或观战')
    return {...toProfile(p),stack:w.balance}
  })
}

export function pokerHistory(room) {
  return room.game.players.map(({id})=>{
    const history=wallet(room,{id,uid:room.match.uids.get(id)}).history
    return {id,hands:history.length,shoves:history.filter(Boolean).length}
  })
}

// Older room snapshots deferred a bot's top-up until the next deal. Settle
// that once on restore, before the room computes its next seating plan.
export function restorePokerBots(room) {
  if(!room.bankroll)return
  for(const p of room.players) {
    if(!p.bot)continue
    const w=room.bankroll.get(key(p))
    if(w?.balance!==0)continue
    if(w.entries<2)buyIn(room,p)
    else {
      p.pokerOut=true
      if(room.gameId==='poker')watch(p)
    }
  }
}

export function savePoker(room) {
  for (const seat of room.game.players) {
    const uid=room.match.uids.get(seat.id)
    const w=wallet(room,{uid,id:seat.id})
    w.change=seat.stack-(seat.startStack??START)
    w.played=(w.played||0)+1
    w.won=(w.won||0)+Number(w.change>0)
    w.balance=seat.stack
    w.history=[...w.history,!!seat.shoved].slice(-12)
    if(!w.balance){
      const p=room.players.find(p=>p.id===seat.id || (uid && p.uid===uid))
      if(p&&!p.bot)watch(p)
    }
  }
  restorePokerBots(room)
  room.lastPokerHand={dealerId:room.game.dealerId,seats:room.game.players.map(p=>p.id)}
}
