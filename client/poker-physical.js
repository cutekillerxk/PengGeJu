import {paintCard,path,slide} from './physical.js'
import {cardStep,POCKET_FLIGHT} from './card-motion.js'

const unit=t=>Math.max(0,Math.min(1,t))
const moving=ui=>ui.reducedMotion?null:ui.motion
const flip=t=>Math.cos((1-unit(t))*Math.PI)

// Positions are stored without a rank or suit. A reconnect, privacy cover or
// spectator view cannot recover a card face from a previous frame.
function place(ui,key,pose,up,code,card,marked=false,winning=false){
  ui.slots?.set(key,{...pose,up})
  const draw=()=>paintCard(ui,pose,(w,h)=>{
    const face=up>=.5&&!!code
    card(ui,face?code:null,-w/2,-h/2,w,h,!face)
    if(face&&winning){
      const r=Math.min(w*.16,8)
      ui.box(-w/2-1.3,-h/2-1.3,w+2.6,h+2.6,r+1,null,'#ffda56',w>26?3:2.1)
      ui.box(-w/2+.8,-h/2+.8,w-1.6,h-1.6,r,null,'#b26014',.9)
      if(w>=29)ui.icon('spark',w*.32,h*.38,Math.min(11,w*.26),'#ce8005')
    }
    if(marked&&(face||marked==='covered')){
      ui.box(-w/2,-h/2,w,h,Math.min(8,w*.16),null,'#ffda64',2)
      if(w>=38){
        ui.box(-15,-h/2-7,30,14,7,'#ffda64',null)
        ui.text('公开',0,-h/2,10,'#151933',800,'center')
      }
    }
  },flip(up))
  if(pose.lift>0)ui.pokerFlights.push(draw)
  else draw()
}

export function stock(ui,card,x,y,w){
  ui.cardOrigin={x,y}
  ui.pokerDeck={x,y,w,h:w*1.36,angle:.08}
  for(let i=2;i>=0;i--){
    paintCard(ui,{...ui.pokerDeck,x:x+i*1.3,y:y-i*1.6,angle:.08+i*.04},
      (cw,ch)=>card(ui,null,-cw/2,-ch/2,cw,ch,true))
  }
}

function boardStep(ui,g,index){
  const m=moving(ui)
  if(!m)return 1
  if(index===4&&m.oldSlots?.get('board:4')?.riverBack)return unit(m.elapsed/285)
  const first=m.deal?0:m.old?.board?.length??g.board.length
  const key='board:'+index
  if(index<first)return cardStep(ui,key)
  // An all-in can deliver all five cards at once. Deal them individually
  // even when the server has already settled the outcome.
  const begin=m.deal?m.duration*.44:0
  const window=Math.min(m.duration-begin-25,780)
  const gaps=Math.max(0,g.board.length-first-1)
  const flight=Math.min(460,window/(1+gaps*.34))
  const interval=gaps?(window-flight)/gaps:0
  // The river lands face down and rests for a beat before turning.
  const t=cardStep(ui,key,begin+(index-first)*interval,flight)
  if(index!==4||t===1)return t
  // Fit the pause inside the existing flight so the pot can move on time.
  return t<.49?t*.64/.49:t<.74?.64:.64+.36*(t-.74)/.26
}

export function boardReady(ui,g){
  return !g.board.length||boardStep(ui,g,g.board.length-1)===1
}

// The deck stays server-side. A drag may lift and tip the back, but even
// the person opening the river cannot peek at it before the whole table.
export function riverBack(ui,target,card,local,open,refresh){
  const {x,y,w,h}=target
  const t=ui.reducedMotion?0:local.riverPull||0
  const pose={...target,x:x-3*t,y:y-13*t,lift:t,angle:-.11*t,riverBack:true}
  place(ui,'board:4',pose,.39*t,null,card)
  if(!open)return
  const label='翻开河牌'
  const width=Math.max(w,42),height=Math.max(h,44)
  const rect=[x-width/2,y-height/2,width,height]
  ui.hit(label,...rect,open)
  if(!ui.drag)return
  let startX,startY,dragged=false
  const reset=()=>{local.riverPull=0;refresh()}
  ui.drag(label,...rect,{
    silent:true,
    start(px,py){startX=px;startY=py},
    move(px,py){
      if(Math.hypot(px-startX,py-startY)<7&&!dragged)return
      dragged=true
      local.riverPull=unit((startY-py)/Math.min(42,h*.64))
      refresh()
    },
    end(px,py){
      const tapped=!dragged&&Math.hypot(px-startX,py-startY)<7
      if(tapped||startY-py>=Math.min(21,h*.32))open()
      else reset()
    },
    cancel:reset
  })
}

export function community(ui,g,index,target,card){
  const key='board:'+index
  const m=moving(ui)
  const before=m?.oldSlots?.get(key)
  const t=boardStep(ui,g,index)
  const win=!!(ui.showdown?.mask&(1<<index))
  if(index===4&&before?.riverBack){
    // Continue from the actual drag pose. Do not deal a second river.
    const up=before.up+(1-before.up)*t
    const pose=slide(before,target,t)
    if(win)pose.y-=Math.min(3,target.w*.08)
    place(ui,key,pose,up,g.board[index],card,false,win)
    return
  }
  if(!t){
    ui.slots?.set(key,{...ui.pokerDeck,up:0,waiting:true})
    return
  }
  const shift=before&&!m.deal&&!m.tracks?.has(key)
  const pose=t<1?path(ui.pokerDeck,target,t/.64,index%3-1):
    shift&&m.elapsed<190?slide(before,target,m.elapsed/190):target
  const up=unit((t-.64)/.36)
  if(win)pose.y-=Math.min(3,target.w*.08)
  place(ui,key,pose,up,g.board[index],card,false,win)
}

export function pocket(ui,g,p,i,target,card,options={}){
  const m=moving(ui)
  const key='hole:'+p.id+':'+i
  const old=m?.old?.players?.find(q=>q.id===p.id)
  const before=m?.oldSlots?.get(key)
  const {mine=false,hidden=false,review=false,manual=1}=options
  const shown=p.shownCard
  // Other seats disclose a value, never the index of their private card.
  // Keep the exposed card on the same side when both become public.
  const code=mine?p.cards[i]:shown?(i?p.cards.find(c=>c!==shown):shown):p.cards[i]
  const marked=p.tabled||!!shown&&code===shown
  const muck=p.folded&&!review&&(!marked||mine)
  if(muck){
    if(!old||old.folded||!before||!ui.pokerDeck)return
    const t=unit((m.elapsed-i*65)/495)
    if(t>=1)return
    const pose=path(before,ui.pokerDeck,unit((t-.14)/.86))
    const up=hidden?0:Math.max(0,before.up-t/.25)
    place(ui,key,pose,up,code,card)
    return
  }
  const deal=cardStep(ui,key,m?.starts?.get(p.id)?.[i],m?.flight)
  if(deal===0||(deal<1&&!ui.pokerDeck)){
    if(ui.pokerDeck)ui.slots?.set(key,{...ui.pokerDeck,up:0,waiting:true})
    return
  }
  const visible=!!code&&!hidden
  let pose=target,up=visible?1:0
  if(deal<1&&ui.pokerDeck){
    pose=path(ui.pokerDeck,target,deal/POCKET_FLIGHT,i?1:-1)
    up=visible?unit((deal-POCKET_FLIGHT)/(1-POCKET_FLIGHT)):0
  }else if(m&&!m.deal&&old&&!m.tracks?.has(key)){
    const incomplete=before?.waiting||before?.lift>0&&before.up===0
    const reveal=visible&&(!mine||incomplete)&&(!before||before.up<1)
    const delay=reveal?i*95:0
    const elapsed=m.elapsed-delay
    const source=before||ui.pokerDeck
    if(source)pose=before&&!incomplete?slide(source,target,elapsed/250):path(source,target,elapsed/340)
    if(reveal){
      const start=before?.up??0
      const wait=start?0:incomplete?250:before?55:245
      up=unit(start+Math.max(0,elapsed-wait)/240)
    }
    if(mine&&marked&&visible&&(p.tabled?!old.tabled:!old.shownCard)){
      const lift=Math.sin(unit(m.elapsed/420)*Math.PI)
      pose={...pose,y:pose.y-7*lift,lift}
    }
  }
  if(mine&&visible)up=Math.min(up,manual)
  const win=ui.showdown?.id===p.id&&!!(ui.showdown.mask&(1<<(5+i)))
  place(ui,key,pose,up,code,card,marked&&hidden?'covered':marked,win)
}
