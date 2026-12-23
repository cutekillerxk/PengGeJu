import {ballot} from './poll-effects.js'
import {dealAt,paintCard,path} from './physical.js'

const INK = '#151933'
const YELLOW = '#ffce42'
const MINT = '#88e7c5'
const CREAM = '#fff9ea'

// A clipped final character can change the word. Fit the entire secret,
// including ten-character custom entries, on narrow phones.
function wordText(ui,word,x,y,size,width,align='center'){
  const ctx=ui.ctx
  ctx.font='bold '+size+'px "PingFang SC", "Microsoft YaHei", sans-serif'
  const natural=ctx.measureText?.(word).width || [...word].length*size
  ui.text(word,x,y,Math.min(size,Math.floor(width*size/natural)),INK,900,align)
}

// A small masked character on the word card. The exposed side looks the other way.
function detective(ctx, x, y, peek) {
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(peek ? 0.09 : -0.09)
  ctx.lineJoin = 'round'
  ctx.lineWidth = 2.5
  ctx.strokeStyle = INK
  const oval = (x, y, a, b, fill) => {
    ctx.beginPath()
    ctx.ellipse(x, y, a, b, 0, 0, Math.PI * 2)
    ctx.fillStyle = fill
    ctx.fill()
    ctx.stroke()
  }
  oval(0, 5, 30, 25, peek ? CREAM : YELLOW)
  for (const side of [-1, 1]) {
    oval(11 * side, 6, 12, 11, '#fff')
    oval(11 * side + (peek ? 3 : -3), 6, 3, 5, INK)
  }
  ctx.beginPath()
  ctx.moveTo(-21, -13)
  ctx.lineTo(-16, -31)
  ctx.lineTo(-3, -27)
  ctx.lineTo(11, -33)
  ctx.lineTo(20, -13)
  ctx.closePath()
  ctx.fillStyle = '#a6a3ff'
  ctx.fill()
  ctx.stroke()
  oval(0, -12, 33, 5, '#a6a3ff')
  ctx.beginPath()
  ctx.arc(0, 18, 4, 0.2, Math.PI - 0.2)
  ctx.stroke()
  ctx.restore()
}

const unit=t=>Math.max(0,Math.min(1,t))

function smallBack(ui,pose){
  paintCard(ui,pose,(w,h)=>{
    if(ui.themeBack?.(-w/2,-h/2,w,h,4))return
    ui.box(-w/2,-h/2,w,h,4,CREAM,INK,1)
    ui.box(2-w/2,2-h/2,w-4,h-4,3,ui.backColor||'#5832a8',null)
    ui.icon('spark',0,0,Math.min(w,h)*.6,YELLOW)
  })
}

// Never animate a readable word away from the private area. Closing the
// cover, changing turn or backgrounding the app redacts it immediately.
function privateCard(ui,g,id,local,refresh,x,y,w,h,draw){
  const target={x:x+w/2,y:y+h/2,w,h}
  ui.handPos={x:target.x,y:target.y}
  const animated=!ui.reducedMotion&&!!ui.ctx.translate
  const m=animated?ui.motion:null
  const flip=local.spyFlip
  const active=animated&&flip&&flip.open===!!local.peek
  const ms=active?Math.max(0,ui.now-flip.at):Infinity
  const tapDelay=active&&flip.start<1?145:0
  let t=m?.deal&&g.phase==='reveal'?dealAt(ui,id,0):1
  if(t<1&&active)t=Math.max(t,flip.start+(1-flip.start)*unit(ms/145))
  const transition=unit((ms-tapDelay)/260)
  const open=!!local.peek&&!!g.word
  const prior=m?.oldSlots?.get('spy:private')
  const docking=prior&&!m.deal&&m.old?.phase!==g.phase&&m.elapsed<360
  const face=open&&transition>=.5&&t>=1&&!docking
  const cover=active&&!open
  const scale=cover?Math.sin(unit(ms/145)*Math.PI/2):Math.cos(transition*Math.PI)
  if(active&&ms<(cover?145:tapDelay+260))ui.animating=true
  if(face&&transition>=.68&&g.phase==='reveal')local.readWord=true
  let pose=target
  if(t<1){
    const {x,y,angle,h:length}=ui.cardOrigin
    pose=path({x,y,w:length,h:length*h/w,angle:angle+Math.PI/2},target,t)
  }else if(docking)pose=path(prior,target,m.elapsed/360)
  ui.slots?.set('spy:private',pose)
  if(t>0){
    const paint=()=>paintCard(ui,pose,(cw,ch)=>{
      ui.ctx.scale(cw/w,ch/h)
      draw(-w/2,-h/2,face)
    },scale)
    if(pose===target&&Math.abs(scale)>.9999)draw(x,y,face)
    else if(t<1)ui.spyFlights.push(paint)
    else paint()
  }
  const label=open?'盖住词语':'查看我的词语'
  function setPeek(value){
    local.peek=value
    local.spyFlip={at:ui.now,start:t,open:value}
    refresh()
  }
  // Keyboard and quick taps still toggle. A sustained press is a private
  // peek: cover on release, cancellation or leaving the bounds.
  ui.hit(label,x,y,w,h,()=>setPeek(!open))
  if(!open&&ui.drag){
    let started,inside
    const cover=()=>{inside=false;setPeek(false)}
    const outside=(px,py)=>px<x||px>x+w||py<y||py>y+h
    ui.drag(label,x,y,w,h,{
      start(){started=Date.now();inside=true;setPeek(true)},
      move(px,py){if(inside&&outside(px,py))cover()},
      end(px,py){if(!inside||outside(px,py)||Date.now()-started>=300)cover()},
      cancel:cover
    })
  }
}

function wordCard(ui, g, me, local, refresh, x, y, w, h) {
  const practice=(typeof ENABLE_SPY_PRACTICE==='undefined'||ENABLE_SPY_PRACTICE)&&g.practice
  const tip=practice?(ui.offline?'记住词语，留意文字线索':'机器人听不到你的声音'):null
  const large=h>100
  privateCard(ui,g,me.id,local,refresh,x,y,w,h,(x,y,peek)=>{
    if(!large){
      const fg=peek?INK:CREAM
      ui.box(x,y,w,h,18,peek?YELLOW:'#34355d',INK,2.5,4)
      detective(ui.ctx,x+52,y+51,peek)
      ui.text('我的词卡',x+99,y+22,12,peek?'#704007':'#c4c1ff',700)
      if(peek)wordText(ui,g.word,x+98,y+52,25,w-114,'left')
      else ui.text('按住看词',x+98,y+52,25,fg,900)
      ui.text(peek?'松手或再点盖住':tip||'也可轻点翻开',x+99,y+80,12,fg,600)
      return
    }
    ui.box(x,y,w,h,22,peek?'#ffdd7d':'#5832a8',null)
    if(peek){
      ui.text('我的词语',x+w/2,y+33,15,'#704007',700,'center')
      wordText(ui,g.word,x+w/2,y+h*.49,38,w-36)
      ui.text('松手或再点盖住',x+w/2,y+h-30,14,INK,600,'center')
      for(const side of [-1,1])ui.icon('spark',x+w/2+side*w*.36,y+34,19,CREAM)
    }else{
      const hh=h-58
      if(ui.surface?.id&&ui.themeCloth){
        ui.themeCloth(x,y,w,h,22,true)
        detective(ui.ctx,x+w/2,y+hh/2-6,false)
      }else{
        ui.art('spy',x,y,w,hh,22,.37)
        ui.box(x,y+hh-20,w,22,0,'#5832a8',null)
      }
      ui.text('按住看词 · 松手盖住',x+w/2,y+h-52,20,CREAM,900,'center')
      ui.text(tip||'别让旁边的朋友看到',x+w/2,y+h-23,13,'#eee1ff',600,'center')
    }
  })
  return y+h+(large?12:15)
}

function finalCard(ui, g, x, y, w,local,refresh) {
  const spiesWin = g.winner === 'spy'
  const reveal=local.spyReveal==null?1:unit((ui.now-local.spyReveal)/450)
  const covered=local.spyReveal>ui.now
  local.hiddenRoles=reveal<.5
  if(reveal<1)ui.animating=true
  if(covered)ui.hit('翻开身份牌',x,y,w,111,()=>{
    local.spyReveal=ui.now
    ui.sound?.('flip')
    refresh()
  })
  ui.box(x, y, w, 111, 18, g.voided ? '#e4e4ef' : local.hiddenRoles?YELLOW:spiesWin ? '#bbb4ff' : MINT, INK, 2.5, 4)
  ui.text(g.voided ? '本局作废' : covered?'点开身份牌！':reveal<.5?'身份揭晓中':spiesWin ? '卧底获胜！' : '平民获胜！', x + w / 2, y + 25, 23, INK, 900, 'center')
  const half = (w - 30) / 2
  for (const [i, label, word] of [[0, '平民词', g.civilianWord], [1, '卧底词', g.spyWord]]) {
    const left = x + 10 + (half + 10) * i
    const t=Math.min(1,Math.max(0,(reveal-.12-i*.17)/.65))
    const cx=left+half/2
    if(t<1){
      ui.ctx.save()
      ui.ctx.translate(cx,0);ui.ctx.scale(Math.max(.04,Math.abs(Math.cos(Math.PI*t))),1);ui.ctx.translate(-cx,0)
    }
    if(t<.5){
      ui.box(left,y+45,half,56,11,'#392c69',INK,1.5)
      ui.icon('spark',cx,y+73,28,YELLOW)
    }else{
      ui.box(left,y+45,half,56,11,CREAM,INK,1.5)
      ui.text(label,cx,y+60,12,'#595b72',700,'center')
      wordText(ui,word,cx,y+83,18,half-10)
    }
    if(t<1)ui.ctx.restore()
  }
  return y + 126
}

function voteProgress(remaining,meId){
  const count=remaining.filter(p=>p.voted).length
  const last=count===remaining.length-1&&remaining.some(p=>p.id===meId&&!p.voted)
  return last?'投完这票即开票':count+' / '+remaining.length+' 已投票'
}

function playerStatus(p, g) {
  if (g.phase === 'ended') {
    return (p.role === 'spy' ? '卧底' : '平民') + (p.alive ? ' · 在场' : ' · 已出局')
  }
  if (!p.alive) return '已出局 · ' + p.votes + ' 票'
  if (g.phase === 'reveal') return p.confirmed ? '已确认' : '看词中'
  if (g.phase === 'vote') return p.voted ? '已投票' : '待投票'
  if (p.id === g.turnId) return '发言中'
  if (g.tiebreak) return g.candidateIds.includes(p.id) ? '加赛 · ' + p.votes + ' 票' : '听取发言'
  return p.votes == null ? '在场' : '上轮 ' + p.votes + ' 票'
}

function stage(ui,g,meId,a,local,refresh,x,y,w,clock) {
  const {box,text,icon,avatar,hit,dot}=ui
  const speaker=g.players.find(p=>p.id===g.turnId)
  const isMe=speaker?.id===meId
  const vote=g.phase==='vote'
  const seconds=ui.clock?.seconds??Math.max(0,Math.ceil((g.deadline-ui.now)/1000))
  const remaining=g.players.filter(p=>p.alive)
  const progress=vote?voteProgress(remaining,meId):g.spyCount+' 名卧底'
  const phase=vote?'匿名投票':'轮流发言'
  const title='第 '+g.round+' 轮 · '+(g.retry?'无人投票，重投':g.tiebreak?'平票加赛':phase)
  text(title,x+2,y+12,14,INK,800)
  text(progress,x+w-2,y+12,13,'#616279',600,'right')
  const compact=(vote||clock)&&ui.height<570
  const tight=compact&&clock
  // Voting already has a clock and confirmation button. Keep just the
  // question (or selected name) here and give the freed space to the seats.
  const h=vote?(compact?52:68):tight?54:compact?62:96,ax=x+(compact?31:43),left=x+(compact?62:86)
  y+=tight?25:compact?28:34
  box(x,y,w,h,compact?17:21,vote?'#e9e3ff':isMe?'#ffdf73':'#282d56',null)
  const dark=!vote&&!isMe
  const fg=dark?CREAM:INK
  const who=vote?g.players.find(p=>p.id===local.voteTarget):speaker
  if(who){
    const pulse=1+Math.sin(ui.tween*Math.PI)*.08
    dot(ax,y+h/2,(compact?23:31)*pulse,null,dark?'#a69cff':'#ffffff',2.5)
    avatar(who.avatar,ax,y+h/2,compact?40:55,undefined,who.id)
    if(!vote&&ui.allowReact)hit('回应 '+who.name,ax-23,y+h/2-23,46,46,()=>a.react(who.id))
  }else{
    dot(ax,y+h/2,compact?21:28,CREAM)
    icon('people',ax,y+h/2,compact?25:32)
  }
  const me=g.players.find(p=>p.id===meId)
  const name=vote?(who?.name||(me?.voted?'已投票':me?.alive?'谁最可疑？':'等待投票')):isMe?'轮到你发言':speaker.name
  text(name,left,y+(vote?h/2:tight?17:compact?20:33),compact?17:20,fg,900,'left',x+w-left-(clock?10:70))
  const next=g.candidateIds[g.candidateIds.indexOf(g.turnId)+1]
  const nextName=g.players.find(p=>p.id===next)?.name
  const instruction=isMe?'用一句话描述，别说出原词':nextName?'正在发言 · 下一位 '+(next===meId?'是你':nextName):'发言结束后投票'
  if(!vote)text(instruction,left,y+(tight?38:compact?43:65),13,dark?'#e0defc':'#49435b',600,'left',x+w-left-(compact&&!clock?68:12))
  if(!clock){
    const ty=y+(vote?h/2:30)
    box(x+w-64,ty-15,53,30,15,dark?'#454875':'#ffffffad',null)
    text(seconds+'s',x+w-37,ty,14,fg,800,'center')
  }
  y+=h+(tight?6:compact?8:12)
  if(!vote&&g.round>0&&(g.tiebreak||g.round>1)&&g.message){
    text(g.message,x+w/2,y+8,13,'#60587c',600,'center',w-8)
    y+=27
  }
  return y
}

function participants(ui,g,meId,local,refresh,a,room,x,y,w,canVote,reserve){
  const {box,hit,text,avatar,dot,icon}=ui
  const cols=g.players.length>8||w>=418&&g.players.length>6?4:3
  const gap=7, cell=(w-gap*(cols-1))/cols
  const big=g.players.length<=6&&ui.height>=620
  const rows=Math.ceil(g.players.length/cols)
  const maxRow=big?133:g.players.length>6&&ui.height<620?99:112
  const footer=canVote?60+reserve:0
  const row=g.phase==='vote'||reserve?Math.max(reserve?68:76,Math.min(maxRow,Math.floor((ui.height-y-footer)/rows))):maxRow
  const short=row<94
  const size=short?Math.min(38,row-43):cell<77?39:big?Math.min(64,cell*.67):48
  for(const [i,p] of g.players.entries()){
    const line=Math.floor(i/cols)
    const occupancy=Math.min(cols,g.players.length-line*cols)
    const left=x+(i%cols+(cols-occupancy)/2)*(cell+gap),top=y+line*row
    const mine=p.id===meId
    const eligible=canVote&&!mine&&g.candidateIds.includes(p.id)
    const selected=eligible&&local.voteTarget===p.id
    const winner=!local.hiddenRoles&&g.winnerIds.includes(p.id)
    const inactive=!p.alive&&g.phase!=='ended'
    const current=g.turnId===p.id
    const color=winner?'#28604d':inactive?'#9894a0':INK
    const data=room.players.find(q=>q.id===p.id)
    const compact=(eligible&&!selected)||(g.phase==='speak'&&!current&&!inactive&&!g.tiebreak&&p.votes==null&&data?.online!==false)
    const cx=left+cell/2,cy=top+(short ? .273 : .315)*row+(compact?8:0)
    if(selected||current||winner||eligible||big)box(left,top,cell,row-6,15,selected?'#ffdb6a':current?'#fff0c5':winner?'#d9f6e6':eligible?'#f2edff':'#f5f0e8',selected?INK:null,2)
    if(current||selected)dot(cx,cy,size/2+2,null,INK,2)
    ui.ctx.save()
    if(inactive)ui.ctx.globalAlpha=.45
    avatar(p.avatar,cx,cy,size,undefined,p.id)
    ui.ctx.restore()
    ui.seat(p.id,cx,cy,size/2)
    if(selected)local.spyMark={x:cx,y:cy}
    if(current)local.speakerSpot={x:cx-size*.37,y:cy-size*.27}
    ballot(ui,p,cx,cy,size)
    if(g.phase==='reveal'&&!mine&&ui.ctx.translate){
      const t=ui.reducedMotion?1:dealAt(ui,p.id,0)
      const cw=big?23:16
      const target={x:cx-size*.39,y:cy-size*.23,w:cw,h:cw*1.34,angle:-.16}
      const pose=t<1?path(ui.cardOrigin,target,t):target
      ui.slots?.set('spy:'+p.id,pose)
      if(t>0&&t<1)ui.spyFlights.push(()=>smallBack(ui,pose))
      else if(t===1)smallBack(ui,pose)
    }
    if(p.confirmed&&g.phase==='reveal'||p.voted&&g.phase==='vote'){
      const pop=ui.feedback?.ready&&ui.feedback.actor===p.id?1+Math.sin(ui.tween*Math.PI)*.32:1
      dot(cx+size*.39,cy+size*.33,9*pop,'#168364','#fff',1.5)
      icon('check',cx+size*.39,cy+size*.33,13*pop,'#fff')
    }
    // Preserve the last characters of similar names in a four-column vote.
    // The hit label and selected name above the grid remain unabridged.
    const font=big?15:13,chars=[...p.name]
    const limit=Math.floor((cell-3)/font)
    const label=mine?(chars.length+2<=limit?p.name+' · 我':'我 · '+chars.slice(2-limit).join('')):
      chars.length<=limit?p.name:chars.slice(0,limit-3).join('')+'…'+chars.slice(-2).join('')
    text(label,cx,top+row-(short?30:big?43:36)+(compact?10:0),font,color,800,'center',cell-3)
    const status=selected?'已选中':data?.online===false&&g.phase!=='ended'?'离线':
      g.phase==='ended'?local.hiddenRoles?(p.votes??0)+' 票':(p.role==='spy'?'卧底':'平民')+(winner?' +1':''):''
    if(!compact)text(status||playerStatus(p,g),cx,top+row-(short?14:big?21:17),big?13:12,winner?'#007654':eligible?'#6744a9':current?INK:'#69677d',600,'center',cell-2)
    if(eligible)hit('选择'+p.name,left,top,cell,row-5,()=>{
      local.voteTarget=selected?null:p.id
      refresh()
    })
    else if(ui.allowReact&&!canVote)hit('互动 '+p.name,left,top,cell,row-5,()=>a.react(p.id))
  }
  return y+Math.ceil(g.players.length/cols)*row
}

// Clues are at most 22 characters. Balance the two lines on narrow screens
// so the last few characters never disappear behind an ellipsis.
function clueText(ui, value, x, y, w, size, color, weight, center=false) {
  const chars=[...value]
  const limit=Math.floor((w-3)/size)
  const align=center?'center':'left'
  if(chars.length<=limit)return ui.text(value,x,y,size,color,weight,align)
  let cut=Math.ceil(chars.length/2)
  for(let i=chars.length-limit;i<=limit;i++){
    if(/[，。！？、]/.test(chars[i-1])){cut=i;break}
  }
  const offset=(size+2)/2
  ui.text(chars.slice(0,cut).join(''),x,y-offset,size,color,weight,align)
  ui.text(chars.slice(cut).join(''),x,y+offset,size,color,weight,align)
}

// A runoff has its own set of speakers. Never present the previous round's
// description as a new clue while a robot is still thinking.
const clueKey = entry => entry.round*2+Number(!!entry.tiebreak)
function practiceStage(ui,g,me,local,a,x,y,w,large,clock,tight) {
  const {box,text,avatar,hit,icon,dot}=ui
  const vote=g.phase==='vote'
  const speaker=g.players.find(p=>p.id===g.turnId)
  const mine=speaker&&speaker.id===me?.id
  const who=vote?g.players.find(p=>p.id===local.voteTarget):speaker
  const alive=g.players.filter(p=>p.alive)
  const progress=vote?voteProgress(alive,me?.id):g.spyCount+' 名卧底'
  const seconds=ui.clock?.seconds??Math.max(0,Math.ceil((g.deadline-ui.now)/1000))
  const h=vote?(large?68:50):tight?80:speaker.bot?(large?145:112):(large?108:87)
  const phase=vote?'匿名投票':'轮流发言'
  text('第 '+g.round+' 轮 · '+(g.retry?'无人投票，重投':g.tiebreak?'平票加赛':phase),x+1,y+11,14,INK,800)
  text(progress,x+w-2,y+11,13,'#616279',600,'right')
  y+=tight?24:29
  const bot=!!speaker?.bot
  const ax=x+(large?40:31), ay=bot?y+(large?33:26):y+h/2
  const size=large?49:38
  box(x,y,w,h,19,bot?'#302959':vote?'#e9e3ff':mine?'#ffdf73':'#dceee9',null)
  dot(ax,ay,size/2+3+Math.sin(ui.tween*Math.PI)*2,bot?'#b3a9ff':'#fff')
  if(who){
    avatar(who.avatar,ax,ay,size,undefined,who.id)
    if(mine)ui.seat(who.id,ax,ay,size/2)
    if(!vote&&ui.allowReact)hit('回应 '+who.name,ax-23,ay-23,46,46,()=>a.react(who.id))
  }else icon('people',ax,ay,30)
  const left=ax+size/2+13
  const title=vote?(who?.name||(me?.voted?'已投票':me?.alive?'谁最可疑？':'等待投票')):
    mine?(ui.offline?'轮到你了':'轮到你发言'):speaker.name
  const clockY=bot||vote?ay:y+h/2-13
  const timer=bot?(g.spoken?seconds+'s 后继续':'思考中'):seconds+'s'
  const tw=bot?79:51
  const tx=x+w-11-tw/2
  if(!clock){
    box(tx-tw/2,clockY-13,tw,26,13,bot?'#514a7c':'#ffffffbb',null)
    text(timer,tx,clockY,13,bot?CREAM:INK,800,'center')
  }
  text(title,left,clockY,large?20:17,bot?CREAM:INK,900,'left',(clock?x+w:tx-tw/2)-left-6)
  if(bot){
    const clue=g.spoken&&g.clues.find(c=>c.id===speaker.id&&clueKey(c)===clueKey(g))
    const top=ay+size/2+7
    const height=y+h-top-9
    box(x+10,top,w-20,height,12,CREAM,null)
    ui.line([ax-6,top+1,ax,top-6,ax+6,top+1],null,0,CREAM)
    clueText(ui,clue?.text||'正在想线索…',x+w/2,top+height/2,w-38,large?19:16,INK,800,true)
  }else if(!vote){
    const copy=mine?(ui.offline?'想一句不含原词的描述':'用一句话描述，别说出原词'):'正在现场发言'
    text(copy,left,y+h/2+8,13,'#49435b',600,'left',x+w-left-8)
    text(ui.offline?'无需录音，想好后点「下一位」':'机器人听不到你的声音',left,y+h/2+27,12,'#49435b',600,'left',x+w-left-8)
  }
  y+=h+(tight?6:9)
  if(!vote&&!g.tiebreak&&g.round>1&&g.message){
    text(g.message,x+w/2,y+8,13,'#60587c',600,'center',w-8)
    y+=23
  }
  return y
}

function controls(ui,g,me,local,refresh,act,a,x,y,w,tight) {
  const turn=g.turnId===me.id
  const practice=(typeof ENABLE_SPY_PRACTICE==='undefined'||ENABLE_SPY_PRACTICE)&&g.practice
  const width=turn?w-Math.min(166,w*.41)-9:practice?Math.min(w*.52,176):w
  const left=turn?x:x+w-width
  if(practice&&!turn){
    ui.avatar(me.avatar,x+18,y+21,35,undefined,me.id)
    ui.seat(me.id,x+18,y+21,18)
    if(ui.allowReact&&g.phase!=='vote')ui.hit('互动 '+me.name,x-1,y,42,42,()=>a.react(me.id))
    ui.text('我 · '+me.name,x+45,y+21,14,INK,800,'left',w-width-52)
  }
  privateCard(ui,g,me.id,local,refresh,left,y,width,42,(x,y,peek)=>{
    ui.box(x,y,width,42,13,peek?'#ffdf73':'#eae5f6',null)
    if(peek)wordText(ui,g.word,x+width/2,y+21,18,width-10)
    else ui.text('按住看词',x+width/2,y+21,14,INK,800,'center')
  })
  if(turn)ui.button(ui.offline?'下一位':'我说完了',x+width+9,y,w-width-9,42,()=>{
    local.peek=false;refresh();act({type:'done'})
  },YELLOW)
  return y+(tight?45:practice?47:53)
}

function clueList(ui,g,meId,canVote,local,refresh,a,x,y,w,large,reserve,tight) {
  const {text,box,dot,icon,hit,avatar}=ui
  const current=clueKey(g)
  const pages=[...new Set([...g.clues.map(clueKey),current])].sort((a,b)=>a-b)
  const page=pages.includes(local.cluePage)?local.cluePage:current
  const index=pages.indexOf(page)
  const past=page!==current
  const lines=new Map(g.clues.filter(c=>clueKey(c)===page).map(c=>[c.id,c.text]))
  text('发言记录',x+2,y+19,16,INK,800)
  if(pages.length>1){
    const center=x+w-88
    const label='第 '+Math.floor(page/2)+' 轮'+(page%2?'加赛':'')
    text(label,center,y+19,13,past?'#7041ad':'#555673',700,'center')
    for(const step of [-1,1]){
      const pos=center+step*67
      const target=pages[index+step]
      box(pos-16,y+5,32,28,10,target?'#ece6fb':'#f2eee4',null)
      icon(step>0?'arrow':'back',pos,y+19,17,target?INK:'#aaa6b0')
      if(target)hit(step>0?'下一页线索':'上一页线索',pos-20,y,40,39,()=>{
        local.cluePage=target;refresh()
      })
    }
  }
  y+=tight?39:41
  const people=g.players.filter(p=>p.id!==meId)
  const row=Math.min(94,Math.max(tight?62:63,Math.floor((ui.height-y-(canVote?60+reserve:0))/people.length)))
  const size=row>76?46:36
  for(const p of people){
    const active=p.id===g.turnId
    // The live clue is already in the speech bubble above the list. On
    // older pages keep the previous clue here even for the same speaker.
    const live=active&&!past&&g.phase==='speak'
    const eligible=canVote&&p.alive&&g.candidateIds.includes(p.id)
    const selected=eligible&&local.voteTarget===p.id
    const clue=lines.get(p.id)
    const prior=!past&&!clue&&g.phase==='vote'&&p.bot&&g.clues.slice().reverse().find(c=>c.id===p.id)
    const bg=selected?'#ffdf73':active?'#ece6ff':!p.alive?'#edebe6':eligible?'#f4efff':'#f6f2eb'
    const color=!p.alive?'#797381':INK
    const height=live?Math.min(row,size+16):row
    const cx=x+size/2+9, cy=y+(height-6)/2
    const left=x+size+20
    box(x,y,w,height-6,15,bg,selected?INK:active?'#795ab5':null,1.8)
    avatar(p.avatar,cx,cy,size,undefined,p.id)
    ui.seat(p.id,cx,cy,size/2)
    if(selected)local.spyMark={x:cx,y:cy}
    ballot(ui,p,cx,cy,size)
    const nameY=live?cy:y+row*.21
    text(p.name,left,nameY,large?15:14,color,800,'left',w-size-123)
    if(eligible){
      dot(x+w-19,y+row*.22,9,selected?INK:CREAM,selected?INK:'#a695c7',1.6)
      if(selected)icon('check',x+w-19,y+row*.22,14,CREAM)
      hit('选择'+p.name,x,y,w,row-5,()=>{
        local.voteTarget=selected?null:p.id;refresh()
      })
    }else if(!canVote&&ui.allowReact)hit('互动 '+p.name,x,y,w,height-6,()=>a.react(p.id))
    const status=prior?'第 '+prior.round+' 轮'+(prior.tiebreak?'加赛':''):selected?'已选中':
      eligible?'':!p.alive?'已出局':active?'发言中':
      g.tiebreak&&!g.candidateIds.includes(p.id)?'未参加加赛':g.phase==='vote'?playerStatus(p,g):''
    if(status)text(status,x+w-(eligible?34:12),nameY,12,selected?INK:'#67538a',700,'right')
    if(live){y+=height;continue}
    const waiting=!past&&g.phase==='speak'&&p.alive&&g.candidateIds.indexOf(p.id)>=g.candidateIds.indexOf(g.turnId)
    const note=!p.bot?'现场发言':waiting?'等待发言':'本轮没有线索'
    clueText(ui,clue||prior?.text||note,left,cy+row*.14,w-size-31,row>76?15:13,clue?color:'#666477',clue?600:500)
    y+=row
  }
  return y
}

export function spy(ui,g,meId,act,local,refresh,a,room){
  ui.spyFlights=[]
  const prior=ui.motion?.old
  ui.ballotTop=prior?.phase==='vote'?Math.max(0,...g.players.map(p=>
    prior.players?.some(q=>q.id===p.id&&q.alive)?p.votes||0:0)):0
  const x=3,w=ui.width-8
  const me=g.players.find(p=>p.id===meId)
  const canVote=g.phase==='vote'&&me?.alive&&!me.voted
  const clock=!!(ui.clock?.active&&ui.actionClock&&me?.alive&&
    (canVote||g.phase==='reveal'&&!me.confirmed||g.phase==='speak'&&g.turnId===meId))
  const compact=clock&&ui.height<570
  const clockH=compact?32:40
  const reserve=clock?clockH+(compact?4:6):0
  const timer=top=>{
    if(clock)ui.actionClock(x,top,w,clockH)
    return top+reserve
  }
  let beforeList=false
  const remaining=g.phase==='reveal'&&ui.motion?.deal&&!ui.reducedMotion?
    g.players.filter(p=>dealAt(ui,p.id,0)===0).length:0
  if(local.spyPhase!==g.phase||local.spyRound!==g.round||local.spyRetry!==g.retry||local.spyTurn!==g.turnId){
    local.passFrom=local.spyPhase==='speak'&&g.phase==='speak'&&local.speakerSpot?{...local.speakerSpot,at:ui.now}:null
    local.speakerSpot=null
    local.spyReveal=local.spyPhase==='vote'&&g.phase==='ended'&&!ui.reducedMotion&&!g.voided&&ui.ctx.translate?ui.now+1500:null
    local.hiddenRoles=false
    local.spyPhase=g.phase;local.spyRound=g.round;local.spyRetry=g.retry;local.spyTurn=g.turnId
    local.peek=false;local.readWord=false;local.voteTarget=null;local.spyFlip=null
  }
  if(!canVote)local.voteTarget=null
  let y=5
  if(g.phase==='ended'){
    y=finalCard(ui,g,x,y,w,local,refresh)
    ui.text(g.message,x+w/2,y+9,14,INK,700,'center',w)
    y+=32
  }else if(g.phase==='reveal'){
    const ideal=ui.height>=555&&g.players.length<=9?Math.min(244,Math.round(ui.height*.31)):100
    const rows=Math.ceil(g.players.length/(g.players.length>8||w>=418&&g.players.length>6?4:3))
    const maxCard=ui.height-rows*68-reserve-112
    const h=clock?maxCard<160?100:Math.min(ideal,maxCard):ideal
    const from=me?y+h+(me.confirmed?0:36+reserve):Math.min(175,ui.height*.4)
    ui.cardOrigin={x:x+w/2,y:from,w:37,h:48,angle:-.14}
    if(me)y=wordCard(ui,g,me,local,refresh,x,y,w,h)
    if(me&&!me.confirmed){
      y=timer(y)
      if(remaining&&!local.readWord){
        ui.line([x+4,from,x+w/2-32,from],'#d8cdee',1.5)
        ui.line([x+w/2+32,from,x+w-4,from],'#d8cdee',1.5)
      }else ui.button('记住了，盖好词卡',x,y,w,45,()=>{
        if(!local.readWord)return
        local.peek=false;refresh();act({type:'confirm'})
      },YELLOW,{disabled:!local.readWord})
      y+=clock?52:63
    }
    const total=g.players.length, seen=g.players.filter(p=>p.confirmed).length
    const seconds=ui.clock?.seconds??Math.max(0,Math.ceil((g.deadline-ui.now)/1000))
    ui.text('看词确认  '+seen+' / '+total,x+2,y+12,15)
    ui.text(g.spyCount+' 名卧底'+(clock?'':'  ·  '+seconds+'s'),x+w-2,y+12,13,'#69677d',600,'right')
    ui.box(x,y+33,w,5,3,'#eae4d9',null)
    if(seen)ui.box(x,y+33,w*seen/total,5,3,'#24a785',null)
    y+=clock?40:52
  }else if((typeof ENABLE_SPY_PRACTICE==='undefined'||ENABLE_SPY_PRACTICE)&&g.practice){
    const tight=clock&&(compact||(g.players.length-1)*63+reserve+260>ui.height)
    const large=ui.height>=616&&!tight
    const pageKey=g.phase+clueKey(g)
    if(local.spyPageKey!==pageKey){
      local.spyPageKey=pageKey
      local.cluePage=null
    }
    y=practiceStage(ui,g,me,local,a,x,y,w,large,clock,tight)
    if(clock&&!canVote)y=timer(y)
    if(me?.alive)y=controls(ui,g,me,local,refresh,act,a,x,y,w,tight)
    // With many practice seats the confirmation button is below the fold.
    // Show the timer before the list while the player reads and picks a clue.
    beforeList=clock&&canVote&&y+(tight?39:41)+(g.players.length-1)*(tight?62:63)+reserve+60>ui.height
    if(beforeList)y=timer(y)
    y=clueList(ui,g,meId,canVote,local,refresh,a,x,y,w,large,beforeList?0:reserve,tight)
  }else{
    // A wide, short voting screen can put the private card beside the
    // question, leaving the confirm button entirely inside the viewport.
    const side=clock&&canVote&&w>=480&&ui.height<420
    const start=y
    y=stage(ui,g,meId,a,local,refresh,x,y,side?w-148:w,clock)
    if(clock&&!canVote)y=timer(y)
    if(side)controls(ui,g,me,local,refresh,act,a,x+w-140,start+31,140,true)
    else if(me?.alive)y=controls(ui,g,me,local,refresh,act,a,x,y,w,compact)
  }
  if(!((typeof ENABLE_SPY_PRACTICE==='undefined'||ENABLE_SPY_PRACTICE)&&g.practice&&(g.phase==='speak'||g.phase==='vote'))){
    y=participants(ui,g,meId,local,refresh,a,room,x,y,w,canVote,reserve)
  }
  if(canVote){
    const target=g.players.find(p=>p.id===local.voteTarget)
    if(!beforeList)y=timer(y)
    ui.button(target?'确认投给 '+target.name:'请先选择玩家',x,y+6,w,46,()=>{
      if(!target)return
      if(!ui.reducedMotion&&local.spyMark)local.spyBallot={at:ui.now,to:local.spyMark,x:x+w/2,y:y+29}
      local.peek=false;refresh()
      act({type:'vote',targetId:target.id})
    },YELLOW,{disabled:!target})
    y+=60
  }
  if(remaining&&!local.readWord&&!me?.confirmed){
    for(let i=Math.min(3,remaining)-1;i>=0;i--){
      smallBack(ui,{...ui.cardOrigin,x:ui.cardOrigin.x+2*i,angle:-.14+i*.08})
    }
  }
  for(const paint of ui.spyFlights)paint()
  if(local.speakerSpot){
    const from=local.passFrom,to=local.speakerSpot
    const t=from&&!ui.reducedMotion?unit((ui.now-from.at)/310):1
    const mark=t<1?path({...from,w:18,h:18},{...to,w:18,h:18},t):to
    if(t<1)ui.animating=true
    ui.dot(mark.x,mark.y,10,YELLOW,INK,1.5)
    for(let i=-1;i<=1;i++){
      const h=i?2.5:5,cx=mark.x+4*i
      ui.line?.([cx,mark.y-h,cx,mark.y+h],INK,2.2)
    }
  }
  const slip=local.spyBallot
  if(slip){
    const t=unit((ui.now-slip.at)/305)
    if(t===1||ui.reducedMotion||!ui.ctx.translate)local.spyBallot=null
    else{
      const from={x:slip.x,y:slip.y,w:33,h:24,angle:.16}
      const to={...slip.to,w:16,h:13,angle:-.17}
      paintCard(ui,path(from,to,t),(w,h)=>{
        ui.box(-w/2,-h/2,w,h,3,CREAM,INK,1.3)
        ui.icon('check',0,0,h*.9,'#5832a8')
      })
      ui.animating=true
    }
  }
  ui.spyFlights.length=0
  return y
}
