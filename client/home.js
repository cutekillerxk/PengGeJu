import {paintFrame} from './wardrobe.js'
import {ink,yellow,muted,white} from './draw.js'

const clamp=(n,min,max)=>Math.min(max,Math.max(min,Math.round(n)))

function hero(ui,w,y,narrow,open,practice,packed) {
  const {box,ctx,art,button,text,line,dot,path,icon}=ui
  const h=narrow?clamp(ui.height*.21,packed?112:126,206):clamp(ui.height*.248,164,Math.round(w*.259))
  const r=narrow?21:28
  const fill='#ffcb2c'
  const actions=narrow&&h<146?55:62
  box(0,y,w,h,r,fill,ink,2.7,5)
  ctx.save();path(0,y,w,h,r);ctx.clip()
  const picH=narrow?h-actions:h
  const picW=Math.min(w*(narrow?.64:.435),picH*(narrow?2.08:1.995))
  const imgX=w+2-picW
  art('party',imgX,y,picW,picH+1,0,.84)
  // Ease the spritemap into the banner without recolouring the characters.
  const blend=ctx.createLinearGradient(imgX,y,imgX+picW*.04,y)
  blend.addColorStop(0,fill)
  blend.addColorStop(1,'#ffcb2c00')
  box(imgX-1,y,picW*.04+1,picH+1,0,blend,null)
  if(!narrow){
    for (let col=0;col<7;col++) for(let row=0;row<8-col;row++)
      dot(col*10,y+h-row*10,2,'#c958132e')
    line([w*.466,y+h*.53,w*.483,y+h*.47,w*.479,y+h*.55,w*.497,y+h*.49],ink,3)
    icon('spark',imgX-30,y+picH*.31,31,white)
    icon('spark',imgX-7,y+picH*.31-22,18,'#ff7a96')
  }
  ctx.restore()
  box(0,y,w,h,r,null,ink,2.7)
  const pad=narrow?Math.round(w*.047):Math.round(w*.043)
  const size=narrow?Math.min(w*.09,40,picH*.336):Math.min(w*.047,h*.222)
  ctx.save()
  ctx.translate(pad,y+(narrow?picH*.31:h*.25))
  ctx.transform(1,-.035,-.06,1,0,0)
  const heading=narrow?['人齐了，','开一局！']:['人齐了，开一局！']
  heading.forEach((v,i)=>{
    text(v,1.5,3+i*size*1.26,size,'#fff9e4',900,'left',null,size*.06)
    text(v,0,i*size*1.26,size,ink,900,'left',null,size*.055)
  })
  ctx.restore()
  if(!narrow)text('开个房间，喊朋友扫码入座',pad+2,y+h*.475,Math.round(w*.017),ink,600)
  const inset=narrow&&practice?Math.min(16,Math.floor(w*.04)):pad
  const gap=narrow?(practice?Math.min(11,Math.floor(w*.025)):12):Math.round(w*(practice ? .013 : .02))
  const count=practice?3:2
  const bW=narrow?(w-inset*2-gap*(count-1))/count:Math.round(w*(practice ? .143 : .171))
  const bH=narrow?actions-13:Math.min(56,Math.round(w*.058),Math.round(h*.25))
  const bY=narrow?y+picH:y+h*.635
  const bSize=narrow?Math.min(16,Math.max(13,Math.floor((bW-19)/5))):Math.round(w*.0175)
  const showIcon=bW>=bSize*5+23
  button('创建房间',inset,bY,bW,bH,()=>open('create'),ink,{color:white,icon:showIcon&&'plus',size:bSize})
  button('加入房间',inset+bW+gap,bY,bW,bH,()=>open('join'),white,{icon:showIcon&&'enter',size:bSize})
  if((typeof ENABLE_PRACTICE==='undefined'||ENABLE_PRACTICE)&&practice)button('单人陪练',inset+2*(bW+gap),bY,bW,bH,()=>open('practice'),'#92ebc9',{icon:showIcon&&'robot',size:bSize})
  return y+h
}

function tile(ui,item,x,y,w,h,open,row=false){
  const {art,box,hit,text,icon,dot,ctx,path}=ui
  const hover=ui.hot===item.title
  const pressed=ui.down===item.title
  const small=w<205
  const r=small?14:19
  const pen=small?1.35:2.2
  const footer=clamp(w*.28,46,84)
  // A portrait thumbnail keeps the whole name and both facts readable on
  // a short phone. Wider rows are also used for a lone trailing game.
  const compact=!row && h-footer<w*.375
  const imgW=row?Math.round(w*.36):compact?Math.min(Math.round(w*.44),w-88):w
  const imgH=row||compact?h:h-footer
  hit(item.title,x,y,w,h,()=>open('rules',item.id))
  y+=pressed?2:hover&&!ui.reducedMotion?-2:0
  const outline=small&&!hover&&!pressed?'#d6d0c5':ink
  box(x,y,w,h,r,hover?'#fff9e7':white,outline,pen,pressed?0:small?1:3.5)
  ctx.save();path(x,y,w,h,r);ctx.clip()
  box(x,y,imgW,imgH,0,item.color,null)
  art(item.id,x,y,imgW,imgH,0,item.coverFocus??.48)
  if(imgH===h)ui.line([x+imgW,y,x+imgW,y+h],outline,1)
  else ui.line([x,y+imgH,x+w,y+imgH],outline,1)
  ctx.restore()
  box(x,y,w,h,r,null,outline,pen)
  if(compact){
    const left=x+imgW+8, cy=y+h*.5
    text(item.title,left,cy-19,clamp((w-imgW-14)/5,14,17),ink,800)
    icon('people',left+6,cy+2,13,muted)
    text(item.range+' 人',left+17,cy+2,11,muted,600)
    icon('time',left+6,cy+18,12,muted)
    text(item.time+' 分钟',left+17,cy+18,11,muted,600)
    return
  }
  if(!row&&w>=224&&imgH>=117){
    box(x+10,y+10,70,24,12,item.tagColor,ink,1.6,1.5)
    text(item.tag,x+45,y+22,13,ink,700,'center')
  }
  const pad=clamp(w*.06,9,18)
  const left=x+(row?imgW+12:pad)
  const base=row?y+h*.35:y+imgH+footer*.32
  const fs=row?clamp(w*.058,17,21):clamp(w*.085,16,24)
  text(item.title,left,base,fs,ink,800,'left',null,.42)
  const infoY=row?y+h*.66:y+imgH+footer*.725
  const meta=row?clamp(w*.033,11,13):clamp(w*.055,11,15)
  if(small){
    text(item.range+' 人 · '+item.time+' 分钟',left,infoY,w<160?11:12,muted,500)
  }else{
    icon('people',left+meta*.52,infoY,meta*1.17,muted)
    text(item.range+' 人',left+meta*1.4,infoY,meta,muted,500)
    const timeX=left+meta*5.8
    icon('time',timeX,infoY,meta*1.03,muted)
    text(item.time+' 分钟',timeX+meta*.8,infoY,meta,muted,500)
  }
  const rr=small?9:row?14:Math.min(21,w*.062)
  const ax=x+w-rr-pad,ay=small||row?base:y+imgH+footer/2
  if(!small)dot(ax+1,ay+2,rr,ink)
  dot(ax,ay,rr,hover?yellow:item.tagColor,small?null:ink,1.8)
  icon('arrow',ax,ay,Math.max(13,rr*1.1))
}

function continueStrip(ui,state,actions,y,above=false){
  const {width:w,art,box,text,icon,hit}=ui
  const rooms=state.resumeRooms
  if(!state.online||state.session||!rooms?.length)return y
  const cols=w>=rooms.length*324?rooms.length:1
  const gap=12, width=(w+gap)/cols-gap
  const small=width<328,wide=width>=560
  const h=small?64:wide?76:70
  if(!above)y+=16
  for(const [i,row] of rooms.entries()){
    const x=(i%cols)*(width+gap),top=y+Math.floor(i/cols)*(h+gap)
    const game=state.games.find(g=>g.id===row.gameId)
    const label=row.playing?'继续游戏':row.handNumber?'继续观战':'回到房间'
    const target=rooms.length===1?label:label+' '+row.code
    const seconds=Math.max(0,Math.ceil((row.expiresAt-ui.now)/1000))
    const clock=Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0')
    const urgent=seconds<=30
    const dy=ui.down===target?2:0
    const cy=top+h/2+dy,pad=small?9:12
    const size=h-2*pad,left=x+pad+size+10
    const bw=small?78:wide?126:98,bx=x+width-bw-pad
    const heading=game.title+(row.handNumber?' · 第 '+row.handNumber+' 局':'')
    const timing='保留 '+clock
    box(x,top+dy,width,h,17,urgent?'#ffe6c2':'#c6f6e4',ink,2,dy?1:3)
    box(x+pad,cy-size/2,size,size,11,game.color,null)
    art(game.id,x+pad,cy-size/2,size,size,11)
    box(x+pad,cy-size/2,size,size,11,null,ink,1.5)
    text(heading,left,cy-11,small?15:wide?19:16,ink,800,'left',bx-left-5)
    if(wide){
      text('房号 '+row.code,left,cy+13,14,muted,600)
      icon('time',bx-136,cy,18)
      text('座位'+timing,bx-120,cy,15,urgent?'#9e3720':'#00614b',800)
    }else{
      text('房号 '+row.code+' · '+timing,left,cy+11,small?11:12,urgent?'#9e3720':'#17554a',700,'left',bx-left-2)
    }
    const joining=state.returning===row.code
    box(bx,cy-20,bw,40,12,ui.hot===target?'#343051':ink,null)
    text(joining?'正在返回':label,bx+bw/2-7,cy,small?13:wide?17:15,white,800,'center')
    icon('arrow',bx+bw-(small?10:15),cy,small?12:16,yellow)
    if(!state.returning)hit(target,x,top,width,h,()=>actions.continueGame(row.code))
  }
  return y+Math.ceil(rooms.length/cols)*(h+gap)-(above?0:gap)
}

export function home(ui,state,actions) {
  const {width:w,text,box,logo,icon,avatar,hit}=ui
  const {profile,games,online,ping,sound}=state
  const {open}=actions
  const mobile=w<730
  const dense=ui.height<660
  const packed=mobile&&games.length===9&&dense
  const heroTop=mobile?packed?50:dense?56:64:clamp(ui.height*.092,68,98)
  const cy=heroTop/2
  logo(mobile?19:24,cy,mobile?40:51)
  text('碰个局',mobile?45:58,cy,mobile?24:31,ink,900,'left',null,1.3)
  const right=w-(mobile?16:22)
  const nameWidth=mobile?0:Math.min(117,[...profile.name].length*16+12)
  avatar(profile.avatar,right-nameWidth,cy,mobile?35:45)
  paintFrame(ui,right-nameWidth,cy,mobile?17.5:22.5,state.account?.growth?.look?.frame)
  if(!mobile)text(profile.name,w,cy,16,ink,700,'right',nameWidth-9)
  hit('编辑个人资料',right-nameWidth-22,cy-24,nameWidth+46,48,()=>open('profile'))
  const sx=right-nameWidth-(mobile?48:66)
  icon(sound?'sound':'mute',sx,cy,mobile?23:25)
  hit(sound?'关闭音效':'开启音效',sx-19,cy-20,38,40,actions.toggleSound)
  const signalX=sx-(mobile?80:113)
  icon('signal',signalX,cy,mobile?16:19,online?'#15996d':'#dc5a45')
  text(online?ping==null?'在线':ping+' ms':'重连中',signalX+15,cy,mobile?12:14,muted,600)
  if(!mobile)ui.line([sx-32,cy-10,sx-32,cy+10],'#d0cfc8',1.5)
  const short=ui.height<440
  const banner=hero(ui,w,short?continueStrip(ui,state,actions,heroTop,true):heroTop,mobile,open,games.some(g=>g.practiceSize),packed)
  const end=short?banner:continueStrip(ui,state,actions,banner)
  const head=end+(mobile?packed?29:dense?33:38:clamp(ui.height*.052,37,56))
  icon('game',mobile?16:21,head,mobile?31:40,'#b49aff')
  text(mobile?'游戏玩法':'游戏大厅',mobile?39:51,head,mobile?19:28,ink,900,'left',null,.6)
  if(!mobile)text('点封面查看玩法',182,head+3,15,muted,500)
  if(!mobile&&actions.openScreen){
    const x=w-(games.length>1?269:125)
    box(x,head-17,125,34,17,ui.hot==='聚会大屏'?yellow:'#baf2dd',ink,1.8,2)
    box(x+14,head-8,20,14,3,white,ink,1.7)
    ui.line([x+19,head+9,x+29,head+9],ink,2)
    text('聚会大屏',x+46,head,15,ink,800)
    hit('聚会大屏',x,head-22,125,44,actions.openScreen)
  }
  if(games.length>1){
    const bw=mobile?110:130
    box(w-bw,head-17,bw,34,17,ui.hot==='随机选一个'?yellow:'#fff6df','#dfd2b7',1.2)
    icon('dice',w-bw+20,head,18)
    text('随机选一个',w-bw+35,head,mobile?13:15)
    hit('随机选一个',w-bw-4,head-22,bw+5,44,actions.random)
  }
  const gap=mobile?packed?6:dense?9:12:Math.round(w*.017)
  const count=games.length
  const first=head+(mobile?packed?26:dense?29:32:clamp(ui.height*.045,32,48))
  if(mobile&&count<4){
    const h=clamp(w*.29,94,115)
    games.forEach((game,i)=>tile(ui,game,0,first+i*(h+gap),w,h,open,true))
    return first+count*(h+gap)-gap+18
  }
  if(count===9){
    // Keep the newcomer in a wide row on phones. At desktop sizes all nine
    // covers share the same 3 × 3 grid, switching to side-by-side captions.
    const cols=mobile?2:3, rows=mobile?5:3
    const bottom=packed?6:12
    const cw=(w-(cols-1)*gap)/cols
    const h=clamp(Math.floor((ui.height-first-bottom-(rows-1)*gap)/rows),mobile?60:91,mobile?174:266)
    const full=mobile?games[count-1]:null
    if(full)tile(ui,full,0,first,w,h,open,true)
    games.forEach((game,i)=>{
      if(game===full)return
      const row=Math.floor(i/cols)+(full?1:0)
      tile(ui,game,i%cols*(cw+gap),first+row*(h+gap),cw,h,open,!mobile&&h<cw*.56)
    })
    return first+rows*(h+gap)-gap+bottom
  }
  // Reserve the resume strip before dividing the remaining height. Compact
  // phones get 2 × 4, portrait tablets three columns, desktop 4 × 2.
  const cols=mobile?2:count>=7&&ui.height<w*1.22?4:count>=5?3:Math.max(2,count)
  const cardW=(w-gap*(cols-1))/cols
  const tail=mobile&&count%2===1
  const rows=Math.ceil((count-(tail?1:0))/cols)
  const bottom=mobile?dense?9:16:dense?12:24
  const free=ui.height-first-bottom-(tail?96+gap:0)-(rows-1)*gap
  const min=mobile?72:Math.ceil(cardW*.38)+clamp(cardW*.28,46,84)
  const max=Math.round(Math.min(cardW*.92+12,mobile?w:w*.324))
  const cardH=Math.max(min,Math.min(max,Math.floor(free/rows)))
  games.forEach((item,i)=>{
    const row=Math.floor(i/cols)
    const n=Math.min(cols,count-row*cols)
    const full=tail&&n===1
    const x=full?0:((cols-n)/2+i%cols)*(cardW+gap)
    tile(ui,item,x,first+row*(cardH+gap),full?w:cardW,full?96:cardH,open,full)
  })
  return first+rows*(cardH+gap)-gap+(tail?96+gap:0)+bottom
}
