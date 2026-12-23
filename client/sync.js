import {streamers,unanimous} from './poll-effects.js'
import {paintCard,path,selectionLift} from './physical.js'
import {ink,yellow,muted,white} from './draw.js'
import {defaults,readQuestions,rounds} from '../server/games/sync-settings.js'

const pink='#ffacc3',rose='#942a53',mint='#a0f0d7',teal='#13584b'
const paper=['#ffe4ab','#dcd3ff','#a9f0dc','#ffbbcc']
const letter=i=>String.fromCharCode(65+i)
const privacy=anonymous=>anonymous?'匿名答题':'揭晓时公开答案'

export function syncLobby(ui,s,a,host,y){
  const {width:w,box,text,button}=ui
  const {anonymous,mode,count=0}=s.room.syncSettings||defaults
  box(3,y,w-7,63,16,'#ffe4ec',null)
  text(mode==='people'?'谁最有可能':'默契问答',16,y+20,15,rose,800)
  text(privacy(anonymous)+' · '+(count?'自编 '+count+' 题':'随机 5 题'),16,y+43,12,rose,600,'left',w-(host?128:32))
  if(host)button('题目设置',w-107,y+12,92,36,()=>a.open('syncSettings'),white,{size:14})
  return y+75
}

export function syncPanel(ui,s,a,inner,platform){
  const {box,text,button,hit,icon}=ui
  const w=inner+40,m=s.modal
  if(!m.draft){
    const c=s.room.syncSettings||defaults
    m.draft={mode:c.mode,anonymous:c.anonymous,poll:'',people:'',[c.mode]:c.custom||'',version:s.room.settingsVersion}
  }
  const d=m.draft,people=d.mode==='people'
  const prompt=people?'谁最可能开一家宠物店？':'周末想去哪？|海边|公园|家里'
  const config={mode:d.mode,anonymous:d.anonymous,custom:d[d.mode]}
  const count=config.custom.split(/\r?\n/).filter(s=>s.trim()).length
  function select(y,label,chosen,fn){
    for(const [i,name] of label.entries()){
      const width=(inner-10)/2
      button(name,20+i*(width+10),y,width,40,()=>{fn(i);a.refresh()},chosen===i?pink:white,{size:w<330?13:15})
    }
  }
  return {title:'题目设置',height:469,draw(){
    select(66,['默契问答','谁最有可能'],+people,i=>{d.mode=i?'people':'poll'})
    text(people?'每题从同桌玩家中选一位，可选自己':'先选自己的答案，再猜全桌最热门的选项',w/2,131,13,muted,600,'center',inner)
    select(151,['匿名答题','公开答案'],+!d.anonymous,i=>{d.anonymous=!i})
    text(d.anonymous?'仅显示总票数和命中成绩':'揭晓时，所有人可看到每个人的答案',w/2,217,13,d.anonymous?muted:rose,600,'center',inner)
    box(20,242,inner,80,12,white,'#d3bece',1.5)
    text(count?'自编题目 · '+count+' 道':'自编题目（可选）',32,264,15,ink,800)
    icon('pencil',w-43,264,18,rose)
    text(config.custom.split(/\r?\n/).find(s=>s.trim())||prompt,32,298,13,count?ink:muted,600,'left',inner-24)
    hit('编辑题目',20,242,inner,80,()=>platform.input({
      title:people?'一行一道选人题':'一行一题，用 | 隔开题目和 2–4 个选项',
      value:config.custom,placeholder:prompt,maxLength:880,multiline:true
    },value=>{
      if(s.modal!==m||d.mode!==config.mode)return
      d[d.mode]=value.trim();a.refresh()
    }))
    text(people?'每行一个题干，每题最多 30 字':'题干 30 字内，选项 10 字内，用 | 分隔',20,346,13,muted,600,'left',inner)
    text('最多 '+rounds+' 道，不足时随机补齐',20,375,13,muted,600,'left',inner-78)
    if(count){
      text('清空自编',w-20,375,13,rose,800,'right')
      hit('清空自编',w-94,356,76,37,()=>{d[d.mode]='';a.refresh()})
    }
    button('应用设置',20,402,inner,44,()=>{
      try{readQuestions(config)}catch(error){return a.toast(error.message)}
      a.send({type:'syncSettings',...config,settingsVersion:d.version})
    },yellow)
  }}
}

// Prefer as few lines as possible and then balance their actual rendered widths.
// Attach closing marks to the preceding glyph, including repeated punctuation.
export function questionLines(ctx,question,width){
  if(ctx.measureText(question).width<=width)return [question]
  const tokens=[]
  for(const ch of question){
    const prev=tokens.length-1
    if(prev>=0&&(/[，。、！？；：」）】”’…,.!?;:)]/u.test(ch)||/[（「【“‘(]$/u.test(tokens[prev])))
      tokens[prev]+=ch
    else tokens.push(ch)
  }
  const best=[{lines:[],cost:0}]
  for(let end=1;end<=tokens.length;end++){
    let row='',choice=null
    for(let pos=end-1;pos>=0;pos--){
      row=tokens[pos]+row
      const space=width-ctx.measureText(row).width
      if(space<0&&pos<end-1)break
      const {lines,cost}=best[pos]
      const next=cost+space*space
      if(!choice||lines.length+1<choice.lines.length||lines.length+1===choice.lines.length&&next<choice.cost)
        choice={lines:[...lines,row],cost:next}
    }
    best.push(choice)
  }
  return best[best.length-1].lines
}

function title(ui,g,step,local,progress){
  const {width:w,box,text,ctx,icon}=ui,answer=g.phase==='answer'
  const reveal=g.phase==='result'
  box(4,4,85,26,13,ink,null)
  text('第 '+g.round+' / '+g.total+' 题',46,17,13,white,800,'center')
  if(!reveal)text(step,99,17,13,ink,800,'left',w-194)
  text(privacy(g.anonymous),w-8,17,12,muted,700,'right')
  const size=w<340?17:19
  if(local.title?.width!==w||local.title.question!==g.question){
    ctx.font='bold '+size+'px "PingFang SC", "Microsoft YaHei", sans-serif'
    local.title={width:w,question:g.question,lines:questionLines(ctx,g.question,w-44)}
  }
  const {lines}=local.title
  const h=(reveal?60:24)+lines.length*25
  if(!reveal&&ui.surface?.id&&ui.themeCloth)ui.themeCloth(4,44,w-11,h,20)
  else box(4,44,w-11,h,20,reveal?'#ffde7e':answer?'#ffc9d8':'#c8baff',ink,2.3,3)
  if(reveal){
    icon('spark',24,68,16,white)
    text(step,38,68,13,ink,800,'left',w-62)
  }
  lines.forEach((row,i)=>text(row,20,(reveal?99:68)+i*25,size,ink,900,'left',w-42,.25))
  if(reveal&&progress>=0&&unanimous(g))streamers(ui,w,44,h,progress)
  return 44+h+13
}

// All seat hit regions are separate from answer buttons. Choosing a person
// in a poll never triggers a public reaction or shows a selection on others' screens.
function seats(ui,g,id,y,a,focus,covered=false){
  const {width:w,box,text,avatar,hit}=ui
  const publicAnswers=!covered&&g.phase==='result'&&!g.anonymous&&g.result.votes>=2
  const end=g.phase==='ended'
  const list=end?[...g.players].sort((x,y)=>y.hits-x.hits):
    publicAnswers?[...g.players].sort((x,y)=>(x.answer??99)-(y.answer??99)):g.players
  const columns=w>415?3:2
  const cw=(w-8)/columns
  const row=end?52:45
  for(const [i,p] of list.entries()){
    const x=4+cw*(i%columns),top=y+Math.floor(i/columns)*row,cy=top+(row-6)/2
    const won=end&&g.winnerIds.includes(p.id)
    const display=p.id===id?'我 · '+p.name:p.name
    const fg=won?'#8c4f08':p.done?teal:muted
    const same=publicAnswers&&focus!=null&&p.answer===focus
    box(x,top,cw-5,row-6,13,won?'#ffdf7c':same?paper[focus%4]:p.done?'#dbf7ed':'#f3eee5',same?ink:null,1.5)
    const left=won?54:41,cx=won?x+26:x+21
    avatar(p.avatar,cx,cy,29,won?'happy':undefined,p.id)
    ui.seat(p.id,cx,cy,15)
    text(display,x+left,cy-8,13,ink,800,'left',cw-left-10)
    const note=publicAnswers?(p.answer==null?'未投票':letter(p.answer)+' · '+g.options[p.answer]):
      end?(won?'优胜 · ':'')+'猜中 '+p.hits+' 题':
      g.phase==='result'?(p.done?'已看完':'看结果'):p.done?'已提交':'思考中'
    text(note,x+left,cy+9,12,fg,600,'left',cw-left-10)
    if(ui.allowReact)hit('互动 '+p.name,x,top,cw-5,row-6,()=>a.react(p.id))
  }
  return y+Math.ceil(list.length/columns)*row
}

// Names with an identical prefix must still be distinguishable when voting.
function personName(ui,value,x,y,width,size){
  const chars=[...value]
  if(chars.length*size<=width)return ui.text(value,x,y,size,ink,750,'left',width)
  const half=Math.ceil(chars.length/2),font=Math.min(13,Math.floor(width/half))
  ui.text(chars.slice(0,half).join(''),x,y-7,font,ink,750,'left',width)
  ui.text(chars.slice(half).join(''),x,y+7,font,ink,750,'left',width)
}

function options(ui,g,local,step,refresh,y){
  const {width:w,box,text,hit,avatar,icon}=ui
  const named=g.mode==='people'
  const cols=named?2:1,cw=(w-4)/cols
  const row=named?Math.max(44,Math.min(51,Math.floor((ui.height-y-95)/Math.ceil(g.options.length/2)))):53
  const gap=named?6:10
  for(const [i,value] of g.options.entries()){
    const x=4+(i%cols)*cw,top=y+row*Math.floor(i/cols)
    const selected=local.pick===i
    const label=(g.phase==='answer'?'选择 ':'预测 ')+letter(i)+' '+value
    const press=ui.down===label?2:0
    const cy=top+(row-gap)/2+press-selectionLift(ui,local,i,selected?3:0)
    if(selected)local.answerPose={x:x+(cw-10)/2,y:cy,w:cw-10,h:row-gap}
    box(x,cy-(row-gap)/2,cw-10,row-gap,13,selected?'#ffec9e':white,selected?ink:'#c9c4bc',selected?2.5:1.6,selected?2:0)
    if(named)avatar(g.players[i].avatar,x+21,cy,28)
    else{
      box(x+9,cy-14,29,28,9,paper[i%4],null)
      text(letter(i),x+23.5,cy,15,ink,900,'center')
    }
    const alert=selected?ink:'#bcb4bb'
    if(named)personName(ui,value,x+39,cy,cw-79,14)
    else text(value,x+51,cy,16,ink,750,'left',cw-105)
    ui.dot(x+cw-31,cy,9,selected?ink:white,alert,1.6)
    if(selected)icon('check',x+cw-31,cy,13,white)
    hit(label,x,top,cw-10,row-gap+2,()=>{
      if(local.syncStep!==step)return
      local.pick=selected?null:i;refresh()
    })
  }
  return y+row*Math.ceil(g.options.length/cols)
}

// A locked choice becomes an identical back. No letter, player portrait or
// selection colour can travel with it or be inferred from a neighbour's seat.
function backs(ui,g,local,y){
  const {width:w}=ui
  const count=g.players.filter(p=>p.done).length
  const dx=Math.min(15,Math.max(6,(w*.4-45)/Math.max(1,count-1)))
  const left=27+dx*(count-1)
  const phase=local.lock
  const t=phase&&!ui.reducedMotion?Math.min(1,Math.max(0,(ui.now-phase.at)/360)):1
  for(let i=0;i<count;i++){
    const to={x:27+dx*i,y:y+38,w:36,h:48,angle:.14*(i%3-1)}
    const moving=i===count-1&&t<1
    const pose=moving?path(phase.from,to,t):to
    if(moving)ui.animating=true
    paintCard(ui,pose,(cw,ch)=>{
      ui.box(-cw/2,-ch/2,cw,ch,6,white,ink,1.6)
      ui.box(3-cw/2,3-ch/2,cw-6,ch-6,4,'#6142a6',null)
      ui.icon('spark',0,0,Math.min(20,cw*.55),yellow)
    },moving?Math.cos(Math.PI*t):1)
  }
  return left+29
}

function tally(ui,g,y,progress,local,refresh){
  const {width:w,text,box}=ui
  const {votes,leading,counts}=g.result
  if(votes<2){
    box(4,y,w-8,58,14,'#fff0d3',null)
    text('少于 2 人作答，本题跳过',w/2,y+29,16,ink,800,'center')
    return y+73
  }
  const named=g.mode==='people',cols=named?2:1,cw=(w-4)/cols
  const row=named?40:45
  if(progress<0){
    const h=row*Math.ceil(g.options.length/cols)
    const cy=y+(h-8)/2
    box(4,y,w-14,h-8,16,'#483583',ink,2,3)
    const scale=1+Math.sin(progress*7)*.06
    ui.dot(w/2,cy,Math.min(37,(h-14)*.46)*scale,yellow,ink,2)
    text('开！',w/2+6,cy,27*scale,ink,900,'center')
    for(const sign of [-1,1]){
      ui.icon('spark',w/2+sign*64,cy-6,20*scale,white)
      ui.icon('spark',w/2+sign*86,cy+8,12*scale,pink)
    }
    ui.hit('揭晓票数',4,y,w-14,h-8,()=>{
      local.openAt=ui.now
      ui.sound?.('flip')
      refresh()
    })
    return y+h+3
  }
  const interactive=!g.anonymous
  for(const [i,opt] of g.options.entries()){
    const x=4+cw*(i%cols),top=y+row*Math.floor(i/cols),cy=top+(row-8)/2
    const t=Math.min(1,Math.max(0,(progress-.018*i)/.75))
    const width=cw-10,win=leading.includes(i)&&t>.78
    const focus=interactive&&local.focus===i
    box(x,top,width,row-8,11,white,focus?rose:win?ink:'#dfd9d4',focus?2.6:win?2:1)
    const bar=(width-4)*counts[i]/votes*t
    if(bar>0)box(x+2,top+2,bar,row-12,9,win?mint:'#e5deff',null)
    text(letter(i),x+9,cy,13,ink,900)
    if(named)personName(ui,opt,x+24,cy,width-66,13)
    else text(opt,x+28,cy,15,ink,700,'left',width-74)
    text(Math.round(t*counts[i])+' 票',x+width-9,cy,13,win?teal:muted,900,'right')
    if(interactive&&counts[i])ui.hit('查看 '+letter(i)+' 的同桌',x,top,width,row-8,()=>{
      local.focus=focus?null:i
      refresh()
    })
  }
  return y+row*Math.ceil(g.options.length/cols)+3
}

function summary(ui,g,id,a){
  const {width:w,box,text,icon}=ui
  const me=g.players.find(p=>p.id===id),won=g.winnerIds.includes(id)
  const message=g.voided?'本局无有效预测':!g.winnerIds.length?'这局全桌都猜错了':won?'你最懂这一桌！':'默契排行榜'
  box(4,5,w-11,124,21,won?'#ffda68':'#ffccdb',ink,2.1,3)
  icon('spark',29,34,23,white)
  text(message,49,34,22,ink,900,'left',w-69,.25)
  text(g.voided?'本局不计战绩':me?'你共猜中 '+me.hits+' / '+g.total+' 题':'本局共 '+g.total+' 题',20,71,16,ink,800)
  text('全桌默契度  '+(g.agreement===null?'—':g.agreement+'%'),20,102,16,ink,900)
  text('统计所有有效题中，任意两人选择相同的比例',w/2,153,13,muted,600,'center',w-13)
  return seats(ui,g,id,174,a)
}

export function sync(ui,g,id,act,local,refresh,a){
  if(g.phase==='ended')return summary(ui,g,id,a)
  const {width:w,text,button,box}=ui
  const step=[g.match,g.round,g.phase].join('/')
  if(local.syncStep!==step){
    local.syncStep=step
    local.pick=null
    local.focus=g.phase==='result'&&!g.anonymous&&g.result.votes>=2?g.mine?.answer:null
    // Keep the server's existing result clock and the next button live.
    // A fresh reveal can be tapped open, or it opens itself after one beat.
    local.openAt=g.phase==='result'&&g.result.votes>=2&&ui.motion?.old?.phase==='predict'&&
      !ui.reducedMotion?ui.now+1000:null
    local.lock=null
  }
  const me=g.players.find(p=>p.id===id)
  const pending=g.players.filter(p=>!p.done).length
  const answer=g.phase==='answer',reveal=g.phase==='result'
  const goal=answer?(g.mode==='people'?'① 选人':'① 作答'):'② 猜多数'
  const progress=local.openAt==null||ui.reducedMotion?1:Math.min(1,(ui.now-local.openAt)/620)
  const covered=progress<0
  if(progress<1)ui.animating=true
  const result=covered?'答案已锁定 · 点开看票数':unanimous(g)?'全桌同心！'+g.result.votes+' 人答案一致':'本题揭晓 · '+g.result?.votes+' 人作答'
  let y=title(ui,g,reveal?result:goal,local,progress)
  const seconds=Math.max(0,Math.ceil((g.deadline-ui.now)/1000))
  if(reveal){
    y=tally(ui,g,y,progress,local,refresh)
    const mine=g.mine
    if(mine&&g.result.votes>=2){
      const guess=mine.guess,correct=g.result.leading.includes(guess)
      box(4,y,w-10,42,12,!covered&&correct?mint:'#efe7ff',null)
      const desc=guess===null?'本题未预测':correct?'猜中 '+letter(guess)+'！':'猜的是 '+letter(guess)
      if(covered)text(g.result.votes+' 份答案 · 即将自动揭晓',w/2,y+21,14,ink,800,'center')
      else{
        text(desc,14,y+21,15,ink,800)
        text('累计猜中 '+me.hits+' 题',w-18,y+21,14,ink,800,'right')
      }
      y+=52
    }
    const label=g.round===g.total?'查看结果':'下一题'
    if(me&&!me.done){
      button(label,4,y,w-12,43,()=>act({type:'result',round:g.round}),yellow)
      y+=55
    }
    text(seconds+' 秒后自动继续 · 全员确认可提前进入',w/2,y+12,13,muted,600,'center',w-14)
    y+=35
  }else if(me&&!me.done){
    y=options(ui,g,local,step,refresh,y)
    ui.actionClock(4,y,w-11,35,!answer&&pending===1?{label:'锁定即揭晓'}:{})
    y+=45
    const picked=local.pick
    button(answer?'锁定答案':'锁定预测',4,y,w-12,45,()=>{
      if(local.syncStep===step&&picked!==null){
        local.lock={at:ui.now,from:local.answerPose}
        act({type:g.phase,round:g.round,index:picked})
      }
    },yellow,{disabled:picked===null})
    y+=60
  }else{
    box(4,y,w-9,76,16,'#ddf6ed',null)
    const left=backs(ui,g,local,y)
    const label=!me?'等待大家提交':!answer&&g.mine.answer===null?'未答题，等待揭晓':answer?'答案已扣下':'预测已扣下'
    const center=(left+w-10)/2
    text(label,center,y+25,17,teal,800,'center',w-left-14)
    text((answer?'接着猜多数':'全员锁定即揭晓')+' · '+seconds+'s',center,y+53,13,teal,600,'center',w-left-14)
    y+=91
  }
  const named=reveal&&!covered&&!g.anonymous&&g.result.votes>=2
  const group=named?local.focus!=null?'选择 '+letter(local.focus)+' 的同桌已高亮':'点票数查看同答案的朋友':'同桌玩家'
  text(reveal?group:'还有 '+pending+' 人未提交',6,y+13,14,ink,800)
  if(me&&!reveal)text('已猜中 '+me.hits+' 题',w-8,y+13,13,muted,600,'right')
  return seats(ui,g,id,y+34,a,local.focus,covered)
}
