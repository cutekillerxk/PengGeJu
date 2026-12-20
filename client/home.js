import {paintFrame} from './wardrobe.js'
import {ink,yellow,muted,white} from './draw.js'

function hero(ui,w,y,narrow,open,practice) {
  const {box,ctx,art,button,text,line,dot,path,icon}=ui
  const h=narrow?Math.round(Math.max(149,Math.min(215,ui.height-419))):Math.round(Math.min(284,w*.279))
  const r=narrow?21:28
  const fill='#ffcb2c'
  box(0,y,w,h,r,fill,ink,2.7,5)
  ctx.save();path(0,y,w,h,r);ctx.clip()
  // The rounded leading edge hides the sprite seam on narrow screens.
  const picH=narrow?Math.min(h-64,w*.43):Math.min(h*1.09,w*.34)
  const picW=picH*1.506
  const right=narrow?w+9:w+1
  const imgX=right-picW
  const top=narrow?y+h-64-picH:y+h-picH+11
  ctx.save()
  if(narrow){
    path(w*.395,y-28,w*.78,202,98);ctx.clip()
  }
  art('party',imgX,top,picW,picH+1)
  ctx.restore()
  if(narrow){
    box(0,y+h-65,w,65,0,fill,null)
  }else{
    for (let col=0;col<9;col++) for(let row=0;row<11-col;row++)
      dot(col*10,y+h-row*10,2,'rgba(210,115,20,0.19)')
    icon('spark',w*.464,y+h*.5,31,white)
    icon('spark',w*.486,y+h*.43,16,'#ff7a96')
    line([w*.425,y+h*.72,w*.438,y+h*.68,w*.433,y+h*.75,w*.448,y+h*.71],ink,3.5)
  }
  ctx.restore()
  box(0,y,w,h,r,null,ink,2.7)
  const pad=narrow?18:Math.round(w*.049)
  const size=narrow?Math.min(w*.095,40,(h-65)*.32):Math.round(w*.049)
  ctx.save()
  ctx.translate(pad,y+(narrow?(h-65)*.35:h*.32))
  ctx.transform(1,-.035,-.06,1,0,0)
  const heading=narrow?['人齐了，','开一局！']:['人齐了，开一局！']
  heading.forEach((v,i)=>{
    text(v,1.5,3+i*size*1.26,size,'#fff9e4',900,'left',null,size*.06)
    text(v,0,i*size*1.26,size,ink,900,'left',null,size*.055)
  })
  ctx.restore()
  if(!narrow)text('分享房号，一起玩遍聚会小游戏',pad+2,y+h*.5,Math.round(w*.0175),ink,600)
  const inset=narrow&&practice?Math.min(16,Math.floor(w*.04)):pad
  const gap=narrow?(practice?Math.min(11,Math.floor(w*.025)):12):Math.round(w*(practice ? .013 : .02))
  const count=practice?3:2
  const bW=narrow?(w-inset*2-gap*(count-1))/count:Math.round(w*(practice ? .143 : .171))
  const bH=narrow?47:Math.min(57,Math.round(w*.056))
  const bY=narrow?y+h-65:y+h*.653
  const bSize=narrow?Math.min(16,Math.max(13,Math.floor((bW-19)/5))):Math.round(w*.0175)
  const showIcon=bW>=bSize*5+18
  button('创建房间',inset,bY,bW,bH,()=>open('create'),ink,{color:white,icon:showIcon&&'plus',size:bSize})
  button('加入房间',inset+bW+gap,bY,bW,bH,()=>open('join'),white,{icon:showIcon&&'enter',size:bSize})
    if((ENABLE_SPY_PRACTICE||ENABLE_UNO||ENABLE_POKER||ENABLE_DDZ||typeof ENABLE_FUSE!=='undefined'&&ENABLE_FUSE||typeof ENABLE_SYNC!=='undefined'&&ENABLE_SYNC)&&practice)button('单人陪练',inset+2*(bW+gap),bY,bW,bH,()=>open('practice'),'#92ebc9',{icon:showIcon&&'robot',size:bSize})
  return y+h
}

function tile(ui,item,x,y,w,h,mobile,open){
  const {art,box,hit,text,icon,dot,ctx,path}=ui
  const hover=ui.hot===item.title
  const dy=ui.down===item.title?2:hover?-3:0
  const r=mobile?17:21
  hit(item.title,x,y,w,h,()=>open('rules',item.id))
  y+=dy
  box(x,y,w,h,r,white,ink,2.3,4)
  const imgH=mobile?h:Math.round(h*.657),imgW=mobile?Math.round(w*.36):w
  ctx.save();path(x,y,w,h,r);ctx.clip()
  box(x,y,imgW,imgH,0,item.color,null)
  art(item.id,x,y,imgW,imgH,0,.52)
  ctx.restore()
  if(mobile)ui.line([x+imgW,y,x+imgW,y+h],ink,2)
  else ui.line([x,y+imgH,x+w,y+imgH],ink,2)
  box(x,y,w,h,r,null,ink,2.3)
  if(!mobile&&w>=224){
    box(x+15,y+14,82,29,15,item.tagColor,ink,1.8,2)
    text(item.tag,x+56,y+28,14,ink,700,'center')
  }
  const left=mobile?x+imgW+14:x+19
  const base=mobile?y+(w<330?35:39):y+imgH+(h-imgH)*.345
  const fs=mobile?(w<330?18:21):Math.min(25,w*.077)
  text(item.title,left,base,fs,ink,800,'left',null,.6)
  const infoY=base+(mobile?27:h*.107)
  const meta=mobile?(w<340?11:12):Math.min(15,w*.048)
  icon('people',left+meta*.52,infoY,meta*1.17,muted)
  text(item.range+' 人',left+meta*1.4,infoY,meta,muted,500)
  const timeX=left+meta*5.8
  icon('time',timeX,infoY,meta*1.03,muted)
  text(item.time+' 分钟',timeX+meta*.8,infoY,meta,muted,500)
  const rr=mobile?15:Math.min(23,w*.069)
  const ax=x+w-rr-(mobile?12:19),ay=mobile?y+35:y+imgH+(h-imgH)/2
  dot(ax+1,ay+2,rr,ink)
  dot(ax,ay,rr,hover?yellow:item.tagColor,ink,2)
  icon('arrow',ax,ay,rr*1.05)
}

function smallTile(ui,item,x,y,w,h,open){
  const {box,text,hit,art,ctx,path,icon}=ui
  const active=ui.down===item.title
  hit(item.title,x,y,w,h,()=>open('rules',item.id))
  const top=y+(active?2:0)
  const cover=h-54
  box(x,top,w,h,17,white,null)
  ctx.save()
  path(x,top,w,h,17);ctx.clip()
  box(x,top,w,cover,0,item.color,null)
  art(item.id,x,top,w,cover,0,.46)
  ctx.restore()
  box(x,top,w,h,17,null,ink,1.8)
  text(item.title,x+12,top+cover+17,17,ink,900)
  text(item.range+' 人 · '+item.time+' 分钟',x+12,top+cover+37,12,muted,500,'left',w-18)
  icon('arrow',x+w-18,top+cover+17,15,item.color)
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
  const cy=mobile?32:48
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
  const heroTop=mobile?68:99
  const short=ui.height<440
  const banner=hero(ui,w,short?continueStrip(ui,state,actions,heroTop,true):heroTop,mobile,open,games.some(g=>g.practiceSize))
  const end=short?banner:continueStrip(ui,state,actions,banner)
  const head=end+(mobile&&ui.height<646?35:mobile?43:61)
  icon('game',mobile?16:21,head,mobile?31:40,'#b49aff')
  text('游戏大厅',mobile?39:51,head,mobile?22:28,ink,900,'left',null,.8)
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
    box(w-bw,head-17,bw,34,17,ui.hot==='随机选一个'?yellow:white,ink,1.8,2)
    icon('dice',w-bw+20,head,18)
    text('随机选一个',w-bw+35,head,mobile?13:15)
    hit('随机选一个',w-bw-4,head-22,bw+5,44,actions.random)
  }
  const gap=mobile?12:Math.round(w*.018)
  const count=games.length
  if(mobile&&count>=4){
    const first=head+31,cardW=(w-gap)/2
    const rows=Math.floor(count/2)
    const reserve=count%2?gap+116:18
    const cardH=Math.floor(Math.max(126,Math.min(cardW*.73+54,(ui.height-first-gap*(rows-1)-reserve)/rows)))
    games.slice(0,rows*2).forEach((item,i)=>smallTile(ui,item,(i%2)*(cardW+gap),first+Math.floor(i/2)*(cardH+gap),cardW,cardH,open))
    const tail=first+rows*(cardH+gap)
    if(count%2)tile(ui,games.at(-1),0,tail,w,96,true,open)
    return tail+(count%2?116:6)
  }
  const cols=count>=6||count>4&&w<940?3:Math.max(2,count)
  const cardW=mobile?w:Math.floor((w-gap*(cols-1))/cols)
  const cardH=mobile?Math.min(115,Math.max(94,Math.round(w*.29))):Math.round(Math.min(w*.307,cardW*.885))
  const first=head+(mobile?32:43)
  games.forEach((game,i)=>tile(ui,game,mobile?0:count===1?(w-cardW)/2:(i%cols)*(cardW+gap),first+(mobile?i:Math.floor(i/cols))*(cardH+gap),cardW,cardH,mobile,open))
  const bottom=first+(mobile?count*(cardH+gap)-gap:Math.ceil(count/cols)*(cardH+gap)-gap)
  return bottom+(mobile?24:48)
}
