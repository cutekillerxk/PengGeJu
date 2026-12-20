import {gameById} from './catalog.js'
import {ink,muted,white,yellow,painter} from './draw.js'

const violet='#594298',cream='#fffaf0',mint='#a9f1d6',gold='#ffda60'
const title=id=>gameById[id]?.title||'好友局'
const tint=m=>gameById[m.gameId]?.tagColor||mint
const number=i=>String(i).padStart(2,'0')
const round=m=>'第 '+m.number+' 局 · '+title(m.gameId)
const sameMoment=(a,b)=>a.matchId===b.matchId&&a.kind===b.kind&&a.at===b.at&&a.text===b.text

// Keep one pick from the full match history even if it missed the shortlist.
export function selection(report,pick,extra=pick){
  const featured=report.moments||[]
  const include=extra&&!featured.some(m=>sameMoment(m,extra))&&report.recent.some(r=>r.matchId===extra.matchId)
  const list=include?[extra,...featured]:featured
  return {list,index:pick?Math.max(0,list.findIndex(m=>sameMoment(m,pick))):0}
}

export function champions(report){
  const mvp=report.players.find(p=>p.id===report.mvpId)
  if(!mvp)return []
  return report.players.filter(p=>p.won===mvp.won&&p.played===mvp.played&&p.bestStreak===mvp.bestStreak)
}

// Measure using the same font as painter.text, including on WeChat Canvas.
function wrap(ui,value,max,size){
  const {ctx}=ui,lines=[]
  ctx.font='bold '+size+'px "PingFang SC", "Microsoft YaHei", sans-serif'
  const width=str=>ctx.measureText(str).width
  if(width(value)<=max)return [value]
  // Balance short captions at punctuation instead of stranding a single glyph.
  const comma=value.indexOf('，')
  if(comma>0){
    const parts=[value.slice(0,comma+1),value.slice(comma+1)]
    if(parts.every(p=>width(p)<=max))return parts
  }
  const target=width(value)/Math.ceil(width(value)/max)
  let line=''
  for(const word of value.match(/(?:[+−-]?\d+(?:\.\d+)?|[A-Za-z]+|.)[，。、！？」）]*/gu)||[]){
    if(line&&(width(line)>=target||width(line+word)>max)){lines.push(line);line=''}
    line+=word
  }
  if(line)lines.push(line.trim())
  return lines
}

function face(ui,m,x,y,size){
  if(m.player)ui.avatar(m.player.avatar,x,y,size,'highfive')
  else ui.logo(x,y,size*.9)
}

// A shared cinema ticket is both the phone preview and the poster cover.
function ticket(ui,w,m,poster=false){
  const {ctx,text,box,dot,line,icon}=ui
  const lines=wrap(ui,m.text,w-42,15)
  const padding=poster&&lines.length===1?11:0
  const h=178+lines.length*22+padding*2,cy=92,cx=w-60,color=tint(m)
  box(0,0,w,h,19,white,ink,2,3)
  ctx.save()
  ui.path(0,0,w,148,18);ctx.clip()
  box(0,0,w,148,0,'#292352',null)
  // Fan of stage lights behind the portrait.
  for(let i=0;i<12;i++){
    const angle=i*Math.PI/6
    line([cx,cy,cx+Math.cos(angle)*142,cy+Math.sin(angle)*142,
      cx+Math.cos(angle+.23)*142,cy+Math.sin(angle+.23)*142],null,0,'#413577')
  }
  box(0,0,w,19,0,ink,null)
  for(let x=12;x<w-15;x+=17)box(x,6,10,6,2,'#b7abeb',null)
  ctx.restore()
  box(15,30,Math.min(159,w-126),26,9,color,null)
  text(round(m),25,43,13,ink,800,'left',Math.min(139,w-146))
  const titleSize=Math.max(15,Math.min(29,Math.floor((w-128)/[...m.title].length)))
  text(m.title,16,85,titleSize,white,900,'left',w-126)
  icon('spark',24,120,19,gold)
  text(m.player?.name||'全桌名场面',40,120,w<295?13:15,gold,800,'left',w-144)
  dot(cx,cy,39,gold,ink,2)
  dot(cx,cy,35,cream,ink,1)
  face(ui,m,cx,cy,62)
  for(const [dx,dy,n,c] of [[-31,-36,23,gold],[32,-28,16,white],[29,31,25,color],[-34,23,14,white]]){
    icon('spark',cx+dx,cy+dy,n,c)
  }
  for(let x=18;x<w-20;x+=9)line([x,153,x+3,153],'#c9c4db',1.7)
  for(const [i,l] of lines.entries())text(l,21,176+padding+i*22,15,ink,700,'left',w-42)
  return h
}

export function teaser(ui,w,y,m,onOpen){
  ui.box(0,y,w,57,15,'#332960',ink,1.7,2)
  face(ui,m,29,y+29,37)
  ui.text('精彩回顾  ·  '+round(m),58,y+17,12,tint(m),700,'left',w-97)
  ui.text(m.title+(m.player?' · '+m.player.name:''),58,y+39,16,white,900,'left',w-99)
  ui.icon('arrow',w-24,y+29,20,gold)
  ui.hit('查看精彩回顾',0,y,w,57,onOpen)
  return y+14+57
}

export function reel(ui,w,current,{pick,details,history,actions}){
  const {text,box,button,hit,within}=ui
  const {list,index}=current,m=list[index]
  if(!m){
    ui.logo(w/2,61,65)
    text('精彩片段还在路上',w/2,124,19,ink,800,'center')
    text('已结束的对局可以在回顾里查看',w/2,158,14,muted,500,'center')
    button('查看对局回顾',w/2-83,189,166,43,history)
    return 244
  }
  let y
  within(0,5,()=>{y=5+ticket(ui,w,m)})
  hit('查看第 '+m.number+' 局详情',0,5,w,y-5,()=>details(m))
  y+=15
  const more=list.length>1
  if(more){
    const side=(w-126)/2
    button('上一幕',0,y,side,39,()=>pick(list[(index+list.length-1)%list.length]),white,{size:14})
    button('下一幕',w-side,y,side,39,()=>pick(list[(index+1)%list.length]),white,{size:14})
    text(number(index+1)+'  /  '+number(list.length),w/2,y+19,16,violet,800,'center')
    y+=56
  }
  button('回看第 '+m.number+' 局',0,y,w,42,()=>details(m),tint(m),{icon:'time',size:15})
  text('海报和文字战报将包含这一幕及玩家昵称',w/2,y+71,12,muted,500,'center',w)
  y=actions(y+91)
  if(!more)return y
  text('挑选名场面',0,y+23,17)
  text('共 '+list.length+' 幕',w,y+23,13,muted,600,'right')
  y+=45
  for(const [i,item] of list.entries()){
    const chosen=i===index
    box(0,y,w,58,15,chosen?'#eee8ff':white,chosen?violet:'#ded9d0',chosen?1.8:1)
    face(ui,item,29,y+29,36)
    text(item.title,56,y+18,15,ink,800,'left',w-101)
    text(round(item)+(item.player?' · '+item.player.name:''),56,y+40,12,muted,600,'left',w-100)
    if(chosen)ui.icon('check',w-23,y+29,21,violet)
    else text(number(i+1),w-23,y+29,14,muted,700,'center')
    hit('选择第 '+(i+1)+' 幕 '+item.title,0,y,w,58,()=>pick(item))
    y+=67
  }
  return y
}

export function recapMoments(ui,w,y,moments,pick){
  if(!moments?.length)return y
  ui.text('本局名场面',0,y+23,16)
  ui.text('点击选作海报',w,y+23,12,violet,600,'right')
  y+=44
  for(const [i,m] of moments.entries()){
    const lines=wrap(ui,m.text,w-35,14)
    const h=55+lines.length*21
    ui.box(0,y,w,h,15,'#ede7ff',null)
    face(ui,m,26,y+23,29)
    ui.text(m.title,49,y+23,16,violet,800,'left',w-85)
    ui.icon('arrow',w-23,y+23,17,violet)
    for(const [j,l] of lines.entries())ui.text(l,17,y+53+j*21,14,ink,700,'left',w-35)
    ui.hit('用第 '+(i+1)+' 个名场面做海报',0,y,w,h,()=>pick(m))
    y+=h+9
  }
  return y
}

// Export by allowlist. Do not serialize room, account, events or match IDs.
export function keepsake(report,moment,offline,practice){
  const winners=champions(report)
  const players=report.players.map(p=>({
    name:p.name,avatar:p.avatar,record:p.won+' 胜 / '+p.played+' 局',award:winners.includes(p),
    honors:p.honors.length?[...p.honors]:['最长连胜 '+p.bestStreak],
  }))
  const hero=moment&&{
    title:moment.title,text:moment.text,gameId:moment.gameId,number:moment.number,
    player:moment.player&&{name:moment.player.name,avatar:moment.player.avatar},
  }
  const heading=offline?'单机战报':'聚会战报'
  const intro=(offline?'单机试玩':players.length+' 位朋友')+'  ·  '+report.total+' 局'+(!offline&&practice?'  ·  '+practice:'')
  const social=(report.social||[]).slice(0,3).map(({title,caption,avatars})=>({title,caption,avatars:avatars.slice(0,2)}))
  return {players,hero,heading,intro,offline,...(social.length?{social}:{})}
}

export function exchangeCards(ui,rows,w,y){
  if(!rows?.length)return y
  const {box,text,avatar,icon}=ui
  for(const [i,row] of rows.entries()){
    const cx=row.avatars.length>1?69:55
    box(0,y,w,60,14,['#e6ddff','#d6f7ef','#ffe7bc'][i],null)
    row.avatars.forEach((face,j)=>avatar(face,26+18*j,y+30,31,'happy'))
    text(row.title,cx,y+18,14,ink,900)
    icon('spark',w-20,y+17,16,violet)
    text(row.caption,cx,y+40,12,'#42385d',650,'left',w-cx-11)
    y+=68
  }
  return y+6
}

export function reportText({players,hero,heading,intro,social=[]}){
  const lines=['碰个局 · '+heading+'  '+intro]
  if(hero)lines.push('【'+hero.title+'】'+round(hero)+(hero.player?' · '+hero.player.name:''),hero.text)
  for(const row of social)lines.push('【'+row.title+'】'+row.caption)
  for(const [i,p] of players.entries()){
    lines.push((i+1)+'. '+p.name+'  '+p.record+(p.award?'  MVP':'')+'  '+p.honors.join(' · '))
  }
  return lines.join('\n')
}

function awardLines(honors){
  const lines=[]
  let line=''
  for(const honor of honors){
    const next=line?line+' · '+honor:honor
    if(next.length>19){lines.push(line);line=honor}
    else line=next
  }
  return [...lines,line]
}

export async function savePoster(platform,{players,hero,heading,intro,offline,social=[]}){
  // Bound the bitmap on small devices even if a long party had many drop-ins.
  const rows=players.slice(0,20).map(p=>({...p,lines:awardLines(p.honors)}))
  const h=200+(hero?259:0)+(social.length?social.length*68+6:0)+rows.reduce((v,p)=>v+69+(p.lines.length-1)*18,0)
  const scale=Math.min(2,4000/h)
  await platform.savePoster(Math.ceil(390*scale),Math.ceil(h*scale),canvas=>{
    const ctx=canvas.getContext('2d')
    ctx.scale(scale,scale)
    ctx.lineJoin=ctx.lineCap='round'
    const ui=painter(ctx,{})
    const {box,text,icon,avatar,within}=ui
    box(0,0,390,h,0,cream,null)
    box(0,0,390,94,0,gold,null)
    for(let x=0;x<394;x+=13)ui.dot(x,94,7,gold)
    ui.logo(46,47,53)
    text('碰个局  /  '+heading,86,34,22,ink,900,'left',270,.45)
    text(intro,87,66,14,ink,700,'left',280)
    icon('spark',346,32,28,white)
    icon('spark',365,54,13,violet)
    let y=120
    if(hero){
      within(18,y,()=>ticket(ui,354,hero,true))
      y+=259
    }
    within(18,0,()=>{y=exchangeCards(ui,social,354,y)})
    const tied=players.filter(p=>p.award).length>1
    text(offline?'我的表现':'朋友榜',18,y+5,18)
    text(rows.length<players.length?'展示前 '+rows.length+' 位':'胜局 / 参与局数',370,y+5,12,muted,600,'right')
    y+=26
    for(const [i,p] of rows.entries()){
      const size=62+(p.lines.length-1)*18,mid=y+size/2
      box(18,y,354,size,14,p.award?'#ffebac':white,p.award?ink:'#e5dfd4',p.award?1.6:1)
      text(number(i+1),38,mid,12,p.award?ink:muted,800,'center')
      avatar(p.avatar,73,mid-(p.award?6:0),40,p.award?'highfive':undefined)
      text(p.name,104,y+19,15,ink,800,'left',155)
      if(p.award){
        const badge=tied?56:43
        box(73-badge/2,mid+9,badge,18,7,ink,null)
        text(tied?'并列 MVP':'MVP',73,mid+18,11,gold,800,'center')
      }
      text(p.record,359,y+19,13,'#096448',800,'right',89)
      for(const [j,line] of p.lines.entries())text(line,106,y+43+j*18,13,violet,700,'left',252)
      y+=size+7
    }
    text('下次碰面，再来一局！',195,h-26,14,muted,700,'center')
  })
}
