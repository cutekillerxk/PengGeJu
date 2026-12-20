import {predictionPanel} from './prediction.js'
import {nextPanel} from './next-panel.js'
import {syncPanel} from './sync.js'
import {socialPanel} from './social.js'
import {ink,yellow,muted,white} from './draw.js'
import {gameById} from './catalog.js'
import {unoPanel} from './uno-room.js'
import {botPanel} from './bot-panel.js'
import {pokerHelp} from './poker-help.js'
import {accountPanel} from './account-panel.js'
import {identityPanel} from './identity-panel.js'
import {spyLibraryPanel} from './spy-library.js'
import {partyModal} from './party.js'
import {miniClock} from './turn-clock.js'
import {pokerPanel,fusePanel} from './extras.js'

import {festivalModal} from './festival.js'
import {themePanel} from './theme.js'
import {soundPanel} from './mixer.js'
import {screenPanel} from './display-panel.js'

const onlineOnly=new Set(['screen','next','predict','growth','create','join','invite','switch','seating','manage','kick','chips','teamSignal',
  'profile','stats','account','issueKey','showKey','recover','newAccount'])

function wrap(ui,copy,max,size){
  ui.ctx.font=size+'px "PingFang SC", "Microsoft YaHei", sans-serif'
  const rows=[]
  let str=''
  // Keep punctuation, card values and short quantities on the same line.
  for(const ch of copy.match(/(?:[+]?[A-Za-z0-9]+(?: ?[秒张分])?|.)[，。！？、」）]*/gu)||[]){
    if(str&&ui.ctx.measureText(str+ch).width>max){rows.push(str);str=''}
    str+=ch
  }
  if(str)rows.push(str)
  return rows
}

export function dialogs(ui,s,a,platform,W,H){
  ui.screenWidth=W
  ui.screenHeight=H
  const {offline,modal:m}=s
  if(offline&&onlineOnly.has(m.type))return a.close()
  if(festivalModal(ui,s,a,platform)||partyModal(ui,s,a,platform))return
  const {box,text,button,icon,hit,avatar,art,within}=ui
  const w=Math.min(400,W-32),inner=w-40
  const room=s.room, host=room?.hostId===s.session?.id
  const festival=!offline&&room?.festival
  const inSeries=festival&&festival.phase!=='free'
  const modeEntry=inSeries||festival&&host&&(!room.game||room.game.phase==='ended')
  const player=room?.players.find(p=>p.id===m.arg)
  const info=gameById[m.arg]
  const currentGame=gameById[room?.gameId]
  const panel=m.type==='theme'?themePanel(ui,s,a,w):
    m.type==='mixer'?soundPanel(ui,s,a,w):
    m.type==='screen'&&room&&host?screenPanel(ui,s,a,w,platform):
    m.type==='predict'&&room?predictionPanel(ui,s,a,w):
    m.type==='next'&&room?nextPanel(ui,s,a,w):
    typeof ENABLE_SYNC!=='undefined'&&ENABLE_SYNC&&room?.gameId==='sync'&&m.type==='syncSettings'&&host?syncPanel(ui,s,a,inner,platform):
    ENABLE_POKER&&room?.gameId==='poker'&&['chips','showCard','blinds'].includes(m.type)?pokerPanel(ui,s,a,w):
    typeof ENABLE_FUSE!=='undefined'&&ENABLE_FUSE&&room?.gameId==='fuse'&&['teams','teamSignal'].includes(m.type)?fusePanel(ui,s,a,w):
    (typeof ENABLE_PRACTICE==='undefined'||ENABLE_PRACTICE)&&m.type==='bots'&&host?botPanel(ui,s,a,w,currentGame):
    ENABLE_SPY&&m.type==='spyLibrary'&&host?spyLibraryPanel(ui,s,a,w,platform):
    ENABLE_POKER&&m.type==='rules'&&info?.id==='poker'?pokerHelp(ui,s,a,w,info,wrap):
    ENABLE_UNO&&room?.gameId==='uno'&&['rules','settings'].includes(m.type)
      ?unoPanel(ui,s,a,w,wrap):accountPanel(ui,s,a,w)||identityPanel(ui,s,a,w,platform)||socialPanel(ui,s,a,w)
  if(['screen','bots','next','predict','syncSettings','growth'].includes(m.type)&&!panel)return a.close()
  if(player?.bot&&!currentGame?.practiceSize&&['manage','kick'].includes(m.type))return a.close()
  let h,title
  const choose=m.type==='switch'
  if(choose&&inSeries&&festival.phase!=='ready'||m.type==='next'&&inSeries)return a.close()
  const practice=m.type==='practice'
  const list=practice?s.games.filter(g=>g.practiceSize):s.games
  if(practice&&!list.length)return a.close()
  const listY=choose?68:practice?111:130
  const grid=list.length>4
  const tileW=(inner-10)/2
  const stride=Math.min(95,Math.max(76,Math.floor((H-listY-(choose?72:42))/Math.ceil(list.length/2))))
  const listHeight=grid?Math.ceil(list.length/2)*stride:76*list.length
  const sketchSolo=room?.sketchPractice&&(room.game?.solo??room.players.filter(p=>p.seated&&p.online).length===2)
  const rules=((offline||sketchSolo)&&info?.soloRules||info?.rules)?.map(v=>wrap(ui,v,inner-32,14))
  if(!offline&&ENABLE_SPY_PRACTICE&&info?.id==='spy'&&room?.spyPractice){
    rules.push(wrap(ui,'测试局中，机器人看词后用文字发言。它们不会听取语音，投票参考自己的词和公开线索。',inner-32,14))
  }
  if(panel){
    title=panel.title;h=panel.height
  }else switch(m.type){
    case 'create':case 'switch':case 'practice':
      title=choose?'切换游戏':(typeof ENABLE_PRACTICE==='undefined'||ENABLE_PRACTICE)&&practice?'单人陪练':'创建房间'
      h=listY+listHeight+(choose?54:24)
      break
    case 'join':title='加入房间';h=310;break
    case 'profile':title='我的资料';h=m.prev?455:509;break
    case 'rules':
      title=info.title
      h=178+rules.reduce((n,v)=>n+v.length*21+13,0)
      break
    case 'invite':title='邀请好友';h=platform.wechat?256:428;break
    case 'manage':title=player?.name||'玩家已离开';h=222;break
    case 'menu':title=offline?'单机菜单':'房间 '+room.code;h=(room.game&&host?475:415)-(offline?61:0)+(modeEntry?56:0);break
    case 'end':title=offline?'返回对局设置？':'结束本局？';h=204;break
    case 'leave':title=offline?'返回游戏厅？':'退出房间？';h=204;break
    case 'kick':title=(typeof ENABLE_PRACTICE==='undefined'||ENABLE_PRACTICE)&&player?.bot?'移出机器人？':'移出玩家？';h=204;break
  }
  const due=!!ui.clock?.active&&m.type!=='invite'
  const y=Math.max(9,(H-h)/2)
  s.modalLimit=Math.max(0,h+18-H)
  s.modalScroll=Math.min(s.modalScroll,s.modalLimit)
  box(0,0,W,H,0,['invite','screen'].includes(m.type)?'#ede7ff':'rgba(13,16,41,.52)',null)
  ui.targets=[]
  hit('关闭弹窗',0,0,W,H,a.close)
  within((W-w)/2,y-s.modalScroll,()=>{
    const pin=panel?.tabs?s.modalScroll:0
    box(0,pin,w,h-pin,23,'#fffcf4',ink,2.4,5)
    hit('弹窗',0,pin,w,h-pin,()=>{})
    within(0,pin,()=>{
      text(title,20,34,due&&w<340?17:22,ink,900,'left',w-(due?161:68),.45)
      if(due)miniClock(ui,w-148,33,96)
      icon('close',w-30,33,20)
      hit(m.type==='settings'?'关闭设置':'关闭',w-51,12,42,42,a.close)
      panel?.tabs?.()
    })
    const wide=(label,top,fn,fill=yellow,options={})=>button(label,20,top,inner,46,fn,fill,options)
    const identity=()=>{
      box(20,65,inner,51,13,white,ink,1.8)
      avatar(s.profile.avatar,48,90,37)
      text(s.profile.name,77,90,16,ink,700,'left',inner-102)
      icon('pencil',w-43,90,18)
      hit('修改昵称和头像',20,65,inner,51,()=>a.open('profile',null,m))
    }
    if(panel){
      if(pin){
        ui.ctx.save()
        ui.ctx.beginPath()
        ui.ctx.rect(0,pin+106,w,h-pin-106)
        ui.ctx.clip()
      }
      panel.draw()
      if(pin)ui.ctx.restore()
    }else if(m.type==='create'||choose||practice){
      if((typeof ENABLE_PRACTICE==='undefined'||ENABLE_PRACTICE)&&practice){
        const step=(inner+6)/4
        for(const [index,key] of [undefined,'easy','normal','hard'].entries()){
          const title=['默认','休闲','标准','高手'][index]
          button(title,20+step*index,61,step-6,38,()=>{m.level=key;a.refresh()},m.level===key?'#88efc5':white,{size:14})
        }
      }else if(!choose)identity()
      for(const [i,g] of list.entries()){
        const top=listY+(grid?Math.floor(i/2)*stride:i*76)
        const left=grid?20+(i%2)*(tileW+10):20
        const label=choose?'切换到'+g.title:(typeof ENABLE_PRACTICE==='undefined'||ENABLE_PRACTICE)&&practice?'陪练'+g.title:'创建'+g.title+'房间'
        const current=choose&&room.gameId===g.id

        const meta=typeof ENABLE_SKETCH!=='undefined'&&ENABLE_SKETCH&&practice&&g.id==='sketch'?'猜示例 · 练画画':
          ENABLE_SPY_PRACTICE&&practice&&g.id==='spy'?(offline?'文字线索 · 4 位机器人':'测试局 · 4 位机器人'):
          (typeof ENABLE_PRACTICE==='undefined'||ENABLE_PRACTICE)&&practice
          ?g.practiceSize+' 人桌 · '+({easy:'休闲',normal:'标准',hard:'高手'}[m.level]||(ENABLE_POKER&&g.id==='poker'?'高手':'标准'))+'难度'
          :g.range+' 人  ·  '+g.time+' 分钟'
        const active=current||ui.hot===label||ui.down===label
        const height=grid?stride-10:64
        const width=grid?tileW:inner
        box(left,top,width,height,14,active?g.tagColor:white,ink,1.8,2)
        if(grid){
          const cy=top+height*.37,side=Math.min(44,width*.27)
          art(g.id,left+8,cy-side/2,side,side,9)
          text(g.title,left+side+13,cy,width<140?13:15,ink,800,'left',width-side-18)
          const detail=choose?room.next?.choices?.find(c=>c.id===g.id):null
          const hint=current?'正在玩':detail?.need?'还差 '+detail.need+' 人':detail?.wait?detail.wait+' 人排队':meta
          text(hint,left+width/2,top+height-15,12,active?ink:muted,600,'center',width-10)
        }else{
          art(g.id,27,top+7,67,50,10)
          text(g.title,106,top+20,16)
          text(meta,106,top+44,w<310?12:13,muted,500,'left',w-155)
          icon(current?'check':'arrow',w-44,top+32,21)
        }
        hit(label,left,top,width,height,()=>{
          if(current)return a.close()
          if(practice)return a.send({type:'create',gameId:g.id,...s.profile,practice:true,botLevel:m.level})
          if(choose&&inSeries){a.close();return a.send({type:'festival',action:'replace',gameId:g.id})}
          a.send(choose?{type:'switch',gameId:g.id}:{type:'create',gameId:g.id,...s.profile})
        })
      }
      if(choose)text('换游戏后，其他玩家需要重新准备',w/2,h-30,13,muted,500,'center')
    }else if(m.type==='join'){
      identity()
      text('输入 6 位房间号',21,141,14)
      const slot=(inner-25)/6
      for(let i=0;i<6;i++){
        const x=20+(slot+5)*i
        box(x,164,slot,53,9,white,ink,1.8)
        text(s.code[i]||'–',x+slot/2,190,23,s.code[i]?ink:'#b9b8c1',700,'center')
      }
      hit('输入房间号',17,156,inner+6,68,a.editCode)
      wide('进入房间',238,()=>s.code.length===6?a.send({type:'join',code:s.code,...s.profile}):a.editCode())
    }else if(m.type==='profile'){
      text('选择头像',21,69,14)
      text(s.account?'UID  '+s.account.uid:'账号同步中',w-22,69,13,muted,700,'right')
      for(let i=0;i<8;i++){
        const cx=20+inner/4*(.5+i%4),cy=110+Math.floor(i/4)*60
        if(s.profile.avatar===i)ui.dot(cx,cy,27,yellow,ink,1.8)
        avatar(i,cx,cy,43)
        hit('头像'+(i+1),cx-26,cy-26,52,52,()=>a.profile({avatar:i}))
      }
      box(20,212,inner,48,13,white,ink,2)
      text(s.profile.name,34,236,16,ink,700,'left',inner-60)
      icon('pencil',w-43,236,19)
      hit('修改昵称',20,212,inner,48,a.editName)
      const half=(inner-12)/2
      button('我的战绩',20,277,half,42,()=>a.open('stats',null,m),'#b9f2dd',{size:15})
      button('账号管理',32+half,277,half,42,()=>a.open('account',null,m),'#e5dafe',{size:15})
      wide('成长与装扮',334,()=>a.open('growth',null,m),'#ffd688')
      wide('完成',390,a.close)
      if(!m.prev)wide('重看新手引导',446,a.startTour,white,{icon:'help',size:15})
    }else if(m.type==='rules'){
      text(info.range+' 人  ·  约 '+info.time+' 分钟',21,72,15,muted)
      let top=109
      for(const [n,rows] of rules.entries()){
        ui.dot(31,top,11,info.tagColor,ink,1.4)
        text(n+1,31,top,12,ink,700,'center')
        for(const row of rows){
          text(row,52,top,14,ink,500)
          top+=21
        }
        top+=13
      }
      wide(room||offline?'知道了':'创建房间',h-69,()=>room||offline?a.close():a.send({type:'create',gameId:info.id,...s.profile}))
    }else if(m.type==='invite'){
      text('房间号  '+room.code,w/2,87,25,ink,800,'center',null,.4)
      if(platform.wechat){
        text('好友点开分享卡片，就能带上房间号',w/2,139,14,muted,500,'center')
        wide('分享给微信好友',184,()=>platform.share(a.shareData()),'#91e8c2',{icon:'share'})
      }else{
        const qr=m.qr||(m.qr=platform.qr(room.code)),n=qr.getModuleCount()
        const unit=Math.floor(194/n),size=n*unit,start=Math.round((w-size)/2)
        const offset=125+Math.round((194-size)/2)
        box(start-15,offset-15,size+30,size+30,12,white,null)
        ui.ctx.fillStyle=ink
        for(let r=0;r<n;r++)for(let c=0;c<n;c++)if(qr.isDark(r,c))
          ui.ctx.fillRect(start+unit*c,offset+unit*r,unit,unit)
        text('用手机扫码，或输入房间号加入',w/2,338,14,muted,500,'center')
        wide('复制邀请链接',360,async()=>a.toast(await platform.copy(room.code)?'链接已复制':'请让好友扫码加入'))
      }
    }else if(m.type==='manage'){
      wide('转让房主',76,()=>a.send({type:'transfer',id:m.arg}),yellow,{disabled:!player?.online})
      wide('移出房间',143,()=>a.open('kick',m.arg),'#ffb4a9',{disabled:!player})
    }else if(m.type==='menu'){
      const half=(inner-10)/2
      const duo=(index,label,top,action,fill=white,opts={})=>
        button(label,20+(half+10)*index,top,half,46,action,fill,{size:w<320?13:15,...opts})
      if(offline)wide('本次战报',67,()=>a.open('party'),'#baf2dd')
      else{
        if(host){
          duo(0,'邀请好友',67,()=>a.open('invite'),yellow,{icon:'share'})
          duo(1,'聚会大屏',67,()=>a.open('screen'),s.display?.status==='live'?'#a7eed6':'#d7eeff')
        }else wide('邀请好友',67,()=>a.open('invite'),yellow,{icon:'share'})
        duo(0,'上桌与观战',128,()=>a.open('seating'),'#baf2dd')
        duo(1,'聚会战报',128,()=>a.open('party'),'#e4dcff')
      }
      if(modeEntry)wide(inSeries?'聚会积分榜':'聚会模式',188,()=>a.open('festival',inSeries?'ranking':'plan'),'#ffebae',{icon:'spark'})
      const top=offline?128:modeEntry?245:189
      duo(0,s.sound?'关闭音效':'开启音效',top,a.toggleSound,white,{icon:s.sound?'sound':'mute'})
      duo(1,s.reducedMotion?'开启动效':'减弱动效',top,a.toggleMotion)
      duo(0,'桌面主题',top+54,()=>a.open('theme'),'#dfd7ff')
      duo(1,'音效设置',top+54,()=>a.open('mixer'),'#acecde')
      const bubble=s.quiet?'显示互动气泡':'隐藏互动气泡'
      if(platform.vibrate){
        duo(0,s.vibration?'关闭振动':'开启振动',top+108,a.toggleVibration,'#f3f0ff')
        duo(1,bubble,top+108,a.toggleQuiet,'#f3f0ff',{size:13})
      }else{
        text(bubble,w/2,top+128,14,muted,700,'center')
        hit(bubble,20,top+107,inner,43,a.toggleQuiet)
      }
      if(room.game&&host)wide(offline?'对局设置':'回到房间',top+160,()=>room.game.phase==='ended'?a.send({type:'lobby'}):a.open('end'),white)
      wide(offline?'返回游戏厅':'退出房间',h-69,()=>a.open('leave'),'#ffb4a9')
    }else{
      const kick=m.type==='kick',leave=m.type==='leave'
      const prompt=offline?(leave?'将结束本次单机游戏并清空战报。':'当前对局结束，本局不计分。'):
        kick?'将 '+(player?.name||'该玩家')+' 移出房间':leave?'主动退出将放弃你的座位。':'所有玩家将回到房间，本局不计分。'
      text(prompt,20,92,15,ink,500,'left',inner)
      button('取消',20,133,inner*.45,46,a.close,white)
      button('确认',34+inner*.45,133,inner*.55-14,46,()=>offline&&leave?a.homeOffline():a.send(kick?{type:'kick',id:m.arg}:{type:leave?'leave':'lobby'}),'#ffb4a9')
    }
  })
  if(due&&!panel?.tabs&&s.modalScroll>0){
    const x=(W-w)/2
    ui.targets=ui.targets.filter(t=>t.label==='关闭弹窗'||t.label==='弹窗'||t.y>=ui.oy+y+52)
    box(x+2,y,w-4,52,14,'#fffcf4',null)
    text(title,x+17,y+26,w<340?17:20,ink,900,'left',w-169)
    miniClock(ui,x+w-148,y+26,96)
    icon('close',x+w-30,y+26,20)
    hit('关闭',x+w-51,y+5,42,42,a.close)
  }
}
