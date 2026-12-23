import {ink,white,muted,yellow} from './draw.js'
import {dealAt} from './physical.js'
import {boardReady,community,pocket,riverBack,stock} from './poker-physical.js'
import {arena,clamp,cumulative,faceButton,gold,key,minSurface,mint,paper,rose,sea,signed,status} from './card-table.js'

const STREETS={preflop:'翻牌前',flop:'翻牌',turn:'转牌',river:'河牌',ended:'结算'}
const initial=p=>p.startStack??(p.stack+p.total-p.won)
const net=p=>signed(p.stack-initial(p))
const ice='#c7eae1'
const felt='#17554d'
const wine='#d73551'

function role(g,id){
  if(id===g.dealerId)return id===g.smallBlindId?'庄/小盲':'庄家'
  if(id===g.smallBlindId)return '小盲'
  if(id===g.bigBlindId)return '大盲'
  return ''
}

// Draw suit pips directly so the mobile system font cannot substitute emoji.
function pip(c, suit, x, y, size, color) {
  c.save()
  c.translate(x, y)
  c.scale(size, size)
  c.fillStyle = color
  c.beginPath()
  if (suit === 'd') {
    c.moveTo(0, -.56)
    c.lineTo(.43, 0)
    c.lineTo(0, .56)
    c.lineTo(-.43, 0)
  } else if (suit === 's') {
    c.moveTo(0,-.56)
    c.bezierCurveTo(.12,-.36,.48,-.15,.48,.06)
    c.bezierCurveTo(.48,.33,.16,.39,.045,.175)
    c.bezierCurveTo(.05,.32,.12,.42,.21,.51)
    c.lineTo(-.21,.51)
    c.bezierCurveTo(-.12,.42,-.05,.32,-.045,.175)
    c.bezierCurveTo(-.16,.39,-.48,.33,-.48,.06)
    c.bezierCurveTo(-.48,-.15,-.12,-.36,0,-.56)
  } else if (suit === 'c') {
    for (const [cx, cy] of [[0, -.25], [-.235, .04], [.235, .04]]) {
      c.moveTo(cx + .25, cy)
      c.arc(cx, cy, .25, 0, Math.PI * 2)
    }
    c.fill()
    c.beginPath()
    c.moveTo(0, -.1)
    c.lineTo(-.18, .5)
    c.lineTo(.18, .5)
  } else {
    c.moveTo(0, .5)
    c.bezierCurveTo(-.21, .27, -.49, .08, -.49, -.17)
    c.bezierCurveTo(-.49, -.49, -.14, -.58, 0, -.32)
    c.bezierCurveTo(.14, -.58, .49, -.49, .49, -.17)
    c.bezierCurveTo(.49, .08, .21, .27, 0, .5)
  }
  c.closePath()
  c.fill()
  c.restore()
}

export { card as pokerCard }
function card(ui,code,x,y,w,h,hidden=false) {
  const {box,text,ctx,line}=ui
  const r=Math.min(9,w*.16)
  if(!code&&!hidden){
    box(x,y,w,h,r,'#043d373c','#ffffff38',1.2)
    pip(ctx,'d',x+w/2,y+h/2,w*.28,'#ffffff21')
    return
  }
  box(x,y+2,w,h,r,'#15193332',null)
  box(x,y,w,h,r,paper,'#27294622',1.1)
  if(hidden){
    if(ui.themeBack?.(x,y,w,h,r))return
    box(x+3,y+3,w-6,h-6,r*.7,ui.backColor||'#505096',null)
    if(w>18)box(x+6,y+6,w-12,h-12,r*.5,null,'#c9c9e5',1.2)
    pip(ctx,'d',x+w*.5,y+h*.5,w*.41,'#ddd5ff')
    return
  }
  const [rank,suit]=code
  const color=suit==='d'||suit==='h'?wine:ink
  const value=rank==='T'?'10':rank
  if(w>=51){
    text(value,x+w*.29,y+h*.24,w*.38,color,900,'center',w*.55,.2)
    pip(ctx,suit,x+w*.72,y+h*.24,w*.23,color)
    line([x+w*.14,y+h*.42,x+w*.86,y+h*.42],'#15193315',1)
    pip(ctx,suit,x+w*.5,y+h*.69,w*.54,color)
  }else{
    text(value,x+w/2,y+h*.29,Math.round(w*.52),color,900,'center',w-3,.2)
    pip(ctx,suit,x+w/2,y+h*.72,w*.48,color)
  }
}

function chip(ui,x,y,r,color=gold){
  const {ctx,dot,line}=ui
  dot(x,y+1,r,'#51331b55')
  dot(x,y,r,color)
  ctx.save()
  ctx.translate(x,y)
  for(let i=0;i<6;i++){
    line([0,-r*.69,0,-r*.93],white,r*.32)
    ctx.rotate(Math.PI/3)
  }
  dot(0,0,r*.56,null,'#73471e60',Math.max(1,r*.11))
  ctx.restore()
}

// Keep the amount legible even at the smallest seat size. Tiers indicate
// the scale of the whole stack, not a pretend chip denomination.
export function chipLayers(amount,blind){
  return amount>0?Math.min(6,1+Math.floor(Math.log2(1+amount/Math.max(1,blind)))):0
}

function stackOf(ui,x,y,r,amount,blind,faded=false){
  const layers=chipLayers(amount,blind)
  if(!layers)return
  const pitch=r*.37
  for(let i=0;i<layers;i++){
    const color=faded?'#aebebb':i===layers-1?gold:['#f47770','#54d8bb','#b49dff'][i%3]
    chip(ui,x,y+(layers-1-i)*pitch,r,color)
  }
}

function badge(ui,x,y,str,bg,fg){
  const w=clamp(10+[...str].reduce((n,c)=>n+(c.charCodeAt(0)>255?10:6.6),0),18,60)
  ui.box(x-w/2,y-7.5,w,15,8,bg,null)
  ui.text(str,x,y,10,fg,800,'center',w-3)
}

function opponent(ui,g,s){
  const {p,x,y,d,w,score}=s
  const ended=g.phase==='ended'
  const bottom=y+d/2
  const faded=p.folded
  const mutedSeat=faded?'#b5d4cc':ice
  const position=role(g,p.id)
  if(faded)ui.dot(x,y,d/2,'#16494478')
  if(position)badge(ui,x+d*.36,y-d*.36,position[0],position.startsWith('庄')?gold:white,ink)
  const action=faded?'弃牌':p.allIn?'全下':p.bet?'押 '+p.bet:p.lastAction?'过牌':''
  const showdown=(ended||p.tabled)&&p.cards.length===2
  for(const i of p.shownCard?[1,0]:[0,1]){
    const exposed=!i&&p.shownCard
    const cw=showdown?clamp(w*.295,15,22):exposed?clamp(d*.52,17,24):clamp(d*.34,13,17)
    const spread=Math.min(d*.52,(w-cw-3)/2)
    const pose=showdown?{x:x+(i?spread:-spread),y:y+d*.18,w:cw,h:cw*1.3,angle:i?.034:-.034}:
      {x:x-d*(i?.28:.53),y:y-d*.25,w:cw,h:cw*1.34,angle:i?.07:-.14}
    pocket(ui,g,p,i,pose,card)
  }
  if(!showdown&&action)badge(ui,x,bottom-1,action,p.allIn?rose:s.latest?gold:felt,p.allIn||s.latest?ink:white)
  ui.text(p.name,x,bottom+16,12,faded?mutedSeat:s.active?gold:white,800,'center',w-4)
  if(ended){
    ui.text(net(p)+' 分',x,bottom+32,12,p.won>p.total?gold:mutedSeat,800,'center',w)
  }else if(p.tabled){
    ui.text(p.handName||'已摊牌',x,bottom+32,12,gold,800,'center',w)
  }else{
    const shift=String(p.stack).length*3.6
    stackOf(ui,x-shift-2,bottom+29,4.8,p.stack,g.bigBlind,faded)
    ui.text(p.stack,x+7,bottom+32,13,faded?mutedSeat:white,800,'center')
  }
  if(score!==null)ui.text(ended&&p.handName?p.handName:'累计 '+signed(score),x,bottom+47,10,mutedSeat,600,'center',w)
}

// Price of the call, never a prediction derived from hidden cards.
function price(g,me){
  if(!g.legal?.call||!me||!g.contestablePot)return ''
  if(!g.players.some(p=>!p.folded&&p.bet===g.currentBet&&(p.allIn||me.stack===g.legal.call)))return ''
  const pct=Math.round(1000*g.legal.call/g.contestablePot)/10
  return '可争 '+g.contestablePot+' · 保本约 '+(pct||'<0.1')+'%'
}

function board(ui,g,table,odds,local,open,refresh){
  const {x,y,w,h}=table.body
  const {box,text}=ui
  const gap=w>230?6:4
  const cw=clamp(Math.floor((w-4*gap)/5),28,Math.min(59,h*.34))
  const ch=Math.round(cw*1.38)
  const center=y+3
  const start=x-(cw*5+gap*4)/2
  const potY=Math.max(table.body.top+12,center-ch/2-clamp(h*.15,17,34))
  const labelY=center+ch/2+clamp(h*.115,13,29)
  const spread=Math.min(w/2-15,74)
  const font=Math.min(h>155?20:17,Math.floor((2*spread-34)/(2.4+String(g.pot).length*.64)))
  stock(ui,card,x+spread,potY,clamp((center-ch/2-potY-2)*1.22,14,24))
  ui.cardDest={x,y:center}
  ui.potPoint={x:x-spread+5+ui.ox,y:potY+ui.oy}
  const r=clamp(h*.047,4.8,7.6)
  stackOf(ui,x-spread+5,potY-r*.82,r,g.pot,g.bigBlind)
  if(g.pot>=10*g.bigBlind&&spread>=60)stackOf(ui,x-spread-6,potY,r*.76,g.pot/6,g.bigBlind)
  text('底池 '+g.pot,x,potY,font,gold,900,'center',w-53,.25)
  for(let i=0;i<5;i++){
    const cx=start+(cw+gap)*i
    card(ui,null,cx,center-ch/2,cw,ch)
    const target={x:cx+cw/2,y:center,w:cw,h:ch}
    if(i<g.board.length)community(ui,g,i,target,card)
    else if(g.phase==='runout'&&g.board.length===4&&i===4)riverBack(ui,target,card,local,open,refresh)
  }
  if(g.phase==='runout'){
    const river=g.board.length===4
    const hint=river&&open?(local.riverPull>=.5?'松手开牌！':'点按或上滑开河牌'):open?'在局玩家都能开牌':'全下比牌中'
    text(hint,x,labelY,13,gold,850,'center',w)
    const fraction=clamp((g.deadline-ui.now)/(g.clockMs||1650),0,1)
    const length=Math.min(w-10,156)
    box(x-length/2,labelY+12,length,3,2,'#ffffff42',null)
    if(fraction>0)box(x-length/2,labelY+12,length*fraction,3,2,gold,null)
    if(!ui.reducedMotion&&fraction>0)ui.animating=true
    return
  }else if(ui.showdown){
    const {name,handName,count,index,next}=ui.showdown
    const length=Math.min(w+10,220)
    box(x-length/2,labelY-10,length,20,10,'#fff2bc',null)
    text(name+' · '+handName+(count>1?'  '+(index+1)+'/'+count+' ›':''),x,labelY,12,ink,850,'center',length-14)
    if(count>1)ui.hit('切换获奖牌型',x-length/2,labelY-12,length,24,next)
  }else if(odds){
    const width=Math.min(217,w+5)
    box(x-width/2,labelY-11,width,22,10,'#082f30',null)
    text(odds,x,labelY,12,gold,800,'center',width-7)
  }else text(STREETS[g.phase]+'  ·  盲注 '+g.smallBlind+' / '+g.bigBlind,x,labelY,12,ice,600,'center',w)
  if(h>=173&&g.phase!=='ended'){
    const active=g.players.filter(p=>!p.folded).length
    const detail=odds?'按跟注后的底池计算':active+' 人在局   ·   本轮 '+g.currentBet
    box(x-69,labelY+14,138,23,12,'#092e342b',null)
    text(detail,x,labelY+25,11,white,600,'center',132)
  }
}

function hero(ui,g,me,local,refresh,a,room,y,h,inlineRaise,logToggle){
  const {width:w,box,text,hit}=ui
  const hidden=!!local.hidePoker
  const short=h<89
  const diameter=clamp(h*.39,short?29:35,47)
  const cy=y+h/2
  const handW=clamp((h-19)/1.39,short?32:40,Math.min(75,(w-168)/2))
  const handH=handW*1.34
  const x=w-handW*2-11
  const pos=role(g,me.id)
  const showName=me.name+' · 我'
  if(!me.folded||hidden)local.reviewPoker=false
  const muck=me.folded&&!local.reviewPoker
  const label=hidden||muck?'查看手牌':'盖住手牌'
  const waiting=!ui.reducedMotion&&dealAt(ui,me.id,1)<1
  const ended=g.phase==='ended'
  const stack='筹码 '+me.stack
  const details=inlineRaise?'还需投入 '+(local.pokerRaise.amount-me.bet):ended?'开局 '+initial(me):
    [pos,me.total?'已投 '+me.total:''].filter(Boolean).join(' · ')
  const left=diameter+18
  const right=logToggle?x-48:x
  faceButton(ui,me,diameter/2+6,cy-12,diameter,a,!!g.legal,true)
  text(inlineRaise?'本轮总额 '+local.pokerRaise.amount:showName,left,cy-(short?19:26),15,ink,900,'left',right-left-4)
  stackOf(ui,left+7,cy-(short?2:8),6.3,me.stack,g.bigBlind)
  text(stack,left+20,cy-(short?0:4),14,ink,800,'left',right-left-22)
  if(details)text(details,left,cy+18,12,inlineRaise?wine:muted,inlineRaise?800:600,'left',right-left-2)
  if(logToggle){
    text(local.pokerHistory?'收起':'记录',right+20,cy,13,sea,700,'center')
    hit(local.pokerHistory?'收起记录':'展开记录',right,cy-21,42,42,logToggle)
  }
  const score=cumulative(room,me.id)
  // On settlement the shared score strip shows net and cumulative points.
  if(!ended&&(!short||!details))text('本桌 '+signed(score)+' 分',left,cy+(details?35:18),12,score>0?sea:score<0?wine:muted,800,'left',x-left)
  if(me.folded&&!muck)badge(ui,diameter/2+6,cy+diameter/2-9,'弃牌',rose,ink)
  else if(me.allIn&&g.phase!=='ended')badge(ui,diameter/2+6,cy+diameter/2-9,'全下',gold,ink)
  const showH=clamp(h*.3,short?24:28,35)
  const showY=y+h-showH-1
  if(g.phase==='runout'&&!me.folded){
    text(me.tabled?'已摊牌':'比牌中',diameter/2+6,showY+showH/2,12,sea,800,'center',diameter+8)
  }else if(waiting){
    text('发牌中',diameter/2+6,showY+showH/2,12,muted,800,'center',diameter+8)
  }else if(!me.shownCard){
    key(ui,'亮牌',2,showY,diameter+9,showH,()=>a.open('showCard'),mint,13)
  }else{
    text('已亮牌',diameter/2+6,showY+showH/2,12,sea,800,'center',diameter+8)
  }
  ui.handPos={x:x+handW+2,y:cy-9}
  const peel=hidden&&!waiting&&!me.folded?local.peel||0:0
  const manual=peel||(ui.reducedMotion||local.pokerPeekAt==null?1:clamp((ui.now-local.pokerPeekAt)/230,0,1))
  if(!peel&&manual<1)ui.animating=true
  if(muck){
    box(x,cy-handH*.46-9,handW*2+3,handH*.92,12,'#e9e6de','#d2cdc0',1)
    text('已弃牌',x+handW+2,cy-9,15,muted,800,'center')
  }
  for(let i=0;i<2;i++){
    const pose={x:x+handW*(i+.5)+i*5,y:cy-9,w:handW,h:handH,angle:i?.064:-.064}
    if(peel&&!ui.reducedMotion){
      pose.y-=peel*11;pose.lift=peel
      pose.angle+=(i?.062:-.062)*peel
    }
    pocket(ui,g,me,i,pose,card,{mine:true,hidden:hidden&&!peel,review:!!local.reviewPoker,manual})
  }
  const canPeek=hidden&&!muck&&!waiting
  const caption=canPeek?(peel?'松手盖住':'上滑偷看'):hidden||muck||waiting||!boardReady(ui,g)||manual<.5||!me.handName?label:me.handName+' · 盖住'
  text(caption,x+handW+2,cy+handH/2+6,12,sea,700,'center',w-x)
  const toggle=()=>{
    local.peel=0
    local.hidePoker=!(hidden||muck)
    local.reviewPoker=me.folded&&!local.hidePoker
    local.pokerPeekAt=local.hidePoker?null:ui.now
    refresh()
  }
  hit(label,x-3,y,w-x+2,h,toggle)
  if(canPeek&&ui.drag){
    let ox,oy,dragged=false
    const cover=()=>{local.peel=0;refresh()}
    ui.drag(label,x-3,y,w-x+2,h,{
      silent:true,
      start(px,py){ox=px;oy=py},
      move(px,py){
        if(Math.hypot(px-ox,py-oy)<8&&!dragged)return
        dragged=true
        const t=clamp((oy-py-6)/Math.min(46,handH*.65),0,1)
        if(t>=.5&&!(local.peel>=.5))ui.sound?.('flip')
        local.peel=ui.reducedMotion?Number(t>=.5):t
        refresh()
      },
      end(px,py){
        if(!dragged&&Math.hypot(px-ox,py-oy)<8){ui.sound?.('flip');toggle()}
        else cover()
      },
      cancel:cover
    })
  }
  return y+h
}

function canRaise(g,me){
  return g.legal.minRaise!=null || (g.legal.allIn&&me.stack>g.legal.call)
}

function decision(ui,g,me,act,local,refresh,y,compact,inlineRaise){
  const {legal}=g
  const w=ui.width
  const min=legal.minRaise
  const max=legal.maxRaise??me.bet+me.stack
  const raise=local.pokerRaise
  const callAll=legal.call>0&&legal.call===me.stack
  const open=()=>{
    local.pokerRaise={key:raiseKey(g),amount:min??max}
    refresh()
  }
  const send=(type,amount)=>{
    local.pokerRaise=null
    act(amount===undefined?{type}:{type,amount})
  }
  if(!raise){
    const side=Math.floor(w*.27)
    const gap=8
    const middle=w-4-(side+gap)*(canRaise(g,me)?2:1)
    const call=legal.check?'过牌':(callAll?'全下跟注 ':'跟注 ')+legal.call
    key(ui,'弃牌',2,y,side,47,()=>send('fold'),white)
    key(ui,call,2+side+gap,y,middle,47,callAll?open:()=>send(legal.check?'check':'call'),callAll?rose:yellow,16)
    if(canRaise(g,me)){
      key(ui,min===null||min===max?'全下':g.currentBet?'加注':'下注',w-side-2,y,side,47,open,mint)
    }
    return y+52
  }
  // Confirm at the opposite end of the row so a repeated tap cannot
  // accidentally commit the last chips, even on a slow phone.
  if(callAll||min===null||min===max){
    const confirmW=Math.floor(w*.27)
    const cancelW=Math.floor(w*.23)
    key(ui,'确认全下',2,y,confirmW,47,()=>send(callAll?'call':'allIn'),rose,14)
    const center=(w+confirmW-cancelW)/2
    const width=w-confirmW-cancelW-13
    ui.text(callAll?'跟注全部':'押上全部',center,y+13,12,muted,600,'center',width)
    ui.text(me.stack+' 筹码',center,y+33,16,wine,800,'center',width)
    key(ui,'取消',w-2-cancelW,y,cancelW,47,()=>{local.pokerRaise=null;refresh()},white)
    return y+52
  }
  const set=value=>{
    raise.amount=clamp(value,min,max)
    refresh()
  }
  const bw=(w-24)/4
  if(!inlineRaise){
    ui.text('本轮总额 '+raise.amount,4,y+10,16,ink,800)
    ui.text('还需投入 '+(raise.amount-me.bet),w-4,y+10,13,muted,700,'right')
    y+=compact?21:30
  }
  const pot=g.pot+legal.call
  const presets=[['最低',min],['半池',g.currentBet+Math.floor(pot/2)],['一池',g.currentBet+pot],['全下',max]]
  const cell=compact?(w-25)/8:bw
  const gap=compact?3:6
  const font=compact?12:14
  presets.forEach(([label,value],i)=>{
    key(ui,label,2+i*(cell+gap),y,cell,34,()=>set(value),label==='全下'?rose:'#e6e6fc',font)
  })
  const steps=[-10,-1,1,10]
  steps.forEach((delta,i)=>key(ui,(delta>0?'+':'')+delta,2+(compact?4+i:i)*(cell+gap),compact?y:y+41,cell,34,
    ()=>set(raise.amount+delta),white,font,delta<0?raise.amount===min:raise.amount===max))
  y+=compact?40:85
  const all=raise.amount===max
  const confirm=compact?36:43
  key(ui,'取消',2,y,bw+8,confirm,()=>{local.pokerRaise=null;refresh()},white)
  key(ui,all?'确认全下':g.currentBet?'确认加注':'确认下注',bw+18,y,w-bw-20,confirm,
    ()=>all?send('allIn'):send('raise',raise.amount),all?rose:yellow,16)
  return y+confirm+5
}

function raiseKey(g){
  // Extra thinking time leaves the current decision and raise bounds intact.
  return [g.match,g.decision,g.handNumber,g.turnId,g.phase,g.pot,g.currentBet,g.legal?.minRaise,g.legal?.maxRaise].join('/')
}

function history(ui,g,y,h){
  const {width:w,text,box}=ui
  const lines=g.log
  const row=clamp((h-24)/lines.length,14,26)
  const height=Math.max(h,lines.length*row+24)
  box(1,y,w-2,height,20,paper,'#dedacf',1.2)
  lines.forEach((line,i)=>{
    text(i+1,16,y+12+(i+.5)*row,11,muted,600)
    text(line,40,y+12+(i+.5)*row,13,ink,i===lines.length-1?800:500,'left',w-55)
  })
  return y+height+6
}

export function poker(ui,g,meId,act,local,refresh,a,room) {
  const {width:w}=ui
  ui.handPos=ui.cardOrigin=ui.cardDest=ui.pokerDeck=null
  ui.pokerFlights=[]
  ui.showdown=null
  if(g.phase!=='ended')local.showdownIndex=0
  const me=g.players.find(p=>p.id===meId)
  const ended=g.phase==='ended'
  const runout=g.phase==='runout'
  const open=runout&&me&&!me.folded?()=>act({type:'runout',board:g.board.length}):null
  if(!open||g.board.length!==4)local.riverPull=0
  const acting=g.players.find(p=>p.id===g.turnId)
  if(!g.legal || local.pokerRaise?.key!==raiseKey(g))local.pokerRaise=null
  const raising=!!local.pokerRaise&&g.legal.minRaise!=null&&g.legal.minRaise<g.legal.maxRaise
  const odds=price(g,me)
  const firstWinner=g.players.find(p=>p.id===g.winners[0]?.id)
  const result=g.winners.length>1?g.winners.length+' 人分池':firstWinner?firstWinner.name+' 获胜':'本手结束'
  const opener=g.openerId===meId?'你':g.players.find(p=>p.id===g.openerId)?.name
  const headline=ended?result:runout?'全下 · '+(opener||'大家')+'来开！':g.legal?'轮到你行动':'轮到 '+acting?.name+' 行动'
  const message=ended?[...new Set(g.winners.map(v=>v.handName))].join(' · '):g.log[g.log.length-1]
  const maxHeight=ui.height??680
  const clock=!!(ui.clock?.active&&ui.actionClock&&g.legal)
  const clockH=maxHeight<550?32:40
  const clockSpace=clock?clockH+5:0
  const tableMin=minSurface(g.players.length-(me?1:0))
  const compact=maxHeight<550||clock&&maxHeight<615
  // Leave the next hand and report reachable even if a rebuy is offered.
  const settlement=ui.offline?7:110+(room?.players?.some(p=>p.id===meId&&p.canRebuy)?76:0)
  const reserved=raising?(compact?103:165):ended?settlement:54
  const toggle=()=>{local.pokerHistory=!local.pokerHistory;refresh()}
  const moveLog=clock&&raising&&maxHeight<29+tableMin+11+60+clockSpace+reserved-21
  let y
  if(moveLog)y=0
  else if(clock){
    // A single line for the previous action. The action clock already
    // prompts the player and shows the cost of the call.
    const label=local.pokerHistory?'收起记录':'展开记录'
    y=maxHeight<550?29:39
    ui.text(message,3,y/2,13,ink,700,'left',w-78)
    ui.text(label,w-3,y/2,12,sea,700,'right')
    ui.hit(label,w-72,0,72,y-2,toggle)
  }else y=status(ui,g,me,headline,message,{open:local.pokerHistory,toggle})
  // A nine-seat table on a small phone has little spare height. Fold the
  // raise details into the local profile instead of hiding the confirm row.
  const free=maxHeight-y-reserved-clockSpace-11
  const inlineRaise=clock&&raising&&free-tableMin<66
  const available=free+(inlineRaise?21:0)
  const limit=clock||runout?clamp(available-tableMin,60,138):138
  const desired=me?Math.min(limit,clamp((available+11)*.27,ended?72:91,138)):0
  const tableH=clamp(available-desired,tableMin,me?459:540)
  if(local.pokerHistory)y=history(ui,g,y,tableH)
  else{
    const table=arena(ui,g,meId,a,room,y,tableH,true)
    const wins=ended&&boardReady(ui,g)?g.players.filter(p=>p.winningMask&&p.cards.length===2):[]
    if(wins.length){
      const count=wins.length,index=(local.showdownIndex||0)%count
      const {id,name,handName,winningMask:mask}=wins[index]
      ui.showdown={id,name,handName,mask,count,index,next:()=>{
        local.showdownIndex=(index+1)%count;refresh()
      }}
    }
    board(ui,g,table,odds,local,open,refresh)
    for(const s of table.seats)opponent(ui,g,s)
    y=table.bottom
  }
  if(me)y=hero(ui,g,me,local,refresh,a,room,y+3,desired,inlineRaise,moveLog&&toggle)
  if(clock){
    ui.actionClock(2,y+2,w-4,clockH)
    y+=clockSpace
  }
  if(g.legal)y=decision(ui,g,me,act,local,refresh,y+2,compact,inlineRaise)
  else if(open){
    const side=Math.floor(w*.27)
    const x=me.tabled?2:side+10
    const river=g.board.length===4
    const label=river?'开河牌！':g.board.length?'开转牌！':'开翻牌！'
    if(!me.tabled)key(ui,'摊牌',2,y+2,side,46,()=>act({type:'tableCards'}),mint)
    key(ui,label,x,y+2,w-x-(river?2:side+10),46,open,yellow,19)
    if(!river)key(ui,'一键开完',w-side-2,y+2,side,46,()=>act({type:'fastRunout'}),white,14)
    y+=52
  }
  else if(!ended&&me&&!me.folded&&!me.allIn&&g.currentBet>me.bet){
    ui.text('当前跟注需 '+Math.min(me.stack,g.currentBet-me.bet)+' 筹码',w/2,y+24,13,muted,600,'center',w-12)
    y+=45
  }
  for(const paint of ui.pokerFlights)paint()
  ui.pokerFlights.length=0
  return y
}
