import {ink,white,yellow} from './draw.js'
import {cardStep} from './card-motion.js'

// Fractions of a flight, shared with the table sound scheduler.
export const TOUCHDOWN=.82
const reboundHeight=((1-TOUCHDOWN)/TOUCHDOWN)**2

const unit=t=>Math.max(0,Math.min(t,1))
const lerp=(a,b,t)=>a+(b-a)*t

// All positions are card centres in the table's local coordinate system.
export function seatPoint(ui,id){
  const point=ui.seats?.get(id)
  return point?{x:point.x-ui.ox,y:point.y-ui.oy}:null
}

export function dealAt(ui,id,i){
  const m=ui.motion
  if(ui.reducedMotion||!m)return 1
  if(!m.deal)return m.old?.board?cardStep(ui,'hole:'+id+':'+i):1
  const start=m.starts.get(id)?.[i]
  return start==null?1:unit((m.elapsed-start)/m.flight)
}

// A pose is geometry only. In particular, never copy the source card's
// face, private metadata or selection state across a transfer.
function between(from,to,u){
  return {x:lerp(from.x,to.x,u),y:lerp(from.y,to.y,u),
    w:lerp(from.w,to.w,u),h:lerp(from.h,to.h,u),
    angle:lerp(from.angle||0,to.angle||0,u),
    lift:lerp(from.lift||0,to.lift||0,u)}
}

// Horizontal motion loses speed on the cloth. Vertical motion has two
// ballistic arcs; the much shorter second hop loses nearly all its energy.
// Sample by elapsed time, so dropped frames never delay the next action.
export function path(from,to,t,lane=0){
  t=unit(t)
  if(t===0)return between(from,from,0)
  if(t===1)return between(to,to,0)
  const u=t*(2-t)
  const p=between(from,to,u)
  const dx=to.x-from.x,dy=to.y-from.y
  const distance=Math.hypot(dx,dy)
  if(!distance)return p
  const contact=t>=TOUCHDOWN
  const phase=contact?(t-TOUCHDOWN)/(1-TOUCHDOWN):t/TOUCHDOWN
  const arc=4*phase*(1-phase)*(contact?reboundHeight:1)
  const height=Math.min(46,distance*.135)
  const rise=arc*height
  const direction=Math.sign(dx||dy)
  // Give the cards in one packet separate, deterministic lines of travel.
  const curl=rise*(.12*direction+Math.max(-1,Math.min(1,lane))*.22)
  p.x-=dy/distance*curl
  p.y+=dx/distance*curl-rise
  const release=(from.lift||0)*Math.max(0,1-t/TOUCHDOWN)**2
  p.lift=unit(release+(to.lift||0)*u+arc*unit(distance/65))
  p.angle+=direction*rise*(contact?-.006:.004)*(1.3-.6*phase)
  p.bank=direction*rise*(1-2*phase)*.004
  return p
}

// Neighbours slide along the felt when a hand closes up. They don't get
// tossed through the air like the card that actually left the hand.
export function slide(from,to,t){
  t=unit(t)
  const p=between(from,to,t*t*(3-2*t))
  const distance=Math.hypot(to.x-from.x,to.y-from.y)
  const rise=4*t*(1-t)*unit(distance/64)
  p.lift=unit(p.lift+.16*rise)
  p.y-=2*rise
  p.angle+=.024*rise*Math.sign(to.x-from.x)
  return p
}

// A second tap reverses an unfinished lift from the current height.
export function selectionLift(ui,state,key,target){
  if(ui.reducedMotion||ui.now==null)return target
  const marks=state.lifts??=new Map()
  let mark=marks.get(key)
  if(!mark||mark.target!==target){
    mark={target,at:ui.now,from:mark?.value??0}
    marks.set(key,mark)
  }
  // A short damped spring, including a slight overshoot on pickup.
  const f=unit((ui.now-mark.at)/150)
  const spring=(1-f)**2*Math.cos(3.8*f)
  mark.value=Math.max(0,target+(mark.from-target)*spring)
  if(mark.value!==target)ui.animating=true
  return mark.value
}

export function paintCard(ui,pose,draw,flip=1){
  const {ctx,box}=ui
  const {x,y,w,h,angle=0}=pose
  const lift=ui.reducedMotion?0:unit(pose.lift||0)
  const projection=unit(Math.abs(flip))
  const tilt=Math.sqrt(1-projection*projection)
  const corner=Math.min(w*.15,9)
  ctx.save()
  ctx.translate(x,y)
  // Cast the shadow in table space. As a card rises the penumbra grows
  // wider and the contact shadow separates from the bottom edge.
  if(lift||tilt){
    const rise=lift+tilt*.34
    const spread=Math.min(w*.14,4.5)*rise
    const sw=w*Math.max(.12,projection)
    ctx.save()
    ctx.translate(3.5*rise,Math.min(16,h*.25)*rise)
    if(rise<.14&&typeof ctx.globalAlpha==='number')ctx.globalAlpha*=rise/.14
    if(angle)ctx.rotate(angle)
    box(-sw/2-spread,-h/2-spread,sw+2*spread,h+2*spread,corner+spread,'#070d2416',null)
    box(-sw/2,-h/2,sw,h,corner,'#070d242b',null)
    ctx.restore()
  }
  if(angle)ctx.rotate(angle)
  if(tilt||lift){
    // Slight foreshortening and roll of the long edge. Draw the paper
    // thickness before compressing the face so it survives an edge-on flip.
    const bank=pose.bank||0
    ctx.transform?.(1,bank,tilt*.038,1-Math.abs(bank)*.46,0,0)
    const edge=Math.min(2,w*.038)*tilt
    const depth=lift*1.4
    const width=w*projection
    box(-width/2-edge,-h/2+depth,width+edge*2,h,corner*projection,'#b5adac',null)
    if(edge>.45)box(-width/2-edge*.7,-h/2+depth,width+edge*1.4,h-1,corner*projection,'#fff6da',null)
  }
  if(projection<1)ctx.scale(Math.max(.012,projection),1)
  draw(w,h)
  // A broad sheen is only visible while the card turns in the light.
  if(tilt>.2&&w>24){
    const gloss=ctx.createLinearGradient?.(-w/2,-h*.25,w/2,h*.25)
    if(gloss?.addColorStop){
      const at=.5+flip*.32
      gloss.addColorStop(0,'#ffffff00')
      gloss.addColorStop(at,'#ffffff39')
      gloss.addColorStop(1,'#ffffff00')
      box(-w/2,-h/2,w,h,corner,gloss,null)
    }
  }
  ctx.restore()
}

export function paintBack(ui,pose,color='#674ca6'){
  paintCard(ui,pose,(w,h)=>{
    const x=-w/2,y=-h/2,r=Math.min(8,w*.14)
    if(ui.themeBack?.(x,y,w,h,r))return
    ui.box(x,y,w,h,r,white,ink,1)
    ui.box(x+2,y+2,w-4,h-4,r*.8,ui.backColor||color,null)
    if(w>17)ui.box(x+4,y+4,w-8,h-8,r*.6,null,'#ffffff99',1)
    ui.icon('spark',0,0,w*.45,yellow)
  })
}
