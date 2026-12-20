import {ink,white,yellow} from './draw.js'

export const unit=t=>Math.max(0,Math.min(1,t))

// Reuse the already visible card frame. No timers, card faces, extra game
// snapshots or effects surviving an interrupted deal / blocked table.
export function actionTime(ui,g){
  const m=ui.motion,old=m?.old
  if(ui.reducedMotion||!old||m.deal||old.phase==='ended'||g.voided||
    old.match!==g.match||old.redeals!==g.redeals||old.handNumber!==g.handNumber||
    !Number.isSafeInteger(old.seq)||g.seq!==old.seq+1||
    old.decision!==g.decision&&g.decision!==old.decision+1)return null
  return m.elapsed>=0&&m.elapsed<m.duration?m.elapsed:null
}

export function clipTable(ui,x,y,w,h,paint){
  if(!(w>0&&h>0))return
  const {ctx}=ui
  ctx.save()
  ctx.beginPath()
  ctx.rect(x,y,w,h)
  ctx.clip()
  paint()
  ctx.restore()
}

// Angles and timing are deterministic. Rendering at 20 or 60 fps traces
// the same paths and the small preset needs no particle allocation.
export function burst(ui,x,y,r,t,color=yellow){
  if(t<0||t>=1)return
  const {ctx,dot,line}=ui
  const k=1-(1-t)**3
  const n=ui.lowFx?6:14
  ctx.save()
  ctx.translate(x,y)
  ctx.globalAlpha*=1-t*t
  dot(0,0,r*k,null,color,3*(1-t)+.5)
  if(!ui.lowFx)dot(0,0,r*k*.87,null,white,1.6*(1-t))
  for(let i=0;i<n;i++){
    const a=i*2*Math.PI/n+.25
    const d=r*(.2+k*(i%2?.85:1.15))
    const dx=d*Math.cos(a),dy=d*Math.sin(a)
    const fall=t*t*r*.36
    line([dx*.8,dy*.8+fall,dx,dy+fall],i%3?color:white,i%2?2.2:3.4)
    if(!ui.lowFx&&i%3===0)ui.icon('spark',dx*1.1,dy*1.1+fall,10*(1-t),white)
  }
  ctx.restore()
}

export function blast(ui,x,y,r,t){
  if(t<0||t>=1)return
  const {ctx,line}=ui
  burst(ui,x,y,r,t)
  if(t>.76)return
  ctx.save()
  ctx.translate(x,y)
  ctx.rotate(t*.22)
  ctx.globalAlpha*=unit(2-t*2.65)
  const size=r*.83*(1-(1-unit(t*3.6))**3)
  for(const [m,fill] of [[1,'#ff7057'],[.78,yellow],[.5,white]]){
    const corners=[]
    for(let i=0;i<20;i++){
      const a=i*Math.PI/10,amp=(i%2?.64:1)*size*m
      corners.push(Math.cos(a)*amp,Math.sin(a)*amp)
    }
    line(corners,m===1?ink:null,2,fill)
  }
  ctx.restore()
}
