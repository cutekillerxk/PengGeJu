import {ink,white,muted,yellow} from './draw.js'
import {alarmScene,drawAlarm,finale} from './fx-fuse.js'
import {fuseFrame} from './fuse-physical.js'
import {grab,carriedPose,pullDeck} from './hand-drag.js'
import {selectionLift,paintCard} from './physical.js'

const purple='#393064',mint='#8aebcc',coral='#ff9180'
const teams=['红队','蓝队','绿队','橙队','紫队']
const tints=['#ffb8b6','#acd8ff','#94eaca','#ffcf80','#d9bfff']
const cards={
  scan:['查看','#9ddcff','查看牌顶三张，并与搭档共享'],
  shuffle:['洗牌','#bbaaff','打乱牌堆，所有查看结果失效'],
  bottom:['抽底','#ffd689','改从牌底抽一张'],
  skip:['跳过','#a6e89a','这次不用抽牌'],
  reverse:['反转','#93e8ed','反转顺序，这次不用抽牌'],
  double:['连抽',coral,'你免抽，下一位要抽两张'],
  gift:['赠送','#ffb4d7','将另一张牌送给搭档'],
  kit:['拆弹',mint,'抽到炸弹自动使用，也能救搭档'],
  alarm:['炸弹','#ff806f',''],
}
const face=k=>cards[k][0]
const tint=k=>cards[k][1]
const teamColor=n=>tints[n-1]
const group=hand=>Object.keys(cards).filter(k=>hand.includes(k))
const count=(hand,k)=>hand.filter(v=>v===k).length
const seat=(g,id)=>g.players.find(p=>p.id===id)
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(v,hi))
const actor=g=>g.phase==='rescue'?g.rescuerId:g.turnId

// Draw every skill at a common scale for the hand, pile and private preview.
function glyph(ui,k,x,y,size){
  const {ctx,dot,line,box,icon}=ui
  ctx.save();ctx.translate(x,y);ctx.scale(size/30,size/30)
  if(k==='scan'){
    dot(-3,-3,9,'#f3feff',ink,2.7);line([4,4,12,12],ink,4.5)
    dot(-3,-3,4,ink);dot(-4,-4,1.5,white)
  }else if(k==='reverse'){
    line([-11,-5,-6,-10,7,-10,11,-5,11,1],ink,3)
    line([6,-2,11,3,15,-3],ink,3)
    line([11,6,6,11,-7,11,-11,6,-11,0],ink,3)
    line([-6,2,-11,-3,-15,3],ink,3)
  }else if(k==='skip'){
    line([-11,-11,4,0,-11,11,-11,-11],ink,2.5,white)
    box(7,-12,5,24,2,ink,null)
  }else if(k==='shuffle'){
    line([-13,-7,-8,-7,6,8,12,8,8,3],ink,2.8);line([12,8,8,13],ink,2.8)
    line([-13,8,-8,8,6,-7,12,-7],tint(k),6.5)
    line([-13,8,-8,8,6,-7,12,-7,8,-12],ink,2.8);line([12,-7,8,-2],ink,2.8)
  }else if(k==='bottom'){
    box(-11,-12,22,14,3,white,ink,2.5)
    line([-11,7,11,7],ink,2.5)
    line([-11,12,11,12],ink,2.5)
    line([0,-13,0,-3,-4,-7],ink,2.5);line([0,-3,4,-7],ink,2.5)
  }else if(k==='gift'){
    dot(-4,-8,4,white,ink,2);dot(4,-8,4,white,ink,2)
    box(-10,0,20,12,2,white,ink,2.5);box(-12,-5,24,7,2,yellow,ink,2.5)
    box(-2,-4,4,15,0,ink,null)
  }else if(k==='double'){
    box(-13,-8,16,21,3,white,ink,2.5);box(-3,-13,16,21,3,yellow,ink,2.5)
    ui.text('2',5,-2,15,ink,900,'center')
  }else if(k==='kit'){
    line([0,-13,11,-9,10,3,5,10,0,13,-5,10,-10,3,-11,-9,0,-13],ink,2.6,white)
    line([-5,-1,-1,4,5,-5],ink,2.7)
  }else{
    line([0,-6,0,-10,6,-12,9,-9],ink,2.5)
    icon('spark',10,-9,10,yellow)
    dot(-1,3,11,ink)
    dot(-5,-1,2.3,white)
    dot(3,6,3,coral)
  }
  ctx.restore()
}

function header(ui,g,id,y,h,clock,compactTip,cover){
  const {text,box,width:w,icon}=ui
  const cy=y+h/2,active=actor(g),me=active===id
  const seconds=ui.clock?.seconds??Math.max(0,Math.ceil((g.deadline-ui.now)/1000))
  const label=me?(g.phase==='route'?'秘密放回炸弹':g.phase==='rescue'?g.canRescue?'搭档需要救援':'无法救援':'轮到你了'):
    seat(g,active).name+(g.phase==='route'?' 放回炸弹':g.phase==='rescue'?' 决定救援':' 的回合')
  const two=g.remaining===2
  if(compactTip){
    text(compactTip,4,cy,13,ink,800,'left',w-113)
    text(two?'抽 2 张':g.direction===1?'→':'←',w-88,cy,two?11:17,purple,800,'center')
    cover(y,h)
    return
  }
  const right=clock?w-5:w-62
  text(label,4,cy,h<40?16:19,ink,900,'left',right-81)
  if(two)box(right-71,cy-12,71,24,12,'#ffdfcb',null)
  text(two?'还要抽 2 张':g.direction===1?'顺时针 →':'← 逆时针',right-35,cy,12,two?'#aa351b':muted,800,'center')
  if(clock)return
  box(w-56,cy-13,53,26,14,purple,null)
  icon('time',w-44,cy,15,white)
  text(seconds+'s',w-22,cy,13,white,800,'center')
}

// Players act left to right through row one and then row two. Columns are
// fixed pairs, even after a player is eliminated or the order reverses.
function roster(ui,g,id,a,y,h,vertical,frame){
  const {width:w,box,dot,text,hit,avatar,ctx}=ui
  const n=g.players.length/2,step=w/n
  const head=20,rh=(h-head-3)/2
  for(const [i,p] of g.players.entries()){
    const col=i%n,x=col*step+2,bw=step-4,top=y+head+rh*Math.floor(i/n)
    const active=p.id===actor(g),color=teamColor(p.team)
    if(i<n){
      box(x,y,bw,h,12,color,null)
      const prefix=p.team===g.team&&bw>70?'我方 · ':''
      text(prefix+teams[p.team-1],x+bw/2,y+10,12,ink,900,'center')
    }
    box(x+2,top,bw-4,rh-1,9,active?yellow:p.alive?'#ffffffdf':'#ffffff78',active?ink:null,1.6)
    const size=Math.min(40,vertical?rh-17:rh-9),cy=top+(vertical?size/2+3:rh/2)
    const beside=vertical&&size<24
    const cx=x+(vertical?bw/2-(beside?8:0):size/2+6)
    ctx.save()
    if(!p.alive)ctx.globalAlpha=.46
    avatar(p.avatar,cx,cy,size,undefined,p.id)
    ctx.restore()
    ui.seat(p.id,cx,cy,size/2)
    const bx=beside?cx+18:cx+size*.37,by=beside?cy:cy+size*(vertical?.20:.32)
    if(p.alive){
      const amount=frame.count(p)
      const bw=amount>=10?19:14
      box(bx-bw/2,by-7,bw,14,7,ink,null)
      text(amount,bx,by,10,white,800,'center')
    }
    const name=p.alive?p.id===id?'我':p.name:'出局'
    const tx=vertical?cx:cx+size/2+9
    // Keep the flight anchor, but let the avatar count stand on its own
    // once the deal lands. A stack of four identical backs added no detail.
    const backs=p.alive&&!frame.privateHand(p.id)&&bw>=131
    if(backs){
      const n=Math.min(5,frame.count(p))
      const x0=x+bw-32
      if(ui.motion?.deal)for(let j=0;j<n;j++)deck(ui,x0+j*4,cy,20,14,true)
      ui.slots.set(p.id,{x:x0+Math.min(4,n)*4,y:cy,w:14,h:20})
    }
    text(name,tx,vertical?top+rh-8:cy,vertical?11:13,p.alive?ink:muted,800,
      vertical?'center':'left',vertical?bw-7:bw-size-20-(backs&&ui.motion?.deal?38:0))
    if(ui.allowReact!==false)hit('互动 '+p.name,x+1,top,bw-2,rh-1,()=>a.react(p.id))
  }
}

function deck(ui,x,y,height,width=height*78/110,single=false){
  const {ctx,box,dot,line,icon}=ui
  ctx.save()
  ctx.translate(x,y);ctx.scale(width/78,height/110)
  if(!single){
    box(-39,-48,78,110,11,'#ff985e',ink,3)
    box(-39,-52,78,110,11,white,ink,2.5)
  }
  if(ui.themeBack?.(-39,-56,78,110,11)){ctx.restore();return}
  box(-39,-56,78,110,11,'#ffcf56',ink,2.6)
  box(-33,-50,66,98,8,ui.backColor||'#ffad4f',white,2)
  line([0,-20,-1,-30,7,-35,13,-30],ink,3)
  icon('spark',13,-30,18,white)
  dot(0,5,24,'#3b3365',ink,3)
  line([-21,1,-19,-16,-8,-10,8,-10,19,-16,21,1],ink,2.7,'#fff7da')
  box(-21,-8,42,27,13,'#fff7da',ink,2.6)
  box(-19,-10,38,18,7,'#fff7da',null)
  for(const sign of [-1,1]){
    dot(9*sign,1,2.6,ink)
    dot(14*sign,7,2.4,'#ff938a')
    line([sign*19,6,sign*26,4],ink,2)
    line([sign*19,9,sign*26,11],ink,2)
    icon('spark',sign*22,sign*31,11,white)
  }
  line([-3,6,0,8,3,6],ink,2)
  dot(-7,25,5,white,ink,1.6);dot(7,25,5,white,ink,1.6)
  ctx.restore()
}

function card(ui,k,x,y,w,h,n,selected=false){
  const {box,text}=ui
  const short=h<61
  const size=Math.min(w*.65,h*.49,50)
  for(let layer=Math.min(n-1,2);layer>0;layer--)
    box(x+layer*1.6,y-layer*1.7,w,h,Math.min(w*.19,12),white,ink,1.4)
  box(x,y,w,h,Math.min(w*.19,12),tint(k),ink,selected?2.7:1.7,selected?4:2)
  box(x+3,y+3,w-6,h-6,9,null,'#ffffffa0',1.5)
  glyph(ui,k,x+w/2,y+h*.36,size)
  text(face(k),x+w/2,y+h*.765,short?12:h<83?14:16,ink,900,'center',w-4)
  if(n>1){
    const bw=n>=10?29:23
    box(x+w-bw+2,y-2,bw,17,8,ink,null)
    text('×'+n,x+w-bw/2+2,y+6,11,white,800,'center')
  }
}

function chip(ui,k,x,y,w,h,n){
  ui.box(x,y,w,h,6,tint(k),ink,1)
  const label=face(k)+(n>1?'×'+n:'')
  const size=n>1&&w<46?Math.min(12,(w-2)/(2+.61*(label.length-2))):12
  ui.text(label,x+w/2,y+h/2,size,ink,800,'center',w-2)
}

function preview(ui,k,i,x,y,w,h){
  ui.box(x,y,w,h,7,tint(k),ink,1.3)
  ui.text(i===0?'牌顶':'第 '+(i+1)+' 张',x+8,y+h/2,11,ink,700)
  if(h>22)glyph(ui,k,x+w*.54,y+h/2,Math.min(26,(h+2)*.65))
  ui.text(face(k),x+w-9,y+h/2,h<25?12:15,ink,900,'right')
}

function flights(ui,frame){
  frame.paint((k,w,h,n,to)=>{
    if(to?.startsWith('peek')&&w>102)preview(ui,k,Number(to[4]),-w/2,-h/2,w,h)
    else if(h<32||w/h>1.55)chip(ui,k,-w/2,-h/2,w,h,n)
    else card(ui,k,-w/2,-h/2,w,h,n)
  },(w,h)=>deck(ui,0,0,h,w,true))
}

function desk(ui,g,y,h,frame,draw,placing){
  const {width:w,ctx,text,line,box,icon,hit,path}=ui
  const scene=frame.alarm&&alarmScene(ui,g)
  const alarm=scene&&!(scene.kind==='out'&&scene.age>435)
  const dark=!alarm?purple:scene.kind==='safe'?'#10584f':'#702944',compact=h<149
  const cx=w*.265,right=w*.724,cy=y+h*.51,cardH=Math.min(156,(h-(compact?48:65))*.92)
  ui.cardOrigin={x:cx,y:cy}
  ui.cardDest={x:right,y:cy}
  ui.slots.set('stock',{x:cx,y:cy,w:cardH*78/110,h:cardH})
  ui.slots.set('pile',{x:right,y:cy,w:cardH*.705,h:cardH})
  if(alarm||!ui.themeCloth)box(2,y,w-6,h,19,dark,ink,2,2)
  else ui.themeCloth(2,y,w-6,h,19,true)
  ctx.save()
  path(3,y+1,w-8,h-2,18);ctx.clip()
  for(const x of [cx,right]){
    ui.dot(x,cy,cardH*.66,'#ffffff0e')
    ui.dot(x,cy,cardH*.52,'#ffffff08')
    for(const sign of [-1,1]){
      const r=Math.min(cardH*.61,w*.18)
      icon('spark',x+sign*r,cy+sign*cardH*.25,compact?8:13,'#ffda77')
    }
  }
  ctx.restore()
  const msg=g.lastEvent?.type==='deal'?'同色为搭档 · 角标为手牌数':g.message
  text(msg,w/2,y+(compact?14:18),compact?12:14,alarm?'#ffdbb9':white,800,'center',w-23)
  deck(ui,cx,cy,cardH)

  const ty=y+h-(compact?11:15)
  text((draw?'下拉抽牌 · ':'牌堆 ')+frame.deck+' 张',cx,ty,compact?11:13,white,800,'center')
  const peek=frame.peek
  if(peek.length && g.phase==='play'){
    const width=Math.min(w*.41,158),rh=Math.min(40,(h-41)/3)
    for(const [i,k] of peek.entries()){
      const left=right-width/2,top=cy+(i-peek.length/2)*rh
      ui.slots.set('peek'+i,{x:right,y:top+rh/2-1,w:width,h:rh-2})
      if(frame.pending.has('peek'+i))continue
      preview(ui,k,i,left,top,width,rh-2)
    }
    text('炸弹 '+frame.danger+' 张 · 仅我方可见',right,ty,compact?11:12,mint,800,'center')
  }else{
    const event=g.lastEvent?.type
    const shown=cards[event]?event:event==='route'?'kit':null
    const bw=cardH*.705
    if(placing){
      ui.dot(right,cy,cardH*.4,'#18364b',mint,2)
      icon('check',right,cy,cardH*.46,mint)
    }else if(alarm){
      ctx.save()
      ctx.beginPath()
      ctx.rect(w*.5,y+(compact?22:30),w*.47,h-(compact?41:58))
      ctx.clip()
      drawAlarm(ui,scene,right,cy,Math.min(cardH*1.12,w*.37))
      ctx.restore()
    }else if(shown&&frame.shown)card(ui,shown,right-bw/2,cy-cardH/2,bw,cardH,1)
    else{
      const r=cardH*.406
      ui.dot(right,cy,r,'#5a4986','#9180c4',1.5)
      glyph(ui,'alarm',right,cy,cardH*.57)
    }
    if(g.phase==='route'){
      const pw=Math.min(58,bw*.75+14)
      const shield={x:right+bw*.4,y:cy+cardH*.38,w:pw,h:22}
      ui.slots.set('shield',shield)
      if(frame.shield!==false)chip(ui,'kit',shield.x-pw/2,shield.y-11,pw,22,1)
    }
    text('炸弹 '+frame.danger+' 张',right,ty,compact?11:13,'#ffd697',800,'center')
  }
  if(!compact)line([w/2,y+41,w/2,y+h-35],'#ffffff28',1)
}

// The partner's cards are grouped by skill so an entire hand fits even with
// all eight distinct cards. Only display these controls for seated players.
function partner(ui,g,a,y,h,cols,frame){
  const {width:w,box,text,hit,icon}=ui
  const other=seat(g,g.partnerId)
  const kinds=group(g.partnerHand)
  const name=other.name+(other.alive?'':' · 已出局')
  box(2,y,w-5,h,14,teamColor(g.team)+'70',null)
  icon('people',18,y+15,19)
  text('搭档 '+name,33,y+15,14,ink,900,'left',ui.offline?w-47:w-142)
  if(!ui.offline){
    box(w-100,y+4,92,25,12,purple,null)
    icon('signal',w-84,y+16,14,mint)
    text('队内信号',w-72,y+16,12,white,800)
    hit('队内信号',w-104,y,101,34,()=>a.open('teamSignal'))
  }
  if(!kinds.length)text(other.alive||ui.offline?'暂无手牌':'仍可互发信号',12,y+h-15,12,muted,600)
  const cw=Math.min(79,(w-18)/Math.min(kinds.length||1,cols))
  for(const [i,k] of kinds.entries()){
    const x=10+i%cols*cw,top=y+32+Math.floor(i/cols)*22
    const {at,n}=frame.place(g.partnerId,k,{x:x+(cw-4)/2,y:top+10,w:cw-4,h:20},count(g.partnerHand,k))
    if(n>0)chip(ui,k,at.x-at.w/2,at.y-at.h/2,at.w,at.h,n)
  }
}

function finish(ui,g,id,a){
  const {width:w,height,avatar,box,text,hit,icon}=ui
  const team=seat(g,g.winnerIds[0]).team
  const order=[team,...g.players.slice(0,g.players.length/2).map(p=>p.team).filter(v=>v!==team)]
  const won=g.winnerIds.includes(id)
  const compact=height<515
  const head=compact?81:120,row=clamp((height-head-56)/order.length,53,compact?71:87)
  box(2,3,w-6,head,18,purple,ink,2,2)
  const art=compact?67:Math.min(105,w*.28)
  ui.art('fuse',10,3+(head-art)/2,art,art,14)
  finale(ui,g,10,3+(head-art)/2,art)
  const x=(w+art+16)/2
  const title=teams[team-1]+(won?' · 我们赢了！':'获胜！')
  text(title,x,head*.39,compact?19:22,yellow,900,'center',w-art-31)
  const saves=g.players.reduce((n,p)=>n+p.saves,0)
  text('全场拆弹 '+saves+' 次',x,head*.71,13,white,700,'center',w-art-25)
  let y=head+15
  for(const n of order){
    const win=n===team
    box(2,y,w-5,row-6,13,win?'#ffe9a5':white,win?ink:'#ebe4d8',1.5)
    box(8,y+(row-33)/2,37,26,10,teamColor(n),null)
    text(teams[n-1],26,y+(row-6)/2,12,ink,900,'center')
    const step=(w-84)/2
    for(const [i,p] of g.players.filter(p=>p.team===n).entries()){
      const x=49+step*i,cy=y+(row-6)/2,size=Math.min(36,step*.29)
      avatar(p.avatar,x+size/2,cy,size,undefined,p.id)
      ui.seat(p.id,x+size/2,cy,size/2)
      hit('互动 '+p.name,x,y,step-4,row-6,()=>a.react(p.id))
      const tx=x+size+3
      text(p.id===id?'我':p.name,tx,cy-9,13,ink,800,'left',step-size-8)
      text('拆 '+p.saves+' · 救 '+p.helps,tx,cy+10,11,muted,600,'left',step-size-6)
    }
    if(win)icon('spark',w-23,y+(row-6)/2-12,15,yellow)
    text(win?'+1':'0',w-23,y+(row-6)/2+(win?7:0),16,win?'#15775e':muted,900,'center')
    y+=row
  }
  return y+3
}

function reason(g,k){
  if(k==='kit')return cards[k][2]
  if(g.toolsUsed>=2)return '技能已用完，请抽牌'
  if(k==='double'&&g.remaining!==1)return '先完成一次抽牌，才能使用连抽'
  if(k==='gift'&&!seat(g,g.partnerId).alive)return '搭档已出局，无法赠送'
  if(k==='gift'&&g.hand.length<2)return '还需要一张要送出的牌'
}

const routeSlots=['front','middle','back']
const routeNames=['牌顶','中间','牌底']

// Only the player returning a bomb has these private drop targets. Do not
// send pointer coordinates, highlights or a tentative position to the room.
function placeBomb(ui,c,y,h,use,refresh){
  const home=ui.slots.get('pile'),w=ui.width
  const cw=(w-29)/3
  const move=(px,py)=>{
    if(!c.placing)return
    const index=py>=y-7&&py<=y+h+6?routeSlots.findIndex((_,i)=>{
      const left=3+i*(cw+10)
      return px>=left&&px<=left+cw
    }):-1
    if(index>=0&&index!==c.placing.index)ui.sound?.('slide')
    c.placing={x:clamp(px,30,w-30),y:clamp(py-40,67,y-81),index}
    refresh()
  }
  const cancel=()=>{c.placing=null;refresh()}
  const size=clamp(home.h,54,w*.36)
  ui.drag?.('拖动炸弹放回',home.x-size/2,home.y-size/2,size,size,{
    silent:true,
    start(px,py){c.placing={};ui.sound?.('lift');move(px,py)},
    move,cancel,
    end(px,py){
      move(px,py)
      const slot=routeSlots[c.placing?.index]
      cancel()
      if(slot)use('route',{slot})
    }
  })
  if(!c.placing)return
  const {x,y:cy,index}=c.placing
  if(index>=0){
    ui.box(1+index*(cw+10),y-3,cw+4,h+6,13,null,purple,3)
  }
  ui.slots.set('bombPull',{x,y:cy,w:43,h:57})
  ui.dot(x,cy,28,purple,mint,2)
  glyph(ui,'alarm',x,cy,42)
}

function controls(ui,g,id,y,h,c,set,use,drawn){
  const {width:w,text,button}=ui
  const mine=actor(g)===id,alive=seat(g,id).alive
  const size=h<44?15:17
  if(!mine){
    // The turn already appears in the header. Only a private draw needs
    // an extra line, and a non-interactive note should not look tappable.
    if(alive&&drawn)text((g.lastEvent.id===id?'你':'搭档')+'抽到了「'+face(drawn)+'」',
      w/2,y+h/2,14,purple,800,'center',w-21)
    return
  }
  if(g.phase==='rescue'){
    const left=Math.floor(w*.36)
    button('放弃救援',3,y,left,h,()=>use('decline'),white,{size:14})
    button(g.canRescue?'拆弹救搭档':'没有拆弹牌',left+13,y,w-left-19,h,()=>use('rescue'),mint,
      {disabled:!g.canRescue,size})
  }else if(g.phase==='route'){
    const cw=(w-29)/3
    for(const [i,slot] of routeSlots.entries()){
      button(routeNames[i],3+i*(cw+10),y,cw,h,()=>use('route',{slot}),[coral,white,mint][i],{size})
    }
  }else if(c.tool){
    const left=Math.floor(w*.29)
    button('取消',3,y,left,h,()=>set(),white,{size})
    const gift=c.tool==='gift'
    const label=gift?c.card?'赠送'+face(c.card):'请选择要送的牌':'使用'+face(c.tool)
    button(label,left+13,y,w-left-19,h,()=>use(c.tool,gift?{card:c.card}:{}),tint(c.tool),{size,disabled:gift&&!c.card})
  }else button(g.remaining>1?'抽第 1 张':'抽一张',3,y,w-9,h,()=>use('draw'),yellow,{size})
}

export function fuse(ui,g,id,act,local,refresh,a){
  const {width:w,height,text,hit,box,button,icon}=ui
  ui.handPos=ui.cardOrigin=ui.cardDest=null
  if(g.phase==='ended')return finish(ui,g,id,a)
  const me=seat(g,id),mine=actor(g)===id
  const locked=!!local.hideFuse,privateView=!!me&&!locked
  const frame=fuseFrame(ui,g,id,privateView)
  const dealing=!!ui.motion?.deal
  const active=privateView&&mine&&g.phase==='play'
  const use=(type,extras={})=>act({type,...extras,seq:g.seq})
  if(local.fuse?.seq!==g.seq||locked)local.fuse={seq:g.seq}
  const c=local.fuse
  const set=(tool,card)=>{Object.assign(c,{tool,card});refresh()}
  const pick=k=>{
    if(!active)return a.toast(cards[k][2])
    if(c.tool==='gift'){
      if(k==='gift'&&count(g.hand,k)<2)return a.toast('请再选另一张牌')
      return set('gift',c.card===k?null:k)
    }
    const error=reason(g,k)
    if(error)return a.toast(error)
    set(c.tool===k?null:k)
  }
  // Keep action and rescue buttons in view on a 320×568 phone. Even the
  // largest possible hands need at most two rows, without horizontal scrolling.
  const small=height<620,n=g.players.length/2
  const vertical=w/n<90
  const cols=Math.max(5,Math.floor((w-13)/58))
  const tools=privateView?group(g.hand):[]
  const partnerCount=privateView?group(g.partnerHand).length:0
  const rows=tools.length>cols?2:1
  const clock=!!(ui.clock?.active&&ui.actionClock&&mine&&me?.alive&&(g.phase!=='rescue'||g.canRescue))
  // Move the hand hint and cover button into the free header space only
  // when the two hands and the timer would otherwise push controls offscreen.
  const standardCrew=vertical?(small?112:139):(small?96:124)
  const standardPartner=(small?56:61)+(partnerCount>cols?22:0)
  const minHand=rows===2?92:small?63:78
  // Header, hand label, action button, three gaps, countdown and bottom inset.
  const fixed=small?35+37+42+21+41+6:45+46+49+33+47+6
  const dense=clock&&!locked&&height<fixed+standardCrew+standardPartner+minHand+103
  const oneLine=dense&&height<514
  const tiny=oneLine&&rows===2&&height<490
  const head=dense?33:small?35:45
  const crew=tiny?87:dense&&vertical?101:standardCrew
  const tight=small&&rows===2&&partnerCount>cols
  const bar=dense?10:tight?34:small?37:46,buttonH=dense?40:small?42:49
  const partnerH=oneLine?56:standardPartner
  const gap=dense||tight?4:small?7:11
  const clockH=clock?(dense?32:small?36:40):0
  const reserve=clock?clockH+(small||dense?5:7):0
  const room=height-head-crew-bar-buttonH-partnerH-3*gap-6-reserve
  const handH=rows===2?clamp(room-108,tiny?86:92,small?102:144):(dense?clamp(room-103,54,63):small?63:clamp(height*.122,78,111))
  const tableH=clamp(room-handH,tiny?84:103,302)
  const tip=c.placing?.index>=0?'松手放到'+routeNames[c.placing.index]:
    mine&&g.phase==='route'?'拖炸弹到下方或点选 · 位置保密':
    mine&&g.phase==='rescue'?g.canRescue?'上拖拆弹牌救搭档':'没有拆弹牌，无法救援':
    c.tool==='gift'?'再选一张牌送给搭档':c.tool?cards[c.tool][2]:
    !me?.alive?ui.offline?'已出局 · 为搭档加油':'已出局 · 可给搭档发信号':
    dealing?'发牌中 · 已收到 '+frame.count(me)+' 张':active?
      g.toolsUsed>=2?'已用完技能，请抽牌':'上拖使用 · 还可用 '+(2-g.toolsUsed)+' 张技能牌':
      '我的手牌 · 点牌看用法'
  const cover=(y,h)=>{
    box(w-62,y+h/2-13,58,26,12,'#eae5f6',null)
    text('盖牌',w-33,y+h/2,13,purple,800,'center')
    hit('盖住手牌',w-66,y,65,h,()=>{local.hideFuse=true;set()})
  }
  header(ui,g,id,0,head,clock,dense&&tip,cover)
  roster(ui,g,id,a,head,crew,vertical,frame)
  let y=head+crew+gap
  const draw=active&&!dealing&&!c.tool?()=>use('draw'):null
  desk(ui,g,y,tableH,frame,draw,c.placing)
  const pull=draw&&pullDeck(ui,c,'抽牌堆',ui.slots.get('stock'),draw,refresh)
  y+=tableH+gap
  if(!me){
    text('观战中 · 手牌与队内情报不可见',w/2,y+26,14,muted,700,'center')
    flights(ui,frame)
    return y+58
  }
  if(locked){
    box(3,y,w-7,65,13,'#eae5f6',null)
    icon('people',w/2-82,y+32,22,purple)
    text('双方手牌和情报已盖住',w/2+16,y+32,14,purple,800,'center')
    if(clock)ui.actionClock(4,y+71,w-11,clockH)
    button('查看我的手牌',4,y+76+reserve,w-11,46,()=>{local.hideFuse=false;refresh()},mint)
    flights(ui,frame)
    return y+132+reserve
  }
  partner(ui,g,a,y,partnerH,oneLine?8:cols,frame)
  y+=partnerH
  if(!dense){
    text(tip,5,y+bar/2,small?12:14,ink,800,'left',w-72)
    cover(y,bar)
  }
  y+=bar
  ui.handPos={x:w/2,y:y+handH/2}
  const perRow=Math.max(1,Math.ceil(tools.length/rows))
  const step=Math.min((w-2)/perRow,handH/rows*.82+14)
  const ch=(handH-(rows-1)*7)/rows
  if(!tools.length){
    box(3,y,w-8,handH,14,'#f2eddf',null)
    text(me.alive?'暂无手牌':'关注搭档手牌，帮忙判断下一步',w/2,y+handH/2,14,muted,700,'center',w-22)
  }
  let raised
  for(const [i,k] of tools.entries()){
    const row=Math.floor(i/perRow),size=Math.min(perRow,tools.length-row*perRow)
    const selected=k===c.tool||k===c.card
    const target={x:w/2+(i%perRow-size*.5)*step+(step-1)/2,y:y+row*(ch+7)+ch/2-selectionLift(ui,c,k,selected?6:0),w:step-7,h:ch}
    const {at,n}=frame.place(id,k,target,count(g.hand,k))
    if(n<1)continue
    const x=at.x-at.w/2,cy=at.y-at.h/2
    const pose=carriedPose(ui,c,k,at)
    if(pose){
      ui.slots.set('carry:'+id+':'+k,pose)
      if(n>1)card(ui,k,x,cy,at.w,at.h,n-1)
      raised=()=>paintCard(ui,pose,(cw,ch)=>card(ui,k,-cw/2,-ch/2,cw,ch,1))
    }else{
      card(ui,k,x,cy,at.w,at.h,n,selected)
      if(selected)ui.dot(x+6,cy+6,6,purple,white,1.5)
      if(selected)icon('check',x+6,cy+6,10,white)
    }
    const label='手牌 '+face(k),tap=()=>pick(k)
    hit(label,x-2,cy-2,at.w+5,at.h+5,tap)
    if(k==='kit'&&mine&&g.phase==='rescue'&&g.canRescue){
      grab(ui,c,k,at,{label,tap,refresh,verb:'救搭档',release(){use('rescue');return true}})
    }else if(active&&c.tool!=='gift'&&!reason(g,k)){
      const direct=k!=='gift'
      grab(ui,c,k,at,{label,tap,refresh,verb:direct?'使用':'选牌',release(){
        if(direct)use(k)
        else set(k)
        return direct
      }})
    }
  }
  y+=handH+gap
  if(clock){
    const spent=g.phase==='play'&&g.toolsUsed>=2
    ui.actionClock(3,y,w-9,clockH,spent?{label:g.remaining>1?'先抽第 1 张':'请抽牌'}:undefined)
    y+=reserve
  }
  if(!dealing)controls(ui,g,id,y,buttonH,c,set,use,frame.drawn)
  flights(ui,frame)
  raised?.()
  if(pull)paintCard(ui,pull,(width,height)=>deck(ui,0,0,height,width,true))
  if(mine&&g.phase==='route')placeBomb(ui,c,y,buttonH,use,refresh)
  return y+buttonH+6
}
