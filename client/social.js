import { gifts, giftKind, reactionCooldown } from '../server/reaction-types.js'
import { drawFlight, drawGift } from './gift-art.js'
import { persona } from '../server/bot-traits.js'
import {ink, muted, white, yellow} from './draw.js'

const faces = [
  ['clap','配合默契','#6be2bc'], ['nice','漂亮！','#ffcf4c'], ['laugh','哈哈哈','#ffb590'],
  ['think','让我想想','#c9b6ff'], ['wow','厉害了','#87daff'], ['cheer','加油！','#ffacba'],
  ['legend','赌神来了！','#ffcc57'],['monster','赌怪！','#c0a4ff'],['sweat','手心冒汗','#97e1ff'],
  ['lucky','好运来！','#ffa8c5'],['mercy','手下留情','#f6ca89'],['brave','放马过来','#ff9978']
]
const signed = n => n>0?'+'+n:String(n)

// All expressions use the same vector strokes on phones and in WeChat.
function face(ui, kind, x,y,r) {
  const {ctx,dot,line,box,icon}=ui
  const fill=faces.find(f=>f[0]===kind)?.[2]||yellow
  ctx.save()
  ctx.translate(x,y);ctx.scale(r/20,r/20)
  dot(0,0,19,fill,ink,2)
  for(const side of [-1,1]){
    const v=side*7
    if(kind==='nice')icon('spark',v,-4,11,white)
    else if(kind==='laugh'||kind==='cheer')line([v-3,-2,v,-6,v+3,-2],ink,2.5)
    else if(kind==='think')line([v-3,-4,v+2,-5],ink,2.5)
    else dot(v,-4,kind==='wow'?3:2,ink)
    dot(side*11,3,2.6,'#e6666390')
  }
  if(kind==='wow')dot(0,7,4.5,ink)
  else if(kind==='think'){line([-4,6,4,4]);dot(12,-16,4,white,ink,1.6);dot(18,-22,2,ink)}
  else if(kind==='laugh'||kind==='cheer'){
    ctx.beginPath();ctx.arc(0,3,8,0,Math.PI);ctx.fillStyle=ink;ctx.fill()
    box(-4,6,8,4,2,'#f57281',null)
  }else{
    ctx.beginPath();ctx.arc(0,0,9,.52,Math.PI-.52);ctx.lineWidth=2.6;ctx.strokeStyle=ink;ctx.stroke()
  }
  if(kind==='clap')icon('spark',16,-13,15,white)
  if(kind==='legend'){
    for(const x of [-15,1]){
      box(x,-9,14,11,4,ink,null)
      line([x+3,-3,x+7,-7],white,1.6)
    }
    line([-3,-6,3,-6],ink,3)
    line([-12,-15,-14,-24,-6,-20,0,-27,7,-20,14,-24,11,-15],ink,2,'#fff192')
    icon('spark',15,8,12,white)
  }else if(kind==='monster'||kind==='brave'){
    for(const d of [-1,1]){
      if(kind==='monster')line([d*6,-15,d*17,-22,d*16,-9],ink,2,'#ff8060')
      line([d*3,-4,d*12,-9],ink,3)
    }
    line([-8,6,-4,12,0,8,4,12,8,6],ink,2,white)
  }else if(kind==='lucky'){
    for(const d of [-1,1]){
      icon('spark',8*d,-5,17,'#fff8ba')
      icon('spark',d*19,-15,10,'#ffb500')
    }
  }else if(kind==='sweat'||kind==='mercy'){
    for(const d of [-1,1]){
      const v=d*7
      line([v-4,-7,v,-10,v+4,-7],ink,2)
      box(v-3,-2,6,11,3,'#4388ed',null)
    }
    box(-6,5,12,9,4,fill,null)
    line([-4,10,0,7,4,10],ink,2)
    if(kind==='sweat')line([14,-18,10,-7,14,-4,18,-7],ink,1.2,'#dcffff')
    if(kind==='mercy')for(const d of [-1,1])dot(d*6,15,6,'#fff1c4',ink,1.4)
  }
  ctx.restore()
}

// One tap to thank the player who made a public play. During voting the
// only quick action is a general cheer. A vote never picks a recipient.
export function quickReaction(room, me) {
  const g=room.game
  if(!g || g.voided)return null
  const ended=g.phase==='ended'
  let last
  if(!ended && room.gameId!=='spy'){
    if(g.lead?.cards?.length)last=g.lead.id
    else if(['play','challenge','catch','allIn','raise','save','rescue','gift'].includes(g.lastEvent?.type))last=g.lastEvent.id
  }
  const target=last && last!==me && room.players.find(p=>p.id===last && p.playing)
  if(target)return {kind:'nice',target,label:'赞 '+target.name}
  return ended ? {kind:'nice',label:'喝彩'} : {kind:'cheer',label:'加油'}
}

function quickButton(ui,s,a,h,prompt) {
  const {width:w,box,text,hit,avatar,icon}=ui
  const mid=h/2, x=w-182
  const cooling=Date.now()-(s.lastReaction??0)<reactionCooldown
  const {label,kind,target}=prompt
  box(x,mid-14,54,28,14,cooling?'#cbf3df':kind==='nice'?'#ffe397':'#ddf4ec',null)
  if(cooling)icon('check',x+27,mid,18,'#157757')
  else if(target){
    avatar(target.avatar,x+15,mid,21)
    text('赞',x+39,mid,13,ink,900,'center')
  }else{
    icon('spark',x+12,mid,12,kind==='nice'?'#fffef2':'#ffcf4c')
    text(label,x+34,mid,13,ink,800,'center')
  }
  if(!cooling)hit(label,x-3,0,60,h,()=>sendReaction(s,a,kind,target?.id))
}

function sendReaction(s,a,kind,targetId) {
  const now=Date.now()
  if(now-(s.lastReaction??0)<reactionCooldown)return a.toast('稍等一下再发吧')
  s.lastReaction=now
  a.send({type:'react',kind,targetId:targetId??null})
  a.refresh()
  // The next hand can start while the cool-down is still active.
  setTimeout(a.refresh,reactionCooldown+20)
}

export function header(ui,s,a,h){
  const {room,session}=s, g=room.game
  const {width:w,hit,text,icon,box,line}=ui, y=h/2
  const mine=room.players.find(p=>p.id===session.id)
  const dead=room.gameId==='spy' && g?.players.some(p=>p.id===session.id&&!p.alive)
  ui.allowReact=!g||g.phase==='ended'||(mine?.playing&&!dead)
  for(const dy of [-6,0,6])line([6,y+dy,25,y+dy],ink,2.6)
  hit('房间菜单',0,0,39,h,()=>a.open('menu'))
  const game=s.games.find(v=>v.id===room.gameId)
  const title=!g?'等待开局':!mine?.playing?'观战中':game.title
  const chars=[...title].length
  const prompt=ui.allowReact&&!s.quiet&&w>=234+chars*15&&quickReaction(room,session.id)
  const edge=w-(prompt?192:129)
  const showHand=g&&w>=(prompt?355:333)&&edge>=98+chars*16
  const titleWidth=edge-40-(showHand?55:0)
  text(title,40,y,Math.min(17,Math.floor(titleWidth/chars)),ink,900,'left',titleWidth)
  if(showHand)text('第 '+g.handNumber+' 局',edge,y,12,muted,600,'right')
  if(prompt)quickButton(ui,s,a,h,prompt)
  if(ui.allowReact){
    face(ui,'clap',w-103,y,12)
    hit('快捷互动',w-124,0,42,h,()=>a.react())
  }
  const cx=w-60
  box(cx-6,y-9,12,12,5,yellow,ink,1.7)
  for(const d of [-1,1])line([cx+d*6,y-7,cx+d*10,y-7,cx+d*9,y-2,cx+d*5,y],ink,1.6)
  line([cx,y+4,cx,y+8],ink,2)
  line([cx-6,y+9,cx+6,y+9],ink,2.4)
  hit('本房战绩',cx-21,0,42,h,()=>a.open('scores'))
  icon('help',w-17,y,24)
  hit('游戏规则',w-38,0,38,h,()=>a.open('rules',room.gameId))
}

export function socialPanel(ui,s,a,w){
  const {room,session,modal:m}=s
  if(!room||!session)return null
  const {box,text,hit,avatar,line}=ui
  const mine=session.id
  if(m.type==='react'){
    const target=room.players.find(p=>p.id===m.arg)
    const directed=target&&target.id!==mine&&!(room.gameId==='spy'&&room.game?.phase==='vote')
    const cols=directed?4:3
    const cw=(w-32-8*(cols-1))/cols
    const choose=(label,kind,x,y,width,height)=>hit(label,x,y,width,height,()=>{
      a.close()
      if(m.arg&&!target)return a.toast('该玩家已离开座位')
      sendReaction(s,a,kind,m.arg)
    })
    const badge=target?.bot?persona(target).label:target?.flair?.title
    const named=badge?'回应 '+target.name+' · '+badge:target?'回应 '+target.name:'和大家打个招呼'
    return {title:named,height:directed?453:418,draw(){
      if(directed){
        text('互动道具',17,70,14,ink,800)
        text('点一下发送',w-17,70,12,muted,500,'right')
        const gw=(w-48)/3
        for(const [i,[kind,label,color]] of gifts.entries()){
          const x=16+(gw+8)*(i%3),y=85+Math.floor(i/3)*72
          box(x,y,gw,65,14,ui.down===label?yellow:color,null)
          drawGift(ui.ctx,kind,x+gw/2,y+22,37)
          text(label,x+gw/2,y+51,13,ink,800,'center')
          choose(label,kind,x,y,gw,65)
        }
        text('快捷表情',17,245,14,ink,800)
        line([88,245,w-18,245],'#e3ded5',1)
      }
      for(const [i,[kind,label,color]] of faces.entries()){
        const left=16+(cw+8)*(i%cols),top=(directed?260:65)+Math.floor(i/cols)*(directed?61:85)
        const h=directed?55:77
        box(left,top,cw,h,13,ui.down===label?color:color+'48',null)
        face(ui,kind,left+cw/2,top+(directed?18:26),directed?12:17)
        text(label,left+cw/2,top+(directed?42:59),directed?12:14,ink,800,'center',cw-4)
        choose(label,kind,left,top,cw,h)
      }
    }}
  }
  if(m.type!=='scores')return null
  const players=[...room.players].sort((p,q)=>q.score-p.score)
  const game=s.games.find(v=>v.id===room.gameId)
  const hint=ENABLE_POKER&&room.gameId==='poker'?'按每局筹码净变化累计':
    ENABLE_DDZ&&room.gameId==='ddz'?'地主计双份，农民各计一份':'每位获胜玩家积 1 分'
  return {title:'本房战绩',height:157+players.length*50,draw(){
    text(game.title+'  ·  '+hint,19,71,13,muted,500,'left',w-34)
    text('玩家',22,101,12,muted)
    text('胜 / 局',w-106,101,12,muted,700,'center')
    text('累计',w-24,101,12,muted,700,'right')
    players.forEach((p,i)=>{
      const y=135+i*50
      if(p.id===mine)box(12,y-21,w-24,44,12,'#ffedb2',null)
      else if(i)line([24,y-24,w-24,y-24],'#eee9df',1)
      avatar(p.avatar,40,y,32)
      text(p.name,64,y,14,ink,700,'left',w-206)
      text((p.won||0)+' / '+(p.played||0),w-106,y,13,muted,600,'center')
      text(signed(p.score),w-24,y,17,p.score>0?'#007657':ink,900,'right')
    })
    text(ENABLE_POKER&&room.gameId==='poker'?'同房保留净分，补码和借还不计输赢':'离房后本房分清零，个人战绩保留',w/2,136+players.length*50,12,muted,500,'center',w-34)
  }}
}

// Coalesce matching reactions without replaying expired messages. Different
// targets remain separate even when everyone picked the same expression.
export function reactionGroups(events){
  const groups=[]
  for(let i=events.length-1;i>=0;i--){
    const e=events[i]
    let group=groups.find(g=>g.kind===e.kind&&g.targetId===e.targetId)
    if(!group)groups.push(group={...e,senders:[]})
    if(!group.senders.includes(e.id))group.senders.push(e.id)
  }
  return groups.slice(0,3)
}

// Replay at most three overlapping flights. Re-read the positions every frame so
// rotation or scrolling does not leave the effect pointing at a different seat.
function giftEffects(ui,s,events,width,height,time,reduce){
  const {ctx,box,text}=ui
  const top=(ui.safeTop||0)+4,bottom=(ui.safeBottom||height)-4
  const visible=seat=>seat&&seat.y>=top&&seat.y<=bottom
  const scale=Math.min(1,Math.max(.72,Math.min(width,height)/395))
  let moving=false
  const live=events.filter(v=>time-v.at<1700).slice(-3)
  for(const e of live){
    const from=s.room.players.find(p=>p.id===e.id),to=s.room.players.find(p=>p.id===e.targetId)
    if(!from||!to)continue
    const elapsed=time-e.at
    const target=ui.seats.get(e.targetId),source=ui.seats.get(e.id)
    const start=visible(source)?source:{x:width/2,y:bottom-60}
    const end=visible(target)?target:{x:width/2,y:top+74,r:16}
    if(!reduce){
      if(elapsed<1000){
        drawFlight(ctx,e.kind,start,end,elapsed/1000,scale)
        moving=true
      }
      if(visible(target)&&elapsed>=640&&elapsed<1520){
        const t=(elapsed-640)/880
        const jump=Math.sin(Math.min(1,t*3)*Math.PI)
        ctx.save()
        ctx.translate(end.x,end.y-jump*4)
        ctx.rotate(.14*Math.sin(t*12)*(1-t))
        ui.avatar(to.avatar,0,0,end.r*2+jump*3,e.kind)
        ctx.restore()
        moving=true
      }
    }
    if(e!==live[live.length-1]||(!reduce&&elapsed<730))continue
    const name=p=>p.id===s.session.id?'你':p.name
    const label=gifts.find(([key])=>key===e.kind)[1]
    const caption=name(from)+' → '+name(to)+'  '+label
    const w=Math.min(width-24,232,48+[...caption].length*12)
    const x=Math.max(10,Math.min(width-w-10,end.x-w/2))
    const y=Math.max(top,Math.min(bottom-32,end.y-end.r-42>=top+38?end.y-end.r-40:end.y+end.r+9))
    ctx.save()
    if(!reduce){
      ctx.globalAlpha=Math.max(0,Math.min(1,(elapsed-730)/90,(1700-elapsed)/170))
      moving=true
    }
    box(x,y,w,31,15,white,ink,1.5,2)
    drawGift(ctx,e.kind,x+17,y+15.5,23)
    text(caption,x+34,y+15.5,12,ink,800,'left',w-43)
    ctx.restore()
  }
  return moving
}

export function reactions(ui,s,width,height,time,reduce){
  const {ctx,box,text,dot}=ui
  let moving=false
  s.bubbles=s.bubbles.filter(v=>time-v.at<2050)
  if(!s.bubbles.length||s.modal||!s.room)return false
  const flights=s.bubbles.filter(v=>giftKind(v.kind))
  if(flights.length)moving=giftEffects(ui,s,flights,width,height,time,reduce)
  const [m,...others]=reactionGroups(s.bubbles.filter(v=>!giftKind(v.kind)))
  if(!m)return moving
  const p=s.room.players.find(p=>p.id===m.id)
  const to=s.room.players.find(p=>p.id===m.targetId)
  const preset=faces.find(f=>f[0]===m.kind)
  if(!p||!preset)return moving
  const elapsed=time-m.at
  const start=ui.seats.get(m.id)||{x:width*.5,y:height*.74,r:16}
  const end=ui.seats.get(m.targetId)||start
  const top=(ui.safeTop||0)+6
  const bottom=(ui.safeBottom||height)-6
  const clampY=(v,offset)=>Math.max(top+offset,Math.min(bottom-offset,v))
  // Previous reactions shrink next to their sender. They never create a hit
  // target, move an action button, or stack full-width labels over the hand.
  for(const [i,group] of others.entries()){
    const from=ui.seats.get(group.id)
    const x=Math.max(18,Math.min(width-18,from?from.x+from.r-1:width/2+(i?23:-23)))
    const y=clampY(from?from.y-from.r:top+73,20)
    face(ui,group.kind,x,y,13)
    if(group.senders.length>1){
      dot(x-10,y+9,8,ink)
      text(group.senders.length,x-10,y+9,10,white,800,'center')
    }
  }
  if(!reduce&&elapsed<430&&end!==start&&m.senders.length===1){
    // A short trail ties the sender and recipient together even across a
    // narrow table. Keep the leading face out of the system menu area.
    const t=elapsed/430
    const arc=Math.min(64,Math.abs(end.x-start.x)*.36+18)
    for(let i=3;i>=0;i--){
      const u=Math.max(0,t-i*.06)
      const x=start.x+(end.x-start.x)*u
      const y=clampY(start.y+(end.y-start.y)*u-arc*Math.sin(Math.PI*u),21)
      if(i)dot(x,y,6-i*1.35,preset[2],white,1)
      else face(ui,m.kind,x,y,15+6*Math.sin(t*Math.PI))
    }
    return true
  }
  const group=m.senders.length>1
  const phrase=p.name+(group?'等 '+m.senders.length+' 人':'')+(to?' → '+to.name:'')
  const bw=Math.min(width-16,Math.max(157,65+[...phrase].length*12))
  const x=Math.max(8,Math.min(width-bw-8,end.x-bw*.5))
  // Keep the action summary and timer visible above the poker felt.
  const minY=ENABLE_POKER&&s.room.gameId==='poker'&&s.room.game?top+96:top
  const above=end.y-end.r-54
  const y=clampY((above<minY?end.y+end.r+7:above)+24,24)-24
  ctx.save()
  if(!reduce){
    const fade=Math.min(1,(2050-elapsed)/230,elapsed/100)
    ctx.globalAlpha=Math.max(0,fade)
    ctx.translate(0,-(1-fade)*6)
    moving=moving||fade<1
  }
  box(x,y,bw,48,15,white,ink,1.5,2)
  face(ui,m.kind,x+25,y+24,16)
  text(phrase,x+49,y+13,11,muted,600,'left',bw-57)
  text(preset[1]+(group?' ×'+m.senders.length:''),x+49,y+32,15,ink,900,'left',bw-56)
  ctx.restore()
  return moving
}
