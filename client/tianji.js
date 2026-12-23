import {raceNudgeTarget} from '../server/reaction-types.js'
import {ink,white,yellow,muted} from './draw.js'
import {gold,mint,rose,clamp,faceButton} from './card-table.js'
import {pokerCard} from './poker.js'
import {paintCard,path,selectionLift} from './physical.js'
import {laneLabel} from '../server/games/tianji-rules.js'

const names=['高牌','十点半','炸金花']
const colors=[mint,gold,rose]
const first=[0,1,3]
const unit=x=>clamp(x,0,1)
const moving=ui=>!ui.reducedMotion&&!ui.lowFx
const seconds=(ui,g)=>Math.ceil(Math.max(0,g.deadline-ui.now)/1000)
function shortName(name,width){
  const chars=[...name],limit=Math.floor((width-3)/12)
  return chars.length>limit&&limit>=3?chars.slice(0,limit-2).join('')+'…'+chars.at(-1):name
}
const cardAt=(ui,pose,code,flip=1)=>paintCard(ui,pose,(w,h)=>{
  pokerCard(ui,code,-w/2,-h/2,w,h,!code||flip<0)
},flip)

// Draw the pony in the same thick-outline style as the player portraits.
function pony(ui,x,y,size,stride=0){
  const {ctx,box,dot,line}=ui
  ctx.save()
  ctx.translate(x,y)
  ctx.scale(size/40,size/40)
  const chestnut='#f7a355',mane='#a14a45'
  line([-20,2,-26,-4,-32,-2,-28,0,-30,4,-24,3,-18,7],ink,2,mane)
  for(const side of [-1,1]){
    for(const direction of [-1,1]){
      const hip=side*10-6,end=hip+side*(2+direction*(7+stride*4))
      line([hip,8,end,15],ink,7)
      line([hip,8,end,15],direction<0?mane:chestnut,3)
      dot(end,16,3,ink)
    }
  }
  box(-21,-6,30,19,10,chestnut,ink,2.3)
  box(-13,-6,12,10,3,'#ff7361',ink,1.8)
  line([0,-2,-6,-5,-1,-7,-6,-11,0,-12,-2,-17,9,-15,10,0],ink,2,mane)
  box(2,-14,19,22,9,chestnut,ink,2)
  line([4,-10,2,-19,10,-14],ink,2,chestnut)
  box(13,-6,14,12,6,'#ffe0ad',ink,2)
  dot(22,-2,1.5,ink)
  dot(12,-7,2.3,ink)
  line([8,-13,13,-17,21,-16,17,-11,9,-10],ink,1.8,mane)
  ctx.restore()
}

function banner(ui,y,h,title,status,progress){
  const {width:w,text,line,box}=ui
  const s=Math.min(43,h*.78)
  const x=19+s*.78
  pony(ui,x,y+h/2,s,Math.sin(progress*Math.PI*5))
  const left=x+s*.86
  text(title,left,y+h/2,w<335?16:18,white,900,'left',w-left-107)
  text(status,w-43,y+h/2,13,gold,800,'right',68)
  const fx=w-36,fy=y+h/2-10
  line([fx,fy,fx,fy+21],gold,2)
  for(let i=0;i<4;i++)for(let j=0;j<3;j++){
    box(fx+i*4,fy+j*4,4,4,0,(i+j)%2?ink:white,null)
  }
}

function field(ui,h){
  if(ui.themeCloth)ui.themeCloth(3,3,ui.width-7,h-9,22,true)
  else ui.box(3,3,ui.width-7,h-9,22,'#105c4d',ink,2,3)
}

function seats(ui,g,id,a,y,row,cols){
  const {width:w,text,dot,icon}=ui
  g.players.forEach((p,i)=>{
    const count=Math.min(cols,g.players.length-Math.floor(i/cols)*cols)
    const step=Math.min((w-30)/count,112)
    const size=Math.min(row-23,step-17,52)
    const x=w/2+(i%cols-(count-1)/2)*step
    const cy=y+Math.floor(i/cols)*row+(row-17)/2
    faceButton(ui,p,x,cy,size,a,p.id===id)
    if(p.done){
      const px=x+size*.39,py=cy+size*.32
      dot(px,py,9,mint,ink,1.5)
      icon('check',px,py,13)
    }
    text(p.id===id?'我':shortName(p.name,step),x,cy+size/2+11,12,p.done?mint:white,800,'center',step-3)
  })
}

function swapped(cards,i,j){
  const next=cards.slice()
  next[i]=cards[j]
  next[j]=cards[i]
  return next
}

// Hit the card nearest the fingertip. A narrow margin past the printed edge
// forgives misses in the gutters. Never use the lifted image as a hit box.
function dropSlot(slots,x,y){
  let best=-1,distance=Infinity
  for(const [i,p] of slots.entries()){
    const dx=Math.abs(x-p.x),dy=Math.abs(y-p.y)
    if(dx>p.w/2+12||dy>p.h/2+14)continue
    const d=dx*dx+dy*dy
    if(d<distance){best=i;distance=d}
  }
  return best
}

function heldPose(p,d,motion){
  // Preserve the initial grip instead of snapping a corner touch to centre.
  const dx=d.x-d.x0,dy=d.y-d.y0
  const t=unit(Math.hypot(dx,dy)/Math.max(56,p.h*.85))
  const rise=t*t*(3-2*t)
  // Ease above the finger during a long drag to leave the drop area visible.
  const x=p.x+dx+rise*(d.x0-p.x)
  const y=p.y+dy+rise*(d.y0-p.y-Math.min(48,p.h*.62))
  return {...p,x,y,lift:1,angle:motion?clamp(dx/560,-.06,.06):0}
}

// The full arrangement is sent on every swap. Do not let the echo of an
// earlier move overwrite a second swap made while the first is in flight.
function controls(ui,g,id,state,slots,act,refresh){
  function swap(i,j,release){
    const cards=swapped(state.cards,i,j)
    state.cards=cards
    state.edited=true
    state.pick=null
    state.swap={i,j,release,time:Date.now()}
    ui.sound?.('flip')
    act({type:'arrange',cards})
    refresh()
  }
  slots.forEach((p,i)=>{
    const label='选牌 '+(i+1)
    const bounds=[p.x-p.w/2-4,p.y-p.h/2-7,p.w+8,p.h+14]
    const tap=()=>{
      state.deal=null
      if(state.pick!=null&&state.pick!==i)return swap(state.pick,i)
      state.pick=state.pick===i?null:i
      refresh()
    }
    ui.hit(label,...bounds,tap)
    ui.drag?.(label,...bounds,{
      silent:true,
      continues:next=>next?.match===g.match&&next.phase==='arrange'&&next.players.some(p=>p.id===id&&!p.done),
      start(x,y){
        state.deal=null
        state.swap=null
        state.drag={i,x,y,x0:x,y0:y,to:-1}
        ui.sound?.('lift')
        refresh()
      },
      move(x,y){
        const d=state.drag
        if(!d)return
        if(!d.moved&&Math.hypot(x-d.x0,y-d.y0)>6){
          d.moved=true
          state.pick=null
        }
        if(d.moved){
          const to=dropSlot(slots,x,y)
          Object.assign(d,{x,y,to:to===i?-1:to})
        }
        refresh()
      },
      cancel(){state.drag=null;refresh()},
      end(x,y){
        const d=state.drag
        state.drag=null
        if(!d)return
        if(!d.moved&&Math.hypot(x-d.x0,y-d.y0)<=6)return tap()
        const j=dropSlot(slots,x,y)
        const release=heldPose(p,{...d,x,y},moving(ui))
        if(j>=0&&i!==j)return swap(i,j,release)
        state.swap={i,j:i,release,time:Date.now()}
        refresh()
      }
    })
  })
}

const dealProgress=(now,start,index)=>unit((now-start-60*index)/350)
function deal(ui,state,slots,hide,now){
  const motion=moving(ui)
  const drag=state.drag?.moved?state.drag:null
  const from=state.swap
  const t=from&&motion?unit((now-from.time)/(from.i===from.j?160:220)):1
  if(t===1)state.swap=null
  // Moving cards always pass above the rest, regardless of their slot index.
  const order=slots.map((_,i)=>i)
  const raise=i=>order.push(...order.splice(order.indexOf(i),1))
  if(drag)raise(drag.i)
  if(t<1){raise(from.i);raise(from.j)}
  for(const i of order){
    const p=slots[i]
    const target=drag?.to===i
    const picked=state.pick===i||(!drag&&state.drag?.i===i)
    const lift=motion?selectionLift(ui,state,i,picked?1:0):Number(picked)
    let pose={...p,y:p.y-lift*6,lift:lift*.56}
    let flip=1
    if(drag?.i===i){
      if(drag.to>=0){
        // A translucent preview shows which card will fill the empty slot.
        ui.ctx.save()
        ui.ctx.globalAlpha=.58
        cardAt(ui,p,state.cards[drag.to])
        ui.ctx.restore()
      }
      pose=heldPose(p,drag,motion)
    }else if(t<1&&(i===from.i||i===from.j)){
      const start=i===from.j?from.release||slots[from.i]:slots[from.j]
      pose=path(start,p,t,i===from.j?1:-1)
      ui.animating=true
    }else if(motion&&state.deal!=null){
      const f=dealProgress(now,state.deal,i)
      if(f<1){
        ui.animating=true
        pose=path({...p,x:ui.width/2,y:38,w:32,h:44,angle:-.17},p,unit(f/.83),i%2?1:-1)
        flip=-Math.cos(Math.PI*unit((f-.6)/.4))
      }else if(i===5)state.deal=null
    }
    if(picked||target)ui.box(pose.x-p.w/2-4,pose.y-p.h/2-4,p.w+8,p.h+8,10,yellow,ink,1.6)
    cardAt(ui,pose,hide?null:state.cards[i],flip)
    if(target||picked){
      const x=pose.x+pose.w/2-4,y=pose.y-pose.h/2+4
      ui.dot(x,y,9,yellow,ink,1.4)
      ui.icon('check',x,y,13)
    }
  }
}

function arrange(ui,g,id,act,local,refresh,a,state){
  const {width:w,text,box,button}=ui
  const player=g.players.find(p=>p.id===id)
  const watch=!player||!g.mine?.length
  const hide=watch||local.hideTianji
  const locked=g.players.filter(p=>p.done).length
  const now=Date.now()
  const sending=now-state.lockAt<2400
  const edit=!watch&&!player.done&&!sending
  // Even the original order may be a newer draft after undoing a swap.
  // Use server cards on the first frame, on reconnect, and after locking.
  if(!state.edited||player?.done||watch){
    state.edited=false
    state.cards=watch?[]:g.mine
  }
  if(hide||!edit){
    state.drag=state.pick=state.swap=state.deal=null
    state.lifts=null
  }
  const compact=ui.height<550
  const h=Math.min(880,ui.height)
  const rows=g.players.length>4?2:1,cols=Math.ceil(g.players.length/rows)
  const tight=h<490
  const top=tight?42:compact?46:62
  const clock=compact?33:39,bh=compact?44:50
  const foot=watch?52:clock+bh+16
  const hint=tight?33:compact?37:46
  const row=clamp((h-top-hint-foot-210)/rows*.49,tight?45:50,79)
  const start=top+row*rows+5
  const track=Math.max(64,(h-start-hint-foot)/3)
  const end=start+3*track+hint
  field(ui,end)
  banner(ui,7,top-9,watch?'观战中':player.done?'已锁定':'三道排阵',locked+'/'+g.players.length+' 已锁',0)
  seats(ui,g,id,a,top,row,cols)
  const cw=Math.min((w-146)/3,(track-17)/1.36,108),ch=cw*1.36
  const center=(w+85)/2
  const slots=[]
  const drag=state.drag?.moved?state.drag:null
  const preview=drag&&drag.to>=0
  const order=preview?swapped(state.cards,drag.i,drag.to):state.cards
  for(let i=0;i<3;i++){
    const y=start+(i+.5)*track
    const cards=order.slice(first[i],first[i]+i+1)
    // Wait for the last card in each lane to flip before showing its value.
    const dealing=moving(ui)&&state.deal!=null&&dealProgress(now,state.deal,first[i]+i)<.8
    const value=hide?(i+1)+' 张牌':dealing?'…':laneLabel(i,cards)
    const contains=index=>index!=null&&first[i]<=index&&index<=first[i]+i
    const target=contains(drag?.to)
    const active=contains(state.pick)||contains(drag?.i)||target
    const tint=colors[i]
    box(15,y-track/2+3,w-30,track-6,14,active?'#fff5cd32':'#08182e50',active?gold:'#ffffff2d',active?2:1.3)
    const dy=Math.min(17,track*.17)
    box(22,y-dy-10,34,20,7,tint,null)
    text((g.laneValues?.[i]??i+1)+' 分',39,y-dy,12,ink,900,'center')
    text(names[i],60,y-dy,13,white,800)
    const bust=value==='爆牌'
    if(bust)box(25,y+dy-11,74,22,9,'#ff877a',null)
    text(value,62,y+dy,hide?13:16,bust?ink:active?gold:tint,900,'center',78)
    for(let j=0;j<=i;j++){
      const x=center+(j-i/2)*(cw+9)
      slots.push({x,y,w:cw,h:ch})
      box(x-cw/2,y-ch/2,cw,ch,7,'#070d2436','#ffffff42',1)
    }
  }
  const prompt=watch?'排阵还剩 '+seconds(ui,g)+' 秒，全员锁定后开牌':player.done?'等待其他玩家锁定':sending?'正在锁定…':
    hide?'手牌已盖住':preview?'预览中，松手交换':drag?'拖到另一张牌上，松手交换':
    state.pick!=null?'再点一张交换，点原牌取消':'点两张牌或拖动交换位置'
  text(prompt,w/2,end-hint/2-5,compact?13:15,preview?gold:white,700,'center',w-36)
  if(edit&&!hide)controls(ui,g,id,state,slots,act,refresh)
  deal(ui,state,slots,hide,now)
  if(watch)return end
  const y=end+6
  if(edit)ui.actionClock?.(4,y,w-9,clock)
  else text('排阵还剩 '+seconds(ui,g)+' 秒',w/2,y+clock/2,15,muted,800,'center')
  const x=edit&&!hide?Math.floor(w*.42):w-5
  button(hide?'查看手牌':'盖住手牌',4,y+clock+5,x-4,bh,()=>{
    local.hideTianji=!local.hideTianji
    refresh()
  },hide?yellow:white,{size:15})
  if(edit&&!hide)button('锁定排阵',x+10,y+clock+5,w-x-15,bh,()=>{
    if(Date.now()-state.lockAt<2400)return
    state.lockAt=Date.now()
    act({type:'lock',cards:state.cards.slice()})
    refresh()
  },yellow,{icon:'check'})
  return end+foot
}

// Keep the lane and every seat stationary between the first and last flip.
// The server publishes one lane per player. Never substitute private cards.
function openButton(ui,y,h,ready,fn){
  const {width:w,box,text,line,ctx}=ui
  const mid=w/2,down=ui.down==='开！'||!ready,top=y+(down?4:0)
  const size=Math.min(h*.64,58),cy=top+h/2-2
  const beat=moving(ui)?Math.cos(ui.now/190)*3:0
  if(ready)ui.hit('开！',4,y,w-8,h,fn)
  box(5,top,w-11,h-3,21,'#ec7328',ink,2.8,down?0:4)
  box(6,top+1,w-13,h-10,20,down?'#ffb82d':'#ffcf38',null)
  ctx.save()
  ui.path(7,top+2,w-15,h-12,19)
  ctx.clip()
  for(const side of [-1,1]){
    for(let j=-2;j<=2;j++){
      line([mid+side*(size*.72+6+beat),cy+j*2,mid+side*w*.55,cy+j*h*.32-8,
        mid+side*w*.55,cy+j*h*.32+8],null,0,j%2?'#ffb424':'#ffe97e')
    }
    const x=mid+side*(size*1.42+beat)
    ui.icon('spark',x,cy-4,22,white)
    ui.icon('spark',x+side*19,cy+9,10,'#ef6c24')
  }
  ctx.restore()
  ctx.save()
  ctx.translate(mid+size*.17,cy)
  ctx.transform(1,-.045,-.08,1,0,0)
  text('开！',1,2,size,white,900,'center',null,2)
  text('开！',0,0,size,ink,900,'center',null,1.4)
  ctx.restore()
}

// A short radial burst follows the flipping hand, not the entire screen.
function burst(ui,x,y,r,t,color){
  const {ctx,dot,line,icon}=ui
  if(t<=0||t>=1)return
  ctx.save()
  ctx.globalAlpha=.95*(1-t*t)
  const reach=r*(.5+.98*(1-(1-t)**3))
  dot(x,y,reach*.85,null,color,6*(1-t)+.4)
  for(let i=0;i<16;i++){
    const a=i*Math.PI/8+.25*t
    const dx=Math.cos(a),dy=Math.sin(a)
    const far=reach*(i%2?.93:1.16),near=far-(1-t)*r*.42
    line([x+dx*near,y+dy*near,x+dx*far,y+dy*far],i%2?white:color,1+3*(1-t))
    if(i%4===1)icon('spark',x+dx*far,y+dy*far,6+13*(1-t),gold)
  }
  ctx.restore()
}

// The glyph leaves the button on release. The public card face follows
// only when the server acknowledges the flip, even on a slow connection.
function impact(ui,cy,elapsed,h){
  const {width:w,ctx,line,text}=ui
  const u=unit(elapsed/440)
  const s=Math.min(h/62,w/253)
  const grow=1-Math.pow(1-unit(u/.43),3)
  const fade=unit((u-.66)/.34)
  const zoom=(.44+.56*grow+.12*Math.sin(Math.PI*u))*s
  ctx.save()
  ctx.translate(w/2,cy+(1-grow)*14-12*fade)
  ctx.rotate(-.085+.09*(1-grow))
  ctx.globalAlpha=1-fade
  ctx.scale(zoom,zoom)
  const shape=[]
  for(let j=0;j<36;j++){
    const a=j*Math.PI/18,r=j%2?.63:j%4===0?1:.88
    shape.push(Math.cos(a)*r*108,Math.sin(a)*r*46)
  }
  line(shape,ink,3.2,'#ff5b38')
  ctx.scale(.84,.84)
  line(shape,ink,1.8,'#ffe664')
  text('开！',10,4,59,ink,900,'center',null,7)
  text('开！',10,0,59,white,900,'center',null,1.5)
  ctx.restore()
  ui.animating=true
}

function laneSeat(ui,p,me,index,worth,x,y,w,h,t,award,a){
  const {box,text}=ui
  const own=p.id===me,hand=p.lanes[index],winner=award&&hand?.won
  const narrow=w<210
  const face=clamp(Math.min(h*.32,w*.20),22,53)
  const tint=winner?gold:own?mint:white
  const horizontal=!narrow
  const col=horizontal?Math.min(w*.31,116):0
  const small=h<94
  const cy=y+h/2,left=x+col
  const ax=horizontal?x+col/2:x+9+face/2
  const ay=horizontal?cy-(h<100?12:18):y+face/2+(small?3:6)
  box(x,y,w,h,14,winner?'#ffd6663d':own?'#6bdfbd26':'#02193155',winner?gold:own?mint:'#ffffff27',winner?2.6:1.4)
  faceButton(ui,p,ax,ay,face,a,winner)
  const title=own?'我':p.name
  if(horizontal){
    text(shortName(title,col-5),ax,ay+face/2+10,13,tint,800,'center',col-4)
    text(p.points+' 分',ax,ay+face/2+27,14,gold,900,'center')
  }else{
    const px=ax+face/2+5
    text(shortName(title,w-face-56),px,ay,12,tint,800,'left',w-face-53)
    text(p.points+'分',x+w-6,ay,12,gold,900,'right')
  }
  const band=horizontal?0:face+(small?6:12)
  const labelH=small&&!horizontal?0:h>160?34:23
  const innerH=h-band-labelH
  const aside=labelH?0:40
  const cw=Math.min(109,(innerH-7)*.737,(w-col-aside-12-index*4)/(index+1))
  const gap=clamp(cw*.1,3,9),ch=cw*1.34
  const cx=left+(w-col-aside)/2,py=y+band+innerH/2
  const lift=Math.sin(Math.PI*t)
  if(hand&&t<1)burst(ui,cx,py,Math.min((w-col)*.39,innerH*.57),unit((t-.12)*1.14),own?gold:mint)
  const label=hand&&t>.55?hand.label:'待开'
  const fg=winner?ink:hand?white:'#cae4df'
  if(labelH){
    const size=h>160?16:13,ty=y+h-labelH/2-2
    const points=winner?'  +'+worth:''
    if(winner)box(cx-(size*2.65),ty-size*.72,size*5.3,size*1.44,9,gold,null)
    text(label+points,cx,ty,size,fg,900,'center',w-col-4)
  }
  for(let i=0;i<=index;i++){
    const u=unit(t*1.24-i*.12),arc=Math.sin(Math.PI*u)
    const size=1+arc*(own?.41:.2)
    const offset=(i-index/2)*(cw+gap)
    const pose={x:cx+offset*(1+lift*.125),y:py-arc*Math.min(14,ch*.14),
      w:cw*size,h:ch*size,lift:arc,angle:arc*((i-index/2)*.11-.075),bank:.10*arc}
    cardAt(ui,pose,hand?.cards[i],hand?-Math.cos(Math.PI*u):1)
  }
  if(!labelH){
    const tx=x+w-23
    text(label.replace(' 点','点'),tx,py-(winner?7:0),11,hand?white:fg,800,'center',42)
    if(winner){
      box(tx-15,py+1,30,15,6,gold,null)
      text('+'+worth,tx,py+8,11,ink,900,'center')
    }
  }
}

// Use settled lane scores only. A face-down card never affects the hint.
export function finalLaneHint(g,me){
  const lead=Math.max(...g.players.map(p=>p.points))-me.points
  if(!lead)return me.points?'守住领先 · 后道 3 分':'决胜后道 · 3 分'
  return lead===g.laneValues[2]?'赢下后道有望追平':'后道 3 分有望反超'
}
export function finishTitle(g,winners,id){
  const before=p=>p.points-(p.lanes[2]?.won?g.laneValues[2]:0)
  const high=Math.max(...g.players.map(before))
  if(!winners.length)return g.players.some(p=>before(p)<high)?'后道追平':'平局'
  if(winners.length>1)return winners.some(p=>before(p)<high)?'逆袭并列第一':'并列获胜'
  const p=winners[0]
  const result=p.lanes.every(l=>l.won)?'三道全胜':before(p)<high?'后道逆转':''
  return result?(p.id===id?'你':shortName(p.name,60))+' · '+result:p.id===id?'你赢了':'胜者 · '+p.name
}

function openLane(ui,g,id,act,a,state,room){
  const {width:w,height:H,box,text}=ui
  const scored=g.phase==='scored'
  const index=g.revealed-(scored?1:0)
  const worth=g.laneValues[index]
  const me=g.players.find(p=>p.id===id)
  const pending=g.players.filter(p=>!p.lanes[index])
  const now=Date.now()
  if(state.lane?.index!==index){
    state.lane={index,times:new Map(),sentAt:-Infinity,entered:now}
  }
  const view=state.lane
  if(scored)view.settled??=now
  const motion=moving(ui)
  const age=motion?now-view.entered:1000
  const award=scored&&(!motion||now-view.settled>185)
  const own=me?.lanes[index]
  const dense=H<585
  const clock=dense?36:41,bh=clamp(H*.117,56,90)
  const foot=me?clock+bh+16:52
  const top=dense?79:94
  const cols=g.players.length<=2?1:2,rows=Math.ceil(g.players.length/cols)
  const gap=dense?5:8
  const row=clamp(Math.floor((H-top-foot-19-(rows-1)*gap)/rows),59,275)
  const cw=(w-28-gap*(cols-1))/cols
  const end=top+row*rows+gap*(rows-1)+19
  const title=['前道','中道','后道'][index]+' · '+names[index]
  field(ui,end)
  banner(ui,5,top-42,title,scored?'已开齐':(g.players.length-pending.length)+'/'+g.players.length+' 已开',unit(age/420))
  const step=(w-24)/3
  for(let i=0;i<3;i++){
    const left=12+i*step,active=i===index
    const won=me?.lanes[i]?.won&&(!active||award)
    const done=i<index
    box(left+2,top-35,step-4,26,9,active?colors[i]:'#04253665',won?gold:null,1.6)
    const copy=done&&me?(won?'+'+g.laneValues[i]:'+0'):g.laneValues[i]+' 分'
    text(names[i]+' '+copy,left+step/2,top-22,w<340?12:13,active?ink:won?gold:'#d4ede8',800,'center',step-6)
  }
  const seats=g.players.length===2&&me?[g.players.find(p=>p!==me),me]:g.players
  const cells=seats.map((p,i)=>{
    const offset=cols===2&&i===seats.length-1&&i%2===0?(cw+gap)/2:0
    const x=14+(i%cols)*(cw+gap)+offset,y=top+Math.floor(i/cols)*(row+gap)
    if(p.lanes[index]&&!view.times.has(p.id))view.times.set(p.id,now)
    const t=motion&&p.lanes[index]?unit((now-view.times.get(p.id))/465):1
    if(t<1)ui.animating=true
    return {p,x,y,t}
  })
  const render=({p,x,y,t})=>laneSeat(ui,p,id,index,worth,x,y,cw,row,t,award,a)
  for(const cell of cells)if(cell.t===1)render(cell)
  for(const cell of cells)if(cell.t!==1)render(cell)
  if(!me)return end
  const y=end+clock+6,mid=w/2
  if(motion&&now-view.sentAt<440){
    impact(ui,end+(clock+bh)/2+1,now-view.sentAt,bh)
    return end+foot
  }
  if(scored){
    const wins=g.players.filter(p=>p.lanes[index].won)
    const line=!wins.length?'本道平手，均不得分':
      wins.includes(me)?'你拿下了 '+worth+' 分！':
      wins.length===1?shortName(wins[0].name,106)+'  +'+worth+' 分':wins.length+' 人并列，各 +'+worth+' 分'
    const t=motion?unit((now-view.settled)/680):1
    if(t<1)ui.animating=true
    const size=1+.13*Math.sin(Math.PI*unit((t-.23)*2.5))
    const cy=end+(clock+bh)/2
    box(6,cy-bh*.43,w-13,bh*.86,19,wins.includes(me)?gold:'#e6f6ef',ink,2,3)
    text(award?line:'亮牌！',mid,cy,Math.round((w<340?21:24)*size),ink,900,'center',w-28)
    if(wins.includes(me)&&t<1){
      for(const side of [-1,1])burst(ui,mid+side*w*.36,cy,27,t,'#eb7737')
    }
  }else if(!own){
    ui.actionClock?.(5,end,w-10,clock,{label:ui.raceReminder?'朋友催你开牌啦':index===2?finalLaneHint(g,me):'点「开！」亮出本道'})
    const submitted=now-view.sentAt<1800
    openButton(ui,y,bh,!submitted&&ui.now<g.deadline,()=>{
      if(Date.now()-view.sentAt<1800)return
      view.sentAt=Date.now()
      ui.sound?.('pop')
      act({type:'open',lane:index})
    })
  }else{
    const waiting=pending.length===1?shortName(pending[0].name,104):pending.length+' 人'
    const candidates=!ui.quiet&&room&&!view.urged&&now-view.sentAt>600?pending.filter(p=>
      raceNudgeTarget(room,id,p.id,ui.now)):[]
    const urge=p=>{
      if(view.urged)return
      view.urged=true
      a.send({type:'nudge',targetId:p.id,serial:room.serial,decision:g.decision})
    }
    const target=candidates[0]
    text('等 '+waiting+' 开牌 · '+seconds(ui,g)+' 秒',mid,end+clock/2,15,muted,800,'center',w-14)
    if(candidates.length>1){
      for(const c of cells){
        if(!candidates.includes(c.p))continue
        const offset=cw<210?0:cw*.31
        const upper=cw<210?Math.min(row*.34,47):0
        box(c.x,c.y,cw,row,14,null,gold,2)
        ui.hit('催一催 '+c.p.name,c.x+offset,c.y+upper,cw-offset,row-upper,()=>urge(c.p))
      }
      box(6,y,w-13,bh-5,18,mint,ink,2,3)
      text('点金框里的牌背，催一催',mid,y+(bh-5)/2,17,ink,900,'center',w-20)
    }else if(target){
      const label='催一催 '+target.name
      ui.hit(label,6,y,w-13,bh,()=>urge(target))
      box(6,y,w-13,bh-5,18,ui.down===label?gold:mint,ink,2,3)
      ui.avatar(target.avatar,mid-79,y+(bh-5)/2,34)
      text('催一催 '+shortName(target.name,85),mid+20,y+(bh-5)/2,19,ink,900,'center',w-100)
    }else{
      box(6,y,w-13,bh-5,18,'#f2ede4','#dad3c5',1.5)
      text(view.urged?'已催过啦':'已开牌',mid,y+(bh-5)/2,19,muted,800,'center')
    }
  }
  return end+foot
}

function results(ui,g,id,a){
  const {width:w,text,box}=ui
  const top=ui.height<570?78:95
  const row=clamp((ui.height-top-19)/g.players.length,54,136)
  const h=top+row*g.players.length+19
  const pts=34,seat=Math.min(90,Math.round(w*.19))
  const available=w-seat-pts-26
  const widths=[available*.225,available*.33,available*.445]
  const people=[...g.players].sort((a,b)=>b.points-a.points)
  const winners=people.filter(p=>g.winnerIds?.includes(p.id))
  const title=finishTitle(g,winners,id)
  field(ui,h)
  banner(ui,9,top-36,title,'已完赛',1)
  text('玩家',13+seat/2,top-14,12,white,700,'center')
  text('得分',w-13-pts/2,top-14,12,gold,700,'center')
  let left=13+seat
  for(let i=0;i<3;i++){
    text(names[i]+' '+g.laneValues[i],left+widths[i]/2,top-14,w<335?11:13,colors[i],800,'center')
    left+=widths[i]
  }
  for(const [n,p] of people.entries()){
    const cy=top+(n+.5)*row
    const winner=winners.includes(p)
    box(13,cy-row/2+2,w-26,row-4,10,winner?'#ffdc6d3a':'#0a143949',winner?gold:null,1.5)
    const size=Math.min(row-27,seat-15,50)
    faceButton(ui,p,13+seat/2,cy-8,size,a,winner)
    text(p.id===id?'我':shortName(p.name,seat),13+seat/2,cy+size/2+3,12,winner?gold:white,800,'center',seat-3)
    text(p.points,w-13-pts/2,cy,20,winner?gold:white,900,'center')
    left=13+seat
    for(let i=0;i<3;i++){
      const lane=p.lanes[i]
      const center=left+widths[i]/2
      const cw=Math.min((row-26)*.74,(widths[2]-10)/3,53),ch=cw*1.33
      const mark=Math.min(row-8,ch+32)
      if(lane?.won)box(left+1,cy-mark/2,widths[i]-2,mark,8,gold,null)
      for(let j=0;j<=i;j++){
        const x=center+(j-i/2)*(cw+2)
        cardAt(ui,{x,y:cy-8,w:cw,h:ch},lane?.cards[j])
      }
      if(lane)text(lane.label,center,cy+ch/2+2,12,lane.won?ink:white,800,'center',widths[i]-3)
      left+=widths[i]
    }
  }
  return h
}

export function tianji(ui,g,id,act,local,refresh,a,room){
  const key=[room?.serial,g.match,id].join('/')
  if(local.race?.key!==key)local.race={key,cards:[],deal:Date.now(),lockAt:-Infinity}
  const state=local.race
  if(g.phase==='arrange')return arrange(ui,g,id,act,local,refresh,a,state)
  state.cards=[]
  state.drag=state.swap=state.pick=null
  if(g.phase==='show'||g.phase==='scored')return openLane(ui,g,id,act,a,state,room)
  return results(ui,g,id,a)
}
