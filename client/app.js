import {appendInk} from './live-ink.js'
import {stageChange,drawStage,clearStage} from './table-stage.js'
import {prepareLook,drawFrames} from './wardrobe.js'
import {painter,ink,white} from './draw.js'
import {games,gameById,randomName} from './catalog.js'
import {home} from './home.js'
import {table} from './table.js'
import {dialogs} from './dialogs.js'
import {celebrate} from './celebrate.js'
import {ruleChange} from './uno-room.js'
import {reactions,offerReaction,sendReaction} from './social.js'
import {clearLive,liveChange,rememberEcho,receiveNudge,playPraise,recentPlay,spectating,reminderTarget} from './live-interaction.js'
import {characterFrame,characterTick} from './characters.js'
import {frameBudget} from './frame-budget.js'
import {socialKind} from '../server/reaction-types.js'
import {updateHighlight,drawHighlight,clearHighlight} from './table-highlights.js'
import {signals} from './extras.js'
import {updateMotion,beginCardFrame,clearMotion} from './card-motion.js'
import {partyMessage} from './party.js'
import {feedback,seatPulse} from './feedback.js'
import {clockFrame,drawClock,turnClock,seatClock,timeoutText,clockCue} from './turn-clock.js'
import {tourSteps,positionTour,drawTour} from './lobby-tour.js'
import {acceptSeat,availableRooms,coverCards} from './seat-session.js'

function read(store,key) {
  try{return JSON.parse(store.get(key))}catch{return null}
}

export function run(platform){
  const {canvas,storage,session}=platform
  const images={},ctx=canvas.getContext('2d')
  const ui=painter(ctx,images)
  const avatar=Math.floor(Math.random()*8)
  const saved=read(session,'seat')
  const tokenKey='accountTokenV1'
  let accountToken=storage.get(tokenKey)||null
  const old=read(storage,'profile')
  // Older clients saved locally edited names even when a room rejected them.
  const oldName=typeof old?.name==='string'?old.name.trim().normalize():''
  const validOld=oldName&&[...oldName].length<=10&&!/^(机·)|[<>\p{Cc}\p{Cs}\p{Bidi_Control}\u200b]/u.test(oldName)
    &&Number.isInteger(old.avatar)&&old.avatar>=0&&old.avatar<8
  const tourKey='lobbyTourV1'
  let pendingTour=!platform.offline&&storage.get(tourKey)!=='done'
  const invited=/^\d{6}$/.test(platform.initialCode||'')?platform.initialCode:''
  const motion=storage.get('motion')
  const savedVolume=Number(storage.get('mixVolume'))
  const s={
    offline:!!platform.offline,online:false,ping:null,room:null,session:invited&&invited!==saved?.code?null:saved,
    resumeRooms:[],returning:'',
    music:storage.get('music')==='on',
    volume:savedVolume>=.1&&savedVolume<=1?savedVolume:.7,
    games,code:invited,sound:storage.get('sound')!=='off',
    vibration:!!platform.vibrate&&storage.get('vibration')!=='off',
    profile:validOld?{avatar:old.avatar,name:oldName}:{avatar,name:randomName(avatar)},
    modal:null,skew:0,local:{},modalScroll:0,modalLimit:0,
    bubbles:[],recent:null,echo:null,reminder:null,quiet:storage.get('quiet')==='on',tour:null,
    reducedMotion:motion?motion==='reduced':!!platform.reducedMotion
  }
  let socket,retry,delay=500,lastReply=0,connecting=false,awaiting=false,hidden=false
  let coverOnRestore=false
  let note='',noteTimer,frame,metrics,scrollY=0,limit=0,gesture
  let nextCode='',celebration=0,changedAt=0
  const alerts={}
  let timeoutNote=null
  function buzz(pattern){
    if(!s.vibration||!pattern||hidden||s.modal?.type==='invite')return
    try{platform.vibrate?.(pattern)}catch{}
  }
  const mix=()=>platform.sound?.setVolume?.(s.sound?s.volume:0)
  mix()
  ui.sound=kind=>{if(s.sound&&!hidden)platform.sound(kind)}
  ui.seat=(id,x,y,r)=>ui.seats.set(id,{x:ui.ox+x,y:ui.oy+y,r})
  ui.drag=(label,x,y,w,h,handlers)=>ui.drags.push({label,x:x+ui.ox,y:y+ui.oy,ox:ui.ox,oy:ui.oy,w,h,...handlers})
  const measure=frameBudget()
  function refresh(){
    if(frame||hidden)return
    const request=typeof requestAnimationFrame==='function'?requestAnimationFrame:fn=>setTimeout(fn,16)
    frame=request(draw)
  }
  function draw(_time,positioned=false){
    frame=null
    if(hidden)return
    const {width:W,height:H,top,bottom}=metrics
    const height=H-top-bottom,now=Date.now()
    ui.screenWidth=W
    ui.safeTop=top
    ui.safeBottom=H-bottom
    // A direct invitation or a reserved seat always takes precedence. A new
    // player can take the tour later when they reach the unoccupied lobby.
    if(!s.room&&s.resumeRooms.length)s.resumeRooms=s.resumeRooms.filter(row=>row.expiresAt>now+s.skew)
    if(s.room||s.session||s.modal||awaiting||s.returning||s.resumeRooms.length&&!s.tour?.manual)s.tour=null
    else if(pendingTour&&!s.tour)s.tour={steps:tourSteps(games),index:0}
    ui.height=height
    ui.now=now+s.skew
    ui.skew=s.skew
    ui.quiet=s.quiet
    ui.raceReminder=s.reminder?.race&&s.reminder.until>now&&!s.quiet?s.reminder:null
    ui.reducedMotion=s.reducedMotion
    ui.lowFx=ui.reducedMotion||measure(now,!!s.room&&!s.modal&&!!(ui.motion||ui.animating||ui.tween<1))
    clockFrame(ui,s)
    ui.tween=ui.reducedMotion?1:Math.min(1,Math.max(0,(now-changedAt)/380))
    characterFrame(ui,s,now)
    beginCardFrame(ui,now,ui.reducedMotion||s.modal)
    ui.seats=new Map()
    ui.cardOrigin=ui.cardDest=ui.handPos=ui.potPoint=null
    ui.drags=[]
    ctx.save()
    ctx.lineJoin='round';ctx.lineCap='round'
    const palette=prepareLook(ui,s)
    platform.sound?.music?.(s.sound&&s.music?palette.id:null)
    ctx.fillStyle=palette.paper;ctx.fillRect(0,0,W,H)
    ctx.fillStyle=palette.dots
    ctx.beginPath()
    if(!s.room?.game)for(let x=8;x<W;x+=21)for(let y=8;y<H;y+=21){
      ctx.moveTo(x+1.08,y);ctx.arc(x,y,1.08,0,2*Math.PI)
    }
    ctx.fill()
    ui.themeBackdrop?.(W,H,top,height)
    ctx.beginPath();ctx.rect(0,top,W,height);ctx.clip()
    ui.targets=[]
    const wide=ENABLE_DDZ&&s.room?.game&&s.room.gameId==='ddz'&&W>=560&&W>height*1.32
    ui.width=s.room?wide?Math.min(1150,W-20):Math.max(296,Math.min(W-24,520)):
      W<768?Math.min(W-32,480):Math.min(Math.max(732,W-100),1100)
    let content=0
    // A phone held out for someone else to scan must have no private layer,
    // even if a new deal arrives with the QR code still on screen.
    if(s.offline&&!s.room){
      ui.logo(W/2,top+height/2-30,54)
      ui.text('正在准备牌桌…',W/2,top+height/2+28,19,ink,900,'center')
      content=height
    }else if(['invite','screen'].includes(s.modal?.type))content=height+limit
    else ui.within(Math.round((W-ui.width)/2),top-scrollY,()=>{
      content=(s.room?table:home)(ui,s,a)
    })
    limit=Math.max(0,content-height)
    // In landscape a short rescue or response can otherwise end before the
    // controls are even visible. Focus once, never pull back a manual scroll.
    // A long voting list stays at the top so all candidates can be reviewed.
    if(!ui.clock?.active)ui.focusKey=null
    else if(ui.clockRect&&!s.modal&&!positioned&&!gesture){
      const key=ui.clock.key+'@'+W+'x'+height
      const fresh=key!==ui.focusKey
      ui.focusKey=key
      if(fresh&&s.room.gameId!=='spy'&&s.room.gameId!=='sync'&&s.room.gameId!=='sketch'&&s.room.gameId!=='tianji'&&limit>scrollY+1&&ui.clockRect.y+ui.clockRect.h+42>ui.safeBottom){
        scrollY=limit
        ctx.restore()
        return draw(null,true)
      }
    }
    const layout=s.tour && positionTour(ui,s,W,height,top,scrollY,limit)
    if(layout&&!positioned&&Math.abs(scrollY-layout.scroll)>.5){
      scrollY=layout.scroll
      ctx.restore()
      return draw(null,true)
    }
    if(scrollY>limit){scrollY=limit;refresh()}
    if(limit>0){
      const h=height*height/content
      ui.box(W-5,top+(height-h)*scrollY/limit,3,h,2,'#15193340',null)
    }
    let announcement=''
    if(!s.modal&&s.room)drawFrames(ui,s)
    if(drawStage(ui,s,now))refresh()
    if(!s.modal&&s.room?.game){seatPulse(ui);seatClock(ui,s.session?.id)}
    if(drawHighlight(ui,s,now))refresh()
    if(layout)ui.within(0,top,()=>{announcement=drawTour(ui,s,a,W,height,layout)})
    else if(s.modal)ui.within(0,top,()=>dialogs(ui,s,a,platform,W,height))
    else if(celebration>Date.now()&&s.room?.game?.phase==='ended'&&!s.reducedMotion){
      celebrate(ui,W,H,1-(celebration-Date.now())/780,s.room.game)
      refresh()
    }
    if(reactions(ui,s,W,H,now,s.reducedMotion)||ui.tween<1||ui.motion||ui.animating)refresh()
    if(s.notice&&(s.notice.badge||!s.local.hideFuse)&&s.room?.game&&now-s.notice.at<2200&&!s.modal){
      const n=s.notice,t=now-n.at
      if(n.badge&&!s.modal)announcement=n.name+' 亮牌，'+n.label
      const bw=Math.min(W-22,294),x=(W-bw)/2,y=top+6
      ctx.save()
      if(!s.reducedMotion){
        const v=Math.min(1,t/155,(2200-t)/230)
        ctx.globalAlpha=v;ctx.translate(0,(1-v)*-12)
        if(t<155||t>1880)refresh()
      }
      ui.box(x,y,bw,40,18,n.badge?'#ffdc6a':'#9df0d6',ink,2,3)
      ui.avatar(n.avatar,x+23,y+20,30)
      ui.text(n.name,x+44,y+20,14,ink,800,'left',bw-187)
      ui.text((n.badge?'':'队内 · ')+n.label,x+bw-14,y+20,16,ink,900,'right',139)
      ctx.restore()
    }
    const reminder=drawClock(ui,s,a)
    if(timeoutNote&&now<timeoutNote.until&&s.room?.game&&!s.modal){
      const bw=Math.min(W-26,224)
      ui.box((W-bw)/2,top+5,bw,34,15,ink,null)
      ui.text(timeoutNote.label,W/2,top+22,14,white,800,'center',bw-12)
      announcement=timeoutNote.label
    }
    if(!announcement&&!s.modal&&s.reminder?.until>now&&!s.reminder.sent)
      announcement=s.reminder.name+(s.reminder.cups?' 喊你开盅！':s.reminder.race?' 喊你开牌！':' 提醒你，轮到你啦')
    if(reminder&&ui.clock?.seconds<=3)announcement=reminder
    const msg=note||((!s.online&&s.room)||awaiting?'正在重新连接…':'')
    if(msg){
      const w=Math.min(W-22,Math.max(172,[...msg].length*15+48))
      const toastY=ui.clock?.active&&!s.modal?top+2:top+height-73
      ui.box((W-w)/2,toastY,w,45,15,ink,null)
      ui.text(msg,W/2,toastY+23,15,white,700,'center',w-18)
    }
    ctx.restore()
    platform.actions?.(ui.targets,announcement)
  }
  function resize(){
    if(gesture)cancel()
    scrollY=0
    ui.focusKey=null
    clearMotion(ui);clearHighlight(ui);clearStage(ui)
    metrics=platform.metrics()
    const {width,height}=metrics
    const dpr=Math.max(1,Math.min(Math.max(2,metrics.dpr),3,4096/Math.max(width,height)))
    canvas.width=Math.round(width*dpr);canvas.height=Math.round(height*dpr)
    if(!platform.wechat){
      canvas.style.width=width+'px';canvas.style.height=height+'px'
    }
    if(ctx.setTransform)ctx.setTransform(dpr,0,0,dpr,0,0)
    else ctx.scale(dpr,dpr)
    refresh()
  }
  function toast(text){
    note=text;clearTimeout(noteTimer)
    noteTimer=setTimeout(()=>{note='';refresh()},2300)
    refresh()
  }
  function coverPrivate(){
    clearHighlight(ui);clearStage(ui)
    s.bubbles=[]
    clearLive(s)
    timeoutNote=null
    coverCards(s)
  }
  function open(type,arg,prev){
    if(gesture)cancel()
    clearMotion(ui);clearHighlight(ui);clearStage(ui)
    if(type==='invite'||type==='screen'){coverPrivate();s.notice=null;note='';clearTimeout(noteTimer)}
    if(type==='next'){note='';clearTimeout(noteTimer)}
    s.modal={type,arg,prev}
    if(type==='screen')send({type:'screen',action:'status'})
    if(type==='party')send({type:'party'})
    if(ENABLE_SPY&&type==='spyLibrary'&&!arg?.saved&&!arg?.removed&&!arg?.edit){
      s.library=null
      send({type:'spyCatalog'})
    }
    if((type==='profile'||type==='stats')&&s.account&&s.online)raw({type:'getAccount'})
    s.modalScroll=0
    ui.hot=''
    refresh()
  }
  function close(){
    if(s.modal?.type==='leave')nextCode=''
    // The host may already have dealt while this phone was disconnected.
    if(['invite','screen'].includes(s.modal?.type)&&(!s.online||awaiting))coverOnRestore=true
    s.modal=s.modal?.prev||null
    s.modalScroll=0
    refresh()
  }
  function finishTour(){
    if(!s.tour)return
    pendingTour=false
    storage.set(tourKey,'done')
    s.tour=null
    scrollY=0
    ui.hot=''
    refresh()
  }
  function profile(change){
    if(!s.account)return toast('正在同步账号，请稍后再试')
    send({type:'updateProfile',...change})
  }
  function reset(){
    cancel()
    clearMotion(ui);clearHighlight(ui);clearStage(ui)
    alerts.key=null;timeoutNote=null
    s.display=null;s.session=null;s.room=null;s.notice=null;s.modal=null;s.local={};s.bubbles=[];clearLive(s);s.library=null
    s.returning=''
    session.set('seat','')
    awaiting=false;coverOnRestore=false;scrollY=0
    if(nextCode){s.code=nextCode;nextCode='';open('join')}
    refresh()
  }
  function raw(value){
    try{socket.send(JSON.stringify(value))}
    catch{socket.close()}
  }
  function send(value){
    if(s.returning&&['create','join'].includes(value.type))return
    if(!s.online||awaiting){
      if(value.type==='act')s.local.pendingAction=null
      toast('正在连接，请稍后再试')
      return
    }
    if(s.room&&value.type==='festival'){
      value.revision??=s.room.festival?.revision
      value.serial??=s.room.serial
      value.settingsVersion??=s.room.settingsVersion
    }
    if(s.room&&['ready','start','settings','spySettings','syncSettings','switch','bots','seat','inviteSeat','rotation','botLevel','blinds','teams'].includes(value.type)){
      value.settingsVersion=value.settingsVersion??s.room.settingsVersion
    }
    if(['switch','transfer','kick','lobby','settings','syncSettings','bots','blinds','teams'].includes(value.type))close()
    raw(value)
  }
  function shareData(){
    return s.room?{title:'来碰个局！一起玩'+gameById[s.room.gameId].title+'，房号 '+s.room.code,query:'room='+s.room.code}:
      {title:'碰个局，和朋友一起玩聚会游戏',query:''}
  }
  const a={
    open,close,refresh,toast,profile,shareData,send,
    input:platform.input,
    openScreen:platform.openScreen,
    homeOffline:()=>platform.homeOffline?.(),
    continueGame(code){
      if(s.returning||s.room||s.session||s.modal||s.tour||awaiting)return
      if(!s.online)return toast('正在连接，请稍后再试')
      if(!s.resumeRooms.some(row=>row.code===code&&row.expiresAt>Date.now()+s.skew))
        return toast('座位已过期，请重新加入房间')
      s.returning=code
      raw({type:'join',code,resumeOnly:true})
      refresh()
    },
    startTour(){
      if(s.room||s.session)return
      s.modal=null;s.modalScroll=0;scrollY=0
      ui.hot=''
      pendingTour=true
      s.tour={steps:tourSteps(games),index:0,manual:true}
      refresh()
    },
    finishTour,
    tourMove(delta){
      if(!s.tour)return
      s.tour.index=Math.max(0,Math.min(s.tour.steps.length-1,s.tour.index+delta))
      ui.hot=''
      refresh()
    },
    react(id){
      if(!ui.allowReact)return toast('观战时可以查看本房战绩')
      const now=Date.now()
      open('react',id===s.session?.id||spectating(s)?null:id)
      s.modal.recent=recentPlay(s,now)
      s.modal.nudgeId=reminderTarget(s,now)?.id
    },
    cheer(targetId){
      if(!ui.allowReact||s.room?.game?.phase!=='ended')return
      sendReaction(s,a,'nice',targetId)
    },
    toggleQuiet(){
      clearLive(s)
      s.quiet=!s.quiet
      s.bubbles=[]
      storage.set('quiet',s.quiet?'on':'off')
      refresh()
    },
    toggleMusic(){
      s.music=!s.music
      storage.set('music',s.music?'on':'off')
      refresh()
    },
    setVolume(level){
      if(!Number.isFinite(level))return
      s.volume=Math.max(.1,Math.min(1,level))
      storage.set('mixVolume',String(s.volume))
      mix()
      ui.sound('tap')
      refresh()
    },
    toggleSound(){
      s.sound=!s.sound;storage.set('sound',s.sound?'on':'off')
      mix()
      if(s.sound){platform.sound.unlock?.();platform.sound()}
      refresh()
    },
    toggleVibration(){
      s.vibration=!s.vibration
      storage.set('vibration',s.vibration?'on':'off')
      buzz(24)
      refresh()
    },
    toggleMotion(){
      s.reducedMotion=!s.reducedMotion
      storage.set('motion',s.reducedMotion?'reduced':'full')
      refresh()
    },
    random(){
      const choices=games.filter(g=>g.id!==s.lastRandom)
      const item=choices[Math.floor(Math.random()*choices.length)]||games[0]
      s.lastRandom=item.id
      open('rules',item.id)
    },
    editName(){
      platform.input({title:'修改昵称',value:s.profile.name,maxLength:10},v=>{
        const name=v.trim()
        if(!name||/[<>]/.test(name)||[...name].length>10){toast('请换一个昵称');return}
        profile({name})
      })
    },
    recover(){
      platform.input({title:'输入一次性恢复码',value:'',maxLength:64,secret:true},key=>{
        if(!key.trim())return toast('请填写恢复码')
        send({type:'recoverAccount',key})
      })
    },
    editCode(){
      platform.input({title:'输入 6 位房间号',value:s.code,numeric:true,maxLength:6},v=>{
        s.code=v.replace(/\D/g,'').slice(0,6)
        if(s.code.length!==6)toast('房间号为 6 位数字')
        refresh()
      })
    }
  }
  function receive(rawData){
    lastReply=Date.now()
    const msg=JSON.parse(rawData)
    if(typeof ENABLE_SKETCH!=='undefined'&&ENABLE_SKETCH&&msg.type==='sketchInk'){
      if(appendInk(s.room,msg))refresh()
      return
    }
    if(partyMessage(s,a,msg))return
    if(msg.type==='pong'){
      s.ping=Math.max(0,lastReply-msg.time)
      s.skew=msg.now+s.ping/2-lastReply
    }else if(msg.type==='screenStatus'){
      if(s.room&&s.room.hostId===s.session?.id){
        if(msg.status==='live'&&s.display?.status==='pairing')toast('聚会大屏已连接')
        s.display=msg
      }
    }else if(msg.type==='account'){
      s.account=msg.account
      s.resumeRooms=availableRooms(msg.resumeRooms,games,lastReply+s.skew)
      const {name,avatar}=msg.account
      s.profile={name,avatar}
      storage.set('profile',JSON.stringify(s.profile))
      if(msg.token){
        accountToken=msg.token
        storage.set(tokenKey,accountToken)
        s.loginNotSaved=storage.get(tokenKey)!==accountToken
      }
      if(msg.restored||s.modal?.type==='newAccount'){
        session.set('seat','')
        s.session=null
        open('profile')
        toast(msg.restored?'已恢复账号，请重新生成备用恢复码':'新账号已创建')
      }
      if(msg.token&&s.loginNotSaved)toast('设备无法保存登录，请先备份恢复码')
    }else if(msg.type==='recoveryKey'){
      if(s.modal?.type==='issueKey')open('showKey',msg.key,s.modal.prev)
    }else if(ENABLE_SPY&&msg.type==='spyPack'){
      if(s.modal?.type==='spyLibrary'&&s.library)open('spyLibrary',{edit:msg.pack})
    }else if(ENABLE_SPY&&msg.type==='spyCatalog'){
      if(s.modal?.type==='spyLibrary'){
        s.library=msg.catalog
        if(msg.saved||msg.removed){
          open('spyLibrary',{saved:msg.saved,removed:msg.removed})
          toast(msg.active?'已更新房间使用的词库':msg.saved?'已保存，点「应用词库」即可使用':'词库已删除')
        }
      }
    }else if(ENABLE_SPY&&msg.type==='spyApplied'){
      if(s.modal?.type==='spyLibrary')close()
      toast('已应用词库')
    }else if(msg.type==='session'){
      acceptSeat(s,msg,session)
      if(msg.resumed){
        // Joining a disconnected seat by account has no local table yet.
        awaiting=true
        coverOnRestore=true
      }
      scrollY=0
    }else if((ENABLE_POKER&&msg.type==='warning'||typeof ENABLE_FUSE!=='undefined'&&ENABLE_FUSE&&msg.type==='teamSignal')&&
      s.room?.serial===msg.serial&&!hidden&&s.modal?.type!=='invite'){
      const g=s.room.game,p=g?.players.find(x=>x.id===msg.id)
      const badge=ENABLE_POKER&&msg.type==='warning'
      if(p&&(badge||!s.local.hideFuse&&(msg.id===s.session.id||g.partnerId===msg.id))){
        const suit=badge?({h:'♥',s:'♠',c:'♣',d:'♦'}[msg.card[1]]):''
        const rank=badge?(msg.card[0]==='T'?'10':msg.card[0]):''
        const label=badge?'警告一次！  '+suit+rank:signals[msg.kind]
        s.notice={label,badge,avatar:p.avatar,name:p.name,at:lastReply}
        if(s.sound)platform.sound(badge?'flip':'praise')
        setTimeout(refresh,1900)
        setTimeout(refresh,2250)
      }
    }else if(msg.type==='nudge'){
      if(!hidden&&!awaiting&&!s.modal&&s.online){
        const reminder=receiveNudge(s,msg,lastReply)
        if(reminder){
          if(!reminder.sent){
            buzz(reminder.race?[30,55,30]:23)
            if(reminder.race&&s.sound)platform.sound('ready')
          }
          setTimeout(refresh,2120)
        }
      }
    }else if(msg.type==='reactOffer'){
      if(!hidden&&!s.quiet&&s.room&&s.online&&!awaiting)offerReaction(s,msg,lastReply,refresh)
    }else if(msg.type==='react'){
      if(!hidden&&!awaiting&&s.online&&(!s.quiet||msg.id===s.session?.id)&&s.room&&
          !(s.room.gameId==='spy'&&s.room.game?.phase==='vote'&&socialKind(msg.kind))){
        const reaction={...msg,at:lastReply}
        if(msg.ack&&s.recent?.until>lastReply)reaction.praise=playPraise(s.recent,msg.targetId)?.[1]
        s.bubbles.push(reaction)
        if(!socialKind(msg.kind)){
          rememberEcho(s,msg,lastReply)
          if(s.echo)setTimeout(refresh,3620)
        }
        if(socialKind(msg.kind)){
          // The landing sound follows the visible effect and cannot fire on another table.
          if(msg.id===s.session?.id||msg.targetId===s.session?.id||msg.kind==='roundToast'){
            setTimeout(()=>{
              if(!hidden&&s.online&&s.sound&&!s.quiet&&!s.modal&&s.bubbles.includes(reaction)
                  &&Date.now()-reaction.at<980&&(!ui.clock?.active||ui.clock.seconds>3))
                platform.sound(({salute:'praise',confetti:'flower',roundToast:'toast',joinedToast:'toast',
                  pairedToast:'toast',pairedFive:'highfive'})[msg.kind]||msg.kind)
            },s.reducedMotion?0:560)
          }
          setTimeout(refresh,1710)
        }else if(s.sound&&!s.quiet&&!s.modal&&(!ui.clock?.active||ui.clock.seconds>3)){
          if(msg.chorus&&msg.count===2)platform.sound('highfive')
          else if(msg.id!==s.session?.id&&msg.targetId===s.session?.id)platform.sound('praise')
        }
        if(s.bubbles.length>24)s.bubbles.shift()
        setTimeout(refresh,440)
        setTimeout(refresh,1840)
        setTimeout(refresh,2070)
      }
    }else if(msg.type==='state'){
      const resuming=awaiting
      awaiting=false
      const prev=s.room,room=msg.room,g=room.game
      if(!gameById[room.gameId]){
        send({type:'leave'});toast('版本不一致，请更新后重试');return
      }
      if(!g||!prev?.game||prev.game.phase==='ended'&&g.phase!=='ended'){
        s.local={}
      }
      if(typeof ENABLE_TIANJI!=='undefined'&&ENABLE_TIANJI&&room.gameId==='tianji'&&resuming){
        delete s.local.race
        coverOnRestore=true
      }
      const sameTable=room.gameId===prev?.gameId
      const old=prev?.game
      if(!sameTable||room.serial!==prev?.serial||!g)s.notice=null
      if(ENABLE_POKER&&room.gameId==='poker'&&sameTable&&!resuming&&s.modal?.type!=='invite'){
        const incoming=room.loans?.find(l=>l.status==='pending'&&l.lenderId===s.session.id&&!prev.loans?.some(o=>o.loanId===l.loanId))
        if(incoming)toast(incoming.borrowerName+' 想借 '+incoming.amount+'，点借筹码确认')
        const oldPending=prev.loans?.find(l=>l.status==='pending'&&l.borrowerId===s.session.id)
        if(oldPending&&room.loans?.some(l=>l.loanId===oldPending.loanId&&l.status==='active'))toast('已借入 '+oldPending.amount+'，下手生效')
        if(oldPending&&!room.loans?.some(l=>l.loanId===oldPending.loanId)&&!g)toast('申请已结束，可重新申请')
        if(prev.smallBlind!==room.smallBlind)toast('盲注已改为 '+room.smallBlind+'/'+room.smallBlind*2)
      }
      const self=p=>p?.players.find(player=>player.id===s.session.id)
      if(self(prev)?.invited===false&&self(room)?.invited)toast('房主邀请你上桌，点「上桌与观战」加入')
      const event=feedback(old,g,s.session.id)
      const mute=hidden||resuming||['screen','invite'].includes(s.modal?.type)||!old&&g?.decision>0
      liveChange(s,prev,room,lastReply,mute)
      const effect=stageChange(ui,s,prev,room,lastReply,mute)
      if(!g&&s.sound&&effect)platform.sound(effect)
      const highlight=updateHighlight(ui,s,prev,room,lastReply,mute)
      const current=turnClock(room.gameId,g,s.session.id,lastReply+s.skew)
      const cue=clockCue(alerts,current,mute)
      if(!sameTable||!g||g.match!==old?.match||mute)timeoutNote=null
      const result=sameTable&&!mute?timeoutText(room.gameId,old,g,s.session.id):''
      if(result){
        timeoutNote={label:result,until:lastReply+1550}
        setTimeout(refresh,1570)
      }
      if(cue?.buzz)buzz(cue.buzz)
      else if(effect==='pop')buzz([30,42,55])
      else if(highlight?.kind==='rocket'||highlight?.kind==='bomb')buzz(32)
      updateMotion(ui,sameTable&&prev.code===room.code?old:null,g,lastReply,
        hidden||resuming||s.reducedMotion||s.modal?.type==='invite'||!old&&g?.decision>0)
      if(g&&(!old||g.phase!==old.phase||g.turnId!==old.turnId||g.seq!==old.seq||g.handNumber!==old.handNumber||g.retry!==old.retry)){
        // Only a continuous hand gesture may span a turn. A pressed action
        // button must always be cancelled so it cannot act on a new trick.
        if(gesture && !(sameTable && room.code===prev.code && gesture.zone?.continues?.(g)))cancel()
      }
      if(!g||resuming||hidden||s.modal?.type==='invite'||!old&&g.decision>0&&prev?.gameId!==room.gameId){
        changedAt=0
        ui.feedback=null
      }else if(event){
        changedAt=lastReply
        ui.feedback=event
        if(event.deal&&!mute&&s.sound&&!platform.sound.scene)platform.sound('deal')
      }
      if(s.sound&&!mute&&g){
        const priority=['turn','expiry','rescue','won','finish'].includes(event?.sound)
        const tone=cue?.sound||(result&&!current?.due?'expiry':priority?event.sound:effect||highlight?.sound||event?.sound)
        if(platform.sound.scene)platform.sound.scene({old,g,event,tone,motion:ui.motion})
        else if(tone)platform.sound(tone)
      }
      if(gesture && !g && old)cancel()
      if(!sameTable||room.serial!==prev?.serial||!!old!==!!g||resuming){
        s.bubbles=[]
        if(s.modal?.type==='react')close()
      }
      else if(room.gameId==='spy'&&g?.phase==='vote')s.bubbles=s.bubbles.filter(m=>!socialKind(m.kind))
      if(!resuming&&g&&g.deadline>old?.deadline&&g.turnId===old?.turnId&&g.phase===old.phase&&g.seq===old.seq&&old.canExtend&&!g.canExtend){
        // A toast at the bottom would hide the action buttons.
        ui.extendedUntil=lastReply+1500
        ui.extendedKey=current?.key
        setTimeout(refresh,1510)
      }
      if(!sameTable||prev.settingsVersion!==room.settingsVersion)cancel()
      if(s.modal?.type==='bots'&&room.hostId!==s.session.id)close()
      if(ENABLE_SPY){
        if(g||room.gameId!=='spy'||room.hostId!==s.session.id){
          s.library=null
          if(s.modal?.type==='spyLibrary')close()
        }
        if(!g&&sameTable&&room.gameId==='spy'&&prev.settingsVersion!==room.settingsVersion&&room.hostId!==s.session.id&&
          (JSON.stringify(prev.spySettings)!==JSON.stringify(room.spySettings)||
            room.spySettings.custom&&room.botLevel===prev.botLevel&&room.rotation===prev.rotation)){
          toast('词库已更新，请重新准备')
        }
      }
      if(typeof ENABLE_FUSE!=='undefined'&&ENABLE_FUSE&&sameTable&&room.gameId==='fuse'&&g&&g.seq!==prev.game?.seq&&g.turn!==prev.game?.turn)scrollY=0
      if(ENABLE_UNO&&sameTable&&room.gameId==='uno'){
        if(prev.settingsVersion!==room.settingsVersion&&JSON.stringify(prev.uno)!==JSON.stringify(room.uno)){
          toast(ruleChange(prev.uno,room.uno))
          if(['settings','rules'].includes(s.modal?.type))close()
        }
        if(s.modal?.type==='settings'&&room.hostId!==s.session.id)close()
        if(g&&g.seq!==prev.game?.seq){
          gesture=null;ui.down=''
          if(g.turnId===s.session.id||g.phase==='uno')scrollY=0
        }
      }
      if(prev?.game?.phase!==g?.phase||prev?.gameId!==room.gameId){
        if(!prev?.game&&g){note='';clearTimeout(noteTimer)}
        // Reserve the equipped celebration for personal wins. Spectators
        // and other players still see the crown on each winning seat.
        celebration=!mute&&g?.phase==='ended'&&prev?.game&&!g.voided&&event?.winners?.includes(s.session.id)
          ?lastReply+780:0
        s.local.peek=false
        scrollY=0
        if(!['invite','screen'].includes(s.modal?.type)&&!(sameTable&&prev.game&&g&&g.phase!=='ended'&&['rules','scores','party','seating','menu','theme','mixer','leave','end'].includes(s.modal?.type)))s.modal=null
      }
      if(!s.room||prev?.game?.phase!==g?.phase)ui.hot=''
      if(room.hostId!==s.session.id){
        s.display=null
        if(s.modal?.type==='screen')close()
      }else if(resuming&&s.modal?.type==='screen')raw({type:'screen',action:'status'})
      s.room=room
      const f=room.festival
      if(s.modal?.type==='festival'&&(!f||f.revision!==prev?.festival?.revision||
        room.hostId!==prev?.hostId||room.serial!==prev?.serial))close()
      if(f?.phase==='awards'&&prev?.festival?.phase!=='awards'&&!s.offline&&!hidden&&!resuming&&!s.modal){
        celebration=0
        ui.sound('award')
        open('festival','awards')
      }
      if(!s.offline&&!hidden&&!resuming&&room.next?.open&&!prev?.next?.open&&room.hostId!==s.session.id&&!s.modal)
        toast('房主发起了投票，点「下一局玩什么」')
      if(s.modal?.type==='next'&&prev?.next?.open&&!room.next?.open)close()
      if(typeof ENABLE_TIANJI!=='undefined'&&ENABLE_TIANJI&&room.gameId==='tianji'&&g?.phase!==old?.phase)scrollY=0
      if(typeof ENABLE_SKETCH!=='undefined'&&ENABLE_SKETCH&&room.gameId==='sketch'&&g){
        const answered=view=>view?.players.find(p=>p.id===s.session.id)?.solved
        if(g.phase!==old?.phase||answered(g)&&!answered(old)){
          if(note.startsWith('还没猜中')||note.startsWith('提交太快')){
            note=''
            clearTimeout(noteTimer)
          }
          if(old?.phase==='draw'&&g.phase!=='draw')platform.dismissInput?.()
        }
      }
      if(typeof ENABLE_SYNC!=='undefined'&&ENABLE_SYNC){
        if(s.modal?.type==='syncSettings'&&(g||room.gameId!=='sync'||room.hostId!==s.session.id))close()
        if(room.gameId==='sync'&&g&&g.round!==old?.round)scrollY=0
      }
      if(hidden||['invite','screen'].includes(s.modal?.type)||coverOnRestore)coverPrivate()
      coverOnRestore=false
    }else if(msg.type==='left'){
      reset()
      if(s.online&&s.account)raw({type:'getAccount'})
      if(msg.reason==='replaced')toast('座位已在其他窗口恢复')
      if(msg.reason==='kicked')toast('你已被房主移出房间')
    }else if(msg.type==='error'){
      s.local.pendingAction=null
      if(s.returning){
        s.resumeRooms=s.resumeRooms.filter(row=>row.code!==s.returning)
        s.returning=''
        if(s.online&&msg.reason!=='invalidAccount')raw({type:'getAccount'})
      }
      if(s.modal?.type==='issueKey')s.modal.sent=false
      if(msg.reason==='expired')reset()
      if(msg.reason==='invalidAccount'){
        reset()
        s.account=null
        s.resumeRooms=[]
        s.loginNotSaved=false
        open('account')
      }
      toast(msg.message)
    }
    refresh()
  }
  function connect(){
    clearTimeout(retry)
    if(connecting||s.online||hidden)return
    connecting=true
    socket=platform.connect({
      open(){
        connecting=false;s.online=true;delay=500;lastReply=Date.now()
        raw({type:'ping',time:Date.now()})
        raw({type:'account',token:accountToken,...s.profile})
        if(s.session){
          awaiting=true;raw({type:'resume',code:s.session.code,token:s.session.token})
        }
        refresh()
      },
      message:receive,
      close(){
        s.display=null
        cancel()
        clearMotion(ui);ui.characters=null
        connecting=false;s.online=false;s.ping=null;awaiting=false
        clearHighlight(ui);clearStage(ui);clearLive(s);s.bubbles=[]
        s.returning='';s.resumeRooms=[]
        if(s.modal?.type==='issueKey')s.modal.sent=false
        clearTimeout(retry)
        if(!hidden)retry=setTimeout(connect,delay)
        delay=Math.min(8000,delay*1.7)
        refresh()
      }
    })
  }
  function find(x,y){
    for(let i=ui.targets.length-1;i>=0;i--){
      const t=ui.targets[i]
      if(x>=t.x&&x<=t.x+t.w&&y>=t.y&&y<=t.y+t.h)return t
    }
  }
  function activate(target){
    if(!target)return
    if(s.sound&&target.label!=='弹窗'&&s.modal?.type!=='mixer'&&!['关闭音效','开启音效'].includes(target.label))
      ui.sound(/^(选牌 |选择 [A-F] |预测 [A-F] )/.test(target.label)?'lift':/词语|手牌/.test(target.label)?'flip':'tap')
    target.fn();refresh()
  }
  function cancel(){gesture?.zone?.cancel?.();gesture=null;ui.down='';refresh()}
  function scroll(dy){
    if(s.tour)return
    if(s.modal)s.modalScroll=Math.min(s.modalLimit,Math.max(0,s.modalScroll+dy))
    else scrollY=Math.min(limit,Math.max(0,scrollY+dy))
    refresh()
  }
  function hide(){
    cancel()
    ui.characters=null
    platform.sound?.stop?.()
    if(['showKey','showCard','teamSignal','react'].includes(s.modal?.type))close()
    s.notice=null;clearMotion(ui);clearHighlight(ui);clearStage(ui)
    coverPrivate()
    ui.targets=[]
    ui.drags=[]
    platform.actions?.([],'')
    // Cover private cards before the client takes a background preview.
    if(s.room?.game||['account','spyLibrary','screen'].includes(s.modal?.type)){
      ctx.fillStyle='#fffaf0'
      ctx.fillRect(0,0,metrics.width,metrics.height)
      ui.logo(metrics.width/2,metrics.height/2-28,58)
      ui.text('碰个局',metrics.width/2,metrics.height/2+26,23,ink,900,'center')
    }
    hidden=true
  }
  function show(code){
    const fromBackground=hidden
    if(hidden)clockCue(alerts,turnClock(s.room?.gameId,s.room?.game,s.session?.id,Date.now()+s.skew),true)
    hidden=false;frame=null
    if(/^\d{6}$/.test(code||'')&&code!==s.session?.code){
      if(s.session){nextCode=code;open('leave')}
      else{s.code=code;open('join')}
    }
    if(!s.online)connect()
    else if(!s.offline&&Date.now()-lastReply>19000)socket.close()
    else{
      raw({type:'ping',time:Date.now()})
      if(fromBackground&&s.account&&!s.session&&!s.room&&!s.returning)raw({type:'getAccount'})
    }
    refresh()
  }
  if(invited&&!s.session)open('join')
  resize()
  for(const id of ['party',...games.map(g=>g.id)])platform.image(id,img=>{images[id]=img;refresh()})
  connect()
  setInterval(()=>{
    if(s.offline||hidden||!s.online)return
    if(Date.now()-lastReply>19000)socket.close()
    else raw({type:'ping',time:Date.now()})
  },6000)
  let tick,lobbyTick=0
  setInterval(()=>{
    if(hidden)return
    if(characterTick(ui,s,Date.now()))refresh()
    if((s.modal?.type==='screen'||!s.room&&!s.session&&s.resumeRooms.length)&&Date.now()>=lobbyTick){
      lobbyTick=Date.now()+1000
      refresh()
    }
    if(!s.room?.game?.deadline)return
    const c=turnClock(s.room.gameId,s.room.game,s.session?.id,Date.now()+s.skew)
    if(!c)return
    const cue=clockCue(alerts,c,!s.online||awaiting||s.modal?.type==='invite')
    if(cue?.sound&&s.sound)platform.sound(cue.sound)
    if(cue?.buzz)buzz(cue.buzz)
    // Redraw at a bounded cadence for the bar. Motion and card animations
    // can still request native frames. No full-rate render loop when idle.
    const next=s.reducedMotion||s.modal?c.seconds:Math.ceil(c.ms/(c.active?80:220))
    if(next!==tick){tick=next;refresh()}
  },80)
  return {
    activate,resize,show,hide,shareData,cancel,scroll,escape:()=>{if(s.tour)finishTour();else if(s.modal)close();else if(s.room)open('menu')},
    down(x,y){
      if(s.sound)platform.sound.unlock?.()
      if(gesture)cancel()
      const zone=!s.modal&&s.online&&!awaiting&&ui.drags.find(z=>x>=z.x&&x<=z.x+z.w&&y>=z.y&&y<=z.y+z.h)
      if(zone){
        gesture={zone}
        zone.start(x-zone.ox,y-zone.oy)
        refresh()
        return
      }
      const t=find(x,y)
      gesture={t,x,y,prev:y};ui.down=t?.label||'';refresh()
    },
    move(x,y){
      if(!gesture)return
      const z=gesture.zone
      if(z){z.move(x-z.ox,y-z.oy);return}
      if(Math.abs(gesture.y-y)+Math.abs(gesture.x-x)>8)gesture.drag=true
      if(gesture.drag){ui.down='';scroll(gesture.prev-y)}
      gesture.prev=y
    },
    up(x,y){
      const z=gesture?.zone
      if(z){
        gesture=null
        z.end(x-z.ox,y-z.oy)
        if(s.sound&&!z.silent)platform.sound()
        refresh()
        return
      }
      const last=find(x,y)
      const ok=gesture&&!gesture.drag&&last&&gesture.t?.label===last.label
      cancel()
      if(ok)activate(last)
    },
    hover(x,y){
      const hot=find(x,y)?.label||''
      if(hot!==ui.hot){ui.hot=hot;refresh()}
    }
  }
}
