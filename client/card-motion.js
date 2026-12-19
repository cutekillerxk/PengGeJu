// The server is always authoritative. Only geometry from the last frame
// and the immediately preceding per-viewer snapshot live on this clock.
// No actions are delayed or sent on animation completion.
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

export function updateMotion(ui,old,g,now,skip){
  if(skip||!g||g.voided){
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
      !g.players.some((p,i)=>p.shownCard!==old.players[i]?.shownCard||p.folded!==old.players[i]?.folded))return
  }else{
    if(old.seq===g.seq&&old.decision===g.decision)return
    if(g.redeals!=null&&g.phase==='bid')return
    if(g.redeals!=null&&g.landlordId===old.landlordId&&!g.lastAction?.cards?.length)return
    if(g.phase==='reveal'&&old.phase==='reveal')return
  }
  ui.motion={at:now,elapsed:0,deal:false,old,oldSlots:ui.slots||new Map(),duration:900}
}

export function beginCardFrame(ui,now,skip){
  const m=ui.motion
  if(m){
    m.elapsed=Math.max(0,now-m.at)
    if(skip||m.elapsed>=m.duration)ui.motion=null
  }
  ui.slots=new Map()
  ui.animating=false
}
