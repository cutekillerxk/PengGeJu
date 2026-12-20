import {gameById} from './catalog.js'
import {ink,muted,white,yellow} from './draw.js'
import {miniClock} from './turn-clock.js'
import {ceremony,trophy} from './festival-awards.js'

const cream='#fffaf0', mint='#a4efd4', green='#096e55', purple='#58459d', lilac='#e9e2ff'
const title=id=>gameById[id]?.title||'待定'
const fullName=f=>f.mode==='random'?'随机派对':'聚会锦标赛'
const active=f=>f&&f.phase!=='free'
const manage=f=>f.phase==='between'||f.phase==='ready'
const nameFor=(f,id)=>f.ranking.find(p=>p.id===id)
const medal=['#ffdb68','#c7dff7','#ffc591']
const categories=[['attendance','参赛'],['win','获胜'],['mvp','单局 MVP'],['special','特别表现'],['prediction','观战预测']]
const messages={
  free:['回到自由娱乐','本场赛程、积分和奖项会清空。','游戏战绩和房间战报继续保留。'],
  finish:['提前颁奖','以当前的聚会积分颁发奖项。','本场将结束，剩余轮次不再进行。'],
  skip:['跳过本轮','跳过的轮次不计积分。','跳到下一轮后，朋友需要重新准备。'],
}

function fit(s,id){
  const c=s.room.next?.choices.find(x=>x.id===id)
  if(!c)return gameById[id].range+' 人'
  if(!c.people)return '等待入座'
  if(c.need)return '差 '+c.need+' 人'
  if(c.wait)return c.wait+' 人排队'
  return c.all?'全员可玩':'可开局'
}

function topCard(ui,w,heading,sub,tint=yellow){
  const {box,text,icon}=ui
  box(1,4,w-3,84,18,tint,ink,2,3)
  text(heading,16,31,w<320?18:20,ink,900,'left',w-111,.3)
  text(sub,16,62,w<320?12:13,ink,600,'left',w-103)
  trophy(ui,w-48,45,58)
  icon('spark',w-84,21,17,white)
  icon('spark',w-16,57,15,lilac)
}

// Room strip and compact result summary share the same score source. Only
// show deltas for the round just settled, never for the new round's roster.
export function festivalStrip(ui,s,a,y){
  const {width:w,box,text,hit,icon}=ui
  const {room,session}=s,f=room.festival
  if(s.offline||!f)return y
  if(!active(f)){
    if(room.hostId!==session.id)return y
    box(2,y,w-6,42,13,lilac,null)
    trophy(ui,27,y+21,31)
    text('聚会模式',50,y+21,15,ink,800)
    text('多轮比赛 · 积分颁奖',w-36,y+21,12,purple,700,'right',w-154)
    icon('arrow',w-18,y+21,16,purple)
    hit('聚会模式',2,y,w-6,42,()=>a.open('festival'))
    return y+53
  }
  const row=nameFor(f,session.id)
  const done=f.phase==='awards'
  const between=f.phase==='between'
  const label=done?'颁奖典礼':'聚会赛程'
  const mark=done?'已完成 '+f.completed+' 轮':'第 '+f.round+' / '+f.plan.length+' 轮'
  const score=row?'我有 '+row.points+' 分'+(between&&row.last?'（本轮 +'+row.last+'）':''):
    f.completed?'已完成 '+f.completed+' 轮':'参赛即可得分'
  box(2,y,w-6,64,15,'#352964',ink,1.6,2)
  trophy(ui,32,y+32,43)
  text((done?'颁奖典礼':fullName(f))+' · '+mark,61,y+19,w<330?14:16,white,900,'left',w-93)
  text(score,61,y+43,13,mint,700,'left',w-94)
  icon('arrow',w-21,y+32,19,yellow)
  hit(label,2,y,w-6,64,()=>a.open('festival',done?'awards':'plan'))
  return y+77
}

function pickGame(ui,s,w,m,send,go){
  const {art,text,box,hit,icon}=ui
  const kind=m.page
  const add=kind==='add',edit=kind==='edit'
  const chosen=edit?m.plan[m.edit]:!add?s.room.gameId:null
  text(add?'加入赛程末尾':edit?'安排第 '+(m.edit+1)+' 轮':'更换本轮游戏',0,23,19,ink,900)
  text(edit?'保存前可随时修改，人数不足也能先排好':'依据当前上桌人数估算，开局前可调整座位',0,55,13,muted,600,'left',w)
  let y=79
  for(const g of s.games){
    const isChosen=g.id===chosen
    box(0,y,w,60,13,isChosen?'#fff2bd':white,isChosen?ink:'#e2ddd5',1.5,isChosen?2:0)
    art(g.id,8,y+7,59,46,9)
    text(g.title,77,y+18,16,ink,900,'left',w-119)
    text(g.range+' 人 · '+g.time+' 分钟 · '+fit(s,g.id),77,y+40,12,muted,600,'left',w-100)
    icon(isChosen?'check':'arrow',w-21,y+20,17,purple)
    hit('选择 '+g.title,0,y,w,60,()=>{
      if(edit){
        m.plan[m.edit]=g.id
        go()
      }else if(isChosen)go()
      else send(kind,{gameId:g.id})
    })
    y+=70
  }
  return y
}

function arrange(ui,s,w,m,f,go){
  const {box,text,button,icon,art,hit}=ui
  const half=(w-11)/2
  const random=m.mode==='random'
  topCard(ui,w,'安排今晚的聚会','跨游戏计分，最后一起领奖')
  const switchMode=mode=>{m.mode=mode;s.modalScroll=0}
  button('聚会锦标赛',0,108,half,41,()=>switchMode('league'),!random?mint:white,{size:15})
  button('随机派对',half+11,108,half,41,()=>switchMode('random'),random?mint:white,{size:15})
  text(random?'优先抽取全员能玩的游戏，开局前可重抽':'根据上桌人数推荐，点击任一轮更换游戏',0,177,13,muted,600,'left',w)
  const step=(w+11)/3
  for(const [i,n] of [3,5,7].entries()){
    button(n+' 轮',i*step,200,step-11,38,()=>{m.length=n},m.length===n?yellow:white,{size:15})
  }
  let y=260
  if(!random){
    text('赛程预览',1,y+16,17)
    text('按人数重排',w-8,y+16,13,purple,700,'right')
    hit('按人数重排',w-111,y-4,111,42,()=>{m.plan=[...f.suggested]})
    y+=42
    for(const [i,id] of m.plan.slice(0,m.length).entries()){
      const fitLabel=fit(s,id)
      box(0,y,w,49,13,white,'#e6dfd5',1.4)
      text(i+1,17,y+24,14,muted,800,'center')
      art(id,34,y+6,47,37,8)
      text(title(id),92,y+24,w<310?14:15,ink,800,'left',w-190)
      text(fitLabel,w-37,y+24,12,fitLabel==='全员可玩'?green:muted,600,'right',59)
      icon('pencil',w-19,y+24,16,purple)
      hit('修改第 '+(i+1)+' 轮',0,y,w,49,()=>{m.edit=i;go('edit')})
      y+=56
    }
  }else{
    box(1,y,w-2,93,17,lilac,null)
    icon('dice',40,y+46,43,purple)
    text('开启后揭晓 '+m.length+' 轮游戏',82,y+29,16,ink,900,'left',w-91)
    text('支持手动换游戏、加赛和跳过',82,y+60,12,purple,700,'left',w-91)
    y+=102
  }
  button('积分规则',0,y+5,w,40,()=>go('rules'),lilac,{size:14,icon:'help'})
  text('保留房间和战报，本场积分从零开始',w/2,y+72,13,muted,600,'center',w)
  text(s.room.next?.open?'开启聚会会结束本次投票':'退出设置即可继续自由娱乐',w/2,y+95,12,muted,500,'center',w)
  return y+118
}

function timeline(ui,s,a,w,f,go,send,host){
  const {art,text,box,button}=ui
  const half=(w-11)/2
  const live=f.phase==='live',done=f.phase==='awards',between=f.phase==='between'
  const current=f.round-1
  const next=between?f.plan[f.round]:null
  const lead=done?'颁奖典礼':(between?'下一轮 · ':'本轮 · ')+title(next||f.plan[current])
  topCard(ui,w,lead,'已完成 '+f.completed+' 轮 · 共 '+f.plan.length+' 轮',done?yellow:mint)
  let y=109
  if(host&&manage(f)){
    if(!between){
      button('更换游戏',0,y,half,39,()=>go('replace'),lilac,{size:14})
      button('跳过本轮',half+11,y,half,39,()=>go('skip'),white,{size:14,disabled:!f.completed&&f.round===f.plan.length})
      y+=53
      if(f.mode==='random'){
        button('重新抽取',0,y,w,40,()=>send('shuffle'),yellow,{size:15,icon:'dice'})
        y+=54
      }
    }
    button('再加一轮',0,y,half,39,()=>go('add'),white,{size:14,disabled:f.plan.length>=9})
    button('提前颁奖',half+11,y,half,39,()=>go('finish'),yellow,{size:14,disabled:!f.completed})
    y+=53
  }
  const state=n=>f.skipped.includes(n)?'已跳过':n<f.round||n===f.round&&between?'已完成':
    done?(n===f.round&&f.completed+f.skipped.length===f.round?'已完成':'未进行'):n===f.round?(live?'比赛中':'待开局'):'待进行'
  for(const [i,id] of f.plan.entries()){
    const selected=i===current&&!done&&!between||i===current+1&&between
    const cy=y+26
    if(i!==f.plan.length-1)ui.line([18,cy,18,cy+59],'#dcd4ee',3)
    ui.dot(18,cy,14,selected?yellow:lilac,ink,1.5)
    text(i+1,18,cy,14,ink,800,'center')
    box(44,y,w-45,50,12,selected?'#fff0b6':white,selected?ink:'#ebe4dc',1.5)
    art(id,51,y+6,49,38,9)
    text(title(id),109,cy,15,ink,800,'left',w-180)
    text(state(i+1),w-11,cy,13,selected?purple:muted,700,'right')
    y+=59
  }
  const tip=live?'本轮结束后，房主可调整赛程':!host&&!done?'由房主安排赛程，请在等待区准备':
    done?'保存颁奖海报，留住今晚的名场面':'每轮一局，可追加至 9 轮'
  text(tip,w/2,y+19,13,muted,600,'center',w)
  y+=42
  button('积分规则',0,y,half,41,()=>go('rules'),lilac,{size:14})
  button('聚会战报',half+11,y,half,41,()=>a.open('party'),white,{size:14})
  y+=56
  if(host&&!live){
    button('回到自由娱乐',0,y,w,41,()=>go('free'),white,{size:14})
    y+=55
  }
  return y
}

function scoreRules(ui,w){
  const {text,box}=ui
  topCard(ui,w,'每轮只计一局','聚会积分和游戏分数分开计算',mint)
  const rules=[
    ['参加比赛','+2','仅真人进榜，跳过和中止的对局不计分。'],
    ['获胜','+5','按各款游戏的结算结果，胜方均加分。'],
    ['单局 MVP','+2','取胜方表现最突出的玩家，并列不加分。'],
    ['特别表现','+1','同一轮多次达成也只加一次。'],
    ['观战预测命中','+1','加分公开，具体预测仅自己可见。'],
  ]
  let y=109
  for(const [label,value,help] of rules){
    box(0,y,w,65,14,white,'#e8e1d8',1.3)
    text(label,14,y+19,16,ink,900)
    text(value,w-16,y+19,18,green,900,'right')
    text(help,14,y+45,w<315?12:13,muted,600,'left',w-28)
    y+=74
  }
  text('各游戏怎么算',0,y+19,17)
  text('MVP 评选 · 特别表现',0,y+45,13,muted)
  y+=70
  const cases=[
    ENABLE_SPY&&['spy','每人参赛 +2，卧底胜则全员再 +1。','不计个人胜场和 MVP，以免透露身份。'],
    ENABLE_POKER&&['poker','净赢最多','主动全下且净赢'],
    ENABLE_DDZ&&['ddz','率先出完牌','打出炸弹或王炸'],
    ENABLE_UNO&&['uno','独自获胜','质疑成功或抓住漏报'],
    typeof ENABLE_FUSE!=='undefined'&&ENABLE_FUSE&&['fuse','救援次数最多','成功救援队友'],
    typeof ENABLE_DICE!=='undefined'&&ENABLE_DICE&&['dice','独自获胜','开盅识破吹牛'],
    typeof ENABLE_SKETCH!=='undefined'&&ENABLE_SKETCH&&['sketch','独自获胜','画的题全员猜中'],
    typeof ENABLE_SYNC!=='undefined'&&ENABLE_SYNC&&['sync','猜中最多','预测全部命中'],
  ]
  for(const row of cases.filter(Boolean)){
    const [id,first,second]=row,spy=ENABLE_SPY&&id==='spy'
    box(0,y,w,spy?89:69,13,spy?lilac:white,null)
    text(title(id),13,y+18,15,ink,800)
    text(first+(spy?'':' · '+second),13,y+45,13,purple,700,'left',w-24)
    if(spy)text(second,13,y+68,13,purple,700,'left',w-24)
    y+=spy?98:78
  }
  return y
}

function ranking(ui,s,w,m,f,go){
  const {box,dot,text,button,avatar,hit}=ui
  const mine=nameFor(f,s.session.id)
  topCard(ui,w,mine?'我有 '+mine.points+' 分':'聚会积分榜',
    mine?'第 '+mine.rank+' 名 · 上局 +'+mine.last:'已完成 '+f.completed+' 轮 · 同分并列',lilac)
  button('积分规则',0,107,w,39,()=>go('rules'),white,{size:14,icon:'help'})
  if(!f.ranking.length){
    text('完成一轮后，看看谁先登顶',w/2,215,16,ink,800,'center',w)
    return 280
  }
  text('聚会积分榜',0,180,17,ink,900)
  text('点头像查看积分明细',w,180,12,muted,600,'right')
  let y=204
  for(const p of f.ranking){
    const selected=m.focus===p.id
    box(0,y,w,selected?195:65,14,p===mine?'#fff0bd':white,p===mine?ink:'#e3dcd5',1.6)
    dot(22,y+32,13,medal[p.rank-1]||lilac)
    text(p.rank,22,y+32,13,ink,800,'center')
    avatar(p.avatar,62,y+32,38)
    text(p.name,88,y+20,15,ink,800,'left',w-168)
    text(p.played+' 轮 · '+p.won+' 胜 · 上局 +'+p.last,88,y+44,12,muted,600,'left',w-104)
    text(p.points+' 分',w-15,y+20,17,purple,900,'right',70)
    hit('查看 '+p.name+' 的积分',0,y,w,65,()=>{m.focus=selected?null:p.id})
    if(selected){
      for(const [i,[key,label]] of categories.entries()){
        const cy=y+76+i*25
        text(label,87,cy,13,ink,600)
        text('+'+p.breakdown[key],w-17,cy,14,green,700,'right')
      }
    }
    y+=selected?205:75
  }
  return y
}

function confirm(ui,w,f,action,send,go){
  const {text,button}=ui
  const [name,tip,warning]=messages[action]
  const last=action==='skip'&&f.round===f.plan.length
  topCard(ui,w,name+'？','本场已完成 '+f.completed+' 轮','#ffd9bc')
  text(tip,0,130,15,ink,700,'left',w)
  text(last?'本轮是最后一轮，跳过后立即颁奖。':warning,0,162,14,muted,600,'left',w)
  button('确认'+name,0,208,w,44,()=>send(action),'#ffb7a9',{size:15})
  button('取消',0,268,w,42,()=>go(),white,{size:15})
  return 335
}

export function festivalModal(ui,s,a,platform){
  const m=s.modal
  if(m?.type!=='festival')return false
  const f=s.room?.festival
  if(!f||s.offline){a.close();return true}
  const host=s.room.hostId===s.session.id
  const free=!active(f),done=f.phase==='awards'
  if(free&&(!host||s.room.game&&s.room.game.phase!=='ended')){a.close();return true}
  if(!host&&m.page&&m.page!=='rules'){m.page=null;s.modalScroll=0}
  if(m.arg==='free'){m.page='free';m.arg='plan'}
  if(free&&!m.plan){
    m.plan=[...f.suggested]
    m.mode='league'
    m.length=5
  }
  const {screenWidth:W,screenHeight:H,ctx,box,within,hit,text,button}=ui
  const w=Math.min(W-38,446),x=(W-w)/2
  const tabs=free||m.page?[]:[['plan','聚会赛程'],['ranking','积分榜'],...(done?[['awards','颁奖典礼']]:[])]
  const current=m.arg||'plan'
  const go=page=>{m.page=page;s.modalScroll=0;a.refresh()}
  const send=(action,data={})=>a.send({type:'festival',action,...data})
  const begin=()=>send('begin',{mode:m.mode,length:m.length,...(m.mode==='league'?{plan:m.plan.slice(0,m.length)}:{})})
  const cta=m.page?null:free?['开启聚会',begin]:current!=='plan'?null:
    done?['查看奖项',()=>{m.arg='awards';m.shownAt=null;go()}]:
    host&&f.phase==='between'?['进入下一轮',()=>send('advance')]:['返回牌桌',a.close]
  const top=tabs.length?112:64,bottom=cta&&H>340?69:0
  const h=H-top-bottom
  box(0,0,W,H,0,cream,null)
  ui.targets=[]
  const action=y=>button(cta[0],0,y,w,46,cta[1],yellow,{size:16})
  let used
  ctx.save()
  ctx.beginPath();ctx.rect(0,top,W,h);ctx.clip()
  within(x,top-s.modalScroll,()=>{
    if(m.page==='rules')used=scoreRules(ui,w)
    else if(['edit','replace','add'].includes(m.page))used=pickGame(ui,s,w,m,send,go)
    else if(messages[m.page])used=confirm(ui,w,f,m.page,send,go)
    else if(free)used=arrange(ui,s,w,m,f,go)
    else if(current==='awards'&&done)used=ceremony(ui,s,a,w,platform,f)
    else if(current==='ranking')used=ranking(ui,s,w,m,f,go)
    else used=timeline(ui,s,a,w,f,go,send,host)
    if(cta&&!bottom){action(used);used+=54}
  })
  ctx.restore()
  ui.targets=ui.targets.filter(t=>t.y>=ui.oy+top&&t.y<ui.oy+H-bottom)
  s.modalLimit=Math.max(0,used+18-h)
  if(s.modalScroll>s.modalLimit){s.modalScroll=s.modalLimit;a.refresh()}
  if(s.modalLimit){
    const bar=h*h/(h+s.modalLimit)
    box(W-5,top+(h-bar)*s.modalScroll/s.modalLimit,3,bar,2,'#15193340',null)
  }
  if(bottom)within(x,H-bottom,()=>action(9))
  const heading=m.page==='rules'?'积分规则':free?'聚会模式':fullName(f)
  text(heading,x,31,ui.clock?.active?16:22,ink,900,'left',w-(ui.clock?.active?170:75))
  if(ui.clock?.active)miniClock(ui,x+w-167,31,96)
  const back=m.page?'返回':'关闭'
  box(x+w-62,12,62,36,15,white,ink,1.6)
  text(back,x+w-31,30,14,ink,800,'center')
  hit(back,x+w-68,7,76,47,()=>m.page?go():a.close())
  if(tabs.length){
    box(x,58,w,42,14,'#ebe8e1',null)
    const width=w/tabs.length
    for(const [i,[key,label]] of tabs.entries()){
      const left=x+i*width
      if(current===key)box(left+2,60,width-4,38,13,yellow,ink,1.6)
      text(label,left+width/2,79,w<320?14:15,ink,800,'center')
      hit(label,left,58,width,42,()=>{m.arg=key;m.shownAt=null;go()})
    }
  }
  return true
}
