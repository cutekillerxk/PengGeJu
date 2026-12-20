import {drawFlight,drawGift,drawPair} from '../gift-art.js'
import {gifts} from '../../server/reaction-types.js'
import {$,el,portrait} from './draw.js'

const phrases=new Map([
  ['smirk','坏笑'],['shock','震惊！'],['blank','无语'],['cry','大哭'],
  ['clap','配合默契'],['nice','漂亮！'],['laugh','哈哈哈'],['think','让我想想'],['wow','厉害了'],['cheer','加油！'],
  ['legend','赌神来了！'],['monster','赌怪！'],['sweat','手心冒汗'],['lucky','好运来！'],['mercy','手下留情'],['brave','放马过来']
])
const colors=['#ffbc3b','#ff7782','#ffeda4','#92f2d4','#b59cff','#faf4e2']
const format=(title,p,style='gold')=>({title,p,style})

// Only react to edges between two consecutive public snapshots. The first
// frame after reloading, pairing or reconnecting is a baseline, not a replay.
function highlight(prev,room){
  const g=room.game, before=prev.game
  const newcomer=room.players.find(p=>!p.bot&&!prev.players.some(q=>q.id===p.id))
  if(!g||g.phase==='ended'&&!before||before?.phase==='ended'&&g.phase==='ended'){
    if(newcomer)return format('欢迎入场！',newcomer,'mint')
    return
  }
  if(!before||prev.serial!==room.serial||prev.gameId!==room.gameId){
    if(g.phase!=='ended')return format('新一局开始！')
    return
  }
  const previous=p=>before.players.find(q=>q.id===p.id)
  if(room.gameId==='ddz'){
    const move=g.lastAction
    if(move?.cards.length&&['炸弹','王炸'].includes(move.label)&&g.seq!==before.seq)
      return format(move.label+'！',g.players.find(p=>p.id===move.id),'boom')
  }
  if(room.gameId==='poker'){
    const shover=g.players.find(p=>p.shoved&&!previous(p)?.shoved||p.allIn&&!previous(p)?.allIn)
    if(shover)return format('全下！',shover,'chips')
    const show=g.players.find(p=>p.shownCard&&!previous(p)?.shownCard)
    if(show)return format('亮牌了',show,'mint')
  }
  if(room.gameId==='uno'){
    const last=g.players.find(p=>p.count===1&&previous(p)?.count>1)
    if(last)return format('只剩 1 张！',last,'blast')
    if(g.drawCount>=4&&g.drawCount>before.drawCount)return format('累计待摸 '+g.drawCount+' 张')
  }
  if(room.gameId==='spy'&&before.phase!==g.phase&&g.phase==='vote')
    return format(g.tiebreak?'加赛投票':'开始投票',null,'vote')
  if(room.gameId==='fuse'){
    const saved=g.players.find(p=>p.saves>previous(p)?.saves)
    if(saved)return format(before.phase==='rescue'?'救援成功！':'拆弹成功！',saved,'mint')
    if(g.phase==='rescue'&&before.phase!=='rescue')return format('警报！等待救援',null,'blast')
    const out=g.players.find(p=>!p.alive&&previous(p)?.alive)
    if(out)return format('遗憾出局',out,'blast')
  }
  if(room.gameId==='sync'&&g.result&&!before.result){
    const unanimous=g.result.votes===g.players.length&&g.result.counts.includes(g.players.length)
    return format(unanimous?'全桌默契！':'答案揭晓',null,unanimous?'cheers':'mint')
  }
  if(g.phase==='ended'&&!g.voided)return format('本局结束',null,'mint')
  if(newcomer)return format('欢迎入场！',newcomer,'mint')
}

function locate(id){
  const seat=[...document.querySelectorAll('[data-seat]')].find(node=>node.dataset.seat===id)
  const rect=seat?.querySelector('.portrait')?.getBoundingClientRect()
  if(!rect)return null
  return {x:rect.x+rect.width/2,y:rect.y+rect.height/2,seat}
}

// A finite volley with initial velocity, gravity and tumbling. The sides of
// the stage receive the confetti so that the winner stays legible.
function volley(count,local,chips=false){
  const unit=parseFloat(getComputedStyle(document.documentElement).fontSize)
  const radius=unit*(local?1.2:1)
  const particles=Array.from({length:count},(_,i)=>{
    const side=i%2===0?1:-1
    return {
      x:local?.x??innerWidth*(side===1?.05:.95), y:local?.y??innerHeight*.82,
      vx:local?(Math.random()-.5)*radius*19:side*radius*(2+Math.random()*16),
      vy:-radius*(local?3+Math.random()*10:25+Math.random()*34),
      color:colors[i%colors.length],rotate:Math.random()*8, size:radius*(.45+Math.random()*.68)
    }
  })
  return (ctx,t)=>{
    ctx.globalAlpha=Math.min(1,(1-t)*3)
    for(const p of particles){
      ctx.save()
      ctx.translate(p.x+p.vx*t,p.y+p.vy*t+radius*(local?17:61)*t*t)
      ctx.rotate(p.rotate+5*t)
      ctx.scale(.38+.62*Math.abs(Math.cos(14*t+p.rotate)),1)
      if(chips){
        ctx.beginPath();ctx.arc(0,0,p.size*.55,0,2*Math.PI)
        ctx.fillStyle='#ffc13d';ctx.fill()
        ctx.strokeStyle='#a75226';ctx.lineWidth=p.size*.11;ctx.stroke()
        ctx.beginPath();ctx.arc(0,0,p.size*.34,0,2*Math.PI)
        ctx.strokeStyle='#fff7b5';ctx.stroke()
      }else{
        ctx.fillStyle=p.color
        ctx.fillRect(-p.size*.25,-p.size*.5,p.size*.5,p.size)
      }
      ctx.restore()
    }
    ctx.globalAlpha=1
  }
}

// Shockwave follows the thrower's avatar. Leave the played cards readable.
function boom({x,y}){
  const size=parseFloat(getComputedStyle(document.documentElement).fontSize)
  return (ctx,t)=>{
    ctx.save()
    ctx.translate(x,y)
    ctx.rotate(t*.42)
    ctx.globalAlpha=(1-t)**2
    ctx.lineJoin='round'
    for(let i=0;i<3;i++){
      ctx.beginPath()
      const radius=size*(1.6+Math.sqrt(t)*(7-i*1.9))
      for(let j=0;j<30;j++){
        const angle=j*Math.PI/15
        const r=radius*(j%2?.55:j%4?.86:1)
        ctx.lineTo(r*Math.cos(angle),r*Math.sin(angle))
      }
      ctx.closePath()
      ctx.fillStyle=['#ff6646','#ffdc39','#fff9c9'][i]
      ctx.strokeStyle='#4a1b39'
      ctx.lineWidth=size*.16
      ctx.fill()
      ctx.stroke()
    }
    ctx.restore()
  }
}

export function screenEffects(){
  const motion=$('motion'),media=matchMedia('(prefers-reduced-motion: reduce)')
  const notice=$('notice'),canvas=$('fx'),ctx=canvas.getContext('2d')
  let reduced,frame=0,pending=[],timer,delayedChorus,priorityUntil=0
  function clear(){
    clearTimeout(timer)
    clearTimeout(delayedChorus)
    priorityUntil=0
    notice.hidden=true
    notice.replaceChildren()
    clearCanvas()
  }
  function clearCanvas(){
    pending=[]
    cancelAnimationFrame(frame)
    frame=0
    ctx.clearRect(0,0,innerWidth,innerHeight)
    canvas.hidden=true
  }
  function setReduced(value){
    reduced=value
    motion.setAttribute('aria-pressed',String(value))
    motion.textContent=value?'开启动效':'减弱动效'
    document.body.classList.toggle('reduced',value)
    clear()
  }
  setReduced(media.matches)
  motion.onclick=()=>setReduced(!reduced)
  media.addEventListener?.('change',e=>setReduced(e.matches))
  document.addEventListener('visibilitychange',()=>{if(document.hidden)clear()})
  addEventListener('resize',clearCanvas)

  function draw(now){
    const dpr=Math.min(1.5,devicePixelRatio)
    const w=Math.round(innerWidth*dpr),h=Math.round(innerHeight*dpr)
    if(canvas.width!==w||canvas.height!==h){
      canvas.width=w
      canvas.height=h
      ctx.setTransform(dpr,0,0,dpr,0,0)
    }
    ctx.clearRect(0,0,innerWidth,innerHeight)
    pending=pending.filter(job=>{
      const t=Math.max(0,(now-job.start)/job.ms)
      if(t>=1)return false
      job.paint(ctx,t)
      return true
    })
    canvas.hidden=!pending.length
    frame=pending.length?requestAnimationFrame(draw):0
  }
  function queue(paint,ms){
    if(reduced||document.hidden)return
    pending.push({paint,ms,start:performance.now()})
    if(pending.length>6)pending.shift()
    if(!frame)frame=requestAnimationFrame(draw)
  }
  function announce({title,p,style,mood},priority){
    if(document.hidden||!priority&&performance.now()<priorityUntil)return
    if(priority){
      clearTimeout(delayedChorus)
      priorityUntil=performance.now()+1000
    }
    clearTimeout(timer)
    notice.replaceChildren()
    notice.className=style
    if(p)notice.append(portrait(p,mood),el('from',p.name))
    notice.append(el('words',title))
    notice.hidden=false
    timer=setTimeout(()=>{notice.hidden=true;notice.replaceChildren()},1900)
  }
  function change(prev,room){
    if(!prev||document.hidden)return
    const cue=highlight(prev,room)
    if(!cue)return
    announce(cue,true)
    if(reduced)return
    const point=cue.p&&locate(cue.p.id)
    const arena=document.querySelector('.arena')
    if(cue.style==='blast'||cue.style==='boom')arena?.classList.add('danger-pulse')
    if(cue.style==='vote')arena?.classList.add('vote-pulse')
    if(point){
      point.seat.classList.add('cheering')
      if(cue.style==='chips')point.seat.classList.add('spotlight')
      if(cue.style==='boom')queue(boom(point),740)
      queue(volley(20,point,cue.style==='chips'),1040)
    }else if(cue.style==='cheers')queue(volley(56),1600)
  }
  function react(room,msg){
    if(document.hidden||!room||msg.serial!==room.serial)return
    const p=room.players.find(row=>row.id===msg.id)
    const target=room.players.find(row=>row.id===msg.targetId)
    const gift=gifts.find(([key])=>key===msg.kind)
    if(!p||msg.targetId!=null&&!target)return
    const pairs={joinedToast:'加入干杯',pairedToast:'碰杯成功',pairedFive:'击掌成功'}
    if(msg.kind==='roundToast'){
      announce(format('发起全桌干杯',p,'mint'))
      const from=locate(p.id)
      if(from)queue((ctx,t)=>{
        ctx.save()
        ctx.globalAlpha*=Math.min(1,(1-t)*4)
        drawGift(ctx,'toast',from.x,from.y-60*Math.sin(t*Math.PI),62+12*Math.sin(t*Math.PI))
        ctx.restore()
      },1150)
    }else if(target&&Object.hasOwn(pairs,msg.kind)){
      announce(format('与 '+target.name+' '+pairs[msg.kind],p,'mint'))
      const from=locate(p.id),to=locate(target.id)
      if(from&&to){
        const center={x:(from.x+to.x)*.5,y:Math.max(76,(from.y+to.y)*.5-60)}
        const scale=Math.min(2,Math.max(1,innerWidth/1024))
        queue((ctx,t)=>drawPair(ctx,msg.kind,from,to,center,t,scale),1250)
      }
    }else if(gift&&target){
      announce(format(gift[1]+' → '+target.name,p,'mint'))
      const from=locate(p.id), to=locate(target.id)
      if(!reduced&&from&&to){
        const scale=parseFloat(getComputedStyle(document.documentElement).fontSize)/10
        queue((ctx,t)=>drawFlight(ctx,msg.kind,from,to,t,scale),1450)
      }
    }else if(phrases.has(msg.kind)){
      const phrase=phrases.get(msg.kind)
      if(msg.chorus&&msg.count>=2){
        const show=()=>announce({...format(msg.count+' 人一起 · '+phrase,target,'chorus'),mood:'happy'})
        // Finish the gameplay cue first. A growing chorus replaces its
        // pending count instead of building a queue behind it.
        clearTimeout(delayedChorus)
        const delay=priorityUntil-performance.now()
        if(delay>0)delayedChorus=setTimeout(show,delay+22)
        else show()
        if(!reduced&&msg.count===2)queue(volley(17,target&&locate(target.id)||undefined),900)
      }else{
        const label=(msg.spectator?'观众 · ':'')+phrase+(target?' → '+target.name:'')
        announce({...format(label,p,'mint'),mood:msg.kind})
      }
    }
  }
  function salute(){
    if(!reduced&&!document.hidden)queue(volley(86),2150)
  }
  return {clear,change,react,salute}
}
