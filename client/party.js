import {gameById} from './catalog.js'
import {miniClock} from './turn-clock.js'
import {ink,yellow,white,muted} from './draw.js'
import {exchangeCards,champions,selection,teaser,reel,recapMoments,keepsake,reportText,savePoster} from './moments.js'

const green='#097758', mint='#b6f0d8', lavender='#eae3ff'
const plus=v=>v>0?'+'+v:String(v)
const duration=ms=>Math.floor(ms/60000)+'′'+String(Math.floor(ms/1000)%60).padStart(2,'0')+'″'
const title=id=>gameById[id]?.title||'好友局'
const mode=id=>(ENABLE_SPY_PRACTICE || ENABLE_POKER || ENABLE_DDZ || ENABLE_UNO || typeof ENABLE_FUSE!=='undefined'&&ENABLE_FUSE || typeof ENABLE_SYNC!=='undefined'&&ENABLE_SYNC)&&id==='practice'?'陪练':'好友'
const record=p=>p.won+' 胜 / '+p.played+' 局'
const levels={easy:'休闲',normal:'标准',hard:'高手'}
const practiceLabel=(ENABLE_SPY_PRACTICE || ENABLE_POKER || ENABLE_DDZ || ENABLE_UNO || typeof ENABLE_FUSE!=='undefined'&&ENABLE_FUSE || typeof ENABLE_SYNC!=='undefined'&&ENABLE_SYNC)?'陪练':''
const practiceCount=r=>practiceLabel&&r.practice?'含 '+r.practice+' 局'+practiceLabel:''

export function partyMessage(s,a,msg){
  if(!['party','recap'].includes(msg.type))return false
  if(s.room?.code===msg.code && s.modal?.type==='party'){
    if(msg.type==='party'){s.modal.report=msg.report;s.modal.loading=false}
    else if(s.modal.matchId===msg.recap.matchId)s.modal.recap=msg.recap
    a.refresh()
  }
  return true
}

function seating(ui,s,a,w) {
  const {room,session}=s
  const {box,button,avatar,text,hit}=ui
  const me=room.players.find(p=>p.id===session.id)
  const host=room.hostId===session.id
  const current=!!room.game, game=gameById[room.gameId]
  const selected=room.players.filter(p=>p.seated)
  const wait=room.players.filter(p=>p.queue).sort((a,b)=>a.queue-b.queue)
  const watchers=room.players.filter(p=>!p.seated && !p.queue && !p.bot)
  const max=game.max
  const full=selected.filter(p=>!p.bot).length>=max
  const choice=me.seated||me.queue
  const rebuy=ENABLE_POKER&&me.busted
  const status=rebuy?'筹码已用完':me.seated?(me.ready?'已上桌':'待准备'):me.queue?'排队第 '+me.queue+' 位':me.invited?'房主邀请你上桌':'观战中'
  const cmd=(choice)=>a.send({type:'seat',choice,settingsVersion:room.settingsVersion,serial:room.serial})
  const next=current?'下一局':'本局'
  box(0,4,w,136,19,choice?'#d5f5e7':'#ffedb7',ink,1.8,3)
  avatar(me.avatar,35,38,43)
  text(next+' · '+status,66,27,17,ink,900,'left',w-71)
  const tip=rebuy?(me.canRebuy?'可补 1 次，或向朋友借筹码':'补码已用完，可借筹码或观战'):ENABLE_POKER&&me.chips!=null&&(!current||room.game.phase==='ended')?
    '余额 '+me.chips+'  ·  已投入 '+me.buyIns*1000+'  ·  净额 '+plus(me.score):current&&room.game.phase!=='ended'?'本局不变，选择只影响下局':
    me.queue?'有人让位后按排队顺序入座':me.seated?'改为观战后不计分':'上桌即准备，桌满自动排队'
  text(tip,66,52,12,muted,600,'left',w-73)
  const bw=(w-41)/2
  if(rebuy)button(me.canRebuy?'补码或借入':'借筹码',15,78,bw,43,()=>a.open('chips'),yellow,{size:14})
  else button(choice&&!me.ready?'确认准备':me.queue?'排队中':me.seated?'已上桌':full?'加入排队':'上桌并准备',15,78,bw,43,()=>cmd('play'),yellow,{size:14,disabled:!!choice&&me.ready})
  if(rebuy)button('继续观战',26+bw,78,bw,43,a.close,white,{size:14})
  else button(me.queue?'退出排队':me.invited?'暂不加入':me.seated?(current?'下局观战':'改为观战'):'观战中',26+bw,78,bw,43,()=>cmd('watch'),white,{size:14,disabled:!choice&&!me.invited})
  let y=164
  if(host&&!current){
    if((ENABLE_SPY_PRACTICE || ENABLE_POKER || ENABLE_DDZ || ENABLE_UNO || typeof ENABLE_FUSE!=='undefined'&&ENABLE_FUSE || typeof ENABLE_SYNC!=='undefined'&&ENABLE_SYNC) && game.practiceSize && (room.gameId!=='spy'||room.spyPractice)){
      text('机器人难度',2,y+10,15)
      text('调整后需重新准备',w-2,y+10,12,muted,500,'right')
      const size=(w-20)/3
      for(const [i,[level,label]] of Object.entries(levels).entries()){
        button(label,i*(size+10),y+33,size,38,()=>a.send({type:'botLevel',level}),room.botLevel===level?mint:white,{size:14})
      }
      y+=94
    }
    box(0,y,w,63,15,white,'#dbd9d0',1)
    text('负方让位',14,y+20,15)
    text('仅有人排队时轮换，按入座顺序让位',14,y+43,12,muted,500,'left',w-86)
    box(w-63,y+17,48,28,15,room.rotation?green:'#9c9fac',null)
    ui.dot(w-(room.rotation?29:49),y+31,10,white)
    hit(room.rotation?'关闭负方让位':'开启负方让位',0,y,w,63,()=>a.send({type:'rotation',enabled:!room.rotation}))
    y+=83
  }else{
    const level=practiceLabel&&room.players.some(p=>p.bot)?'  ·  '+levels[room.botLevel]+practiceLabel:''
    text((room.rotation?'负方让位已开启':'自由轮换')+level,2,y+6,14,muted,600)
    y+=32
  }
  for(const [label,list] of [['上桌',selected],['排队',wait],['观战',watchers]]){
    if(!list.length&&label!=='上桌')continue
    text(label+'  '+list.length+(label==='上桌'?' / '+max:''),2,y+8,16)
    if(label==='上桌')text(game.title,w-3,y+8,13,muted,600,'right')
    y+=30
    for(const p of list){
      const invite=host && !p.bot && p.online && !p.seated && !p.queue && me.id!==p.id
      box(0,y,w,49,13,p.id===me.id?'#fff2c9':white,null)
      avatar(p.avatar,26,y+24,32)
      text(p.name+(p.id===me.id?' · 我':''),50,y+24,14,ink,700,'left',w-147)
      const state=!p.online?'离线':p.invited?'已邀请':p.queue?'第 '+p.queue+' 位':p.seated?p.ready?'已准备':'待准备':'观战'
      if(invite&&!p.invited)button('邀请上桌',w-90,y+6,81,34,()=>a.send({type:'inviteSeat',id:p.id}),mint,{size:13})
      else text(state,w-14,y+24,13,p.online&&p.seated?green:muted,600,'right')
      y+=55
    }
    y+=15
  }
  return y
}

function banner(ui,w,report){
  const {text,box,avatar,dot,icon}=ui
  const leaders=champions(report),mvp=leaders[0]
  const tied=leaders.length>1
  box(0,5,w,135,20,'#ffda60',ink,2,3)
  for(const [x,y] of [[w-92,32],[w-20,75],[w-98,96]])icon('spark',x,y,15,'#fff6c9')
  text(tied?'并列 MVP':mvp?'聚会 MVP':'聚会足迹',18,30,14,'#69410e',800)
  const champion=tied?leaders.length>2?leaders.length+' 位朋友':leaders.map(p=>p.name).join('、'):mvp?.name||'等你首胜'
  if(leaders.length===2&&champion.length*22>w-114){
    for(const [i,p] of leaders.entries())text(p.name,17,53+i*24,Math.min(18,Math.floor((w-114)/[...p.name].length)),ink,900,'left',w-114)
  }else text(champion,17,64,tied?22:26,ink,900,'left',w-114)
  if(tied){
    for(const [i,p] of leaders.slice(0,2).entries())avatar(p.avatar,w-74+36*i,56+7*i,45)
  }else if(mvp){
    dot(w-55,59,33,'#fff6cd',ink)
    avatar(mvp.avatar,w-55,59,55)
  }else ui.logo(w-55,59,56)
  text(report.players.length+' 位朋友   ·   '+report.total+' 局   '+practiceCount(report),18,112,14,ink,700,'left',w-30)
}

function honors(ui,p,w,y){
  let x=0
  for(const label of p.honors){
    const length=[...label].length*12+19
    if(x+length>w){x=0;y+=30}
    ui.box(x,y,length,24,9,lavender,null)
    ui.text(label,x+length/2,y+12,12,'#513687',800,'center')
    x+=length+5
  }
  return y+(x?33:0)
}

function overview(ui,s,a,w,report,platform){
  const {text,button,avatar,hit,box}=ui
  const open=(key,value)=>{s.modal[key]=value;s.modalScroll=0;a.refresh()}
  const m=s.modal
  const current=selection(report,m.pick,m.extra)
  const featured=current.list[current.index]
  const details=d=>{
    m.recap=null
    m.returnScroll=s.modalScroll
    open('matchId',d.matchId)
    a.send({type:'recap',matchId:d.matchId})
  }
  const pick=item=>{
    m.matchId=m.recap=null
    m.pick=item
    open('arg','moments')
  }
  const actions=y=>{
    const bw=(w-11)/2
    const edition=()=>keepsake(report,featured,s.offline,practiceCount(report))
    button('保存战报',0,y,bw,41,async()=>{
      try{
        await savePoster(platform,edition())
        a.toast(platform.wechat?'已保存到相册':'已生成战报图片')
      }catch{a.toast('当前设备无法保存，请复制战报')}
    },yellow,{size:15,icon:'spark'})
    button('复制战报',bw+11,y,bw,41,async()=>{
      let ok=false
      try{ok=await platform.copyText(reportText(edition()))}catch{}
      a.toast(ok?'战报已复制':'复制失败，请保存图片')
    },white,{size:15})
    return y+54
  }
  if(!m.matchId&&m.arg==='moments')return reel(ui,w,current,{pick,details,history:()=>open('arg','history'),actions})
  if(m.player||s.offline&&m.arg!=='history'&&!m.matchId){
    const p=s.offline?report.players[0]:report.players.find(p=>p.id===m.player)
    if(!p){m.player=null;return 0}
    avatar(p.avatar,36,39,60)
    text(p.name,80,26,21,ink,900,'left',w-85)
    text(record(p)+' · 最长连胜 '+p.bestStreak,80,54,14,green)
    let y=honors(ui,p,w,90)+12
    for(const stat of p.stats){
      box(0,y,w,76,16,white,'#e2ddd4',1)
      text(title(stat.gameId)+' · '+(s.offline?'单机':mode(stat.mode)),15,y+24,15)
      text(record(stat),15,y+51,13,muted,600)
      text(plus(stat.score)+' 分',w-16,y+39,17,stat.score>0?green:ink,900,'right',w*.37)
      y+=86
    }
    if(s.offline){
      if(featured)y=teaser(ui,w,y,featured,()=>pick(featured))
      y=actions(y)
      text('返回游戏厅后，本次战报会清空',w/2,y+13,13,muted,600,'center',w)
      y+=35
    }
    return y
  }
  if(m.matchId){
    const d=m.recap
    if(!d){text('正在读取回顾…',w/2,46,15,muted,600,'center');return 90}
    text('第 '+d.number+' 局 · '+title(d.gameId)+' · '+(s.offline?'单机':mode(d.mode)),0,22,18,ink,800,'left',w)
    text(d.title,0,51,14,green,800,'left',w-3)
    let y=78
    for(const p of d.players){
      box(0,y,w,43,12,p.won?'#d6f6e7':white,null)
      avatar(p.avatar,24,y+21,29)
      text(p.name,47,y+21,14,ink,700,'left',w-148)
      text(plus(p.change)+' 分',w-13,y+21,15,p.won?green:muted,800,'right')
      y+=48
    }
    y=recapMoments(ui,w,y,d.moments,item=>{m.extra=item;pick(item)})
    text('关键操作',1,y+25,16)
    text('用时 '+duration(d.duration),w-4,y+25,13,muted,600,'right')
    y+=56
    for(const event of d.events){
      const elapsed=Math.max(0,event.at-(d.at-d.duration))
      text(duration(elapsed),0,y+11,12,muted,600)
      ui.dot(50,y+11,4,green)
      const size=Math.max(12,Math.floor((w-65)/14))
      const chars=[...event.text]
      while(chars.length){
        text(chars.splice(0,size).join(''),64,y+11,14,ink,600,'left',w-64)
        y+=21
      }
      y+=13
    }
    return y
  }
  if(m.arg==='history'){
    text('保留最近 30 局，仅回顾公开信息',2,20,13,muted)
    let y=46
    for(const d of report.recent){
      box(0,y,w,86,15,white,'#e5e0d7',1.3)
      text('第 '+d.number+' 局  '+title(d.gameId),14,y+20,15)
      text((s.offline?'单机':mode(d.mode))+' · '+duration(d.duration),w-12,y+20,12,muted,600,'right')
      text(d.title,14,y+44,13,green,700,'left',w-32)
      text(d.winners.length?'胜方  '+d.winners.join('、'):'平局',14,y+65,12,muted,600,'left',w-55)
      text('›',w-21,y+60,24,ink,700,'center')
      hit('回顾第 '+d.number+' 局',0,y,w,86,()=>details(d))
      y+=97
    }
    return y
  }
  banner(ui,w,report)
  let y=featured?teaser(ui,w,157,featured,()=>pick(featured)):157
  if(!s.offline&&s.room.festival&&s.room.festival.phase!=='free'){
    const awards=s.room.festival.phase==='awards'
    button(awards?'颁奖典礼':'聚会积分榜',0,y,w,42,()=>a.open('festival',awards?'awards':'ranking'),mint,{size:15,icon:'spark'})
    y+=55
  }
  y=actions(y)
  y=exchangeCards(ui,report.social,w,y)
  text('朋友榜',0,y+23,17)
  text('按胜局、胜率、连胜排序',w,y+23,12,muted,500,'right')
  y+=46
  for(const [i,p] of report.players.entries()){
    box(0,y,w,72,15,p.id===s.session.id?'#fff1c5':white,'#e4dfd6',1)
    text(i+1,16,y+35,14,muted,800,'center')
    avatar(p.avatar,47,y+35,35)
    text(p.name,72,y+22,w<320&&p.name.length>8?12:15,ink,800,'left',w-161)
    text(record(p),w-13,y+22,13,green,800,'right')
    text(p.honors.join(' · ')||'最长连胜 '+p.bestStreak,72,y+48,12,'#7455ae',600,'left',w-115)
    text('›',w-19,y+47,21,ink,800,'center')
    hit('查看 '+p.name+' 的荣誉',0,y,w,72,()=>{m.returnScroll=s.modalScroll;open('player',p.id)})
    y+=81
  }
  return y
}

export function partyModal(ui,s,a,platform){
  const m=s.modal
  if(!s.room || !['party','seating'].includes(m?.type))return false
  const {screenWidth:W,screenHeight:H,box,within,text,ctx,hit}=ui
  const seats=m.type==='seating',detail=m.player||m.matchId
  const w=Math.min(446,W-38), x=(W-w)/2
  const tabs=!seats&&!detail&&m.report?.total
  const top=tabs?112:64
  box(0,0,W,H,0,'#fffaf0',null)
  ui.targets=[]
  ctx.save()
  ctx.beginPath();ctx.rect(0,top,W,H-top);ctx.clip()
  let used
  within(x,top-s.modalScroll,()=>{
    if(seats)used=seating(ui,s,a,w)
    else if(!m.report?.total){
      ui.logo(w/2,75,67)
      text(!m.report?'正在读取…':'第一局结束后，这里会有战报',w/2,144,17,ink,800,'center',w)
      text(s.offline?'返回游戏厅后，本次战报会清空':'同一房间换游戏，胜局与荣誉会保留',w/2,176,13,muted,500,'center',w)
      used=206
    }else used=overview(ui,s,a,w,m.report,platform)
  })
  ctx.restore()
  ui.targets=ui.targets.filter(t=>t.y>=ui.oy+top && t.y<ui.oy+H)
  s.modalLimit=Math.max(0,used+top+26-H)
  if(s.modalScroll>s.modalLimit){s.modalScroll=s.modalLimit;a.refresh()}
  if(s.modalLimit){
    const bar=(H-top)**2/(H-top+s.modalLimit)
    box(W-5,top+(H-top-bar)*s.modalScroll/s.modalLimit,3,bar,2,'#15193340',null)
  }
  const heading=seats?'上桌与观战':m.player?'个人荣誉':m.matchId?'对局回顾':s.offline?'本次战报':'聚会战报'
  text(heading,x,31,ui.clock?.active&&w<340?17:22,ink,900,'left',w-(ui.clock?.active?173:73))
  if(ui.clock?.active)miniClock(ui,x+w-167,31,96)
  box(x+w-62,12,62,36,15,white,ink,1.6)
  text(detail?'返回':'关闭',x+w-31,30,14,ink,800,'center')
  hit(detail?'返回战报':'关闭',x+w-68,6,76,48,()=>{
    if(!detail)return a.close()
    m.player=m.matchId=m.recap=null
    s.modalScroll=m.returnScroll||0;a.refresh()
  })
  if(tabs){
    box(x,58,w,42,14,'#ebe8e1',null)
    const labels=[s.offline?'我的表现':'榜单与荣誉','精彩回顾','对局回顾']
    const keys=[undefined,'moments','history'],size=w/labels.length
    for(const [i,label] of labels.entries()){
      const left=x+i*size
      if(m.arg===keys[i])box(left+2,60,size-4,38,13,yellow,ink,1.6)
      text(label,left+size/2,79,w<320?14:15,ink,800,'center',size-6)
      hit(label,left,58,size,42,()=>{m.arg=keys[i];s.modalScroll=0;a.refresh()})
    }
  }
  return true
}
