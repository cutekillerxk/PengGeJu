import {ink,yellow,white,muted} from './draw.js'
import {colors,point,pen,maxChunk,undoInk,canAppend} from '../server/games/sketch-ink.js'
import {drawInk} from './sketch-ink.js'

export const sketchRules=[
  '每个人轮流画一次。画手有 12 秒从三个词中挑一个，超时自动选第一个。请保密，不写字、不说出答案。',
  '画手有 60 秒作画。其他人根据画面、类别和字数输入答案。答错可以再猜，只有自己看到反馈。猜不出可以放弃本题。',
  '第一个猜对得 3 分，其余猜对各得 2 分。每有一人猜对，画手加 1 分。全员猜对或放弃后提前揭晓。',
  '总分最高者各记 1 分战绩，允许并列。整局无人猜中则不计战绩。'
]
export const sketchSoloRules=[
  '第一题看示范画手逐笔作画，根据类别和字数输入答案。答错可重试，也可放弃本题看答案。',
  '第二题轮到你选词画画。示范画手使用预先绘制的例图，不能识别你的画。练习作画不计分，画完点「完成作品」。'
]

const mint='#a0f1d8',deep='#125950',cream='#fff3c5',peach='#ffb39c'
const names=['黑','红','橙','黄','绿','蓝','紫','橡皮擦']
const sizes=['细','中','粗']
const firstSolver=g=>g.players.find(p=>p.solved&&p.gain===3)
function shortName(p,limit=4){
  const name=p.name||'玩家'
  return [...name].length>limit?[...name].slice(0,limit-1).join('')+'…':name
}

// Only follow newly received, public ink. A snapshot, undo or cleared
// sheet should never leave a floating pen where the last line used to be.
function liveInk(ui,s,g,x,y,w,h){
  const length=g.ink.length
  const still=ui.lowFx||ui.reducedMotion
  const added=length>s.lastLength&&!still
  if(added)s.tip={at:ui.now}
  else if(still||length<s.lastLength)s.tip=null
  s.lastLength=length
  drawInk(ui.ctx,g.ink,x,y,w,h,added?s.tip:null)
  const tip=s.tip
  if(!tip||!tip.color||tip.color===white)return
  const age=(ui.now-tip.at)/360
  if(age<0||age>=1)return
  ui.animating=true
  const cx=x+w*tip.x,cy=y+h*tip.y,dx=tip.x>.88?-1:1,dy=tip.y<.18?1:-1
  const k=1-age**3
  const point=(u,v)=>[cx+dx*(u+v)*k,cy+dy*(u-v)*k]
  const line=(pairs,fill)=>ui.line(pairs.flatMap(([u,v])=>point(u,v)),ink,1.3*k,fill)
  line([[2,0],[6,-2.6],[17,-2.6],[17,2.6],[6,2.6]],cream)
  line([[6,-2.6],[14,-2.6],[14,2.6],[6,2.6]],tip.color)
}

function notebook(ui,x,y,w,h){
  const {box,dot,line}=ui
  box(x-9,y-8,w+18,h+16,13,'#58c9bc',ink,2.2,3)
  box(x-5,y-3,w+10,h+7,7,'#117e77',null)
  box(x-1,y+2,w+2,h,4,'#d3ecea',null)
  box(x,y,w,h,4,white,null)
  for(let i=0;i<7;i++){
    const px=x+w*(i+1)/8
    dot(px,y-4,3.2,ink)
    line([px,y-5,px,y-14],ink,4.5)
    line([px,y-6,px,y-13],white,1.5)
  }
}

function framed(ui,x,y,w,h,g,id,a){
  const {box,line,text,icon,avatar}=ui
  const artist=g.players.find(p=>p.id===g.turnId)
  const first=firstSolver(g)
  // Mount the finished piece without covering even the sheet's corners.
  box(x-9,y-9,w+18,h+46,12,'#f8b849',ink,2.2,3)
  box(x-6,y-6,w+12,h+40,9,'#fff4d5',null)
  box(x-2,y-2,w+4,h+4,4,'#e8bc76',null)
  box(x,y,w,h,0,white,null)
  for(const edge of [x+15,x+w-38]){
    line([edge,y-5,edge+23,y-8],ink,9)
    line([edge,y-5,edge+23,y-8],'#94e6d4',6)
  }
  const cy=y+h+18
  const invite=(p,label,left)=>{
    if(!ui.allowReact||p.bot||p.id===id)return
    box(left,cy-12,w*.5-6,24,12,mint,null)
    ui.hit(label+p.name,left,cy-16,w*.5-6,34,()=>a.react(p.id))
  }
  invite(artist,'回应画手 ',x+1)
  icon('pencil',x+12,cy,15,deep)
  text(artist.id===id?'你的作品':shortName(artist,w<268?2:4)+' 的作品',x+25,cy,13,ink,800,'left',w*.5-33)
  if(first){
    invite(first,'回应最先猜中者 ',x+w*.5+4)
    avatar(first.avatar,x+w*.5+17,cy,20,'happy',first.id)
    const lead=first.id===id?'你':shortName(first,w<268?2:w<300?3:4)
    text(lead+' 最先猜中',x+w*.5+30,cy,w<300?12:13,deep,800,'left',w*.5-33)
  }else text(g.solo&&artist.id===id?'自由练习':'无人猜中',x+w-6,cy,13,muted,700,'right')
}

function bonus(ui,g,s,me,myPen){
  const reveal=g.phase==='result'
  const personal=!!me?.gain
  const drawing=myPen&&!reveal
  const label=personal?(myPen?'画手':'猜中')+' +'+me.gain:
    reveal&&g.solo&&myPen?'练习':s.correct+' 人猜中'
  const r=drawing?35:41,x=ui.width-(drawing?106:55)
  ui.box(x-r,56,r*2,31,15,personal?deep:'#ffffffa3',null)
  ui.text(label,x,71,drawing?13:14,personal?white:deep,800,'center')
  const age=(ui.now-s.sparkAt)/540
  if(ui.lowFx||ui.reducedMotion||!(age>=0&&age<1))return
  ui.animating=true
  for(const sign of [-1,1]){
    ui.icon('spark',x+sign*(r-3),71+sign*(10+age*11),Math.sin(age*Math.PI)*17,white)
  }
}

// The local sheet is painted immediately. A single outstanding batch and
// ordered edit queue keep undo/clear in sync with sparse server echoes.
function stream(g,local,act,refresh,a){
  const s=local.sketch
  const now=Date.now()
  if(s.sent!=null){
    if(g.rev>s.sent.base)s.sent=null
    else if(now-s.sent.at<4000)return
    else{
      s.sent=null
      s.queue=[]
      s.full=false
      a.toast('同步变慢，已恢复服务器画板')
    }
  }
  if(!s.queue.length){s.sheet=g.ink;return}
  if(now<s.nextAt){refresh();return}
  const op=s.queue.shift()
  s.sent={base:g.rev,at:now}
  s.nextAt=now+150
  act({...op,round:g.round,base:g.rev})
}

function drawing(ui,x,y,w,h,s,refresh,a){
  let last
  function add(px,py,end=false){
    if(s.full)return
    const nx=(px-x)*512/w,ny=(py-y)*384/h
    const now=Date.now()
    if(last){
      // Discard sub-pixel jitter. Preserve the final point even when the
      // platform coalesces a fast swipe into down/up only.
      const d=Math.hypot(last.x-nx,last.y-ny)
      if(d<1.8||!end&&now-last.at<19&&d<10)return
    }
    const chunk=(last?'':pen(s.color,s.color===7?2:s.size))+point(nx,ny)
    if(!canAppend(s.sheet,chunk)||s.queue.length>=32){
      s.full=true
      a.toast('画板已满，撤销一笔或清空后继续')
      return
    }
    const pending=s.queue[s.queue.length-1]
    if(pending?.type==='ink'&&pending.chunk.length+chunk.length<=maxChunk)pending.chunk+=chunk
    else s.queue.push({type:'ink',chunk})
    s.sheet+=chunk
    last={x:nx,y:ny,at:now}
    refresh()
  }
  ui.hit('画板',x,y,w,h,()=>a.toast('在白纸上按住并拖动来画画'))
  ui.drag('画板',x,y,w,h,{
    silent:true,
    start(x,y){last=null;add(x,y);ui.sound('pencil')},
    move:add,
    end(x,y){add(x,y,true)},
    cancel(){last=null}
  })
}

function controls(ui,s,g,act,refresh){
  const {width:w,text,box,dot,button,hit}=ui
  let y=s.bottom
  const cell=(w-8)/8
  for(let i=0;i<8;i++){
    const x=4+(i+.5)*cell,selected=s.color===i
    const label=i===7?'橡皮擦':names[i]+'色画笔'
    dot(x,y+21,selected?16:12,colors[i],selected?ink:'#00000029',selected?2.4:1.5)
    if(i===7){
      ui.line([x-8,y+22,x,y+13,x+7,y+19,x-1,y+28,x-5,y+28,x-8,y+25,x-8,y+22],ink,1.6,'#ffc4be')
      ui.line([x-4,y+18,x+3,y+24],ink,1.5)
    }else if(selected)ui.icon('check',x,y+21,19,i===2||i===3?ink:white)
    hit(label,x-cell/2,y,cell,42,()=>{s.color=i;s.clearUntil=0;refresh()})
  }
  y+=50
  const width=Math.min(152,(w-24)*.42),bw=(w-24-width)/2
  box(4,y,width,40,12,'#ece9e0',null)
  for(let i=0;i<3;i++){
    const l=4+i*width/3
    if(s.size===i&&s.color!==7)box(l,y,width/3,40,11,mint,ink,1.8)
    dot(l+width/6,y+20,[2.4,4.7,8.4][i],ink)
    hit(sizes[i]+'笔',l,y,width/3,40,()=>{
      s.size=i
      if(s.color===7)s.color=0
      s.clearUntil=0
      refresh()
    })
  }
  function edit(type){
    s.queue.push({type})
    s.sheet=type==='undo'?undoInk(s.sheet):''
    s.clearUntil=0
    s.full=false
    refresh()
  }
  const ask=s.clearUntil>ui.now
  button('撤销',12+width,y,bw,39,()=>edit('undo'),white,{disabled:!s.sheet,size:14})
  button(ask?'确定清空':'清空',20+width+bw,y,bw,39,()=>{
    if(ask)edit('clear')
    else{s.clearUntil=ui.now+2500;refresh()}
  },ask?peach:white,{disabled:!s.sheet,size:14})
  y+=53
  if(g.solo){
    button('完成作品',4,y,w-11,42,()=>act({type:'finish',round:g.round}),yellow,
      {disabled:!!(s.queue.length||s.sent)})
    text('自由练习 · 示范画手不会识图或评分',w/2,y+64,13,muted,600,'center',w-12)
    y+=85
  }else{
    const first=firstSolver(g)
    const note=s.full?'画板已满，请撤销或清空':first?
      shortName(first)+' 最先猜中':'只画图，不说答案 · 每人猜中加 1 分'
    text(note,w/2,y+9,13,first?deep:muted,first?800:600,'center',w-12)
    y+=28
  }
  return y
}

function choices(ui,g,act,mine,local,refresh){
  const {width:w,box,text,button,icon,hit}=ui
  const hidden=mine&&local.hideSketch
  box(4,48,w-11,94,18,mint,ink,2.1,3)
  text(mine?'记住画词，别泄题':'画手正在选词',19,78,w<345?18:20,deep,900,'left',w-102)
  text(mine?'只画图，不写字、不说答案':'看画面猜词，先猜中得 3 分',19,113,13,deep,700,'left',w-104)
  ui.art('sketch',w-85,59,66,71,15)
  let y=158
  if(!mine){
    text(Math.max(0,Math.ceil((g.deadline-ui.now)/1000))+' 秒后自动选词',w/2,y+18,14,muted,700,'center')
    return y+58
  }
  ui.actionClock(4,y,w-10,36)
  y+=48
  if(hidden){
    button('点开看词',4,y,w-11,51,()=>{local.hideSketch=false;refresh()},yellow)
    return y+75
  }
  for(const [i,q] of g.choices.entries()){
    const label='画词 '+q.word, pressed=ui.down===label
    box(4,y+(pressed?2:0),w-11,59,16,pressed?cream:white,ink,2,pressed?0:3)
    box(16,y+13,70,34,10,[cream,'#e8deff','#ffe3dc'][i],null)
    text(q.category,51,y+30,14,ink,700,'center')
    text(q.word,101,y+30,21,ink,900,'left',w-154)
    icon('pencil',w-34,y+30,22,deep)
    hit(label,4,y,w-11,62,()=>act({type:'choose',index:i,round:g.round}))
    y+=73
  }
  return y+8
}

function board(ui,g,id,me,myPen,local,refresh,a){
  const {width:w,text,box,hit,icon}=ui
  const s=local.sketch,reveal=g.phase==='result'
  const hidden=myPen&&(local.hideSketch||s.masked)&&!reveal
  const label=reveal?'答案':myPen?'画词':'提示'
  const value=reveal?g.word:hidden?'已隐藏':myPen?g.word:g.category+' · '+g.length+' 个字'
  box(4,46,w-11,51,13,reveal?yellow:myPen?cream:mint,null)
  text(label,17,71,14,ink,700)
  // Reserve the real width of the gain badge and hide button. They share
  // this line with the private word once the first player guesses it.
  const space=myPen&&!reveal?(s.correct?w-210:w-134):w-162
  const size=Math.min(w<340&&!myPen&&!reveal?16:20,Math.floor(space/[...value].length))
  text(value,62,71,size,ink,900,'left',space)
  if(myPen&&!reveal){
    if(s.correct)bonus(ui,g,s,me,myPen)
    text(hidden?'显示':'隐藏',w-38,71,14,deep,800,'center')
    hit(hidden?'点开看词':'隐藏画词',4,46,w-11,51,()=>{
      local.hideSketch=false
      s.masked=!hidden
      refresh()
    })
  }else bonus(ui,g,s,me,myPen)
  const available=ui.height-(myPen&&g.solo?349:293)
  const width=Math.min(w-28,Math.max(231,available*4/3))
  const height=width*.75,x=(w-width)/2-1,y=119
  if(reveal)framed(ui,x,y,width,height,g,id,a)
  else notebook(ui,x,y,width,height)
  const sheet=myPen&&!reveal?s.sheet:g.ink
  if(!reveal&&!myPen)liveInk(ui,s,g,x,y,width,height)
  else if(sheet)drawInk(ui.ctx,sheet,x,y,width,height)
  if(!sheet){
    icon('pencil',w/2,y+height/2-18,34,'#b8bdc9')
    text(reveal?'本题没有落笔':myPen?'在这里画画':'等画手落笔…',w/2,y+height/2+21,15,muted,600,'center')
  }
  if(myPen&&!reveal)drawing(ui,x,y,width,height,s,refresh,a)
  return y+height+(reveal?51:21)
}

function audience(ui,g,me,local,y,act,a){
  const {width:w,button,box,text}=ui
  const s=local.sketch
  if(!me)return y+7
  if(me.done){
    const status=me.solved?'先保密，等大家一起揭晓':'已放弃本题'
    box(4,y,w-11,45,12,me?.solved?mint:cream,null)
    text(status,w/2,y+22,16,ink,800,'center')
    return y+58
  }else{
    const ask=s.passUntil>ui.now
    button('输入答案',4,y,w-118,45,()=>{
      s.passUntil=0
      a.input({title:'猜词 · '+g.category+' · '+g.length+' 个字',value:'',placeholder:'输入答案，再点确定',maxLength:12},value=>{
        if(local.sketch!==s||!value.trim())return
        act({type:'guess',round:g.round,text:value.trim()})
      })
    },yellow,{disabled:!g.ink,size:17})
    button(ask?'确定放弃':'放弃本题',w-104,y,97,45,()=>{
      if(ask)act({type:'pass',round:g.round})
      else{s.passUntil=ui.now+2600;a.refresh()}
    },ask?peach:white,{size:14})
  }
  const first=firstSolver(g)
  const hint=g.solo?'示范画手正在逐笔作画':
    first?shortName(first)+' 最先猜中 · 其他人猜中得 2 分':'答错可再猜 · 第一个猜对得 3 分'
  text(hint,w/2,y+69,13,muted,700,'center',w-12)
  return y+91
}

function seats(ui,g,id,y,a){
  const {width:w,text,box,avatar,hit}=ui
  const end=g.phase==='ended',reveal=g.phase==='result'
  const list=end?[...g.players].sort((a,b)=>b.score-a.score):g.players
  const cols=w>=430?3:2,cell=(w-4)/cols,rows=Math.ceil(list.length/cols)
  list.forEach((p,i)=>{
    const x=4+i%cols*cell,top=y+Math.floor(i/cols)*54
    const artist=p.id===g.turnId,won=end&&g.winnerIds.includes(p.id)
    const title=(p.id===id?'我 · ':'')+p.name
    const role=artist?'画手':p.solved?p.gain===3?'最先猜中':'猜中':p.passed?'放弃':p.bot?'示范':reveal?'未猜中':g.phase==='choose'?'等选词':'猜词中'
    const note=end?(won?'优胜 · ':'')+(p.bot?'示范画手':'猜中 '+p.hits+' 题'):role+(p.gain?' +'+p.gain:'')
    box(x,top,cell-7,47,12,won?yellow:!end&&artist?cream:p.solved&&!end?'#d5f7ea':'#f1eee9',null)
    avatar(p.avatar,x+21,top+24,29,won||p.solved?'happy':undefined,p.id)
    ui.seat(p.id,x+21,top+24,15)
    text(title,x+43,top+15,13,ink,800,'left',cell-83)
    text(note,x+43,top+33,12,artist||p.solved?deep:muted,600,'left',cell-60)
    if(!p.bot)text(p.score+' 分',x+cell-15,top+15,12,deep,900,'right')
    if(ui.allowReact)hit('互动 '+p.name,x,top,cell-7,47,()=>a.react(p.id))
  })
  return y+rows*54
}

export function sketch(ui,g,id,act,local,refresh,a){
  const {width:w,text,box,button}=ui
  const key=[g.match,g.round,g.phase].join('/')
  if(local.sketch?.key!==key){
    local.sketch={key,queue:[],sheet:g.ink,nextAt:0,color:0,size:1}
  }
  const s=local.sketch
  const artist=g.players.find(p=>p.id===g.turnId),me=g.players.find(p=>p.id===id)
  const myPen=artist.id===id
  if(g.phase==='ended'){
    const title=g.solo?'画猜练习结束':g.voided?'本局无人猜中':g.winnerIds.includes(id)?'你是画猜高手！':'画猜排行榜'
    box(4,8,w-11,94,18,me&&g.winnerIds.includes(id)?yellow:mint,ink,2.2,3)
    text(title,20,37,22,ink,900)
    text(g.voided?'本局不计战绩':me?'你共猜中 '+me.hits+' 题 · 累计 '+me.score+' 分':'共 '+g.total+' 题',20,75,15,deep,700)
    return seats(ui,g,id,120,a)
  }
  box(4,5,89,28,14,ink,null)
  text('第 '+g.round+' / '+g.total+' 题',48,19,13,white,800,'center')
  text(myPen?'你是画手':artist.bot?'示范画手':'画手 · '+artist.name,104,19,14,ink,800,'left',w-195)
  if(me)text('我得 '+me.score+' 分',w-7,19,13,deep,800,'right')
  if(g.phase==='choose')return seats(ui,g,id,choices(ui,g,act,myPen,local,refresh),a)
  if(myPen&&g.phase==='draw'){
    // On re-entry from sharing or backgrounding, discard any partial
    // gesture from the old socket. Manually hiding the word keeps the pen.
    if(local.hideSketch){
      s.sheet=g.ink
      s.queue=[]
      s.sent=null
      s.masked=true
      local.hideSketch=false
    }
    stream(g,local,act,refresh,a)
  }
  const count=g.players.filter(p=>p.solved).length
  if(count>s.correct||g.phase==='result'&&s.correct==null&&count)s.sparkAt=ui.now
  s.correct=count
  let y=board(ui,g,id,me,myPen,local,refresh,a)
  const seconds=Math.max(0,Math.ceil((g.deadline-ui.now)/1000))
  if(g.phase==='result'){
    if(me&&!me.done){
      button(g.round===g.total?'查看结果':'下一题',4,y,w-11,44,()=>act({type:'result',round:g.round}),yellow)
      y+=56
    }
    text(seconds+' 秒后自动继续',w/2,y+10,14,deep,700,'center')
    y+=32
  }else{
    if(me&&!me.done)ui.actionClock(4,y,w-11,36,{label:myPen?'画出这个词':'输入你猜到的词'})
    else text(seconds+' 秒后揭晓答案',w/2,y+18,14,deep,800,'center')
    s.bottom=y+41
    y=myPen?controls(ui,s,g,act,refresh):audience(ui,g,me,local,s.bottom,act,a)
  }
  return seats(ui,g,id,y,a)
}
