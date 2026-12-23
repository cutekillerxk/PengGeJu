import {ink,white,muted,yellow} from './draw.js'
import {cup,die,liftCup} from './dice-art.js'
import {minimum,diceTotal,matches} from '../server/games/dice-rules.js'
import {raceNudgeTarget} from '../server/reaction-types.js'

export const diceRules=[
  '每人一盅 5 颗骰子，玩 3 轮。每轮自动摇好，左右拖动可晃盅，按住「看骰」偷看自己的点数，松手即隐藏。',
  '猜全桌至少有几颗同一点数。起叫比人数多 1 颗起，顺时针加叫。比如上家叫 4 颗 3 点，你可以叫 4 颗 4 点，或 5 颗任意点。',
  '1 点能当任意点。有人叫过 1 点后，这一轮的 1 点就只算 1 点。',
  '不信上家就点「开！」挑战，同时亮出自己的盅。每次叫点限时 20 秒，超时自动挑战，无人叫过则自动起叫。',
  '其他人点「开！」或上滑自己的盅，金色骰子实时计入。7 秒后自动补开，开齐立即结算。凑够上家叫的颗数，上家赢，否则挑战者赢。',
  '开盅双方赢家 +1，输家 −1，其他人不变。下轮让出手最少的人起叫，并列时从上轮起叫者的下家顺时针选。',
  '3 轮后总分最高者各记 1 场胜利，全桌 0 分算平局。'
]

const mint='#a0efda', green='#0f624e', rose='#a62842', gold='#ffe18a'
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x))
const signed=n=>n>0?'+'+n:String(n)
const cupHeight=row=>Math.min(94,row-4)
const seat=(g,id)=>g.players.find(p=>p.id===id)
const name=(g,target,id,limit=Infinity)=>{
  if(id===target)return '你'
  const value=seat(g,target).name
  const chars=[...value]
  return chars.length<=limit?value:chars.slice(0,limit-2).join('')+'…'+chars[chars.length-1]
}
const called=b=>b.count+' 颗 '+b.face+' 点'
const wildText=g=>g.wild?'1 点万能':'1 只算 1'
const counted=(g,v)=>matches(v,g.bid.face,g.wild)

function cloth(ui,h){
  if(ui.themeCloth)ui.themeCloth(3,3,ui.width-7,h-8,22,true)
  else ui.box(3,3,ui.width-7,h-8,22,green,ink,2,3)
}

function seats(ui,g,id,a,row,state){
  const {width:w,avatar,text,box,hit}=ui
  const rows=g.players.length<=4?1:2, cols=Math.ceil(g.players.length/rows)
  const size=clamp(row-25,30,Math.min(47,(w-22)/cols-36))
  g.players.forEach((p,i)=>{
    const count=i<cols?cols:g.players.length-cols
    const width=Math.min(107,(w-22)/count)
    const x=w/2+((i%cols)-(count-1)/2)*width
    const y=41+Math.floor(i/cols)*row
    const mine=p.id===id, active=p.id===g.turnId, caller=p.id===g.bid?.id
    const cy=y+size/2+3,r=size/2
    if(caller)state.origin={x,y:cy}
    if(active)ui.dot(x,cy,r+3,yellow)
    avatar(p.avatar,x,cy,size,undefined,p.id)
    ui.seat(p.id,x,cy,r)
    const sx=x+r+5
    box(sx-11,cy+r-12,23,16,8,active?yellow:caller?mint:white,ink,1.1)
    text(signed(p.points),sx+.5,cy+r-4,11,ink,800,'center')
    text(mine?'我':p.name,x,y+size+16,12,active?gold:caller?mint:white,800,'center',width-3)
    if(ui.allowReact)hit('互动 '+p.name,x-width/2,y,width,row,()=>a.react(p.id))
  })
  return 41+rows*row
}

function announcement(ui,g,id,y,h,state){
  const {width:w,box,text}=ui,cx=w/2,cy=y+h/2
  const bw=Math.min(294,w-40)
  const b=g.bid
  box(cx-bw/2,y+2,bw,h-4,(h-4)/2,'#10152b73',null)
  if(!b){
    text('至少叫 '+minimum(g,1)+' 颗 · 任选点数',cx,cy,h<46?15:18,white,800,'center')
    return
  }
  const label=name(g,b.id,id,Math.min(6,Math.floor((bw-149)/14)-2))
  const x=cx-62+Math.min(61,([...label].length+3)*7)
  text(label+' 叫了',x-5,cy,14,white,700,'right',bw-141)
  text(called(b),x+5,cy,h<46?17:19,gold,900,'left',85)
  const t=ui.lowFx||ui.reducedMotion||!state.origin?1:clamp((Date.now()-state.calledAt)/320,0,1)
  if(t<1)ui.animating=true
  const k=(1-t)**2,hop=Math.sin(Math.PI*t),dx=x+108
  const px=dx+(state.origin.x-dx)*k,py=cy+(state.origin.y-cy)*k-hop*26
  if(t<1){
    // The call starts at the bidder and lands beside the permanent label.
    box(px-42,py-12,31,24,11,gold,ink,1.3)
    text(b.count,px-27,py,15,ink,900,'center')
  }
  die(ui,px,py,(h<46?21:26)+hop*6,b.face,{angle:.1-hop*.36})
}

// The server already rolled this cup. Moving it cannot cause a reroll or
// send other players a clue about whether the local player has peeked.
function gestures(ui,local,state,refresh,y,h,key){
  const {width:w,drag,hit,sound}=ui
  let origin,lastSoundX
  const finish=()=>{
    local.peek=false
    state.sway=0
    refresh()
  }
  const continues=next=>next.match===key&&next.round===state.round&&next.phase==='bid'
  const hold=()=>{
    state.shake=null
    state.peekAt=Date.now()
    state.keyboard=false
    local.peek=true
    sound?.('lift')
    refresh()
  }
  const shake=()=>{
    state.shake=Date.now()
    state.sway=0
    if(!state.rattled||Date.now()-state.rattled>=220)sound?.('rattle')
    refresh()
  }
  const x=w/2-Math.min(113,w*.32), width=w-2*x
  const peekLabel='按住看骰'
  hit(peekLabel,x,y+h-55,width,44,()=>{
    // Native keyboard buttons have no hold event. Cover again automatically.
    hold()
    state.keyboard=true
    setTimeout(refresh,1810)
  })
  drag?.(peekLabel,x,y+h-55,width,44,{
    silent:true,continues,start:hold,move(){},cancel:finish,end:finish
  })
  const cupX=w/2-Math.min(110,(h-54)*.65)
  hit('摇骰盅',cupX,y,w-2*cupX,h-55,shake)
  drag?.('摇骰盅',cupX,y,w-2*cupX,h-55,{
    silent:true,continues,
    start(px){origin=lastSoundX=px;state.shake=null;state.sway=0;local.peek=false;refresh()},
    move(px){
      state.sway=clamp((px-origin)*.55,-24,24)
      if(Math.abs(px-lastSoundX)>24&&(!state.rattled||Date.now()-state.rattled>=220)){
        state.rattled=Date.now()
        lastSoundX=px
        sound?.('rattle')
      }
      refresh()
    },
    cancel:finish,end:shake
  })
}

function tray(ui,g,local,state,refresh,y,h){
  const {width:w,box,text,icon,ctx}=ui
  const now=Date.now(),cx=w/2
  const hint=g.mine&&h>172
  const height=h-55-(hint?24:0)
  const size=Math.min(172,height*.81)
  const cy=y+height*.5
  const open=g.mine&&local.peek
  if(g.mine)gestures(ui,local,state,refresh,y,h,g.match)
  if(open){
    const t=ui.lowFx||ui.reducedMotion?1:clamp((now-state.peekAt)/165,0,1)
    if(t<1)ui.animating=true
    const step=Math.min(78,(w-44)/5,height*.76)
    g.mine.forEach((face,i)=>{
      const rise=(1-t)**2
      const x=cx+(i-2)*step*(1-rise*.63)
      const selected=g.bid&&counted(g,face)
      die(ui,x,cy-8*rise,step*(.72-.33*rise),face,{
        angle:(i%2?.07:-.07)+rise*.12,tilt:.16+rise*.14,selected
      })
    })
    if(t<1)liftCup(ui,cx,cy,size/.83,t)
  }else{
    const t=state.shake==null||ui.lowFx||ui.reducedMotion?1:clamp((now-state.shake)/690,0,1)
    const wave=t<1?Math.sin(t*20)*Math.sqrt(1-t):0
    if(t<1)ui.animating=true
    const angle=ui.reducedMotion?0:state.sway+wave*19
    cup(ui,cx,cy,size,angle,Math.abs(angle)*.42)
    if(!ui.lowFx)for(const sign of [-1,1]){
      const x=cx+sign*Math.min(w*.35,size*.73)
      icon('spark',x,cy-size*.11*sign,13+Math.abs(wave)*7,gold)
      ui.dot(x+sign*12,cy-size*.11*sign+13,2.2,white)
    }
  }
  if(!g.mine){
    text('观战中 · 开盅后看全桌骰子',cx,y+h-34,14,white,700,'center')
    return
  }
  if(hint){
    const label=!open?'左右拖动，摇一摇':g.bid?
      '按当前叫法，你有 '+g.mine.filter(v=>counted(g,v)).length+' 颗':'只有你能看见'
    text(label,cx,y+h-73,13,mint,700,'center')
  }
  const width=Math.min(226,w*.64), label=open?'松手盖回':'按住看骰'
  box(cx-width/2,y+h-53,width,38,19,open?gold:'#12203bcc',open?ink:'#fff4cb9c',1.4)
  text(label,cx,y+h-34,15,open?ink:white,800,'center')
}

function stepper(ui,x,y,delta,disabled,change) {
  const {box,line,hit}=ui
  const label=delta>0?'增加颗数':'减少颗数'
  const color=disabled?'#d6d3cc':ink
  box(x-20,y-18,40,36,12,disabled?'#eeece4':ui.down===label?gold:white,color,1.5)
  line([x-7,y,x+7,y],color,2.5)
  if(delta>0)line([x,y-7,x,y+7],color,2.5)
  if(!disabled)hit(label,x-22,y-21,44,42,()=>change(delta))
}

function openButton(ui,label,x,y,w,h,open){
  const down=ui.down===label,cy=y+h/2+(down?2:0)
  ui.hit(label,x,y,w,h,open)
  ui.box(x,cy-h/2,w,h,15,down?'#ae213b':'#e73449',ink,2,down?0:3)
  ui.text('开！',x+w/2+4,cy,h*.55,white,900,'center',w-8,.5)
  for(const side of [-1,1]){
    const left=x+w/2+side*Math.min(w*.37,63)
    ui.line([left+side*4,cy-7,left,cy,left+side*4,cy+7],gold,3)
  }
}

function controls(ui,g,act,state,refresh,y,h){
  const {width:w,button,text,box,hit}=ui
  const max=diceTotal(g), min=minimum(g,6), small=h<218
  const {face,count}=state
  const bottom=y+h-(small?46:56)
  const split=Math.round((w-10)*.37)
  ui.actionClock(4,y,w-9,small?33:38)
  const open=()=>act({type:'challenge',round:g.round})
  if(min>max){
    text('已经叫到最大，只能开盅',w/2,y+h*.45,16,ink,800,'center')
    openButton(ui,'开盅',4,bottom,w-10,44,open)
    return
  }
  const update=delta=>{
    state.count=clamp(count+delta,min,max)
    if(state.count<minimum(g,face))state.face=g.bid.face+1
    refresh()
  }
  const cy=y+(small?59:73)
  stepper(ui,25,cy,-1,count===min,update)
  text(count+' 颗',80,cy,20,ink,900,'center')
  stepper(ui,135,cy,1,count===max,update)
  // The total is already above the cup. Explain only a bidding constraint
  // or the consequence of choosing 1, including the final possible raise.
  const hint=face===1&&g.wild?'叫 1 后取消万能':
    g.bid&&g.bid.count===max?'只能提高点数':
    g.bid&&count===g.bid.count?'点数不升，加 1 颗':''
  if(hint)text(hint,w-6,cy,13,face===1&&g.wild?rose:muted,700,'right',w-167)
  const step=(w-5)/6, size=small?28:Math.min(35,step*.59)
  const top=cy+(small?24:29), height=bottom-top-8
  for(let i=1;i<=6;i++){
    const x=4+(i-1)*step, cx=x+(step-5)/2, dy=top+height/2
    const chosen=face===i, disabled=minimum(g,i)>max
    if(chosen)box(x,top,step-5,height,14,ink,null)
    ui.ctx.save()
    if(disabled)ui.ctx.globalAlpha*=.37
    die(ui,cx,dy-1,size,i,{selected:chosen,flat:true})
    ui.ctx.restore()
    if(!disabled)hit('选择 '+i+' 点',x-2,top,step-1,height,()=>{
      state.face=i
      state.count=Math.max(count,minimum(g,i))
      refresh()
    })
  }
  if(g.bid)openButton(ui,'开盅',4,bottom,split-4,small?42:47,open)
  const x=g.bid?split+10:4
  button('叫 '+called(state),x,bottom,w-6-x,small?42:47,
    ()=>act({type:'bid',round:g.round,count,face}),yellow)
}

function waiting(ui,g,id,y){
  const {width:w,text,box}=ui
  box(4,y,w-9,42,14,'#dff5ee',null)
  text('轮到 '+name(g,g.turnId,id),16,y+21,15,green,800,'left',w-92)
  text(Math.max(0,Math.ceil((g.deadline-ui.now)/1000))+' 秒',w-18,y+21,15,green,800,'right')
  y+=54
  // The current bid stays on the felt. List only earlier calls here.
  const calls=g.players.filter(p=>p.lastBid&&p.id!==g.bid?.id)
  if(!calls.length){
    if(g.round===1&&g.mine)text(g.bid?'开盅时，够数就算叫家赢':'起叫后，可以加叫或开盅',w/2,y+16,14,muted,700,'center')
    return y+36
  }
  text('此前叫点',6,y+10,13,muted,700)
  const cols=w>365&&calls.length>4?3:2
  const width=(w-7)/cols
  calls.forEach((p,i)=>{
    const x=4+(i%cols)*width, cy=y+38+Math.floor(i/cols)*30
    box(x,cy-13,width-4,26,9,white,null)
    text(name(g,p.id,id),x+7,cy,12,ink,800,'left',width-83)
    text(called(p.lastBid),x+width-12,cy,12,green,800,'right')
  })
  return y+26+Math.ceil(calls.length/cols)*30
}

function tally(ui,g,id,t){
  const {width:w,box,text}=ui
  const {winnerId,challengerId,actual}=g.result
  const end=g.phase==='ended'
  const won=g.winnerIds.includes(id)
  const seconds=Math.max(0,Math.ceil((g.deadline-ui.now)/1000))
  const title=end?won?'你赢了！':g.winnerIds.length?'三轮总成绩':'全桌打平':'第 '+g.round+' 轮开盅'
  const delta=actual-g.bid.count
  const verdict=delta===0?'刚好够':delta>0?'多 '+delta+' 颗':'差 '+(-delta)+' 颗'
  const bw=Math.min(134,w*.34),cx=w-20-bw/2
  const roomy=ui.height>=204+g.players.length*43
  const h=roomy?168:144
  cloth(ui,h)
  text(title,20,28,18,gold,900)
  text(end?'3 轮结束':seconds+' 秒后下一轮',w-20,28,13,white,750,'right')
  die(ui,43,74,33,g.bid.face,{angle:-.1,selected:true})
  text(name(g,g.bid.id,id,w<344?4:6)+' 叫了',71,60,13,white,700,'left',w-bw-100)
  text(called(g.bid),71,84,w<340?17:20,gold,900)
  box(cx-bw/2,46,bw,56,15,delta<0?'#ffd2be':mint,null)
  text('实际 '+actual+' 颗',cx,63,w<340?16:18,ink,900,'center')
  text(verdict,cx,87,13,delta<0?rose:green,800,'center')
  if(roomy){
    // A notch marks the bid, even when the count falls short.
    const step=(w-46)/diceTotal(g),marker=23+step*g.bid.count
    for(let i=0;i<diceTotal(g);i++){
      box(23+i*step,113,step-1.5,7,2,i<actual?gold:'#ffffff38',null)
    }
    ui.line([marker,109,marker,124],ink,4)
    ui.line([marker,109,marker,124],white,2)
  }
  const enough=winnerId===g.bid.id
  const outcome=enough?'叫家赢':'质疑成功'
  text(name(g,challengerId,id,5)+' 开盅 · '+outcome+' · '+wildText(g),w/2,h-27,13,white,700,'center',w-35)
  if(t<1){
    const k=Math.sin(Math.PI*t)
    ui.icon('spark',cx+bw/2-5,51,19*k,gold)
    ui.icon('spark',cx-bw/2+5,97,13*k,white)
  }
  return h
}

function openingHeader(ui,g,id,state){
  const {width:w,text,box}=ui
  const {bid,openCount:count}=g
  const roomy=ui.height>=610&&w>=320
  const h=roomy?168:ui.height<570?103:122
  cloth(ui,h)
  const done=g.players.filter(p=>p.opened).length
  if(state.done!==done){
    state.done=done
    state.bump=Date.now()
  }
  const t=ui.lowFx||ui.reducedMotion?1:clamp((Date.now()-state.bump)/290,0,1)
  if(t<1)ui.animating=true
  const rise=Math.sin(t*Math.PI)
  text(name(g,g.challengerId,id,5)+' 开盅',18,23,16,gold,900,'left',w-140)
  text('已开 '+done+' / '+g.players.length+' 盅',w-18,23,13,white,800,'right')
  const y=roomy?79:h/2+5
  die(ui,roomy?47:33,y,roomy?39:26,bid.face,{angle:-.09})
  if(roomy){
    text(name(g,bid.id,id,6)+' 叫了',80,y-15,13,white,700,'left',w-238)
    text(called(bid),80,y+11,19,gold,900)
    const needed=bid.count-count
    text('已中 '+count+' 颗',w-21,y-7,25+rise*3,gold,900,'right')
    text(needed>0?'还差 '+needed+' 颗':'已经够数',w-21,y+21,14,mint,800,'right')
  }else{
    text(called(bid),55,y,16,white,800)
    text('已中 '+count+' 颗',w-18,y,21+rise*3,gold,900,'right')
  }
  if(t<1){
    ui.icon('spark',w-19,y-17-rise*7,rise*17,gold)
    ui.icon('spark',w-113,y+17+rise*4,rise*13,white)
  }
  const end=w-22,step=(end-21)/diceTotal(g),marker=21+step*bid.count
  for(let i=0;i<diceTotal(g);i++){
    box(21+i*step,h-26,step-1.5,8,2,i<count?gold:'#ffffff38',null)
  }
  ui.line([marker,h-31,marker,h-13],ink,5)
  ui.line([marker,h-31,marker,h-13],white,2.5)
  return h
}

function openGesture(ui,g,id,state,act,refresh,x,cy,w,h){
  const label='上滑开盅'
  const area=[x,cy-h/2,w,h]
  const open=()=>act({type:'open',round:g.round})
  const reset=()=>{state.lift=0;refresh()}
  let from
  ui.hit(label,...area,open)
  ui.drag?.(label,...area,{
    silent:true,
    continues:next=>next?.match===g.match&&next.round===g.round&&next.phase==='uncup'&&!seat(next,id)?.opened,
    start(x,y){from={x,y};state.lift=.1;ui.sound?.('lift');refresh()},
    move(x,y){state.lift=clamp((from.y-y)/56,.1,.68);refresh()},
    cancel:reset,
    end(x,y){
      if(from.y-y>=18||Math.hypot(x-from.x,y-from.y)<9)open()
      else reset()
    }
  })
}

function openingControls(ui,g,id,a,room,state,act,refresh,y){
  const {width:w,text}=ui
  const me=seat(g,id)
  if(me&&!me.opened){
    ui.actionClock(4,y,w-9,34)
    openButton(ui,'开！',4,y+40,w-10,48,()=>act({type:'open',round:g.round}))
    return y+92
  }
  const pending=g.players.filter(p=>!p.opened)
  const remaining=Math.max(0,Math.ceil((g.deadline-ui.now)/1000))
  const target=me&&room&&!ui.quiet&&!state.urged&&pending.find(p=>raceNudgeTarget(room,id,p.id,ui.now))
  const waiting=pending.length===1?name(g,pending[0].id,id,6):pending.length+' 人'
  text('等 '+waiting+' 开盅 · '+remaining+' 秒',w/2,y+17,15,ink,800,'center',w-15)
  if(target){
    ui.button('催一催 '+target.name,5,y+40,w-12,44,()=>{
      if(state.urged)return
      state.urged=true
      a.send({type:'nudge',targetId:target.id,serial:room.serial,decision:g.decision})
      refresh()
    },mint)
  }else if(state.urged){
    text('已经提醒过啦',w/2,y+58,14,muted,700,'center')
  }
  return y+92
}

function reveal(ui,g,id,a,state,room,act,refresh){
  const {width:w,box,text,avatar,hit}=ui
  const {winnerId,actual}=g.result||{}
  const opening=g.phase==='uncup'
  const end=g.phase==='ended'
  const now=Date.now(),still=ui.lowFx||ui.reducedMotion
  const t=still||opening?1:clamp((now-state.revealedAt)/520,0,1)
  if(t<1)ui.animating=true
  const top=(opening?openingHeader(ui,g,id,state):tally(ui,g,id,t))+(opening?25:32)
  const rows=end?[...g.players].sort((a,b)=>b.points-a.points):g.players
  const row=clamp((ui.height-top-(opening?96:0))/rows.length,opening?33:41,end?82:116)
  const step=clamp((w-157)/5,26,Math.min(54,row*.78))
  const size=step*.77,left=w-69-step*5
  const wilds=!opening&&g.wild?rows.reduce((n,p)=>n+p.dice.filter(v=>v===1).length,0):0
  text('玩家',7,top-14,12,muted,800)
  const legend=opening?'金色计入 · '+wildText(g):wilds?g.bid.face+' 点 ×'+(actual-wilds)+' + 万能 ×'+wilds:'金色计入'
  text(legend,left+step*2.5,top-14,12,muted,800,'center')
  text('总分',w-9,top-14,12,muted,800,'right')
  for(const [i,p] of rows.entries()){
    const cy=top+row*(i+.5)
    const best=end&&g.winnerIds.includes(p.id), win=p.id===winnerId
    const delta=win?'+1':p.id===g.result?.loserId?'−1':''
    const mine=p.id===id,ready=mine&&opening&&!p.dice
    box(3,cy-row/2+3,w-7,row-6,12,best||ready?'#ffebad':win?'#d8f7ec':white,best||ready?'#e9b747':win?'#6cccb0':'#e3e1e7',1)
    const r=Math.min(17,(row-12)/2)
    avatar(p.avatar,24,cy,r*2,best||win?'happy':undefined,p.id)
    ui.seat(p.id,24,cy,r)
    const label=p.id===id?'我':p.name
    text(label,45,cy-(delta||best?8:0),13,ink,800,'left',left-48)
    text(best?'优胜':delta?'本轮 '+delta:'',45,cy+8,11,win?green:delta?rose:muted,800,'left',left-44)
    if(ui.allowReact&&!ready)hit('互动 '+p.name,4,cy-row/2+3,left,row-6,()=>a.react(p.id))
    text(signed(p.points),w-12,cy,16,ink,900,'right')
    const center=left+step*2.5
    if(!p.dice){
      liftCup(ui,center-(ready?32:0),cy,cupHeight(row),ready&&!still?state.lift||0:0)
      if(ready){
        text('↑ 上滑',center+34,cy,14,rose,900,'center')
        openGesture(ui,g,id,state,act,refresh,4,cy,w-8,row)
      }
      continue
    }
    const n=p.dice.filter(v=>counted(g,v)).length
    // Each seat lifts exactly once, even if the last lift also scores.
    const index=g.players.indexOf(p)
    state.lifts[index]??=now
    const progress=still?1:clamp((now-state.lifts[index])/320,0,1)
    if(progress<1)ui.animating=true
    for(const [j,v] of p.dice.entries()){
      const roll=clamp((progress-.04*Math.abs(j-2))/.91,0,1)
      if(!roll)continue
      const spread=1-(1-roll)**3
      const selected=counted(g,v)
      const hop=Math.sin(Math.PI*roll)
      const x=center+(j-2)*step*spread
      die(ui,x,cy-4*hop,size*(.4+.6*spread),v,{
        angle:(j-2)*(1-spread)*.64,tilt:.11,selected,dim:!selected,flat:size<23
      })
    }
    if(progress<.68){
      const lifted=mine?state.lift||0:0
      const k=progress/.68
      liftCup(ui,center-(mine&&p.id!==(g.challengerId??g.result?.challengerId)?32*(1-k):0),
        cy,cupHeight(row),lifted+(1-lifted)*k)
    }
    box(w-65,cy-11,29,22,10,n?gold:'#edecf1',null)
    text('×'+n,w-50,cy,12,n?ink:muted,800,'center')
  }
  if(opening)return openingControls(ui,g,id,a,room,state,act,refresh,top+row*rows.length+4)
  return top+row*rows.length
}

export function dice(ui,g,id,act,local,refresh,a,room){
  const {width:w,text}=ui
  if(local.cup?.round!==g.round||local.cup?.match!==g.match){
    local.cup={round:g.round,match:g.match,shake:g.bid?null:Date.now(),sway:0,lifts:[]}
    local.peek=false
  }
  const state=local.cup
  if(g.result||g.phase==='uncup'){
    local.peek=false
    if(g.result)state.revealedAt??=Date.now()
    return reveal(ui,g,id,a,state,room,act,refresh)
  }
  if(g.bid&&state.bidKey!==called(g.bid)){
    state.bidKey=called(g.bid)
    state.calledAt=Date.now()
  }
  if(state.keyboard&&Date.now()-state.peekAt>1800)local.peek=false
  if(state.turn!==g.turnId){
    state.turn=g.turnId
    state.face=g.bid&&g.bid.face<6?g.bid.face+1:2
    state.count=minimum(g,state.face)
  }
  const rows=g.players.length<=4?1:2
  const row=clamp((ui.height-310)/4,52,79)
  const h=clamp(ui.height*.35,202,245)
  const table=clamp(ui.height-h-12,196+rows*row,474+rows*row)
  cloth(ui,table)
  text('第 '+g.round+' / '+g.total+' 轮',22,24,14,gold,800)
  text('全桌 '+diceTotal(g)+' 颗',w/2,24,13,white,700,'center')
  text(wildText(g),w-22,24,13,g.wild?mint:gold,800,'right')
  const y=seats(ui,g,id,a,row,state)
  const bar=clamp((table-y)*.21,40,58)
  announcement(ui,g,id,y,bar,state)
  tray(ui,g,local,state,refresh,y+bar,table-y-bar)
  if(g.turnId!==id)return waiting(ui,g,id,table+7)
  controls(ui,g,act,state,refresh,table+7,h)
  return table+7+h
}
