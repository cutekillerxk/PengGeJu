import {ink,white,yellow} from './draw.js'

const unit=t=>Math.max(0,Math.min(t,1))
const lerp=(a,b,t)=>a+(b-a)*t

// All positions are card centres in the table's local coordinate system.
export function seatPoint(ui,id){
  const point=ui.seats?.get(id)
  return point?{x:point.x-ui.ox,y:point.y-ui.oy}:null
}

export function dealAt(ui,id,i){
  const m=ui.motion
  if(!m?.deal)return 1
  const start=m.starts.get(id)?.[i]
  return start==null?1:unit((m.elapsed-start)/m.flight)
}

// Fixed endpoints and a shallow arc. No fading or cross-dissolving between
// separate 'flying' and 'real' cards. The face painter travels with the card.
export function path(from,to,t){
  t=unit(t)
  const u=t*t*(3-2*t)
  const lift=4*t*(1-t)
  const dx=to.x-from.x,dy=to.y-from.y
  const arc=Math.min(48,Math.hypot(dx,dy)*.15)
  return {
    x:lerp(from.x,to.x,u),y:lerp(from.y,to.y,u)-lift*arc,
    w:lerp(from.w,to.w,u),h:lerp(from.h,to.h,u),
    angle:lerp(from.angle||0,to.angle||0,u)+Math.sign(dx)*lift*arc*.0045,
    lift
  }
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
  const f=unit((ui.now-mark.at)/105)
  mark.value=target+(mark.from-target)*(1-f)**3
  if(mark.value!==target)ui.animating=true
  return mark.value
}

export function paintCard(ui,pose,draw,flip=1){
  const {ctx,box}=ui
  const {x,y,w,h,angle=0,lift=0}=pose
  ctx.save()
  ctx.translate(x,y)
  if(angle)ctx.rotate(angle)
  if(flip!==1)ctx.scale(Math.max(.025,Math.abs(flip)),1)
  if(lift>0){
    const corner=Math.min(w*.15,9)
    box(-w/2+3*lift,-h/2+9*lift,w,h,corner,'#10122728',null)
    box(-w/2+1*lift,-h/2+4*lift,w,h,corner,'#10122721',null)
  }
  draw(w,h)
  ctx.restore()
}

export function paintBack(ui,pose,color='#674ca6'){
  paintCard(ui,pose,(w,h)=>{
    const x=-w/2,y=-h/2,r=Math.min(8,w*.14)
    ui.box(x,y,w,h,r,white,ink,1)
    ui.box(x+2,y+2,w-4,h-4,r*.8,ui.backColor||color,null)
    if(w>17)ui.box(x+4,y+4,w-8,h-8,r*.6,null,'#ffffff99',1)
    ui.icon('spark',0,0,w*.45,yellow)
  })
}
