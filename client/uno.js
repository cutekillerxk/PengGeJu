import {ink, muted, white, yellow} from './draw.js'
import {colorAction,colorBadge,reverseFlow} from './fx-color.js'
import {cardMotion,back} from './uno-physical.js'
import {grab,carriedPose,pullDeck} from './hand-drag.js'
import {selectionLift,paintCard} from './physical.js'
import {cardName, colorName, colors, faceName, pile, swatch} from './uno-cards.js'
import {arena,clamp,cumulative,danger,faceButton,gold,key,minSurface,mint,paper,rose,sea,signed,status} from './card-table.js'

const plum='#4b417c'
const direction=g=>g.direction===1?'顺时针':'逆时针'
const wild=c=>c.value==='wild'||c.value==='draw4'
const after=(g,c)=>c.value==='fan'?g.hand.filter(p=>p.color!==c.color).length:g.hand.length-1
const shouldCall=(g,c)=>after(g,c)===1&&!(g.mode==='party'&&['7','0'].includes(c.value))

function headline(g,me){
  if(g.phase==='ended'){
    const winner=g.players.find(p=>p.id===g.winnerIds[0])
    if(g.winnerIds.length>1)return g.winnerIds.length+' 人并列第一'
    return winner?.id===me?.id?'你赢了！':winner?.name+' 获胜！'
  }
  const actor=g.players.find(p=>p.id===g.turnId)
  const myself=me?.id===actor?.id
  if(g.phase==='uno')return myself?'你还剩最后一张':actor.name+' 漏报了 UNO'
  if(myself&&g.phase==='penalty')return g.canChallenge?'上家还有'+colorName(g.previousColor)+'牌吗？':'待摸 '+g.drawCount+' 张'
  const verb={play:'出牌',drawn:'决定是否出牌',color:'选色',penalty:'回应罚摸'}
  return '轮到'+(myself?'你':' '+actor.name+' ')+verb[g.phase]
}

function seat(ui,g,s,swap,motion){
  const {text,box}=ui
  const {p,x,y,d,w,score}=s
  const bottom=y+d/2
  const ended=g.phase==='ended'
  const winner=ended&&p.rank===1
  const count=motion.count(p.id)
  const solo=!ended&&p.count===1&&count===1
  const badge=ended?'第'+p.rank+'名':solo?(s.active&&g.phase==='uno'?'未报':'UNO'):
    p.id===g.dealerId?'发牌':''
  if(badge){
    const bw=ended?38:32
    box(x-bw/2,bottom-9,bw,15,8,solo?rose:winner?gold:paper,null)
    text(badge,x,bottom-2,10,solo?danger:ink,800,'center',bw-3)
  }
  if(swap){
    const bw=Math.min(w-5,85)
    box(x-bw/2,bottom+6,bw,34,10,mint,sea,1.2)
    text(p.name,x,bottom+15,11,ink,800,'center',bw-4)
    text('换 '+count+' 张',x,bottom+30,11,sea,800,'center',bw-3)
    ui.hit('换手 '+p.name,x-bw/2,bottom+5,bw,36,()=>swap(p.id))
  }else text(p.name,x,bottom+15,12,ink,800,'center',w-2)
  if(!ended&&!swap){
    const shift=String(count).length*3.5
    motion.seat(p.id,x-shift-9,bottom+31)
    text(count+' 张',x+7,bottom+31,12,solo?danger:plum,800,'center')
  }else if(ended)text('余 '+p.score+' 分',x,bottom+31,12,winner?sea:plum,700,'center',w)
  if(score!==null&&!swap)text('累计 '+signed(score),x,bottom+46,10,muted,600,'center',w)
}

function arrow(ui,x,y,dir){
  const {ctx,line}=ui
  ctx.save()
  ctx.translate(x,y)
  ctx.scale(dir,1)
  ctx.beginPath()
  ctx.arc(0,0,6,.4,Math.PI*1.85)
  ctx.lineWidth=1.8
  ctx.strokeStyle=plum
  ctx.stroke()
  line([1,-3,6.5,-1,7,-7],plum,2)
  ctx.restore()
}

function center(ui,g,table,draw,motion,choosing){
  const {x,y,w,h}=table.body
  const {text,ctx,box}=ui
  const cw=clamp(Math.min(w*.385,(h-49)/1.43),41,85)
  const ch=cw*1.4
  const left=x-cw*.64
  const right=x+cw*.64
  const isEnd=g.phase==='ended'
  const penalty=g.drawCount>0&&!isEnd
  const cy=y-1
  if(motion.action?.reverse)reverseFlow(ui,table.body,g.direction,motion.action.ms)
  const deck=motion.surface('uno.deck',{x:left,y:cy,w:cw,h:ch,angle:-.075})
  const dest=motion.surface('uno.discard',{x:right,y:cy,w:cw,h:ch,angle:.085})
  ui.cardOrigin=deck
  ui.cardDest=dest
  const labelY=cy+ch/2+20
  // Public top card only. A draw flies face down to the receiving player.
  ctx.save()
  const penaltyWave=ui.highlight?.kind==='penalty'&&!ui.reducedMotion?Math.max(0,Math.min(1,(ui.now-ui.skew-ui.highlight.at)/550)):0
  const shake=Math.sin(penaltyWave*7*Math.PI)*(1-penaltyWave)
  ctx.translate(deck.x+shake*3,deck.y);ctx.rotate(deck.angle+shake*.08)
  if(!choosing) pile(ui,-deck.w/2,-deck.h/2,deck.w,deck.h,motion.deckCount)
  ctx.restore()
  ctx.save()
  ctx.translate(dest.x,dest.y)
  ctx.rotate(-.06)
  box(-dest.w/2,-dest.h/2,dest.w,dest.h,dest.w*.16,'#fffcf2','#25204615',1)
  ctx.restore()
  const card=motion.discard()
  const rowY=Math.max(cy-ch/2-17,table.body.top+11)
  if(penalty||motion.action?.challenge){
    arrow(ui,x-71,rowY,g.direction)
    text(direction(g),x-43,rowY,12,plum,700,'center')
    colorBadge(ui,g,x+31,rowY,motion.action)
  }else{
    if(motion.action?.reverse)box(x-37,rowY-10,74,21,10,paper,null)
    arrow(ui,x-22,rowY,g.direction)
    text(direction(g),x+8,rowY,12,plum,700,'center')
  }
  if(motion.action?.reverse)box(left-25,labelY-10,50,21,10,paper,null)
  text(choosing?'滑动选色':draw?'下拉摸牌':'摸牌堆',left,labelY,12,plum,700,'center')
  const color=card===g.top?g.color:ui.motion?.old?.color
  const label=!card?'翻牌中':isEnd&&card===g.top?'最后一张':wild(card)?colorName(color):cardName(card)
  const bw=clamp(cw+4,60,76)
  box(right-bw/2,labelY-10,bw,21,11,isEnd?white:swatch[color]||white,null)
  text(label,right,labelY,12,ink,800,'center',bw-4)
}

// A second, direct way to choose the wild colour. The existing named
// buttons remain accessible on every display, including the smallest phones.
function wheel(ui,state,palette,refresh){
  const {x,y,w,h}=ui.cardOrigin
  const r=clamp(Math.min(w*.57,h*.47),28,46)
  if(!ui.drag)return
  const {ctx}=ui
  const point=(px,py)=>{
    const d=Math.hypot(px-x,py-y)
    if(d<r*.3||d>r+30)return -1
    return (Math.floor(Math.atan2(py-y,px-x)*2/Math.PI)+4)%4
  }
  const move=(px,py)=>{
    const i=point(px,py)
    if(i===state.wheel)return
    if(i>=0)ui.sound?.('slide')
    state.wheel=i
    refresh()
  }
  ui.drag('滑动选色',x-r,y-r,r*2,r*2,{
    start:move,move,
    cancel(){state.wheel=null;refresh()},
    end(px,py){
      state.wheel=null
      palette[point(px,py)]?.fn()
      refresh()
    }
  })
  ui.dot(x,y+2,r+3,plum)
  ui.dot(x,y,r+2,ink)
  for(const [i,item] of palette.entries()){
    const start=i*Math.PI/2,mid=start+Math.PI/4
    const active=state.wheel===i,outer=r+(active?4:0)
    ctx.beginPath()
    ctx.moveTo(x,y)
    ctx.arc(x,y,outer,start,start+Math.PI/2)
    ctx.closePath()
    ctx.fillStyle=item.fill
    ctx.fill()
    ctx.strokeStyle=active?white:ink
    ctx.lineWidth=2
    ctx.stroke()
    ui.text(item.label[0],x+Math.cos(mid)*outer*.68,y+Math.sin(mid)*outer*.68,
      active?16:13,ink,900,'center')
  }
  ui.dot(x,y,r*.31,ink)
  ui.icon('spark',x,y,r*.39,white)
}

function effect(g,c,n){
  if(n===0){
    if(c.value==='draw2'||c.value==='draw4')return '下家摸 '+(g.drawCount+(c.value==='draw2'?2:4))+' 张，你直接获胜'
    return c.value==='fan'?'清掉所有余牌，你直接获胜':'最后一张，打出就赢！'
  }
  const party=g.mode==='party'
  switch(c.value){
    case 'skip':return g.players.length===2?'跳过对方，仍由你出牌':'跳过下一位玩家'
    case 'reverse':return g.players.length===2?'方向反转，仍由你出牌':'改为'+(g.direction===1?'逆时针':'顺时针')+'出牌'
    case 'fan':return '清掉 '+(g.hand.length-n)+' 张'+colorName(c.color)+'牌，附带牌不生效'
    case 'draw2':return g.phase==='penalty'?'接 +2，累计 '+(g.drawCount+2)+' 张':party?'下家摸 2 张或再接 +2、+4':'下家摸 2 张并跳过'
    case '0':if(party)return '全桌按'+direction(g)+'传递手牌'
  }
  return '打出 '+cardName(c)+'，下家接'+colorName(c.color)+'或 '+c.value
}

function plan(g,me,playable,state,act,change,hidden){
  const notes=[]
  const actions=[]
  let alert=false, swap=null, palette=null
  const add=(label,fn,fill)=>actions.push({label,fn,fill})
  const pickColor=fn=>colors.map(c=>({label:colorName(c),fill:swatch[c],fn:()=>fn(c)}))
  const report=()=>add(state.armed?'已预报':'报 UNO',()=>change({armed:!state.armed}),state.armed?mint:rose)
  const chosen=playable.find(c=>c.id===state.picked)
  if(g.phase==='uno'){
    if(g.canCallUno)add('补报 UNO',()=>act({type:'uno'}),yellow)
    if(g.canCatch)add('抓漏报',()=>act({type:'catch'}),rose)
  }else if(!hidden&&me.id===g.turnId){
    if(g.phase==='color'){
      notes.push('首张是万能牌，选色后仍由你出牌')
      palette=pickColor(color=>act({type:'color',color}))
    }else if(chosen){
      const c=chosen
      const n=after(g,c)
      const call=shouldCall(g,c)
      const play=extra=>act({type:'play',cardId:c.id,uno:call&&state.armed,...extra})
      if(g.phase==='drawn')add('保留',()=>act({type:'keep'}),white)
      else add('取消',()=>change({picked:null,armed:false}),white)
      if(call)report()
      if(n&&wild(c)){
        if(c.value==='draw4'&&g.riskyDraw4&&g.challenge&&g.phase!=='penalty'){
          alert=true
          notes.push('还有'+colorName(g.color)+'牌，被质疑成功你要摸 4 张')
        }
        const pen=g.phase==='penalty'?'叠到 '+(g.drawCount+4)+' 张 · ':''
        notes.push(pen+(call&&!state.armed?'先报 UNO，再选色出牌':'选择下一种颜色并出牌'))
        palette=pickColor(color=>play({color}))
      }else if(n&&c.value==='7'&&g.mode==='party'){
        swap=targetId=>play({targetId})
        notes.push('点一位玩家的名字，打出 7 并交换余牌')
      }else{
        notes.push(effect(g,c,n))
        if(call)notes.push(state.armed?'出牌时将自动报 UNO':'出完只剩 1 张，先点「报 UNO」再出牌')
        add('出牌',()=>play({}),yellow)
      }
    }else if(g.phase==='penalty'){
      if(g.canChallenge){
        notes.push('质疑成功，上家摸 4 张，你继续出牌')
        notes.push('猜错摸 6 张，接受摸 4 张，都跳过本轮')
      }else{
        const prefix=g.stacked&&g.challenge&&g.top.value==='draw4'?'叠加不可质疑。':''
        notes.push(prefix+'接受罚摸会跳过本轮')
      }
      if(g.canAccept)add('摸 '+g.drawCount+' 张',()=>act({type:'accept'}),yellow)
      if(g.canChallenge)add('质疑',()=>act({type:'challenge'}),rose)
      for(const value of ['draw2','draw4']){
        const card=playable.find(c=>c.value===value)
        if(card)add(value==='draw2'?'接 +2':'接 +4',()=>change({picked:card.id,page:0}),mint)
      }
    }else{
      if(g.canPass)add('保留',()=>act({type:'keep'}),yellow)
      if(g.canDraw)add('摸 1 张',()=>act({type:'draw'}),playable.length?white:yellow)
      if(playable.some(c=>shouldCall(g,c))){
        report()
        notes.push(state.armed?'已预报，选牌后出牌即可':'出完只剩 1 张时，先点「报 UNO」')
      }else notes.push(playable.length?'可接'+colorName(g.color)+(wild(g.top)?'':'、'+faceName(g.top.value))+' 或万能牌':'无牌可出，请摸牌')
    }
  }
  const playCard=c=>act({type:'play',cardId:c.id,uno:false})
  return {actions,palette,notes,alert,swap,playCard}
}

function decisions(ui,p,y,compact,clockH){
  const {width:w}=ui
  for(const [i,line] of p.notes.entries()){
    ui.text(line,w/2,y+(compact?8:9),line.length>20&&w<332?12:13,p.alert&&i===0?danger:muted,700,'center',w-3)
    y+=compact?17:19
  }
  if(clockH){
    ui.actionClock(2,y,w-4,clockH,p.clockLabel?{label:p.clockLabel}:undefined)
    y+=clockH+5
  }else y+=6
  const row=(items,h)=>{
    const bw=(w-4-8*(items.length-1))/items.length
    items.forEach(({label,fn,fill},i)=>key(ui,label,2+i*(bw+8),y,bw,h,fn,fill,items.length>2?14:16))
    y+=h+7
  }
  if(p.inlinePalette){
    // Keep the declaration and all four color choices reachable on 320px phones.
    const items=[p.actions[0],...p.palette]
    const call=p.actions[1]
    const bw=(w-24-(call?64:0))/5
    items.forEach(({label,fn,fill},i)=>key(ui,label,2+i*(bw+5),y,bw,38,fn,fill,13))
    if(call)key(ui,call.label,w-61,y,59,38,call.fn,call.fill,12)
    return y+45
  }
  if(p.palette)row(p.palette,compact?38:44)
  if(p.actions.length)row(p.actions,p.palette?34:compact?40:45)
  return y
}

function hand(ui,g,me,playable,state,change,hidden,toggle,plan,a,room,y,available,motion){
  const {width:w,text,hit}=ui
  const ended=g.phase==='ended'
  const compact=ui.height<570
  // On very short screens keep the countdown, hand and decision buttons
  // on-screen together. The profile and pager sit beside the single row.
  const tight=ui.clock?.active&&!ended&&available<109
  const handW=tight?w-111:w
  const cy=y+(tight?16:compact?20:26)
  const allowed=new Set(playable.map(c=>c.id))
  const cards=state.cards
  const perRow=Math.max(tight?5:7,Math.floor((handW+1)/46))
  const two=available>=(compact?183:194)
  const count=perRow*(two?2:1)
  const pages=Math.ceil(cards.length/count)
  const picked=cards.findIndex(c=>c.id===state.picked)
  if(state.focusDraw!=null&&!hidden){
    const i=cards.findIndex(c=>state.focusDraw===c.id)
    if(i>=0)state.page=Math.floor(i/count)
    state.focusDraw=null
  }
  if(picked>=0&&g.phase!=='drawn')state.page=Math.floor(picked/count)
  state.page=clamp(state.page,0,Math.max(0,pages-1))
  const start=state.page*count
  const shown=cards.slice(start,start+count)
  const rows=shown.length>perRow?2:1
  const cols=Math.max(1,Math.ceil(shown.length/rows))
  const pager=pages>1&&!hidden&&!plan.swap
  const score=cumulative(room,me.id)
  const roomScore='累计 '+signed(score)+(w>=340?' 分':'')
  faceButton(ui,me,tight?17:23,cy,tight?26:compact?31:37,a,me.id===g.turnId,true)
  const own=me.name+(w>=340?' · 我':'')
  const received=motion.count(me.id)
  const total=ended?'第 '+me.rank+' 名  ·  剩牌 '+me.score+' 分':received<g.hand.length?
    received+' / '+g.hand.length+' 张':received+' 张'+
    (hidden?' · 已盖住':g.phase==='drawn'&&me.id===g.turnId?' · 刚摸到':playable.length?' · 可出 '+playable.length:'')
  const flip=n=>change({page:n,...(g.phase==='drawn'?{}:{picked:null,armed:false})})
  if(tight){
    text(received+' 张',18,y+43,11,ink,700,'center',35)
    if(pager){
      const h=clamp(available-31,23,34)
      key(ui,'上页',w-70,y+29,33,h,()=>flip(state.page-1),white,11,!state.page)
      key(ui,'下页',w-35,y+29,33,h,()=>flip(state.page+1),white,11,state.page+1>=pages)
    }
  }else if(pager){
    text(w<340?received+' 张':total,48,cy-8,12,ink,700,'left',w-230)
    text(roomScore,48,cy+9,11,muted,600,'left',w-230)
    key(ui,'上页',w-179,cy-15,40,30,()=>flip(state.page-1),white,12,!state.page)
    text((state.page+1)+'/'+pages,w-121,cy,11,muted,700,'center')
    key(ui,'下页',w-104,cy-15,40,30,()=>flip(state.page+1),white,12,state.page+1>=pages)
  }else if(ended){
    // Cumulative points follow in the shared round strip.
    text(own,49,cy,14,ink,800,'left',w-188)
    text(total,w-4,cy,12,plum,700,'right',132)
  }else{
    const right=w-88
    const reserved=total.length<6?45:84
    text(own,49,cy-8,14,ink,800,'left',right-54-reserved)
    text(roomScore,49,cy+10,12,muted,600,'left',right-54-reserved)
    text(total,right,cy,12,plum,700,'right',reserved)
  }
  if(ended)return cy+27
  key(ui,hidden?'查看手牌':'盖住手牌',tight?w-70:pager?w-61:w-79,tight?y:cy-16,
    tight?68:pager?59:77,tight?25:32,toggle,white,pager?11:12)
  const base=tight?y:cy+(compact?21:26)
  const gap=4
  const space=clamp(available-(base-y),tight?53:68,rows===2?210:140)
  const ch=tight?space-14:clamp(Math.floor((space-18-(rows-1)*11)/rows),50,103)
  const cw=Math.min(Math.floor((handW-7-(cols-1)*gap)/cols),Math.floor(ch*.78))
  const cardH=Math.min(ch,Math.round(cw*1.62))
  const begin=base+Math.max(tight?7:11,(space-cardH*rows-(rows-1)*11)/2+(tight?0:2))
  const centerX=tight?39+handW/2:w/2
  ui.handPos={x:centerX,y:begin+cardH*.55}
  let raised
  for(const [i,c] of shown.entries()){
    const row=Math.floor(i/cols)
    const n=Math.min(cols,shown.length-row*cols)
    const offset=(i%cols)-(n-1)/2
    const cx=centerX+offset*(cw+gap)
    const label='选牌 '+cardName(c)+' #'+(start+i+1)
    const active=allowed.has(c.id)
    const selected=state.picked===c.id
    const hover=active&&!hidden&&(ui.hot===label||ui.down===label)
    const top=begin+row*(cardH+11)-selectionLift(ui,state,c.id,selected?(tight?5:8):hover?3:0)
    const dim=!active&&(allowed.size>0||g.canDraw||g.canPass||g.canAccept)
    const home={x:cx,y:top+cardH*.5,w:cw,h:cardH,angle:rows===1?offset*.012:0}
    // Paint above neighbouring cards while keeping the input target at home.
    const pose=active&&!hidden&&carriedPose(ui,state,c.id,home)
    if(pose)raised=()=>motion.hand(c,pose,'chosen')
    const slot=pose?home:motion.hand(c,home,selected?'chosen':dim?'dim':'normal')
    if(!slot)continue
    if(active&&!hidden&&!selected&&!pose)ui.box(slot.x-slot.w*.23,slot.y-slot.h/2-5,slot.w*.46,3.5,2,sea,null)
    if(active&&!hidden&&g.phase!=='drawn'){
      const tap=()=>change({picked:selected?null:c.id,armed:!selected&&state.picked===null&&state.armed})
      hit(label,slot.x-slot.w/2-1,slot.y-slot.h/2-1,slot.w+2,slot.h+2,tap)
      // Keep the full choice flow for penalties, colour, swaps and calls.
      const direct=g.phase==='play'&&!wild(c)&&!shouldCall(g,c)&&
        !(g.mode==='party'&&['7','0'].includes(c.value))&&c.value!=='fan'
      grab(ui,state,c.id,slot,{label,tap,verb:direct?'出牌':'选牌',refresh:a.refresh,
        release(){
          if(direct)plan.playCard(c)
          else change({picked:c.id})
          return direct
        }})
    }
  }
  raised?.()
  return begin+(cardH+11)*rows-4
}

export function uno(ui,g,meId,act,local,refresh,a,room) {
  const me=g.players.find(p=>p.id===meId)
  const myTurn=me&&me.id===g.turnId
  const allowed=new Set(g.playableIds)
  if(!local.uno||local.uno.seq!==g.seq||local.uno.meId!==meId) {
    const old=ui.motion&&!ui.motion.deal?ui.motion.old:null
    const page=old&&!myTurn&&local.uno?.meId===meId?local.uno.page:0
    // A playable draw is identified by the server, even with no previous
    // animation frame (rejoin, reduced motion). Focus only once per draw.
    const picked=myTurn&&g.phase==='drawn'?g.drawnId:null
    const focusDraw=picked??(old&&g.hand.length>old.hand.length?g.hand[old.hand.length].id:null)
    // Keep the last arrangement when a card leaves. Only promote playable
    // cards when the next choice begins, never on another player's turn.
    const prev=local.uno?.meId===meId?local.uno.cards??[]:[]
    const order=new Map(prev.map((c,i)=>[c.id,i]))
    const cards=[...g.hand].sort((a,b)=>{
      const promote=myTurn&&g.phase!=='drawn'?Number(allowed.has(b.id))-Number(allowed.has(a.id)):0
      return promote||(order.get(a.id)??order.size)-(order.get(b.id)??order.size)
    })
    local.uno={seq:g.seq,meId,cards,picked,armed:false,page,focusDraw}
  }
  const state=local.uno
  const change=patch=>{Object.assign(state,patch);refresh()}
  const playable=myTurn?g.hand.filter(c=>allowed.has(c.id)):[]
  const hidden=!!local.hideUno
  const motion=cardMotion(ui,g,me,hidden,state.cards,hidden?null:colorAction(ui,g))
  const draw=myTurn&&!hidden&&g.canDraw&&state.picked===null?()=>act({type:'draw'}):null
  const ended=g.phase==='ended'
  const reason={empty:'率先出完手牌',time:'时间到，按剩牌分排名',blocked:'无人能出牌，按剩牌分排名'}
  const H=ui.height??680
  const compact=H<570
  const p=me&&!ended?plan(g,me,playable,state,act,change,hidden):{actions:[],notes:[]}
  const clockH=me&&!ended&&ui.clock?.active&&ui.actionClock?(H<525?32:compact?36:40):0
  p.inlinePalette=p.palette&&p.actions.length&&(compact||clockH&&H<610)
  const buttons=p.inlinePalette?45:(p.palette?(compact?45:51):0)+(p.actions.length?(p.palette?41:compact?47:52):0)
  const noteH=compact?17:19
  if(clockH&&g.phase==='play'&&g.canDraw&&state.picked===null&&p.actions.length===1){
    p.clockLabel=p.notes.pop()
  }
  let controls=p.notes.length*noteH+(clockH?clockH+5:6)+buttons
  let tip=''
  if(g.canCallUno)tip='及时补报可免摸 2 张'
  else if(g.canCatch)tip='抓到漏报，对方摸 2 张'
  else if(hidden&&clockH)tip='手牌已盖住，点「查看手牌」继续操作'
  else if(!ended&&!g.lastEvent&&g.phase==='play'&&(g.decision===0||ui.motion?.deal)&&
    !['skip','reverse','draw2'].includes(g.top.value))
    tip='上拖出牌，漏报可在 2 秒内补报'
  // On short phones the secondary line can carry a rule hint. Reserve
  // the full button row even with a challenge or a four-colour picker.
  const compactMin=52+minSurface(g.players.length-1)+118
  if(clockH&&compact&&p.notes.length&&compactMin+controls>H){
    tip=p.notes.shift()
    controls-=noteH
    p.alert=false
    if(p.notes.length&&compactMin+controls>H){
      p.clockLabel=p.notes.pop()
      controls-=noteH
    }
  }
  let y=status(ui,tip?{...g,lastEvent:null}:g,me,headline(g,me),tip||(ended?reason[g.endReason]:g.message))
  const remaining=H-y
  const noteGap=p.notes.length&&H>=570?8:0
  const reserved=(compact?119:135)+Math.max(controls+noteGap,compact?72:92)
  const target=!me?Math.min(480,remaining-8):ended?Math.min(478,remaining-70):
    Math.min(440,Math.floor(H*.51),remaining-reserved)
  const table=arena(ui,g,meId,a,room,y,target)
  for(const s of table.seats)seat(ui,g,s,p.swap,motion)
  center(ui,g,table,draw,motion,p.palette&&ui.drag)
  y=table.bottom+3
  if(me){
    const toggle=()=>{local.hideUno=!hidden;refresh()}
    y=hand(ui,g,me,playable,state,change,hidden,toggle,p,a,room,y,H-y-controls-noteGap,motion)
    y+=noteGap
    if(!ended&&(clockH||p.actions.length||p.notes.length||p.palette))y=decisions(ui,p,y,compact,clockH)
  }
  motion.finish()
  const pull=draw&&pullDeck(ui,state,'摸牌堆',ui.cardOrigin,draw,refresh)
  if(pull)paintCard(ui,pull,(w,h)=>back(ui,w,h))
  if(p.palette)wheel(ui,state,p.palette,refresh)
  return y
}
