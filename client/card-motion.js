// The server is always authoritative. Only geometry from the last frame
// and the immediately preceding per-viewer snapshot live on this clock.
// No actions are delayed or sent on animation completion.
// Pocket cards travel face down, then turn over in place.
export const POCKET_FLIGHT=.68

function opening(g,now){
  const n=g.players.length
  const first=Math.max(0,g.players.findIndex(p=>p.id===g.smallBlindId))
  const rounds=g.players.map(p=>p.count??(g.board?2:1))
  const starts=new Map(g.players.map(p=>[p.id,[]]))
  const count=rounds.reduce((a,b)=>a+b,0)
  const long=g.redeals!=null
  const flight=long?335:g.board?430:400
  const span=long?1420:g.board?760:Math.max(...rounds)>5?930:740
  const interval=Math.min(g.board?170:long?32:110,span/Math.max(1,count-1))
  let dealt=0
  for(let i=0;i<Math.max(...rounds);i++){
    for(let j=0;j<n;j++){
      const seat=(first+j)%n
      if(i<rounds[seat])starts.get(g.players[seat].id).push(dealt++*interval)
    }
  }
  return {deal:true,at:now,elapsed:0,old:null,oldSlots:new Map(),starts,flight,
    duration:Math.ceil((dealt-1)*interval+flight)}
}

export function clearMotion(ui){
  ui.motion=null
  ui.slots=new Map()
  ui.animating=false
}

// Each timing belongs to one visible slot. No card face, draw callback or
// old game object is retained. Interrupting packets can continue a deal,
// including cards still queued behind the card currently in the air.
export function cardStep(ui,key,delay,duration){
  const m=ui.motion
  if(!m||ui.reducedMotion)return 1
  let timing=m.tracks?.get(key)
  if(!timing){
    if(delay==null||!duration)return 1
    timing={delay,duration}
    m.tracks??=new Map()
    m.tracks.set(key,timing)
  }
  return Math.max(0,Math.min(1,(m.elapsed-timing.delay)/timing.duration))
}

function carryFlights(previous,current){
  if(!previous?.tracks)return
  const elapsed=current.at-previous.at
  // If the opening deal is interrupted very early, fit its remaining cards
  // into the new action's window without a discontinuity in position.
  const scale=Math.min(1,(current.duration-12)/Math.max(1,previous.duration-elapsed))
  for(const [key,{delay,duration}] of previous.tracks){
    if(elapsed>=delay+duration)continue
    current.tracks??=new Map()
    current.tracks.set(key,{delay:(delay-elapsed)*scale,duration:duration*scale})
  }
}

export function updateMotion(ui,old,g,now,skip){
  if(skip||ui.reducedMotion||!g||g.voided){
    clearMotion(ui)
    return
  }
  if(!old||old.match!==g.match||old.handNumber!==g.handNumber||old.redeals!==g.redeals){
    clearMotion(ui)
    if(g.phase!=='ended')ui.motion=opening(g,now)
    return
  }
  if(old.phase==='ended'&&!g.board)return
  // An extension, a bid, an independent confirmation or a bet may arrive
  // while another card is in flight. Keep that original clock running.
  if(g.board){
    if(old.board?.length===g.board.length&&(g.phase!=='ended'||old.phase==='ended')&&
      !g.players.some((p,i)=>p.shownCard!==old.players[i]?.shownCard||!!p.tabled!==!!old.players[i]?.tabled||
        p.folded!==old.players[i]?.folded))return
  }else{
    if(old.seq===g.seq&&old.decision===g.decision)return
    if(g.redeals!=null&&g.phase==='bid')return
    if(g.redeals!=null&&g.landlordId===old.landlordId&&!g.lastAction?.cards?.length)return
    if(g.phase==='reveal'&&old.phase==='reveal')return
  }
  const previous=ui.motion
  ui.motion={at:now,elapsed:0,deal:false,old,oldSlots:ui.slots||new Map(),duration:900}
  carryFlights(previous,ui.motion)
}

export function beginCardFrame(ui,now,skip){
  const m=ui.motion
  if(m){
    m.elapsed=Math.max(0,now-m.at)
    if(skip||ui.reducedMotion||m.elapsed>=m.duration)ui.motion=null
  }
  ui.slots=new Map()
  ui.animating=false
}
