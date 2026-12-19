import {evaluate} from '../games/poker.js'
import {encodePoker} from './fullhouse-features.js'
import {loadFullhouse, policy} from './fullhouse.js'

let model
if(process.env.POKER_MODEL!=='off'){
  try { model=loadFullhouse() }
  catch(error){
    if(error.code!=='ENOENT')console.warn('六人桌改用本地胜率估算。',error.message)
  }
}
export const hasFullhouse=()=>!!model

export function modelAction(g,id,random=Math.random){
  const {features,actions}=encodePoker(g,id,model.tables)
  const weights=policy(features,model.weights)
  let threshold=random(),last
  for(const [i,w] of weights.entries()){
    if(!actions[i]||w<=0)continue
    last=actions[i]
    threshold-=w
    if(threshold<0)return last
  }
  if(!last)throw Error('没有可用的模型动作')
  return last
}

const deck=[...'23456789TJQKA'].flatMap(r=>[...'cdhs'].map(s=>r+s))
function compare(a,b){
  for(let i=0;i<a.length;i++)if(a[i]!==b[i])return a[i]-b[i]
  return 0
}

// Complete the visible board and deal synthetic opponent cards without replacement.
// Bound the number of five-card rankings per decision on the server event loop.
export function estimateEquity(hole,board,opponents,random=Math.random,budget=240,shown=[]){
  // One entry per live opponent in seat order, followed by any dead cards
  // shown by folded players. Only the face-down slots need sampling.
  const available=deck.filter(c=>!hole.includes(c)&&!board.includes(c)&&!shown.includes(c))
  const trials=Math.max(1,Math.floor(budget/(1+opponents)))
  const unknown=5-board.length
  const draw=unknown+opponents*2-shown.slice(0,opponents).filter(Boolean).length
  let share=0
  for(let t=0;t<trials;t++){
    for(let i=0;i<draw;i++){
      const j=i+Math.floor(random()*(available.length-i))
      const tmp=available[i]; available[i]=available[j]; available[j]=tmp
    }
    const river=board.concat(available.slice(0,unknown))
    const own=evaluate([...hole,...river]).score
    let tied=1,off=unknown
    for(let k=0;k<opponents;k++){
      const a=available[off++],b=shown[k]||available[off++]
      const diff=compare(own,evaluate([a,b,...river]).score)
      if(diff<0){tied=0;break}
      if(!diff)tied++
    }
    if(tied)share+=1/tied
  }
  return share/trials
}

// Never use a hidden opponent card. Rank possible preflop combinations
// from the pinned heads-up table, or a simple ordering when it isn't installed.
const ranks='23456789TJQKA'
function startingValue(a,b) {
  const x=ranks.indexOf(a[0]),y=ranks.indexOf(b[0])
  const hi=Math.max(x,y),lo=Math.min(x,y)
  const suited=a[1]===b[1]
  if(model){
    const t=model.tables
    return hi===lo?t.paired[hi]:(suited?t.suited:t.offsuit)[hi*13+lo]
  }
  return hi===lo ? .503+.029*hi : .30+.019*hi+.010*lo+(hi===12 ? .022:0)+(suited ? .035:0)
}

// Pick the best of a few random candidates without consuming the rejected
// cards. More candidates approximate a tighter range. A habitual shover
// eventually gets a uniform range; their callers still get stronger ranges.
function dealRange(cards,start,choices,random,shown){
  let a,b,best=-1
  const n=cards.length-start
  for(let k=0;k<choices;k++){
    const i=start+Math.floor(random()*n)
    let j
    if(!shown){
      j=start+Math.floor(random()*(n-1))
      if(j>=i)j++
    }
    const value=choices===1?1:startingValue(cards[i],shown||cards[j])
    if(value>best){a=i;b=j;best=value}
  }
  if(b===start)b=a
  const first=cards[start];cards[start]=cards[a];cards[a]=first
  if(shown)return
  const second=cards[start+1];cards[start+1]=cards[b];cards[b]=second
}

// Compare shares of the main and side pots separately. A tiny all-in cannot
// win the side pot and an unmatched deep-stack wager never improves our price.
function allInAction(g,id,random){
  const me=g.players.find(p=>p.id===id)
  const live=g.players.filter(p=>p.id!==id&&!p.folded)
  const call=g.legal.call
  const bettor=live.find(p=>p.id===g.lastRaiserId&&p.bet===g.currentBet)
    ||live.find(p=>p.bet===g.currentBet&&(p.allIn||call>=me.stack))
  if(!bettor||(!bettor.allIn&&call<me.stack))return null
  const committed=live.filter(p=>p.allIn||p.bet===g.currentBet).sort((a,b)=>b.total-a.total)
  const cap=me.total+call
  const eligible=limit=>g.players.reduce((sum,p)=>sum+Math.min(limit,p===me?cap:p.total),0)
  const pot=g.contestablePot??eligible(cap)
  const odds=call/pot
  const layers=committed.map((p,i)=>
    (eligible(Math.min(cap,p.total))-eligible(Math.min(cap,committed[i+1]?.total??0)))/pot)
  const easy=g.botLevel==='easy',hard=g.botLevel==='hard'
  const history=g.aggression?.find(p=>p.id===bettor.id)
  const hands=history?.hands||0,shoves=history?.shoves||0
  const confidence=Math.min(1,Math.max(0,(shoves-1)/(hard?2:easy?7:4)))
  const loose=confidence*Math.min(1,shoves/Math.max(1,hands)/.85)
  const tight=Math.min(1,Math.max(0,(hands-3*shoves)/9))
  const pressure=Math.min(1,odds/.45)
  const choices=committed.map(p=>!g.board.length
    ?1+Math.round(pressure*(p===bettor?(3+6*tight)*(1-loose):12))
    :1)
  const pending=live.length-committed.length
  // Unacted players are a risk, not guaranteed callers. Postflop we sample
  // uniform holdings and require a cushion against a selective bettor.
  const caution=Math.min(.09,pending*.014)+(g.board.length ? .085*(1-loose):0)
  const margin=pressure*(caution+(easy ? .053:hard ? .007:.016))
  const shown=g.players.filter(p=>p!==me&&p.shownCard).map(p=>p.shownCard)
  const cards=deck.filter(c=>!me.cards.includes(c)&&!g.board.includes(c)&&!shown.includes(c))
  const trials=Math.floor((easy?128:hard?580:320)/(1+committed.length))
  let share=0,tieWeight=0
  if(!shown.length&&!g.board.length&&choices.length===1&&choices[0]===1&&model){
    share=startingValue(...me.cards)
  }else{
    let river=0
    const offsets=committed.map(p=>{
      const offset=river
      river+=p.shownCard?1:2
      return offset
    })
    for(let t=0;t<trials;t++){
      for(let i=0;i<committed.length;i++)dealRange(cards,offsets[i],choices[i],random,committed[i].shownCard)
      for(let i=river;i<river+5-g.board.length;i++){
        const j=i+Math.floor(random()*(cards.length-i))
        const tmp=cards[i];cards[i]=cards[j];cards[j]=tmp
      }
      const board=g.board.concat(cards.slice(river,river+5-g.board.length))
      const own=evaluate([...me.cards,...board]).score
      let tied=1
      for(let i=0;i<committed.length;i++){
        const off=offsets[i]
        const diff=compare(own,evaluate([cards[off],committed[i].shownCard||cards[off+1],...board]).score)
        if(diff<0)break
        if(!diff)tied++
        share+=layers[i]/tied/trials
        if(tied>1)tieWeight+=layers[i]/trials
      }
    }
  }
  // Do not apply a risk penalty to a locked split pot.
  return {type:share+1e-9>=odds+margin*(1-tieWeight)?'call':'fold'}
}

export function equityAction(g,id,random=Math.random){
  const {check,call,minRaise,maxRaise,allIn}=g.legal
  const others=g.players.filter(p=>p.id!==id&&!p.folded)
  const me=g.players.find(p=>p.id===id)
  const easy=g.botLevel==='easy',hard=g.botLevel==='hard'
  const budget = easy ? 72 : hard ? 600 : 240
  const shown=others.map(p=>p.shownCard)
  for(const p of g.players)if(p.folded&&p.shownCard)shown.push(p.shownCard)
  const equity=estimateEquity(me.cards,g.board,others.length,random,budget,shown)
  const odds=call/(g.contestablePot||g.pot+call)
  const fair=1/(1+others.length)
  const risk = equity + (easy ? .30 : hard ? .025 : .08) * (random() - .5)
  if (!check && risk + (easy ? .08 : hard ? .01 : .025) < odds) return {type:'fold'}
  const value = risk > Math.max(easy ? .6 : .44, 1.27 * fair)
  const raiseChance = easy ? .32 : hard ? .76 : .64
  if(!easy&&allIn&&equity>.84&&me.stack<=g.pot*1.5&&random()<.6)return {type:'allIn'}
  if(minRaise!==null&&(value?random()<raiseChance:!easy&&check&&random()<.055)){
    const size=Math.round((g.pot+call)*(equity>.75?.8:.5))
    const amount=Math.max(minRaise,g.currentBet+size)
    if(amount<=maxRaise)return {type:'raise',amount}
  }
  return {type:check?'check':'call'}
}

export function pokerAction(g,id,random=Math.random){
  if(g.turnId!==id||!g.legal)return null
  if(g.board.length===5){
    const [category, high] = evaluate(g.board).score
    if(category===8 && high===14) return {type:g.legal.check?'check':'call'}
  }
  if(g.legal.call>0){
    const defense=allInAction(g,id,random)
    if(defense)return defense
  }
  // The trained model has no exposed-card input. Use the conditioned
  // simulation above whenever someone else has shown a card.
  if(model&&g.players.length===6&&g.botLevel!=='easy'&&!g.players.some(p=>p.id!==id&&p.shownCard)){
    try {
      const action=modelAction(g,id,random)
      // On the river a large bet is terminal. Double-check folds and calls
      // against the break-even price, using this seat's public snapshot only.
      if(g.botLevel==='hard'&&g.phase==='river'&&g.legal.call>0&&
         (action.type==='fold'||action.type==='call')){
        const checked=equityAction(g,id,random)
        if(checked.type==='fold'||action.type==='fold')return checked
      }
      return action
    }
    catch(error){console.warn('本步改用本地胜率估算。',error.message)}
  }
  return equityAction(g,id,random)
}
