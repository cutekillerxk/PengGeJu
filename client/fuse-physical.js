import {dealAt,seatPoint,path,paintCard} from './physical.js'

const clamp=t=>Math.max(0,Math.min(1,t))
const ease=t=>t*t*(3-2*t)
const key=(owner,kind)=>owner+':'+kind
const pose=(x,y,w,h)=>({x,y,w,h,angle:0})
const bump=(map,k,n)=>map.set(k,(map.get(k)||0)+n)

// A slot holds one stack of identical cards. A card in transit is missing
// from both its destination stack and the public count until it lands.
export function fuseFrame(ui,g,id,visible){
  const motion=ui.reducedMotion?null:ui.motion
  const old=motion?.old,was=motion?.oldSlots
  const t=motion?clamp(motion.elapsed/motion.duration):1
  const flights=[],pending=new Map(),held=new Map(),adjust=new Map()
  const hands=owner=>visible?(owner===id?g.hand:owner===g.partnerId?g.partnerHand:null):null
  const current=ui.slots||(ui.slots=new Map())
  const evt=g.lastEvent||{}
  const {type,id:who}=evt
  const stock='stock',pile='pile'
  const slot=(p,k)=>k&&hands(p)?key(p,k):p
  const frame={flights,pending,deck:g.deckCount,danger:g.danger,
    privateHand:owner=>!!hands(owner),
    count:p=>p.count+(adjust.get(p.id)||0),peek:visible?g.peek:[],shown:true,alarm:true,drawn:visible?g.drawn:null}
  const between=(a,b)=>clamp((t-a)/(b-a))
  function fly(from,to,kind,progress,flip=0){
    if(progress>0&&progress<1)flights.push({from,to,kind,progress,flip})
  }
  function receive(owner,k,from,progress,flip){
    if(progress===1)return
    const target=slot(owner,k)
    if(k)bump(pending,target,1)
    bump(adjust,owner,-1)
    fly(from,target,k,progress,flip)
  }
  function spend(k,to,start,end){
    const source=slot(who,k)
    if(t<start){
      bump(adjust,who,1)
      if(hands(who))bump(held,source,1)
    }
    fly(source,to,k,between(start,end),source===who?1:0)
  }
  if(motion?.deal){
    for(const p of g.players){
      const hand=hands(p.id)
      for(let i=0;i<p.count;i++){
        const progress=dealAt(ui,p.id,i)
        if(progress===0)frame.deck++
        receive(p.id,hand?.[i],stock,progress,1)
      }
    }
  }else if(old&&t<1){
    if(['scan','skip','reverse','shuffle','double','gift','bottom'].includes(type)){
      const land=type==='bottom'?.32:type==='scan'?.39:.64
      spend(type,pile,0,land)
      frame.shown=t>=land
      if(type==='scan'&&frame.peek.length){
        // The public scan lands first, then only the pair turns up the top cards.
        for(const [i,k] of frame.peek.entries()){
          const start=.4+i*.1
          const progress=between(start,start+.36)
          fly(stock,'peek'+i,k,progress,1)
          if(progress<1)pending.set('peek'+i,1)
        }
      }
      if(type==='gift'){
        const target=evt.targetId,hand=hands(target),kind=hand?.[hand.length-1]
        const progress=between(.17,.94)
        const source=slot(who,kind)
        if(t<.17){
          bump(adjust,who,1)
          if(kind)bump(held,source,1)
        }
        receive(target,kind,source,progress,0)
      }
      if(type==='shuffle')frame.cut=between(.4,.96)
    }
    if(type==='draw'||type==='bottom'){
      const start=type==='bottom'?.29:0
      const land=evt.alarm?start+.39:.86
      const progress=between(start,land)
      if(t<start){frame.deck=old.deckCount;frame.danger=old.danger}
      if(evt.alarm){
        frame.alarm=t>=land
        fly(stock,pile,'alarm',progress,1)
        if(g.phase==='route'){
          spend('kit','shield',land,.99)
          frame.shield=t>=.99
        }
      }else{
        receive(who,hands(who)?g.drawn:null,stock,progress,1)
        if(progress<1)frame.drawn=null
      }
      if(type==='bottom')frame.bottom=true
    }
    if(type==='rescue'){
      spend('kit','shield',0,.82)
      frame.shield=t>=.82
    }
    if(type==='route'){
      fly(pile,stock,'alarm',between(0,.76),-1)
      if(t<.76){frame.deck=old.deckCount;frame.danger=old.danger}
    }
    // Clear eliminated cards face down. Neither the shared hand nor another
    // player's remaining cards are turned up in public when they leave.
    const out=g.players.find((p,i)=>!p.alive&&old.players[i]?.alive)
    if(out){
      const before=old.players.find(p=>p.id===out.id)
      const hand=hands(out.id)&&(out.id===id?old.hand:old.partnerHand)
      const start=type==='decline'?0:.46
      for(let i=0;i<before.count;i++){
        const at=start+i*.21/before.count
        const k=hand?.[i]
        if(t<at&&k)bump(held,slot(out.id,k),1)
        fly(slot(out.id,k),pile,k,between(at,at+.31),-1)
      }
    }
  }

  // Retain stack identity across layout changes (including wrapping onto
  // two rows). Record the actual elevated position of a selected card.
  frame.place=(owner,k,target,quantity)=>{
    const name=key(owner,k),prev=old&&!motion.deal&&was?.get(name)
    let at=target
    if(prev&&t<.59){
      const p=ease(between(.05,.59))
      const mix=field=>prev[field]+(target[field]-prev[field])*p
      at=pose(mix('x'),mix('y'),mix('w'),mix('h'))
    }
    current.set(name,at)
    const n=quantity-(pending.get(name)||0)+(held.get(name)||0)
    held.delete(name)
    return {at,n}
  }

  // Resolve destinations only once the real private stacks, public seats
  // and the table have registered this frame's geometry.
  frame.paint=(face,back)=>{
    const seat=id=>{
      const p=seatPoint(ui,id)
      return p&&pose(p.x,p.y,18,25)
    }
    for(const [name,n] of held){
      const source=was?.get(name)
      if(source)paintCard(ui,source,(w,h)=>face(name.slice(name.lastIndexOf(':')+1),w,h,n))
    }
    if(frame.cut>0&&frame.cut<1){
      const p=current.get(stock),wave=Math.sin(frame.cut*Math.PI)
      if(p)for(const sign of [-1,1]){
        paintCard(ui,{...p,x:p.x+sign*p.w*.25*wave,y:p.y-sign*5*wave,angle:sign*.18*wave},back)
      }
    }
    for(const {from,to,kind,progress,flip} of flights){
      const source=from===stock||from===pile?current.get(from):was?.get(from)||seat(from)
      const dest=current.get(to)||seat(to)
      if(!source||!dest)continue
      const start=frame.bottom&&from===stock?{...source,y:source.y+7}:source
      const p=path(start,dest,progress)
      // Small chips and distant seats lift to a readable size in transit.
      p.w+=Math.max(0,43-p.w)*p.lift
      p.h+=Math.max(0,58-p.h)*p.lift
      const open=kind&&(!flip||(flip>0?progress>=.5:progress<.5))
      const scale=flip&&kind?Math.abs(Math.cos(Math.PI*progress)):1
      paintCard(ui,p,open?(w,h)=>face(kind,w,h,1,to):back,scale)
    }
  }
  return frame
}
