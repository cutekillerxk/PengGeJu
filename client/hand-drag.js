import {ink,white} from './draw.js'
const clamp=(v,min,max)=>Math.max(min,Math.min(max,v))

// Keep gesture state with the current decision. A new turn replaces it.
// Only one physical card may be held, even when its home is a stack.
export function grab(ui,state,key,slot,{label,tap,release,verb,refresh,down=false}){
  if(!ui.drag||ui.motion?.deal||state.carry?.sent)return
  const {x,y,w,h}=slot
  const sign=down?-1:1
  const distance=down?clamp(h*.62,42,72):clamp((y-(ui.cardDest?.y??y-200))*.44,64,136)
  let ox,oy,moved=false,held
  function move(px,py){
    if(!moved&&Math.hypot(px-ox,py-oy)<9)return
    moved=true
    if(!held&&sign*(oy-py)<10)return
    if(!held){
      held=state.carry={key,verb,down}
      ui.sound?.('lift')
    }
    const armed=sign*(oy-py)>=distance&&px>=-8&&px<=ui.width+8&&py>=0&&py<=(ui.height??Infinity)+8
    if(armed&&!held.armed)ui.sound?.('slide')
    const dx=px-ox,dy=sign*Math.min(0,sign*(py-oy))
    Object.assign(held,{dx,dy,armed})
    refresh()
  }
  function putDown(){
    if(!held)return
    held.at=ui.now
    held.armed=false
    ui.sound?.('drop')
    refresh()
  }
  ui.drag(label,x-w/2-1,y-h/2-1,w+2,h+2,{
    silent:true,
    start(px,py){ox=px;oy=py},
    move,
    cancel:putDown,
    end(px,py){
      move(px,py)
      if(!moved){ui.sound?.('lift');tap();return}
      if(!held?.armed)return putDown()
      // Retain the release pose until the server acknowledges the move.
      // A rejected command or a lost connection must never strand a card.
      if(release()){
        held.sent=true
        held.at=ui.now
        held.armed=false
        refresh()
      }else putDown()
    }
  })
}

export function carriedPose(ui,state,key,home){
  const held=state.carry
  if(!held||held.key!==key)return
  const elapsed=held.at==null?0:Math.max(0,ui.now-held.at-(held.sent?480:0))
  if(held.at!=null){
    if(elapsed>=210||ui.reducedMotion){state.carry=null;return}
    ui.animating=true
  }
  const t=elapsed/210,weight=(1-t)**2*Math.cos(t*2.65)
  const lift=ui.reducedMotion?0:clamp(Math.abs(held.dy)/60,0,1)*Math.max(weight,0)
  const {w,h,x,y}=home
  const px=clamp(x+held.dx*weight,w/2,ui.width-w/2)
  const py=clamp(y+held.dy*weight-13*lift,h/2,(ui.height??Infinity)-h/2)
  if(!held.sent&&!held.down)ui.box(x-w/2,y-h/2,w,h,7,'#2b224812','#3e33562c',1)
  if(held.at==null){
    const left=clamp(px-52,2,ui.width-106)
    const top=py<h/2+40?py+h/2+12:py-h/2-37
    ui.box(left,top,104,26,13,held.armed?'#98f4d0':ink,ink,1.5)
    ui.text(held.armed?'松手'+held.verb:(held.down?'下拉':'上拖')+held.verb,left+52,top+13,13,held.armed?ink:white,800,'center',97)
  }
  return {dragging:true,x:px,y:py,w:w*(1+.09*lift),h:h*(1+.09*lift),lift,
    angle:(home.angle||0)+clamp(held.dx*.002,-.15,.15)*lift}
}

// The drag only carries a back. A face is rendered after the server draws
// and only for a player authorised to see that hand.
export function pullDeck(ui,state,label,home,tap,refresh){
  const key='deckPull'
  const slot={...home,w:Math.max(58,home.w+6),h:home.h+4}
  ui.hit(label,slot.x-slot.w/2,slot.y-slot.h/2,slot.w,slot.h,tap)
  grab(ui,state,key,slot,{label,tap,refresh,down:true,verb:'抽牌',release(){tap();return true}})
  const pose=carriedPose(ui,state,key,home)
  if(pose)ui.slots?.set(key,pose)
  return pose
}
