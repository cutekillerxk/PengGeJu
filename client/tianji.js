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

// The full arrangement is sent on every swap. Do not let the echo of an
// earlier move overwrite a second swap made while the first is in flight.
function controls(ui,g,id,state,slots,act,refresh){
  const at=(x,y)=>slots.findIndex(p=>Math.abs(p.x-x)<=p.w/2+4&&Math.abs(p.y-y)<=p.h/2+5)
  function swap(i,j,release){
    const cards=state.cards.slice()
    cards[i]=state.cards[j]
    cards[j]=state.cards[i]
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
    const bounds=[p.x-p.w/2-4,p.y-p.h/2-5,p.w+8,p.h+10]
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
        if(Math.hypot(x-d.x0,y-d.y0)>7)d.moved=true
        if(d.moved)Object.assign(d,{x,y,to:at(x,y)})
        refresh()
      },
      cancel(){state.drag=null;refresh()},
      end(x,y){
        const d=state.drag
        state.drag=null
        if(!d)return
        const j=at(x,y)
        if(!d.moved&&j===i)return tap()
        if(j>=0&&i!==j)return swap(i,j,{...p,x,y:y-15,lift:1})
        refresh()
      }
    })
  })
}

function deal(ui,state,slots,hide,now){
  const motion=moving(ui)
  const drag=state.drag?.moved?state.drag:null
  const from=state.swap
  const t=from&&motion?unit((now-from.time)/260):1
  if(t===1)state.swap=null
  const order=slots.map((_,i)=>i)
  if(drag)order.push(...order.splice(drag.i,1))
  for(const i of order){
    const p=slots[i]
    const picked=state.pick===i||drag?.to===i
    const lift=motion?selectionLift(ui,state,i,picked?1:0):Number(picked)
    let pose={...p,y:p.y-lift*4,lift:lift*.42}
    let flip=1
    if(drag?.i===i){
      pose={...p,x:drag.x,y:drag.y-15,lift:1,angle:motion ? .055 : 0}
    }else if(t<1&&(i===from.i||i===from.j)){
      pose=path(i===from.i?slots[from.j]:from.release||slots[from.i],p,t,i===from.i?-1:1)
      ui.animating=true
    }else if(motion&&state.deal!=null){
      const f=unit((now-state.deal-68*i)/390)
      if(f<1){
        ui.animating=true
        pose=path({...p,x:ui.width/2,y:38,w:32,h:44,angle:-.17},p,unit(f/.83),i%2?1:-1)
        flip=-Math.cos(Math.PI*unit((f-.6)/.4))
      }else if(i===5)state.deal=null
    }
    if(picked)ui.box(pose.x-p.w/2-3,pose.y-p.h/2-3,p.w+6,p.h+6,10,yellow,ink,1.6)
    cardAt(ui,pose,hide?null:state.cards[i],flip)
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
  const cw=Math.min((w-138)/3,(track-20)*.74,97),ch=cw*1.36
  const center=(w+85)/2
  const slots=[]
  for(let i=0;i<3;i++){
    const y=start+(i+.5)*track
    const cards=state.cards.slice(first[i],first[i]+i+1)
    const value=hide?(i+1)+' 张牌':laneLabel(i,cards)
    const active=state.pick!=null&&first[i]<=state.pick&&state.pick<=first[i]+i
    const tint=colors[i]
    box(15,y-track/2+3,w-30,track-6,14,active?'#fff5cd32':'#08182e50',active?gold:'#ffffff2d',1.3)
    const ly=y-Math.min(17,track*.17)
    ui.dot(33,ly,10,tint)
    text(i+1,33,ly,13,ink,900,'center')
    text(names[i],49,ly,15,white,800)
    const bust=value==='爆牌'
    box(24,2*y-ly-11,70,22,9,bust?'#ff877a':tint,null)
    text(value,59,2*y-ly,14,ink,900,'center',68)
    for(let j=0;j<=i;j++){
      const x=center+(j-i/2)*(cw+9)
      slots.push({x,y,w:cw,h:ch})
      box(x-cw/2,y-ch/2,cw,ch,7,'#070d2436','#ffffff42',1)
    }
  }
  const prompt=watch?'排阵还剩 '+seconds(ui,g)+' 秒，全员锁定后亮牌':player.done?'等待其他玩家锁定':sending?'正在锁定…':
    hide?'手牌已盖住':state.drag?.moved?'拖到另一张牌上松开':state.pick!=null?'再点一张交换，点原牌取消':'点两张牌或拖动交换位置'
  text(prompt,w/2,end-hint/2-5,compact?13:15,white,700,'center',w-36)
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

function results(ui,g,id,a,state){
  const {width:w,text,box}=ui
  const done=g.phase==='ended'
  const count=done?3:g.revealed
  if(state.revealed!==count){
    state.revealed=count
    state.opened=Date.now()
  }
  const elapsed=Date.now()-state.opened
  const t=moving(ui)&&!done?unit(elapsed/740):1
  if(t<1)ui.animating=true
  const top=ui.height<570?78:95
  const reserve=done||g.mine?0:52
  const row=clamp((ui.height-top-19-reserve)/g.players.length,54,136)
  const h=top+row*g.players.length+19
  const pts=34,seat=Math.min(90,Math.round(w*.19))
  const available=w-seat-pts-26
  const widths=[available*.225,available*.33,available*.445]
  const people=done?[...g.players].sort((a,b)=>b.points-a.points):g.players
  const winners=people.filter(p=>g.winnerIds?.includes(p.id))
  const title=!done?count?'第 '+count+' 道 · '+names[count-1]:'即将亮牌':
    !winners.length?'平局':winners.length===1?(winners[0].id===id?'你赢了':'胜者 · '+winners[0].name):'并列获胜'
  field(ui,h)
  banner(ui,9,top-36,title,done?'已完赛':seconds(ui,g)+' 秒'+(count===3?'结算':'下道'),t)
  text('玩家',13+seat/2,top-14,12,white,700,'center')
  text('得分',w-13-pts/2,top-14,12,gold,700,'center')
  let left=13+seat
  for(let i=0;i<3;i++){
    text(names[i],left+widths[i]/2,top-14,13,colors[i],800,'center')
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
      const lane=i<count?p.lanes[i]:null
      const last=i===count-1
      const center=left+widths[i]/2
      const cw=Math.min((row-26)*.74,(widths[2]-10)/3,53),ch=cw*1.33
      const flip=last&&t<1?-Math.cos(Math.PI*unit((elapsed-32*n)/400)):1
      const mark=Math.min(row-8,ch+32)
      if(lane?.won&&flip>0)box(left+1,cy-mark/2,widths[i]-2,mark,8,gold,null)
      else if(last&&!done)box(left+1,cy-mark/2,widths[i]-2,mark,8,'#ffffff14',colors[i],1)
      for(let j=0;j<=i;j++){
        const x=center+(j-i/2)*(cw+2)
        cardAt(ui,{x,y:cy-8,w:cw,h:ch},lane?.cards[j],flip)
      }
      if(lane&&flip>0)text(lane.label,center,cy+ch/2+2,12,lane.won?ink:white,800,'center',widths[i]-3)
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
  return results(ui,g,id,a,state)
}
