import {ink,white,yellow} from './draw.js'

// Derive a short-lived emblem from two adjacent public views. Never retain
// a snapshot, name, card face, private action, or free-form event text.
const seat=(g,id)=>g.players.find(p=>p.id===id)
const next=(a,b)=>Number.isSafeInteger(a)&&b===a+1
const mark=(kind,sound,id,color,extra={})=>({kind,sound,ids:[id],color,...extra})

function event(id,old,g){
  if((typeof ENABLE_POKER==='undefined'||ENABLE_POKER)&&id==='poker'){
    // Showing a card does not consume a betting action. The existing
    // warning broadcast already announces the face and supplies its tone.
    const shown=g.players.find(p=>p.shownCard&&seat(old,p.id)?.shownCard===null)
    if(shown)return mark('show',null,shown.id,'#79defe')
    const {id:actor,type}=g.lastEvent||{}
    if(old.turnId===actor&&['allIn','raise','call'].includes(type)&&
      seat(old,actor)?.allIn===false&&seat(g,actor)?.allIn)
      return mark('allIn','chip',actor,yellow)
    return
  }
  if((typeof ENABLE_SPY==='undefined'||ENABLE_SPY)&&id==='spy'){
    if(old.phase!=='vote'||g.phase!=='ended'||!g.winner)return
    const ids=g.players.filter(p=>p.role==='spy').map(p=>p.id)
    if(ids.length)return {kind:'unmask',sound:'reveal',ids,color:'#c5acff'}
    return
  }
  if(!next(old.seq,g.seq))return
  if((typeof ENABLE_DDZ==='undefined'||ENABLE_DDZ)&&id==='ddz'){
    const action=g.lastAction,lead=g.lead
    // A pass leaves the previous trick on the felt.
    if(!action?.cards?.length||lead?.id!==action.id||old.turnId!==action.id)return
    if(lead.type==='rocket')return mark('rocket','boom',action.id,'#ffcf43')
    if(lead.type==='bomb')return mark('bomb','boom',action.id,'#ff9271')
    return
  }
  const {type,id:actor,targetId,alarm}=g.lastEvent||{}
  if((typeof ENABLE_FUSE==='undefined'||ENABLE_FUSE)&&id==='fuse'){
    if(g.phase!=='route')return
    if(type==='rescue'&&old.phase==='rescue'&&old.rescuerId===actor&&old.drawId===targetId)
      return mark('rescue','praise',actor,'#61edc0',{ids:[actor,targetId]})
    if(alarm&&['draw','bottom'].includes(type)&&g.turnId===actor)
      return mark('defuse','ready',actor,'#80eccc')
  }
  if((typeof ENABLE_UNO==='undefined'||ENABLE_UNO)&&id==='uno'){
    // The penalty may be cancelled, challenged or extended. Only mark
    // cards actually received. A 7 or a 0 can also increase a hand by 4+.
    if(['accept','challenge'].includes(type)||
        (['play','uno','catch'].includes(type)&&['draw2','draw4'].includes(g.top?.value))){
      for(const p of g.players){
        const count=p.count-seat(old,p.id)?.count
        if(Number.isSafeInteger(count)&&count>=2)return mark('penalty','flip',p.id,'#ffa3ad',{count})
      }
    }
    const swap=g.mode==='party'&&['7','0'].includes(g.top?.value)
    const called=type==='uno'&&old.phase==='uno'||
      type==='play'&&!swap&&g.phase!=='uno'&&seat(old,actor)?.count>1
    if(called&&old.turnId===actor&&seat(g,actor)?.count===1)
      return mark('one','praise',actor,'#ffdb58')
  }
}

function blocked(ui,s){
  const local=s.local||{}
  return s.online===false||s.modal||s.reducedMotion||ui.reducedMotion||
    (typeof ENABLE_DDZ==='undefined'||ENABLE_DDZ)&&local.hideDdz||
    (typeof ENABLE_UNO==='undefined'||ENABLE_UNO)&&local.hideUno||
    (typeof ENABLE_POKER==='undefined'||ENABLE_POKER)&&local.hidePoker||
    (typeof ENABLE_FUSE==='undefined'||ENABLE_FUSE)&&local.hideFuse
}

export function clearHighlight(ui){
  ui.highlight=null
}

export function updateHighlight(ui,s,previous,room,now,mute=false){
  const old=previous?.game,g=room?.game
  if(mute||blocked(ui,s)||!old||!g||g.voided||room.code!==previous.code||
    room.gameId!==previous.gameId||room.serial!==previous.serial||old.match!==g.match||
    old.handNumber!==g.handNumber||old.redeals!==g.redeals||
    old.decision!==g.decision&&!next(old.decision,g.decision)){
    clearHighlight(ui)
    return null
  }
  const item=event(room.gameId,old,g)
  if(!item){
    if(g.phase==='ended'&&old.phase!=='ended')clearHighlight(ui)
    return null
  }
  ui.highlight={...item,at:now,code:room.code,serial:room.serial,gameId:room.gameId}
  return item
}

// Each pin is drawn in a 24-unit space. Its silhouette, not just its color,
// identifies the action. No new control, text banner or moving layout.
function emblem(ui,h,index,t){
  const {ctx,dot,line,box}=ui
  const gold='#ffaf36',red='#fa6264',mint='#66e3bf'
  if((typeof ENABLE_DDZ==='undefined'||ENABLE_DDZ)&&h.kind==='rocket'){
    ctx.rotate(.53)
    line([-3,5,0,10+Math.sin(t*32)*1.5,3,5],ink,1.1,gold)
    line([-3,-1,-7,2,-8,7,0,4,8,7,7,2,3,-1],ink,1.4,red)
    line([0,-10,3,-7,4,-3,3,5,-3,5,-4,-3,-3,-7],ink,1.4,white)
    dot(0,-2,2.3,'#64dcef',ink,1.1)
  }else if((typeof ENABLE_DDZ==='undefined'||ENABLE_DDZ)&&h.kind==='bomb'){
    line([1,-4,2,-8,6,-7],ink,1.9)
    dot(-1,1.5,7,ink)
    line([-5,0,-4,-2,-2,-3],white,1.5)
    ui.icon('spark',6,-7,8+Math.sin(26*t)*2,yellow)
  }else if((typeof ENABLE_POKER==='undefined'||ENABLE_POKER)&&h.kind==='allIn'){
    for(let i=2;i>=0;i--)dot(0,i*2-2,7.5,[red,white,mint][i],ink,1.3)
    ctx.translate(0,-2);ctx.rotate(t*1.1)
    for(let j=0;j<6;j++){
      line([0,-6.8,0,-4.5],white,1.9)
      ctx.rotate(Math.PI/3)
    }
    dot(0,0,3.3,yellow,ink,1.1)
  }else if((typeof ENABLE_POKER==='undefined'||ENABLE_POKER)&&h.kind==='show'){
    ctx.rotate(.24)
    box(-6,-8,12,16,2.7,white,ink,1.3)
    line([-4,0,-2,-2.4,0,-3,2,-2.4,4,0,2,2.4,0,3,-2,2.4],ink,1,mint)
    dot(0,0,1.7,ink)
  }else if((typeof ENABLE_UNO==='undefined'||ENABLE_UNO)&&h.kind==='one'){
    ctx.rotate(-.23)
    box(-6.3,-8.5,12.6,17,3,'#d62a46',ink,1.3)
    line([-2.5,-2,.6,-5,.6,5],white,2.5)
    line([-2,5,3,5],white,2)
  }else if((typeof ENABLE_UNO==='undefined'||ENABLE_UNO)&&h.kind==='penalty'){
    ctx.rotate(-.1)
    box(-8,-8,14,13,3,'#9877de',ink,1.2)
    box(-8,-5,17,13,3,white,ink,1.2)
    ui.text('+'+h.count,.5,1,h.count<10?11:9,ink,900,'center')
  }else if((typeof ENABLE_FUSE==='undefined'||ENABLE_FUSE)&&(h.kind==='defuse'||h.kind==='rescue')){
    if(index)line([0,8,-8,0,-8,-4,-5,-7,-2,-7,0,-4,2,-7,5,-7,8,-4,8,0],ink,1.5,red)
    else{
      line([0,-9,8,-6,7,2,5,6,0,10,-5,6,-7,2,-8,-6],ink,1.4,'#087a69')
      line([-4,0,4,0],white,2.5)
      line([0,-4,0,4],white,2.5)
    }
  }else if((typeof ENABLE_SPY==='undefined'||ENABLE_SPY)&&h.kind==='unmask'){
    line([-9,-5,-2,-3,0,-2,2,-3,9,-5,8,2,5,5,2,5,0,3,-2,5,-5,5,-8,2],ink,1.4,ink)
    for(const d of [-1,1])line([d*3,1,d*6,0],yellow,2.2)
  }
}

// Shorten each side of the drawing area at the nearest button, hand or
// clock. The avatar's own interaction target still receives ordinary taps.
function bounds(ui,{x,y,r}){
  const outer=r+17
  let l=Math.max(0,x-outer),u=Math.max(ui.safeTop||0,y-outer)
  let b=Math.min(ui.safeBottom,y+r+6),v=Math.min(ui.screenWidth,x+outer)
  function avoid(rect){
    const right=rect.x+rect.w,bottom=rect.y+rect.h
    if(right<=l||rect.x>=v||bottom<=u||rect.y>=b)return
    if(bottom<=y)u=Math.max(u,bottom)
    else if(rect.y>=y)b=Math.min(b,rect.y)
    else if(right<=x)l=Math.max(l,right)
    else if(rect.x>=x)v=Math.min(v,rect.x)
    else if(!rect.label?.startsWith('互动 '))b=u
  }
  for(const rect of ui.targets||[])avoid(rect)
  for(const rect of ui.drags||[])avoid(rect)
  if(ui.clockRect)avoid(ui.clockRect)
  if(l<x&&x<v&&u<y&&y<b)return {l,u,b,v}
}

function accent(ui,h,index,seat,area,t){
  const {x,y,r}=seat,{l,u,b,v}=area
  const {ctx,dot}=ui
  const burst=1-(1-Math.min(1,t*2.5))**3
  const fade=Math.min(1,.33+t*9,(1-t)*4)
  ctx.save()
  ctx.beginPath();ctx.rect(l,u,v-l,b-u);ctx.clip()
  ctx.lineCap='round'
  // Leave the active countdown on its own track.
  const orbit=r+(ui.clock?.actor===h.ids[index]?7:2.3)+burst*1.6
  for(const d of [-1,1]){
    const start=(d===1?-.8:Math.PI-.8)+burst*.26
    ctx.beginPath();ctx.arc(x,y,orbit,start,start+1.75)
    ctx.globalAlpha=fade*.9
    ctx.lineWidth=3;ctx.strokeStyle=ink;ctx.stroke()
    ctx.lineWidth=1.65;ctx.strokeStyle=h.color;ctx.stroke()
    if(t<.52){
      const a=start+.3,dist=orbit+burst*8
      ctx.globalAlpha=fade*(1-t/.52)
      ui.icon('spark',x+Math.cos(a)*dist,y+Math.sin(a)*dist,8,h.color)
    }
  }
  // Choose the outer shoulder when there is space. Keep the eyes, name,
  // stack and lower card count unobstructed, including on a ten-seat table.
  const side=x-l>=.9*r+10?-1:1
  const size=Math.min(13,Math.max(8,r*.61),side<0?x-l-r*.54:v-x-r*.54,y-u-r*.2)
  if(size>=7){
    const px=x+side*(r*.84+2*burst)
    const py=y-r*.67-2*burst
    const scale=size/12*(.7+.3*burst+.12*Math.sin(Math.min(1,t*3)*Math.PI))
    ctx.globalAlpha=fade
    ctx.translate(px,py);ctx.scale(scale,scale)
    ctx.rotate(side*(1-burst)*.38)
    if((typeof ENABLE_UNO==='undefined'||ENABLE_UNO)&&h.kind==='one'){
      // The raised card is an emblem, never an opponent's private face.
      ctx.translate(0,(1-burst)*10)
      ctx.rotate(side*Math.sin(t*Math.PI)*.32)
      ctx.scale(1.48,1.48)
      ui.box(-7.5,-9.5,15,19,3,'#ffeb8b',ink,1)
    }else{
      dot(0,1.5,12,ink)
      dot(0,0,11.5,h.color,ink,1.5)
    }
    emblem(ui,h,index,t)
  }
  ctx.restore()
}

export function drawHighlight(ui,s,now){
  const h=ui.highlight,room=s.room
  if(!h)return false
  const elapsed=now-h.at
  if(blocked(ui,s)||!room?.game||room.code!==h.code||room.serial!==h.serial||
      room.gameId!==h.gameId||elapsed<0||elapsed>=900){
    clearHighlight(ui)
    return false
  }
  let visible=false
  for(const [index,id] of h.ids.entries()){
    const p=ui.seats.get(id)
    const area=p&&bounds(ui,p)
    if(!area)continue
    const delay=index*75
    visible=true
    if(elapsed>=delay)accent(ui,h,index,p,area,(elapsed-delay)/(900-delay))
  }
  if(!visible)clearHighlight(ui)
  return visible
}
