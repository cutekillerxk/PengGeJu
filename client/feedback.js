// Only public actions can animate seats. Reconnects, settings and clock
// extensions must never replay an old deal, speak a private choice or bet.
export function feedback(previous,g,me){
  if(!g)return null
  const old=previous?.handNumber===g.handNumber?previous:null
  const mine=g.players.find(p=>p.id===me)
  if((typeof ENABLE_DICE==='undefined'||ENABLE_DICE)&&['bid','uncup'].includes(old?.phase)&&g.result?.challengerId){
    return {sound:'cup',actor:g.result.winnerId,winners:g.phase==='ended'?g.winnerIds:undefined}
  }
  if((typeof ENABLE_DICE==='undefined'||ENABLE_DICE)&&g.phase==='uncup'){
    const actor=g.players.find(p=>p.opened&&!old?.players.find(v=>v.id===p.id)?.opened)?.id
    return actor?{actor,sound:'rattle'}:null
  }
  if((typeof ENABLE_POKER==='undefined'||ENABLE_POKER)&&g.phase==='runout'){
    if(old?.phase!=='runout')return {sound:'chip'}
    if(g.board?.length!==old.board?.length)return {sound:'flip'}
    return null
  }
  if(g.phase==='ended'){
    if(!old||old.phase==='ended'||g.voided)return null
    const winners=g.winnerIds||g.winners?.map(v=>v.id)||[]
    return {sound:mine?(winners.includes(me)?'won':'finish'):null,winners}
  }
  if((typeof ENABLE_TIANJI==='undefined'||ENABLE_TIANJI)&&g.revealed!=null&&['arrange','show','scored'].includes(g.phase)){
    if(g.phase==='scored'){
      if(!old||old.phase==='scored')return null
      const winners=g.players.filter(p=>p.lanes[g.revealed-1]?.won).map(p=>p.id)
      return {sound:winners.includes(me)?'coin':'flip',winners}
    }
    if(g.phase==='show'){
      if(!old||old.phase!=='show')return null
      const actor=g.players.find(p=>p.lanes.length>old.players.find(v=>v.id===p.id)?.lanes?.length)?.id
      return actor?{actor,sound:'flip'}:null
    }
    if(!old)return {sound:'reveal',deal:true}
    const actor=g.players.find(p=>p.done&&!old.players.find(v=>v.id===p.id)?.done)?.id
    return actor?{actor,ready:true,sound:actor===me?'ready':null}:null
  }
  if((typeof ENABLE_SKETCH==='undefined'||ENABLE_SKETCH)&&['choose','draw'].includes(g.phase)){
    if(old?.phase!==g.phase)return {sound:mine&&!mine.done?'turn':'flip',actor:g.turnId}
    const actor=g.players.find(p=>p.solved&&!old.players.find(v=>v.id===p.id)?.solved)?.id
    return actor?{actor,ready:true,sound:'ready'}:null
  }
  if((typeof ENABLE_DICE==='undefined'||ENABLE_DICE)&&g.phase==='bid'&&g.round&&g.wild!=null){
    if(g.seq===old?.seq&&old?.phase===g.phase&&g.turnId===old.turnId)return null
    return {sound:g.turnId===me?'turn':!g.bid?'rattle':'tap',actor:g.turnId}
  }
  if((typeof ENABLE_SYNC==='undefined'||ENABLE_SYNC)&&['answer','predict','result'].includes(g.phase)){
    if(old?.phase!==g.phase)return {sound:g.phase==='result'?'reveal':'turn'}
    const actor=g.players.find(p=>p.done&&!old.players.find(v=>v.id===p.id)?.done)?.id
    return actor?{actor,ready:true,sound:actor===me?'ready':null}:null
  }
  const change=!old||old.turnId!==g.turnId||old.phase!==g.phase||!!old.retry!==!!g.retry
  if(change||g.seq!==old?.seq){
    const vote=g.phase==='vote'
    const actor=g.phase==='rescue'?g.rescuerId:g.turnId
    const deal=!old||g.redeals!==old.redeals
    const boom=!!old && !!g.lastAction?.cards?.length && ['rocket','bomb'].includes(g.lead?.type)
    const sound=g.phase==='rescue'&&g.canRescue?'rescue':g.lastEvent?.alarm?'boom':g.phase==='rescue'?'boom':
      g.lastEvent?.type==='rescue'?'ready':boom?'boom':mine&&((actor===me&&change)||(vote&&mine.alive))?'turn':
      deal?'reveal':
      ['call','raise','allIn'].includes(g.lastEvent?.type)?'chip':
      ['draw','scan','route','skip','bottom','double','reverse','shuffle','gift'].includes(g.lastEvent?.type)?'flip':
      g.lastAction?.cards?.length||g.lastEvent?.type==='play'?'play':
      g.phase==='speak'?'flip':null
    const draw=old&&['draw','accept','challenge','catch'].includes(g.lastEvent?.type)&&
      g.players.find(p=>p.count>old.players.find(v=>v.id===p.id)?.count)
    return {actor,sound,deal,drawId:draw?.id,boom}
  }
  if(g.phase==='reveal'||g.phase==='vote'){
    const key=g.phase==='vote'?'voted':'confirmed'
    const actor=g.players.find(p=>p[key]&&!old.players.find(v=>v.id===p.id)?.[key])?.id
    if(actor)return {actor,ready:true,sound:actor===me?'ready':null}
  }
  return null
}

export function owesAction(g,id){
  if(!g||!id)return false
  if((typeof ENABLE_DICE==='undefined'||ENABLE_DICE)&&g.phase==='uncup')
    return g.players.some(p=>p.id===id&&!p.opened)
  if((typeof ENABLE_POKER==='undefined'||ENABLE_POKER)&&g.phase==='runout')return false
  if((typeof ENABLE_TIANJI==='undefined'||ENABLE_TIANJI)&&g.phase==='show'&&g.revealed!=null)
    return g.players.find(p=>p.id===id)?.lanes?.length===g.revealed
  if((typeof ENABLE_TIANJI==='undefined'||ENABLE_TIANJI)&&g.phase==='arrange')
    return !!g.players.find(p=>p.id===id&&!p.done)
  if((typeof ENABLE_SKETCH==='undefined'||ENABLE_SKETCH)&&['draw','choose'].includes(g.phase))
    return !!g.players.find(p=>p.id===id&&!p.done)
  if((typeof ENABLE_SYNC==='undefined'||ENABLE_SYNC)&&['answer','predict'].includes(g.phase))
    return !!g.players.find(p=>p.id===id&&!p.done)
  if(g.phase==='result')return false
  if(g.phase==='rescue')return g.rescuerId===id&&!!g.canRescue
  if(g.turnId===id)return true
  if(g.phase!=='vote'&&g.phase!=='reveal')return false
  const p=g.players.find(player=>player.id===id)
  return p?.alive&&!(g.phase==='vote'?p.voted:p.confirmed)
}

// The ring stays outside the avatar and leaves the name and controls clear.
export function seatPulse(ui){
  const t=ui.tween
  if(t>=1||ui.reducedMotion||!ui.feedback)return
  if(ui.feedback.winners){
    // Burst only around the visible winners. Never move the score, portrait
    // or action rectangles while the user is already tapping the next hand.
    for(const id of ui.feedback.winners){
      const seat=ui.seats.get(id)
      if(!seat)continue
      const {x,y,r}=seat
      const radius=r+4+22*(1-(1-t)**3)
      ui.ctx.save()
      ui.ctx.globalAlpha=1-t*t
      ui.dot(x,y,r+3,null,'#ffd756',3)
      for(let i=0;i<6;i++){
        const angle=Math.PI*(i+.5)/3+t*.33
        const sx=x+Math.cos(angle)*radius,sy=y+Math.sin(angle)*radius
        if(sy-8<(ui.safeTop||0)||sy+8>ui.safeBottom)continue
        ui.icon('spark',sx,sy,7+8*Math.sin(t*Math.PI),i%2?'#efab36':'#ffef7e')
      }
      ui.ctx.restore()
    }
    return
  }
  if(!ui.feedback.actor)return
  const seat=ui.seats.get(ui.feedback.actor)
  if(!seat)return
  const {x,y,r}=seat
  const {ctx,dot}=ui
  ctx.save()
  const color=ui.feedback.ready?'#1eab80':'#ffb52c'
  const radius=r+3+(1-(1-t)**2)*10
  ctx.globalAlpha=.92*(1-t*t)
  dot(x,y,radius,null,color,2.5-1.45*t)
  for(let i=0;i<4;i++){
    const a=(i+.5)*Math.PI/2+t*.26
    dot(x+(radius+3)*Math.cos(a),y+(radius+3)*Math.sin(a),1.9*(1-t),color)
  }
  ctx.restore()
}
