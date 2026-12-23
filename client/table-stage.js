import {ink,white,yellow} from './draw.js'

const clamp=t=>Math.min(1,Math.max(0,t))
const muted=(s,ui)=>s.online===false||s.modal||s.reducedMotion||ui.reducedMotion||
  (typeof ENABLE_FUSE==='undefined'||ENABLE_FUSE)&&s.local?.hideFuse||
  (typeof ENABLE_POKER==='undefined'||ENABLE_POKER)&&s.local?.hidePoker||
  (typeof ENABLE_DDZ==='undefined'||ENABLE_DDZ)&&s.local?.hideDdz||
  (typeof ENABLE_UNO==='undefined'||ENABLE_UNO)&&s.local?.hideUno

export function clearStage(ui){
  ui.stage=[]
  ui.potPoint=null
}

// Keep geometry in the renderer. A transition retains public amounts, seat IDs
// and time only, so it follows scrolling and cannot carry a hand into a replay.
export function stageChange(ui,s,prev,room,now,skip=false){
  const g=room.game,old=prev?.game
  if(skip||muted(s,ui)||!prev||prev.code!==room.code||prev.gameId!==room.gameId||
     room.serial!==prev.serial||!!g!==!!old||g?.voided||old?.match!==g?.match){
    clearStage(ui)
    return
  }
  const queue=ui.stage=(ui.stage||[]).filter(e=>e.until>now)
  function add(kind,id,duration,delay=0,amount=0){
    const at=now+delay
    queue.push({kind,id,at,until:at+duration,amount})
    if(queue.length>18)queue.shift()
  }
  if(!g){
    let cue
    for(const p of room.players){
      if(!p.online||p.bot)continue
      const before=prev.players.find(row=>row.id===p.id)
      const join=!before||p.seated&&!before.seated
      if(!join&&!(before.online&&p.ready&&!before.ready&&p.seated))continue
      add(join?'join':'ready',p.id,680)
      if(!s.quiet)cue=join?'welcome':'ready'
    }
    return cue
  }
  if(old.phase==='ended'||old.handNumber!==g.handNumber||old.redeals!==g.redeals)return
  if(g.decision!==old.decision&&g.decision!==old.decision+1){
    clearStage(ui)
    return
  }
  if((typeof ENABLE_POKER==='undefined'||ENABLE_POKER)&&room.gameId==='poker'){
    let collected=false
    for(const p of g.players){
      const before=old.players.find(v=>v.id===p.id)
      const sum=p.total-before?.total
      if(sum>0&&Number.isSafeInteger(sum)){
        const shove=p.allIn&&!before?.allIn
        add(shove?'shove':'bet',p.id,shove?610:460,0,sum)
        collected=true
      }
    }
    if(g.phase==='ended'){
      for(const [i,p] of g.winners.entries()){
        if(p.amount>0)add('pot',p.id,630,((g.board?.length>old.board?.length)?840:collected?440:0)+Math.min(180,45*i),p.amount)
      }
    }
  }
  if((typeof ENABLE_FUSE==='undefined'||ENABLE_FUSE)&&room.gameId==='fuse'&&g.seq===old.seq+1){
    const out=g.players.find(p=>!p.alive&&old.players.some(q=>q.id===p.id&&q.alive))
    if(out){
      add('out',out.id,720)
      return 'pop'
    }
    if(old.phase==='rescue'&&g.lastEvent?.type==='rescue')add('saved',g.lastEvent.targetId,760)
  }
  if(g.phase==='ended'){
    const winners=g.winnerIds||g.winners?.map(w=>w.id)||[]
    for(const id of winners)add('winner',id,990,110)
  }
}

export function tokenPose(start,end,t,i,n){
  const u=clamp((t-.3*i/Math.max(1,n-1))/.7)
  const travel=u*u*(3-2*u)
  const arc=4*u*(1-u)
  const length=Math.hypot(start.x-end.x,start.y-end.y)
  const rise=Math.min(54,Math.max(12,length*.19))
  return {x:start.x+(end.x-start.x)*travel+Math.sin(i*3.7)*arc*9,
    y:start.y+(end.y-start.y)*travel-arc*rise,angle:(i%2?-1:1)*u*5.4,lift:rise*arc,u}
}

function tokens(ui,point,e,t){
  const pile=ui.potPoint
  if(!pile)return
  const {ctx,dot,line}=ui
  const pay=e.kind==='pot'
  const shove=e.kind==='shove'
  const stacked=shove&&!ui.lowFx
  const count=ui.lowFx?3:stacked?11:Math.min(pay?8:6,Math.max(2,Math.ceil(Math.log2(1+e.amount)/2)))
  for(let i=0;i<count;i++){
    // Three short stacks move together and converge at the actual pot.
    const lane=stacked?i%3:i,level=stacked?Math.floor(i/3):0
    const {x,y,angle,lift,u}=tokenPose(pay?pile:point,pay?point:pile,t,lane,stacked?3:count)
    if(!u||u===1)continue
    ctx.save()
    const arc=4*u*(1-u)
    ctx.translate(x+(stacked?(lane-1)*16*arc:0),y-level*4.4*arc)
    ctx.globalAlpha*=Math.min(1,u*8,(1-u)*8)
    if(!level)dot(1,3+lift*.34,6,'#08182b4f')
    ctx.scale(1,1-(stacked?.5:.44)*Math.sin(Math.PI*u))
    ctx.rotate(angle)
    const color=pay?yellow:['#ff785f','#71ddcd',yellow][i%3]
    dot(0,0,8.2,color,ink,1.2)
    for(let j=0;j<6;j++){
      line([0,-5,0,-7],white,2.4)
      ctx.rotate(Math.PI/3)
    }
    dot(0,0,4,null,'#563c375e',1)
    ctx.restore()
  }
  if(stacked&&t>.7){
    const progress=(t-.7)/.3
    ctx.save()
    ctx.globalAlpha*=1-progress
    dot(pile.x,pile.y,10+progress*17,null,yellow,2)
    ctx.restore()
  }
}

function ribbon(ui,seat,e,t){
  const {ctx,dot,line,icon}=ui
  const {x,y,r}=seat
  ctx.save()
  ctx.translate(x,y)
  const k=1-(1-t)**3
  const warm=e.kind==='join'||e.kind==='winner'
  const color=warm?yellow:'#69f9c8'
  const rad=r+3+Math.sin(t*Math.PI)*4
  ctx.globalAlpha*=Math.min(1,t*9,(1-t)*4)
  if(e.kind==='out'){
    for(let i=0;i<12;i++){
      const a=i*Math.PI/6
      const d=r*.66+k*(i%2?26:15)
      const px=Math.cos(a)*d,py=Math.sin(a)*d+10*t*t
      dot(px,py,8*(1-t)+2,i%3?'#ff894d':yellow,ink,1.2)
      if(i%2===0)icon('spark',px*1.17,py*1.17,11,yellow)
    }
  }else{
    dot(0,0,rad,null,ink,4)
    dot(0,0,rad,null,color,2.5)
    if(e.kind==='winner'){
      ctx.translate(0,-r-2-3*Math.sin(t*Math.PI))
      ctx.rotate(-.14)
      line([-12,4,-15,-7,-7,-3,0,-12,7,-3,15,-7,12,4,-12,4],ink,1.8,yellow)
      dot(0,-3,2,'#fe7769')
      icon('spark',19,-4,13,white)
    }else{
      const dir=x>ui.screenWidth-36?-1:1
      ctx.translate(dir*(r-2),-r*.78)
      dot(0,0,10,color,ink,1.6)
      if(warm)icon('spark',0,0,14,ink)
      else line([-5,0,-1,4,5,-4],ink,2.7)
    }
  }
  ctx.restore()
}

export function drawStage(ui,s,now){
  if(!ui.stage?.length)return false
  if(muted(s,ui)||!s.room){clearStage(ui);return false}
  ui.stage=ui.stage.filter(e=>now<e.until)
  if(!ui.stage.length)return false
  const {ctx,screenWidth:w,safeTop:top}=ui
  const bottom=Math.min(ui.safeBottom,ui.clockRect?.y??Infinity)
  ctx.save()
  ctx.beginPath();ctx.rect(0,top,w,Math.max(0,bottom-top));ctx.clip()
  for(const e of ui.stage){
    const p=ui.seats.get(e.id)
    if(!p||p.y<top||p.y>bottom||now<e.at)continue
    const t=(now-e.at)/(e.until-e.at)
    if(e.kind==='bet'||e.kind==='shove'||e.kind==='pot')tokens(ui,p,e,t)
    else ribbon(ui,p,e,t)
  }
  ctx.restore()
  return true
}
