import { appearance, appearances } from '../server/look-catalog.js'
import { ink, muted, white, yellow } from './draw.js'
import { currentTheme } from './theme.js'
import { banner, installTheme } from './theme-art.js'

const headers = {frame:'头像框', theme:'桌面主题', back:'卡背', fx:'胜利特效'}
const green = '#096755'

export function prepareLook(ui,s) {
  const look = s.account?.growth?.look
  ui.backColor = appearance('back',look?.back).color
  ui.fx = appearance('fx',look?.fx).id
  const theme=currentTheme(s)
  installTheme(ui,theme)
  return theme
}

export function paintFrame(ui,x,y,r,frame) {
  if (!frame || !r) return
  const {color} = appearance('frame',frame)
  if (!color) return
  const {dot,line,icon} = ui
  const k = r/20
  dot(x,y,r+1.1*k,null,white,3.9*k)
  dot(x,y,r+1.1*k,null,color,2.5*k)
  const px = x-r*.75, py = y-r*.75
  if (frame==='leaf') {
    line([px,py,px-6*k,py-2*k,px-7*k,py-7*k,px-2*k,py-6*k,px,py],ink,1.1*k,'#82ec98')
    line([px,py,px,py-6*k,px+5*k,py-9*k,px+5*k,py-3*k,px,py],ink,1.1*k,'#4fe0a0')
  } else if (frame==='sun') {
    line([px-4*k,py+4*k,px-9*k,py-3*k,px-3*k,py-2*k,px,py-9*k,
      px+3*k,py-2*k,px+9*k,py-3*k,px+5*k,py+4*k,px-4*k,py+4*k],ink,1.2*k,yellow)
  } else {
    icon('spark',px,py,15*k,'#e8caff')
    icon('spark',x+r*.74,y+r*.74,10*k,'#98e9ff')
  }
}

export function drawFrames(ui,s) {
  for (const player of s.room.players) {
    const frame = player.flair?.frame
    const seat = frame && ui.seats.get(player.id)
    if (seat) paintFrame(ui,seat.x,seat.y,seat.r,frame)
  }
}

function emblem(ui,slot,item,x,y,avatar) {
  const {dot,box,icon,line} = ui
  if (slot==='frame') {
    ui.avatar(avatar,x,y,26)
    paintFrame(ui,x,y,13,item.id)
  } else if (slot==='theme') {
    banner(ui,item,x-30,y-14,60,28)
  } else if (slot==='back') {
    box(x-13,y-13,18,25,4,white,ink,1.4)
    box(x-7,y-12,19,26,4,item.color||'#674ca6',ink,1.4)
    box(x-4,y-9,13,20,2,null,white,1)
    icon('spark',x+2,y,10,white)
  } else if (item.id==='bloom') {
    for (let i=0; i<5; i++) {
      const a=i*Math.PI*.4
      dot(x+Math.sin(a)*8,y-Math.cos(a)*8,5,'#ff9ebb',ink,1.2)
    }
    dot(x,y,5,yellow,ink,1.2)
  } else if (item.id==='stars') {
    icon('spark',x-5,y,23,yellow)
    icon('spark',x+8,y-8,12,'#a88df6')
    icon('spark',x+11,y+6,10,'#6ef3bd')
  } else {
    line([x-5,y-1,x+2,y+5,x-12,y+12,x-5,y-1],ink,1.6,yellow)
    for (const [dx,dy,c] of [[1,-8,'#ff7a70'],[7,-4,'#269468'],[11,4,'#9250b4']])
      line([x+dx,y+dy,x+dx+3,y+dy-4],c,3)
  }
}

function passport(ui,s,w,growth) {
  const {box,text,avatar,icon} = ui
  const {account} = s
  const {base,next,xp,level,badges,look} = growth
  const earned=badges.filter(b=>b.unlocked)
  const title=earned.find(b=>b.id===look.title)?.title || '未佩戴称号'
  const perGame = s.games.map(g=>{
    const rows=account.stats.filter(r=>r.gameId===g.id)
    const sum=field=>rows.reduce((v,r)=>v+r[field],0)
    return {name:g.title,n:sum('played'),won:sum('won')}
  }).sort((a,b)=>b.n-a.n)
  const played=perGame.reduce((n,g)=>n+g.n,0)
  const wins=perGame.reduce((n,g)=>n+g.won,0)
  const favorite=perGame[0]
  box(18,115,w-36,125,17,'#ffe58a',ink,1.8,2)
  avatar(account.avatar,57,152,46)
  paintFrame(ui,57,152,23,look.frame)
  text(account.name,92,141,16,ink,850,'left',w-182)
  text(title,92,164,13,'#674311',700)
  box(w-90,129,60,26,12,ink,null)
  text('Lv.'+level,w-60,142,14,white,850,'center')
  box(32,190,w-64,11,6,'#bd8739',null)
  const progress=(xp-base)/(next-base)
  if (progress>0) box(32,190,(w-64)*progress,11,6,'#107664',null)
  text(xp+' / '+next+' XP',32,220,12,ink,800)
  text('还差 '+(next-xp)+' XP 升级',w-32,220,12,ink,700,'right')
  const summary=[['总局数',played],['综合胜率',played?Math.round(wins*100/played)+'%':'—'],['称号',earned.length+' / '+badges.length]]
  for (const [i,[label,n]] of summary.entries()) {
    const x=20+(i+.5)*(w-40)/3
    text(n,x,274,19,ink,850,'center')
    text(label,x,298,12,muted,650,'center')
  }
  box(18,318,w-36,52,13,'#def4e9',null)
  icon('game',39,344,20,green)
  text('最常玩',57,344,13,green,750)
  text(favorite?.n?favorite.name+' · '+favorite.n+' 局':'等你开局',w-31,344,15,ink,800,'right',w-140)
  text('经验来自已结算对局',20,398,15,ink,800)
  text('真人局 +10，胜利额外 +3',20,427,13,muted,550)
  text('含人机的对局 +4，胜利额外 +1',20,449,13,muted,550)
  text('经验只解锁外观，不改变游戏分数。',20,478,12,green,600,'left',w-40)
}

export function growthPanel(ui,s,a,w) {
  const {growth} = s.account || {}
  if (!growth) return {title:'成长与装扮',height:173,draw() {
    ui.text('成长资料暂未同步，请稍后重试',w/2,97,14,muted,600,'center')
  }}
  const {modal} = s
  const tab=modal.tab || 0
  const {badges,level,look}=growth
  const {text,box,hit,icon}=ui
  const history=growth.gatherings || []
  const height = [560,219+badges.length*63,719,Math.max(355,225+history.length*86)][tab]
  const wear=(slot,id)=>()=>{
    if (!s.online) return a.toast('正在恢复连接，请稍后再试')
    if (look[slot]!==id) a.profile({look:{[slot]:id}})
  }
  // Clip hit areas as well as artwork underneath the pinned tabs.
  const tap=(label,x,y,width,h,fn)=>{
    const top=Math.max(y,(s.modalScroll||0)+106)
    if (top<y+h) hit(label,x,top,width,y+h-top,fn)
  }
  return {title:'成长与装扮',height,tabs() {
    const width=(w-36)/4
    box(18,58,w-36,42,14,'#ede9dd',null)
    for (const [i,label] of ['成长卡','称号','装扮','聚会'].entries()) {
      const x=18+i*width
      if (tab===i) box(x+2,60,width-4,38,12,ink,null)
      text(label,x+width/2,79,15,i===tab?white:ink,800,'center')
      hit(label,x,58,width,42,()=>{
        modal.tab=i
        s.modalScroll=0
        a.refresh()
      })
    }
  },draw() {
    if (tab===0) passport(ui,s,w,growth)
    if (tab===1) {
      text('只展示你选择的称号',20,128,13,muted,600)
      box(w-109,110,91,36,12,look.title?white:'#d8f5e6',ink,1.4)
      text('不展示',w-64,128,14,green,750,'center')
      tap('不展示称号',w-109,108,91,40,wear('title',''))
      badges.forEach(({id,title,hint,unlocked},i)=>{
        const y=156+i*63,selected=id===look.title
        box(18,y,w-36,55,12,selected?'#ffe48e':unlocked?white:'#efede7',selected?ink:null,1.6)
        icon(unlocked?'spark':'time',39,y+27,20,unlocked?yellow:muted)
        text(title,58,y+16,15,unlocked?ink:muted,750)
        text(hint,58,y+38,12,muted,550,'left',w-84)
        text(selected?'佩戴中':unlocked?'佩戴':'未解锁',w-30,y+16,12,unlocked?green:muted,750,'right')
        if (unlocked) tap('佩戴'+title,18,y,w-36,55,wear('title',id))
      })
    }
    if (tab===2) {
      text('头像框同桌可见，其他外观仅自己可见',w/2,123,12,muted,600,'center',w-38)
      for (const [i,slot] of Object.keys(headers).entries()) {
        const top=148+i*109+(i>1?82:0)
        text(headers[slot],20,top,14,ink,800)
        const items=appearances[slot]
        const cols=slot==='theme'?3:items.length
        const width=(w-36-(cols-1)*6)/cols
        for (const [j,item] of items.entries()) {
          const x=18+j%cols*(width+6),y=top+Math.floor(j/cols)*82
          const active=item.id===look[slot],locked=item.level>level
          const label=headers[slot]+item.label
          box(x,y+17,width,75,12,active?'#ffe48e':locked?'#eeece6':white,active?ink:'#dad7ce',active?1.8:1)
          emblem(ui,slot,item,x+width/2,y+39,s.account.avatar)
          text(item.label,x+width/2,y+65,13,locked?muted:ink,750,'center')
          text(locked?'Lv.'+item.level:active?'使用中':'可用',x+width/2,y+81,11,locked?muted:green,650,'center')
          tap(label,x,y+17,width,75,locked?()=>a.toast('Lv.'+item.level+' 解锁'+item.label):wear(slot,item.id))
        }
      }
    }
    if (tab===3) {
      text('最近五场聚会 · 按同房间已结算对局汇总',w/2,126,12,muted,600,'center',w-40)
      if (!history.length) {
        box(18,154,w-36,119,15,'#efeafb',null)
        icon('people',w/2,179,25,'#7056bf')
        text('还没有聚会记录',w/2,212,16,ink,800,'center')
        text('历史战绩仍在，从本次更新后开始汇总',w/2,239,12,muted,550,'center',w-48)
      }
      history.forEach(({firstAt,lastAt,played,won,games},i)=>{
        const y=154+86*i
        const d=new Date(lastAt)
        const hh=d.getHours(), mm=d.getMinutes()
        const when=(d.getMonth()+1)+' 月 '+d.getDate()+' 日  '+String(hh).padStart(2,'0')+':'+String(mm).padStart(2,'0')
        box(18,y,w-36,74,13,i%2?'#ede6ff':'#dcf4eb',null)
        text(when,31,y+21,14,ink,800)
        text(played+' 局 · '+won+' 胜',w-31,y+21,13,green,750,'right',w-174)
        const titles=games.map(id=>s.games.find(g=>g.id===id)?.title).filter(Boolean)
        text(titles.join(' · ')||'历史对局',31,y+50,13,muted,600,'left',w-62)
      })
    }
    ui.button('返回资料',18,height-61,w-36,42,a.close,yellow)
  }}
}
