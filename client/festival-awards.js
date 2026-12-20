import {ink,muted,white,yellow,painter} from './draw.js'

const cream='#fffaf0',gold='#ffdc6b',mint='#99f1d3',violet='#5f43ac'
const medalColors=[gold,'#c2ddf7','#ffb482']
const names=award=>award.players.map(p=>p.name).join('、')
const title=mode=>mode==='random'?'随机派对':'聚会锦标赛'

// No identifiers, seat tokens, individual prompts or guesses go on a souvenir.
export function ceremonyCard(f){
  return {
    heading:title(f.mode)+' · 完成 '+f.completed+' 轮',
    awards:f.awards.map(a=>({
      title:a.title,reason:a.reason,
      players:a.players.map(({name,avatar})=>({name,avatar})),
    })),
    ranking:f.ranking.map(({name,avatar,rank,points})=>({name,avatar,rank,points})),
  }
}

export function ceremonyText(card){
  return ['碰个局 · '+card.heading,
    ...card.awards.map(a=>'【'+a.title+'】'+names(a)+'　'+a.reason),
    '聚会积分榜',
    ...card.ranking.map(p=>'第 '+p.rank+' 名　'+p.name+'　'+p.points+' 分'),
  ].join('\n')
}

export function trophy(ui,x,y,size){
  const {ctx,line,box,icon}=ui
  ctx.save()
  ctx.translate(x,y)
  ctx.scale(size/64,size/64)
  for(const d of [-1,1]){
    ctx.save();ctx.scale(d,1)
    line([15,-19,29,-19,27,-6,22,1,12,4,11,-2,19,-5,22,-13,15,-13],ink,2.4,'#ffab39')
    ctx.restore()
  }
  box(-5,5,10,16,3,'#e69330',ink,2.5)
  box(-15,19,30,8,3,gold,ink,2.5)
  line([-19,-22,19,-22,17,-6,14,3,9,9,0,12,-9,9,-14,3,-17,-6],ink,2.5,yellow)
  line([-13,-15,-11,-5,-8,1],cream,3)
  box(-22,-26,44,8,4,gold,ink,2.5)
  icon('spark',2,-4,20,white)
  ctx.restore()
}

function medallion(ui,person,x,y,size){
  const {dot,line,avatar}=ui
  const r=size/2
  for(const d of [-1,1])line([x,y+r*.48,x+d*r*.42,y+r*.2,x+d*r*.77,y+r*1.35,
    x+d*r*.35,y+r*1.18,x+d*r*.12,y+r*1.45],ink,2,'#ff8071')
  dot(x,y,r,gold,ink,2.4)
  dot(x,y,r*.91,'#fff5de','#956020',1.6)
  avatar(person.avatar,x,y,size*.8,'highfive')
}

// Paint a short introduction once per award. Reduced motion and the PNG
// export use the settled frame and don't schedule any refresh.
export function ceremonyStage(ui,w,award,progress=1){
  const {ctx,box,text,line,icon}=ui
  const h=226,cx=w/2,cy=102
  box(0,0,w,h,20,'#352964',ink,2,4)
  ctx.save()
  ui.path(1,1,w-2,h-2,19);ctx.clip()
  for(let i=0;i<15;i++){
    const t=i*Math.PI*2/15+(progress-1)*.35
    line([cx,cy,cx+Math.cos(t)*290,cy+Math.sin(t)*290,cx+Math.cos(t+.19)*290,cy+Math.sin(t+.19)*290],null,0,'#47377c')
  }
  for(let i=0;i<32;i++){
    const x=12+(i*43)%(w-24),y=((i*71+progress*(110+i*7))%190)
    if(y<52||y>154||Math.abs(x-cx)<w*.32)continue
    if(i%3)line([x,y,x+3*(i%2?-1:1),y+6],[mint,gold,'#ef91bc','#b49bff'][i%4],3)
    else icon('spark',x,y,16,gold)
  }
  ctx.restore()
  const n=award.players.length,show=Math.min(3,n)
  const size=show===1?89:show===2?75:64
  const rise=Math.sin((1-progress)*Math.PI)*8
  for(const [i,p] of award.players.slice(0,show).entries()){
    medallion(ui,p,cx+(i-(show-1)/2)*(size-2),cy-rise,size*(.8+.2*progress))
  }
  icon('spark',cx-90,38,19,gold)
  icon('spark',cx+90,38,19,gold)
  text(n===1?'今 晚 的 主 角':'并 列 获 奖',cx,35,15,mint,800,'center')
  const ribbon=Math.min(w-34,Math.max(182,[...award.title].length*27+38))
  box(cx-ribbon/2,151,ribbon,43,14,yellow,ink,2,3)
  text(award.title,cx,172,25,ink,900,'center',ribbon-16,.5)
  for(let x=14;x<w-10;x+=13)ui.dot(x,211,2.6,x%2?gold:cream)
}

function winners(ui,w,award,y){
  const {text,avatar}=ui
  const single=award.players.length===1
  const cols=single||w<320&&award.players.some(p=>[...p.name].length>8)?1:2
  const cw=w/cols
  for(const [i,p] of award.players.entries()){
    const x=(i%cols)*cw,cy=y+18+Math.floor(i/cols)*37
    if(single)text(p.name,w/2,cy,21,ink,900,'center',w)
    else{
      avatar(p.avatar,x+17,cy,28)
      const size=Math.min(14,Math.floor((cw-40)/[...p.name].length))
      text(p.name,x+37,cy,size,ink,800,'left',cw-40)
    }
  }
  return y+Math.ceil(award.players.length/cols)*37
}

export function ceremony(ui,s,a,w,platform,f){
  const m=s.modal
  const {text,button,hit,box,avatar}=ui
  const list=f.awards
  if(!list.length){
    trophy(ui,w/2,59,64)
    text('今晚还没有获奖者',w/2,124,18,ink,900,'center')
    text('结算一轮有效比赛后再来看看吧',w/2,154,13,muted,600,'center',w)
    return 200
  }
  const index=Math.min(m.awardIndex||0,list.length-1)
  const award=list[index]
  const change=i=>{
    m.awardIndex=(i+list.length)%list.length
    m.shownAt=Date.now()
    s.modalScroll=0
    a.refresh()
  }
  m.shownAt??=Date.now()
  const progress=s.reducedMotion?1:Math.min(1,Math.max(0,(Date.now()-m.shownAt)/700))
  ui.within(0,4,()=>ceremonyStage(ui,w,award,progress))
  if(progress<1)a.refresh()
  let y=244
  const group=award.players.length>2
  if(!group)y=winners(ui,w,award,y)
  text(award.reason,w/2,y+12,14,violet,800,'center',w)
  y+=43
  if(list.length>1){
    const side=(w-96)/2
    button('上一奖',0,y,side,40,()=>change(index-1),white,{size:14})
    text((index+1)+'  /  '+list.length,w/2,y+20,15,muted,800,'center')
    button('下一奖',w-side,y,side,40,()=>change(index+1),mint,{size:14})
    y+=55
  }
  if(group)y=winners(ui,w,award,y)+14
  const half=(w-12)/2
  button('保存颁奖海报',0,y,half,43,async()=>{
    try{
      await saveCeremony(platform,ceremonyCard(f))
      a.toast(platform.wechat?'已保存到相册':'已生成颁奖海报')
    }catch{a.toast('当前设备无法保存，请复制颁奖词')}
  },yellow,{size:w<320?14:15})
  button('复制颁奖词',half+12,y,half,43,async()=>{
    let ok=false
    try{ok=await platform.copyText(ceremonyText(ceremonyCard(f)))}catch{}
    a.toast(ok?'颁奖词已复制':'复制失败，请保存海报')
  },white,{size:15})
  text('包含全部奖项、昵称与积分，请确认后分享',w/2,y+67,12,muted,500,'center',w)
  y+=89
  if(s.room.hostId===s.session.id){
    button('聚会大屏',0,y,w,39,()=>a.open('screen'),'#dfd7ff',{size:14})
    y+=54
  }
  if(list.length===1)return y
  text('全部奖项',0,y+18,17)
  text('点选回看',w,y+18,12,muted,600,'right')
  y+=40
  for(const [i,row] of list.entries()){
    box(0,y,w,58,14,index===i?'#ffefbb':white,index===i?ink:'#dfd9ce',1.5)
    avatar(row.players[0].avatar,30,y+29,38)
    text(row.title,60,y+17,15,ink,800,'left',w-99)
    text(names(row),60,y+39,12,muted,600,'left',w-87)
    ui.icon(index===i?'check':'arrow',w-20,y+29,15,violet)
    hit('回看奖项 '+row.title,0,y,w,58,()=>change(i))
    y+=66
  }
  return y
}

export async function saveCeremony(platform,card){
  // Each name has a real slot, including tied winners. Cap bitmap resolution
  // instead of slicing people off the end of a long list.
  const awardHeight=a=>68+Math.ceil(a.players.length/2)*36
  const h=208+card.awards.reduce((v,a)=>v+awardHeight(a),0)+card.ranking.length*45
  const scale=Math.min(2,4000/h)
  await platform.savePoster(Math.ceil(390*scale),Math.ceil(h*scale),canvas=>{
    const ctx=canvas.getContext('2d')
    ctx.scale(scale,scale)
    ctx.lineJoin=ctx.lineCap='round'
    const ui=painter(ctx,{})
    const {box,text,dot,avatar}=ui
    box(0,0,390,h,0,cream,null)
    box(0,0,390,103,0,'#382961',null)
    for(let x=0;x<=390;x+=13)dot(x,103,6.55,'#382961')
    trophy(ui,51,53,68)
    ui.icon('spark',345,36,29,gold)
    ui.icon('spark',362,56,13,mint)
    text('碰个局  /  颁奖典礼',100,39,23,white,900,'left',222,.35)
    text(card.heading,101,70,14,mint,700,'left',258)
    let y=127
    for(const [i,award] of card.awards.entries()){
      const size=awardHeight(award)
      box(17,y,354,size-10,15,i===0?'#ffeba7':white,i===0?ink:'#e3dece',1.7)
      box(30,y+10,28,24,7,i===0?yellow:mint,ink,1.4)
      text(i+1,44,y+22,12,ink,800,'center')
      text(award.title,67,y+22,16,ink,900,'left',86)
      text(award.reason,355,y+22,12,violet,800,'right',191)
      if(award.players.length===1){
        const p=award.players[0]
        avatar(p.avatar,54,y+60,34,'highfive')
        text(p.name,83,y+60,17,ink,900,'left',259)
      }else ui.within(30,y+42,()=>winners(ui,330,award,0))
      y+=size
    }
    text('聚会积分榜',20,y+15,17,ink,900)
    text(card.ranking.length+' 位朋友',369,y+15,13,muted,600,'right')
    y+=38
    for(const p of card.ranking){
      box(18,y,354,40,10,p.rank===1?'#fff1c4':white,null)
      dot(39,y+20,12,medalColors[p.rank-1]||'#ece7fa')
      text(p.rank,39,y+20,13,ink,900,'center')
      avatar(p.avatar,78,y+20,32)
      text(p.name,104,y+20,15,ink,800,'left',175)
      text(p.points+' 分',355,y+20,16,violet,900,'right',72)
      y+=45
    }
    text('今晚尽兴，下次再聚！',195,h-22,14,muted,700,'center')
  })
}
