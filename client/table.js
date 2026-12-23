import {gameById} from './catalog.js'
import {ink,yellow,muted,white} from './draw.js'
import {unoLobby} from './uno-room.js'
import {festivalStrip} from './festival.js'
import {header} from './social.js'
import {teamNames} from './extras.js'
import {syncLobby} from './sync.js'
import {predictionControls,predictionResult} from './prediction.js'
import {readyStrip,roundHeight,roundStrip} from './round.js'

function roomActions(ui,s,a,y,seatLabel,options={}){
  const {room,session}=s
  const {box,text,hit,line}=ui
  const x=options.offset||0,w=ui.width-x,h=options.height||42
  const host=room.hostId===session.id
  const series=room.festival&&room.festival.phase!=='free'
  const showNext=!series&&!!room.next&&s.games?.length>1&&(host||room.next.open||room.next.mode==='league')
  const report='聚会战报'+(options.count&&room.partyCount&&(!showNext&&!series||w>377)?' · '+room.partyCount+' 局':'')
  const items=[[report,()=>a.open('party'),options.guest]]
  if(seatLabel)items.unshift([seatLabel,()=>a.open('seating'),options.invited])
  if(series)items.push(['聚会积分榜',()=>a.open('festival','ranking')])
  if(showNext)items.push(['下一局玩什么',()=>a.open('next'),room.next.open])
  const width=(w-6)/items.length
  box(x+3,y,w-6,h,13,'#ffffffdc','#e2ddd3',1.2)
  for(const [i,[label,open,priority]] of items.entries()){
    const left=x+3+i*width
    if(i>0)line([left,y+12,left,y+h-12],'#dfd8ce',1.4)
    if(priority||ui.down===label||ui.hot===label)box(left+3,y+3,width-6,h-6,10,priority?yellow:'#e8e6ff',null)
    text(label,left+width/2,y+h/2,Math.min(14,Math.floor((width-8)/[...label].length)),priority?ink:'#45445d',800,'center',width-7)
    hit(label,left,y,width,h,open)
  }
}

function chipsLabel(room,id){
  return room.loans?.some(l=>l.lenderId===id && l.status==='pending')?'借筹码 · 待确认':
    room.loans?.length?'借还记录':'借筹码'
}

function refill(ui,room,a,y){
  ui.button('补 1000 上桌',3,y,ui.width-9,45,()=>a.send({
    type:'rebuy',serial:room.serial,settingsVersion:room.settingsVersion
  }),yellow)
}

function soloFinish(ui,room,a,me,y,canStart,offset){
  const {width:w,button,text}=ui
  const half=(w-16)/2
  if(ENABLE_POKER&&me?.busted){
    text(me.canRebuy?'本桌可补码一次，补码不抵消亏损':'本桌筹码和补码已用完，可返回游戏厅重新开桌',w/2,y+12,13,muted,600,'center',w-8)
    y+=30
    if(me.canRebuy){refill(ui,room,a,y);y+=56}
  }else if(canStart){
    const width=half-offset/2
    button('对局设置',offset+3,y,width,45,()=>a.send({type:'lobby'}),white)
    button('再来一局',offset+width+12,y,width,45,()=>a.send({type:'start',serial:room.serial,settingsVersion:room.settingsVersion}),yellow)
    y+=offset?roundHeight:56
  }else{
    button('调整人数',offset+3,y,w-offset-9,45,()=>a.send({type:'lobby'}),yellow)
    y+=offset?roundHeight:56
  }
  button('本次战报',3,y,half,38,()=>a.open('party'),'#ccf3e8',{size:14})
  button('返回游戏厅',half+12,y,half,38,()=>a.homeOffline(),white,{size:14})
  return y+50
}

function interval(ui,s,a,y,host,waiting){
  const {width:w,button,text}=ui
  const f=s.room.festival
  const awards=f.phase==='awards'
  if(!awards){
    const game=gameById[f.plan[f.round]]
    text('下一轮 · '+game.title,3,y+13,16,ink,800)
    text(game.range+' 人 · '+game.time+' 分钟',w-4,y+13,13,muted,600,'right')
    y+=39
  }
  const split=host&&!waiting
  const x=split?12+(w-18)*.39:3
  if(split)button('回到房间',3,y,x-12,46,()=>a.send({type:'lobby'}),white,{size:15})
  if(awards)button('查看奖项',x,y,w-x-6,46,()=>a.open('festival','awards'),yellow)
  else if(host)button('进入下一轮',x,y,w-x-6,46,()=>a.send({type:'festival',action:'advance'}),yellow)
  else text('等待房主进入下一轮',w/2,y+23,15,muted,700,'center')
  y+=59
  roomActions(ui,s,a,y,'上桌与观战')
  y+=53
  if(awards&&host){
    button('回到自由娱乐',3,y,w-9,41,()=>a.open('festival','free'),white,{size:14})
    y+=54
  }
  return y+12
}

function lobby(ui,s,a,info,host,me,y){
  const {width:w,box,text,button,art,hit,icon}=ui
  const {room,offline}=s
  if(offline){
    const half=(w-16)/2
    button('返回游戏厅',3,y,half,38,()=>a.homeOffline(),white,{size:14})
    button('本次战报'+(room.partyCount?' · '+room.partyCount+' 局':''),half+12,y,half,38,()=>a.open('party'),'#ccf3e8',{size:14})
    y+=53
  }else{
    const bw=Math.min(107,Math.floor((w-146)/2))
    const compact=w<344
    box(2,y,w-5,62,16,'#ffe69e',null)
    text('房间号',15,y+15,11,'#805716',700)
    text(room.code,14,y+39,compact?25:29,ink,900,'left',w-2*bw-30)
    const control=(label,x,fn,primary)=>{
      const width=host?bw:110
      box(x,y+11,width,40,12,ui.down===label?yellow:primary?white:s.display?.status==='live'?'#b6f6d7':'#ffffff68',null)
      text(label,x+width/2,y+31,compact?13:14,ink,800,'center')
      hit(label,x,y+9,width,44,fn)
    }
    if(host)control('聚会大屏',w-18-2*bw,()=>a.open('screen'))
    control('邀请好友',w-11-(host?bw:110),()=>a.open('invite'),true)
    y+=73
    y=festivalStrip(ui,s,a,y)
    if(['between','awards'].includes(room.festival?.phase))return interval(ui,s,a,y,host,true)
  }
  if(ENABLE_UNO&&room.gameId==='uno'){
    y=unoLobby(ui,s,a,host,y)
  }else{
    art(info.id,4,y+3,65,52,11)
    text(info.title,80,y+17,18,ink,900,'left',w-165)
    text(info.range+' 人 · '+info.time+' 分钟',80,y+41,12,muted,500,'left',w-160)
    hit('查看玩法',2,y,w-94,58,()=>a.open('rules',info.id))
    const change=!offline&&host&&s.games.length>1
    const label=change?'换游戏':'规则'
    box(w-78,y+10,74,38,12,ui.down===label?yellow:'#eeebfa',null)
    text(label,w-41,y+29,14,'#514080',800,'center')
    hit(label,w-86,y+5,84,48,()=>a.open(change?'switch':'rules',room.gameId))
    y+=69
    if(ENABLE_SPY&&room.gameId==='spy'&&room.spySettings){
      const {custom,packName,theme,count}=room.spySettings
      const title=custom?(host?packName:'房主自定义词库'):theme||'全库随机'
      y-=2
      box(2,y,w-5,60,16,'#efe8ff','#ded2f8',1)
      text(title,16,y+19,15,'#412872',800,'left',w-(host?125:30))
      text(count+' 对词 · '+(count===1?'每局相同':!custom&&!theme?'全部主题':'每局随机抽取'),16,y+41,12,'#675388',600,'left',w-119)
      if(host){
        box(w-104,y+12,91,36,12,'#ffffff',null)
        icon('pencil',w-88,y+30,15,'#6945b3')
        text('词库设置',w-77,y+30,13,'#58359b')
        hit('词库设置',2,y,w-5,60,()=>a.open('spyLibrary'))
      }
      y+=72
    }
  }
  if(typeof ENABLE_SYNC!=='undefined'&&ENABLE_SYNC&&room.gameId==='sync')y=syncLobby(ui,s,a,host,y)
  const seats=room.players, online=seats.filter(p=>p.online && p.seated)
  if(ENABLE_POKER&&room.gameId==='poker'){
    const blind=room.smallBlind??10
    const width=offline?w-6:(w-14)/2
    const option=(label,x,action,fill)=>{
      box(x,y,width,42,12,ui.down===label?yellow:fill,null)
      text(label,x+width/2,y+21,w<330?13:14,ink,800,'center',width-8)
      hit(label,x,y,width,42,()=>a.open(action))
    }
    option('盲注 '+blind+'/'+(blind*2),3,'blinds','#d7f7e7')
    if(!offline){
      const label=chipsLabel(room,me.id)
      option(label,width+11,'chips',label.includes('确认')?yellow:'#eeebfa')
    }
    y+=54
  }
  if(typeof ENABLE_FUSE!=='undefined'&&ENABLE_FUSE&&room.gameId==='fuse'){
    box(2,y,w-5,49,14,'#eae3ff',null)
    text('每队 2 人 · '+(online.length%2?'还差 1 人成队':Math.floor(online.length/2)+' 队'),14,y+24,14,ink,800,'left',w-134)
    button('搭档分组',w-113,y+5,101,36,()=>a.open('teams'),white,{size:14})
    y+=61
  }
  const canAdd=host&&info.practiceSize&&(room.gameId!=='spy'||room.spyPractice)&&room.gameId!=='sketch'
  // Put the primary action before the grid. Adding guests, titles or a
  // waiting list must not push "ready" another screen down.
  if(!offline||!me?.busted){
    const shortage=Math.max(0,info.min-online.length)
    const missing=shortage?'还差 '+shortage+' 人开局':
      typeof ENABLE_FUSE!=='undefined'&&ENABLE_FUSE&&room.gameId==='fuse'&&online.length%2?'请补齐双人队伍':
      !online.some(p=>!p.bot)?'请安排真人上桌':''
    const settingsVersion=room.settingsVersion
    if(!offline)y=readyStrip(ui,online,me,host,missing,shortage,y)
    else{
      if(missing)text(missing,w/2,y+11,13,muted,600,'center',w-8)
      y+=missing?31:4
    }
    if(host)button('开始游戏',3,y,w-9,50,()=>a.send({type:'start',settingsVersion,serial:room.serial}),yellow,{disabled:!!missing||!offline&&online.some(p=>!p.ready),size:18})
    else if(!me?.seated){
      const label=ENABLE_POKER&&me?.busted?(me.canRebuy?'补码或观战':'借入或观战'):me?.invited?'查看邀请':me?.queue?'查看排队':'我要上桌'
      button(label,3,y,w-9,50,()=>a.open('seating'),yellow)
    }
    else button(me?.ready?'取消准备':'准备好了',3,y,w-9,50,()=>a.send({type:'ready',ready:!me?.ready,settingsVersion}),me?.ready?'#ccf3e8':yellow,{size:18})
    y+=62
  }
  if(offline){
    const level={easy:'休闲',normal:'标准',hard:'高手'}[room.botLevel]||'标准'
    text(room.gameId==='sketch'?'单机 · 画猜练习':'单机 · '+level+'难度',6,y+13,14,ink,800,'left',w-134)
  }else{
    const waiting=seats.filter(p=>p.queue).length
    const label=ENABLE_POKER&&me?.busted?(me.canRebuy?'补码或观战':'借入或观战'):me?.invited?'查看邀请':me?.queue?'排队第 '+me.queue+' 位':me?.seated?'上桌与观战':'观战中 · 上桌'
    roomActions(ui,s,a,y,host||me?.seated?label:null,{height:42,count:true,invited:me?.invited})
    y+=58
    const watching=seats.filter(p=>p.online&&!p.seated&&!p.queue).length
    const attendance=waiting?' · '+waiting+' 人排队':watching?' · '+watching+' 人观战':''
    text('房间成员'+attendance,6,y+13,14,ink,800,'left',w-134)
  }
  const count=seats.filter(p=>p.bot).length
  if((typeof ENABLE_PRACTICE==='undefined'||ENABLE_PRACTICE)&&canAdd){
    const label=offline?'机器人设置':count?'机器人 × '+count:'添加机器人'
    box(w-121,y-4,117,34,12,'#c9f1e3',null)
    icon('robot',w-101,y+13,18)
    text(label,w-52,y+13,13,ink,700,'center')
    hit(label,w-124,y-9,124,43,()=>a.open('bots'))
  }else text('最多 '+info.max+' 人',w-6,y+13,13,muted,600,'right')
  y+=40
  const cols=seats.length>6||w>=456?3:2
  const cell=(w-6-(cols-1)*8)/cols
  const compact=cell<135
  const hasTitles=seats.some(p=>p.flair?.title)
  const rowH=(compact?95:73)+(hasTitles?17:0)
  for(const [i,p] of seats.entries()){
    const x=2+i%cols*(cell+8),top=y+Math.floor(i/cols)*rowH
    const owner=p.id===room.hostId, mine=p.id===me?.id
    const cx=compact?x+cell/2:x+28,cy=top+(compact?25:32)
    const status=offline&&mine?'玩家':!p.online?'离线':p.queue?'排队 #'+p.queue:!p.seated?(owner?'房主观战':'观战'):owner?'房主':(typeof ENABLE_PRACTICE==='undefined'||ENABLE_PRACTICE)&&p.bot?'机器人':p.ready?'已准备':'未准备'
    box(x,top,cell,rowH-8,15,mine?'#fff3c8':p.online?white:'#eeedea',mine?'#edb741':'#e8e3d9',1.4)
    ui.avatar(p.avatar,cx,cy,compact?36:40,undefined,p.id)
    ui.seat(p.id,cx,cy,20)
    if(!p.bot&&!offline){
      const r=compact?14:16
      ui.dot(cx+r,cy+r,7,p.online&&p.seated?p.ready?'#16785b':'#f8b735':'#9693a1',white,1.7)
      if(p.ready&&p.online&&p.seated)ui.icon('check',cx+r,cy+r,10,white)
    }
    const pos=compact?'center':'left',left=compact?cx:x+53,avail=compact?cell-6:cell-59
    const nickname=mine&&[...p.name].length*14+30>avail?'我 · '+p.name:p.name+(mine?' · 我':'')
    text(nickname,left,top+(compact?55:21),compact?13:14,ink,800,pos,avail)
    const score=ENABLE_POKER&&p.chips!=null?' · '+p.chips:p.played?' · '+(p.score>0?'+':'')+p.score:''
    const team=typeof ENABLE_FUSE!=='undefined'&&ENABLE_FUSE&&p.team?teamNames[p.team-1]+' · ':''
    text(team+status+score,left,top+(compact?73:43),12,p.ready&&p.online?'#08795b':muted,600,pos,avail)
    if(p.flair?.title)text(p.flair.title,left,top+(compact?91:60),12,'#674696',800,pos,avail)
    if(offline&&!mine)hit('互动 '+p.name,x,top,cell,rowH-8,()=>a.react(p.id))
    else if(host&&!mine&&!(room.gameId==='sketch'&&p.bot)){
      for(let j=0;j<3;j++)ui.dot(x+cell-17+j*4,top+9,1.2,muted)
      hit('管理'+p.name,x,top,cell,rowH-8,()=>a.open(p.bot?'kick':'manage',p.id))
    }
    if(!offline||mine)hit('互动 '+p.name,cx-22,cy-22,44,44,()=>a.react(p.id))
  }
  y+=Math.ceil(seats.length/cols)*rowH+8
  if(offline&&ENABLE_POKER&&me?.busted){
    if(me.canRebuy)refill(ui,room,a,y)
    else text('本桌筹码和补码已用完，可返回游戏厅重新开桌',w/2,y+16,13,muted,600,'center',w-8)
    return y+56
  }
  return y+8
}

export function table(ui,s,a) {
  const {width:w,text,within,button}=ui
  const {room,session}=s
  ui.offline=!!s.offline
  const g=room.game,host=session.id===room.hostId
  const me=room.players.find(p=>p.id===session.id)
  const info=gameById[room.gameId]
  const top=!g?47:ui.height<480?38:46
  header(ui,s,a,top)
  if(!g)return lobby(ui,s,a,info,host,me,top+3)
  const ended=g.phase==='ended'
  // Short landscape tables share one row for the result and primary actions.
  const intervalDue=['between','awards'].includes(room.festival?.phase)
  const offset=ended&&ENABLE_DDZ&&room.gameId==='ddz'&&w>=600&&!intervalDue?Math.floor(w*.5):0
  const reserve=ended?(s.offline?106:66)+(offset?0:roundHeight):0
  // Long result lists must remain fully scrollable. Keep the next hand on
  // the first screen instead of covering the last few players with a dock.
  const summaryFirst=ended&&!offset&&!intervalDue&&!room.settling&&
    (ui.height<515||ui.height<680&&g.players.length>6)
  ui.height=Math.max(180,ui.height-top-8-reserve)
  const stamped=ENABLE_UNO&&room.gameId==='uno'||ENABLE_DDZ&&room.gameId==='ddz'
  const act=action=>{
    const {match,decision}=g
    if(ENABLE_POKER&&room.gameId==='poker'&&g.phase!=='runout')action={...action,runout:true}
    // Drawing, shared reveals and private layouts allow concurrent actions.
    if(ENABLE_POKER&&room.gameId==='poker'&&g.phase==='runout'||
       typeof ENABLE_SKETCH!=='undefined'&&ENABLE_SKETCH&&room.gameId==='sketch'||
       typeof ENABLE_TIANJI!=='undefined'&&ENABLE_TIANJI&&room.gameId==='tianji'){
      return a.send({type:'act',match,decision,action})
    }
    const pending=s.local.pendingAction
    if(decision!==undefined && pending?.match===match && pending?.decision===decision && Date.now()-pending.at<2400)return
    s.local.pendingAction={match,decision,at:Date.now()}
    a.send({type:'act',match,decision,action:stamped?{...action,seq:g.seq}:action})
  }
  const details=origin=>{
    let used
    within(0,origin,()=>{
      used=info.render(ui,g,session.id,act,s.local,a.refresh,a,room)
    })
    return origin+used+8
  }
  let y=summaryFirst?top:details(top)
  if(ended){
    const next=room.players.filter(p=>p.online && p.seated)
    const ok=next.length>=info.min && (room.gameId!=='fuse'||!(next.length%2)) && next.every(p=>p.ready) && next.some(p=>!p.bot)
    if(!s.offline)y=predictionResult(ui,room,y)
    const after=roundStrip(ui,s,a,y,offset||w)
    if(room.settling)return after
    if(!offset)y=after
    if(s.offline){
      y=soloFinish(ui,room,a,me,y,ok,offset)
      return summaryFirst?details(y):y
    }
    if(intervalDue){
      y=festivalStrip(ui,s,a,y)
      return interval(ui,s,a,y,host,false)
    }
    const chips=ENABLE_POKER&&room.gameId==='poker'&&chipsLabel(room,me.id)
    const priority=chips&&(me.busted||chips.includes('确认'))
    const loans=()=>{
      button(chips,3,y,w-9,39,()=>a.open('chips'),chips.includes('确认')?yellow:'#c3f4df',{size:15})
      y+=51
    }
    if(priority)loans()
    if(ENABLE_POKER&&me?.canRebuy){
      ui.box(2,y,w-6,64,16,'#ffedc6',null)
      text('筹码用完了',14,y+18,15,ink,800)
      text('补码不抵消亏损',14,y+42,12,muted,600)
      button('补 1000 上桌',w-145,y+10,130,41,()=>a.send({type:'rebuy',serial:room.serial,settingsVersion:room.settingsVersion}),yellow,{size:14})
      y+=76
    }
    if(host){
      const span=w-offset
      button('回到房间',offset+3,y,span*.45,47,()=>a.send({type:'lobby'}),white)
      button(ok?'再来一局':'安排座位',offset+span*.45+15,y,span*.55-21,47,()=>ok?a.send({type:'start',serial:room.serial,settingsVersion:room.settingsVersion}):a.open('seating'),yellow)
    }else{
      const seatLabel=ENABLE_POKER&&me?.busted?'继续观战':me?.queue?'排队第 '+me.queue+' 位':me?.seated?'下局安排':'申请上桌'
      roomActions(ui,s,a,y,seatLabel,{height:47,guest:true,offset})
    }
    y+=60
    if(chips&&!priority)loans()
    if(host){
      roomActions(ui,s,a,y,'上桌与观战')
      y+=53
    }
  }else if(!s.offline&&!me?.playing){
    const label=ENABLE_POKER&&me?.busted?(me.canRebuy?'补码或观战':'借入或观战'):me?.queue?'排队第 '+me.queue+' 位':me?.seated?'下局已上桌':'申请下一局上桌'
    y=predictionControls(ui,s,a,y,label)
  }
  return summaryFirst?details(y):y
}
