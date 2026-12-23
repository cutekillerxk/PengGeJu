import {ink,muted,white,yellow} from './draw.js'

// Both games use the same physical seat order and touch targets. Seat zero,
// when present, is the local hand on the near edge of the table.
export const paper='#fffdf6', mint='#96e7c9', rose='#ffc1b9'
export const gold='#ffda64', sea='#0e705e', danger='#ac2442'
export const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n))
export const signed=n=>n>0?'+'+n:String(n)
export const ease=ui=>1-Math.pow(1-clamp(ui.tween??1,0,1),3)
export const elapsed=ui=>ui.now??Date.now()
export const cumulative=(room,id)=>room?.players?.find(p=>p.id===id)?.score??0

export function gradient(ui,y,h,start,end){
  const fill=ui.ctx.createLinearGradient?.(0,y,0,y+h)
  if(!fill)return end
  fill.addColorStop(0,start)
  fill.addColorStop(1,end)
  return fill
}

// Secondary controls are quiet enough to leave the primary decision prominent.
export function key(ui,label,x,y,w,h,press,fill=yellow,size=15,disabled=false){
  const quiet=fill===white
  const down=ui.down===label && !disabled
  const top=y+(down?2:ui.hot===label&&!disabled?-1:0)
  const r=Math.min(16,h*.36)
  if(!disabled)ui.hit(label,x,y,w,h,press)
  if(!down&&!disabled)ui.box(x,top+2,w,h,r,quiet?'#ded8cd':'#28254732',null)
  ui.box(x,top,w,h,r,disabled?'#eee9df':fill,quiet?'#ddd7cc':'#18163118',1)
  ui.text(label,x+w/2,top+h/2,size,disabled?'#969394':ink,800,'center',w-7,.15)
}

export function faceButton(ui,p,x,y,d,a,active=false,light=false){
  const r=d/2
  const label='互动 '+p.name
  if(active){
    const pulse=(1-ease(ui))*4
    ui.dot(x,y,r+6+pulse,'#ffce4250')
    ui.dot(x,y,r+3.7,yellow)
    ui.dot(x,y,r+1.5,white)
  }else{
    ui.dot(x,y+1.5,r+1.5,'#15193322')
    ui.dot(x,y,r+1.4,light?'#fafff5':'#ffffffbb')
  }
  ui.avatar(p.avatar,x,y,d+(ui.hot===label?2:0),undefined,p.id)
  ui.seat?.(p.id,x,y,r)
  if(a?.react&&ui.allowReact!==false){
    const hit=Math.max(36,d+5)
    ui.hit(label,x-hit/2,y-hit/2,hit,hit,()=>a.react(p.id))
  }
}

export function status(ui,g,me,headline,event,history) {
  const {width:w,box,text,icon}=ui
  const ended=g.phase==='ended'
  const active=me&&me.id===g.turnId
  const compact=ui.height<570
  const y=compact?15:20
  const clock=!ended&&g.deadline
  const timed=clock&&g.roundEnd
  const remaining=t=>Math.max(0,Math.ceil((t-elapsed(ui))/1000))
  const seconds=clock?remaining(g.deadline):0
  const showTime=clock&&!ui.clock?.active
  const right=(timed?84:0)+(showTime?68:0)
  // The room header already labels a spectator. Give a long name the space.
  const title=headline
  const pulse=active||g.canCatch
  if(pulse){
    const hot=ui.clock?.hot
    box(2,y-13,Math.min(w-right-6,23+[...title].length*(compact?17:19)),27,10,hot?'#ffdfda':'#fff0b8',null)
    box(2,y-10,5,20,3,hot?danger:'#f6b51d',null)
  }
  text(title,pulse?14:3,y,compact?17:19,ink,900,'left',w-right-(pulse?16:5),.35)
  if(showTime){
    const auto=g.phase==='runout'
    const alert=!auto&&!ui.clock&&seconds<=5
    const fill=alert?'#ffe2dc':pulse?'#ffe9a7':'#eae6f7'
    const fg=alert?danger:ink
    box(w-61,y-13,60,27,14,fill,null)
    if(auto)text('自动 '+seconds+'s',w-31,y,12,fg,800,'center')
    else{
      icon('time',w-47,y,16,fg)
      text(seconds+'s',w-24,y,14,fg,800,'center')
    }
  }
  if(timed){
    const time=remaining(timed)
    text('全局 '+Math.floor(time/60)+':'+String(time%60).padStart(2,'0'),showTime?w-70:w-3,y,12,muted,700,'right')
  }
  const cy=y+(compact?22:26)
  const actor=g.players.find(p=>p.id===g.lastEvent?.id)
  const line=actor&&g.lastEvent.text&&!ended?
    (actor.id===me?.id?'你':actor.name)+'  '+g.lastEvent.text:event
  if(line)text(line,3,cy+(1-ease(ui))*3,13,muted,600,'left',w-(history?79:5))
  if(history){
    const label=history.open?'收起记录':'展开记录'
    box(w-66,cy-10,64,21,10,history.open?'#b5f1de':'#dff3eb',null)
    text(label,w-34,cy,12,sea,700,'center')
    ui.hit(label,w-72,cy-11,72,26,history.toggle)
  }
  return cy+(compact?15:20)
}

export function seatOrder(players,id){
  const here=players.findIndex(p=>p.id===id)
  return here<0?players:[...players.slice(here+1),...players.slice(0,here)]
}

function divisions(n){
  const top=n<=2?n:n===9?3:n%2?1:2
  return {top,sides:(n-top)/2}
}

export function minSurface(n){
  return Math.max(202,divisions(n).sides*70+18)
}

function cloth(ui,y,h,poker){
  const {width:w,ctx,box,path,line}=ui
  const r=Math.min(59,w*.132,h*.2)
  if(ui.themeCloth){ui.themeCloth(1,y,w-2,h,r,poker);return}
  box(1,y+4,w-2,h,r,poker?'#0d5149':'#d8d2ef',null)
  const cloth=poker?gradient(ui,y,h,'#167665','#0e5b55'):gradient(ui,y,h,'#e7e6ff','#d9d9fa')
  box(1,y,w-2,h,r,cloth,poker?'#126056':'#d0ceee',1.2)
  ctx.save()
  path(2,y+1,w-4,h-2,r-1)
  ctx.clip()
  // Subtle woven diagonals stay behind the playing surface.
  for(let x=-h;x<w;x+=13)line([x,y+h,x+h,y],poker?'#ffffff07':'#ffffff25',1)
  box(8,y+7,w-16,h-14,r-6,null,poker?'#d2efcd40':'#ffffffaa',1.3)
  ctx.restore()
}

export function arena(ui,g,meId,a,room,y,height,poker=false){
  const {width:w}=ui
  const order=seatOrder(g.players,meId)
  const {top,sides}=divisions(order.length)
  const h=Math.round(Math.max(minSurface(order.length),height))
  const side=clamp(w*.185,58,86)
  const mid=w-2*side-8
  const scores=order.some(p=>cumulative(room,p.id)!==0)
  const maxD=clamp(Math.min(w*.136,h*.151),30,51)
  const band=(h-18)/Math.max(sides,1)
  const d=Math.floor(Math.min(maxD,band-43,top===3?mid/3-14:54))
  const scoreLine=scores&&band>=d+57
  const seatH=d+40+(scoreLine?14:0)
  const seatY=(sides===1?h*.58:9+band*.5)
  const seats=[]
  const add=(x,center,slot)=>{
    const player=order[seats.length]
    const cy=Math.round(center-seatH/2+d/2)
    seats.push({p:player,x:Math.round(x),y:cy,d,w:slot,score:scoreLine?cumulative(room,player.id):null})
  }
  for(let i=sides-1;i>=0;i--)add(side/2+7,seatY+band*i,side+6)
  const topW=sides?mid:Math.min(w-20,top*150)
  for(let i=0;i<top;i++){
    const x=w/2+(i-(top-1)/2)*topW/top
    add(x,Math.max(14,h*.055)+seatH/2,topW/top-4)
  }
  for(let i=0;i<sides;i++)add(w-side/2-7,seatY+band*i,side+6)
  const start=Math.max(14,h*.055)+seatH
  // Six-player hold'em has a clear aisle between the two side seats. Place
  // the five community cards across it instead of squeezing them into a row.
  const aisle=poker&&sides===2&&h>=365
  const clearance=(h*.5-9-seatH-12)*5/1.38+16
  const area=aisle?Math.min(w-58,338,clearance):sides?mid-9:Math.min(w-42,324)
  const offset=y+start
  const body={x:w/2,y:offset+(h-start-10)*.5,w:area,h:h-start-10,top:offset}
  if(poker&&h>=315)body.y=aisle?y+h*.5-3:Math.max(offset+68,y+h*.515)
  cloth(ui,y,h,poker)
  for(const s of seats){
    s.y+=y
    s.active=s.p.id===g.turnId
    s.latest=s.p.id===g.lastEvent?.id
    faceButton(ui,s.p,s.x,s.y,d,a,s.active,poker)
  }
  return {seats,body,bottom:y+h+6}
}

// Animate the public object only. The hidden side of any card stays private.
export function flight(ui,origin,x,y,draw){
  const {ctx}=ui
  const t=origin?ease(ui):1
  const atX=x+(1-t)*((origin?.x??x)-x)
  const arc=4*t*(1-t)
  const atY=y+(1-t)*((origin?.y??y)-y)-arc*27
  ctx.save()
  ctx.translate(atX,atY)
  const scale=.62+.38*t+.18*arc
  ctx.scale(scale,scale)
  ctx.rotate((1-t)*.3*Math.sign(x-(origin?.x??x)))
  draw()
  ctx.restore()
}
