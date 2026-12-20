import {ink,white,yellow} from './draw.js'

// Surfaces use two contrast ranges. Seats painted in white need dark felt,
// while games using ink for names and scores need a much lighter surface.
const party = {
  felt:['#137668','#064644'], light:['#e8e7ff','#ccc9f6'],
  back:['#8b69eb','#4431a8'], trim:'#ffe89d'
}
const night = {
  felt:['#293b71','#121d42'], light:['#e4ebff','#bfcdee'],
  back:['#40549a','#121633'], trim:'#ffe397'
}
const arcade = {
  felt:['#492464','#24194b'], light:['#ffe4fd','#d8c3ff'],
  back:['#5826a2','#210d49'], trim:'#67ffea'
}
const styles = {
  '':party, night, arcade,
  sea:{motif:'sea',felt:['#156485','#0a405b'],light:['#e3fbff','#b5e5f9'],back:['#2e9fd2','#144d95'],trim:'#aaffed'},
  peach:{motif:'peach',felt:['#8b405d','#51233f'],light:['#ffe8eb','#f7cada'],back:['#e45c85','#9f284a'],trim:'#ffdfac'},
  lilac:{motif:'lilac',felt:['#67468b','#3b265f'],light:['#f1e7ff','#d9c9f5'],back:['#aa69cf','#5f318c'],trim:'#f7daff'}
}

// Reduced motion keeps still art. Only the frame budget removes detail.
const detail=ui=>!ui.lowFx||ui.reducedMotion

function shade(ctx,y,h,colors) {
  const g=ctx.createLinearGradient?.(0,y,0,y+h)
  if (!g) return colors[0]
  colors.forEach((c,i)=>g.addColorStop(i/(colors.length-1),c))
  return g
}

function star({line},x,y,r,fill) {
  const m=r*.28
  line([x,y-r,x+m,y-m,x+r,y,x+m,y+m,x,y+r,x-m,y+m,x-r,y,x-m,y-m],null,0,fill)
}

function crescent(ui,x,y,r,fill) {
  const {ctx}=ui
  ctx.beginPath()
  ctx.moveTo(x+r*.94,y+r*.23)
  ctx.arc(x,y,r,.24,4.67)
  ctx.bezierCurveTo(x-r*.75,y-r*.34,x+r*.04,y+r*.65,x+r*.94,y+r*.23)
  ctx.fillStyle=fill
  ctx.fill()
  star(ui,x+.54*r,y-.51*r,.43*r,fill)
}

const heartPixels=[-5.5,-2.5,-4.5,-2.5,-4.5,-3.5,-3.5,-3.5,-3.5,-4.5,-1.5,-4.5,-1.5,-3.5,-.5,-3.5,-.5,-2.5,
    .5,-2.5,.5,-3.5,1.5,-3.5,1.5,-4.5,3.5,-4.5,3.5,-3.5,4.5,-3.5,4.5,-2.5,5.5,-2.5,5.5,.5]
for(let i=0;i<5;i++) heartPixels.push(4.5-i,i+.5,4.5-i,i+1.5)
for(let i=0;i<5;i++) heartPixels.push(-.5-i,5.5-i,-.5-i,4.5-i)
heartPixels.push(-5.5,.5,-5.5,-2.5)
function heart({ctx,line},x,y,r) {
  ctx.save()
  ctx.translate(x,y)
  ctx.scale(r/5.5,r/5.5)
  line(heartPixels,'#290e4d',1,'#ff5485')
  line([-3.4,-1,-3.4,-2,-2.5,-2],white,1)
  ctx.restore()
}

function flower(ui,x,y,r,color) {
  for(let i=0;i<5;i++) {
    const a=i*Math.PI*.4
    ui.dot(x+Math.sin(a)*r*.58,y-Math.cos(a)*r*.58,r*.427,color)
  }
  ui.dot(x,y,r*.29,'#ffe579')
}

function emblem(ui,style,x,y,r) {
  const {ctx,dot,line}=ui
  if(style.motif==='sea'){
    // The ridge of the wave folds around a small pearl.
    ctx.beginPath()
    ctx.moveTo(x+r,y+r*.55)
    ctx.bezierCurveTo(x-r*.48,y+r*1.7,x-r*1.8,y-r*.73,x+r*.19,y-r)
    ctx.bezierCurveTo(x+r*.69,y-r,x+r,y-r*.57,x+r*.95,y-r*.27)
    ctx.bezierCurveTo(x-r*.29,y-r*1.03,x-r*.28,y+r*1.09,x+r,y+r*.55)
    ctx.fillStyle='#93ffed'
    ctx.fill()
    dot(x+r*.54,y+r*.09,r*.225,white)
    dot(x-r*.84,y-r*.76,r*.1,white)
  }else if(style.motif==='peach'){
    dot(x-.33*r,y+.13*r,r*.724,'#ffd2a5')
    dot(x+.33*r,y+.13*r,r*.724,'#ff9a8e')
    line([x+r*.02,y-r*.45,x+r*.39,y-r*1.02,x+r*.96,y-r*.98,x+r*.52,y-r*.57],null,0,'#b6f4af')
    dot(x-r*.57,y-r*.12,r*.14,white)
  }else flower(ui,x,y,r,'#ffdefb')
}

function foil(ui,style,x,y,w,h,m,accent) {
  const {ctx,path,line,dot}=ui
  const cx=x+w/2,cy=y+h/2
  ctx.save()
  path(x+m,y+m,w-2*m,h-2*m,m*1.4)
  ctx.clip()
  if(style===arcade){
    grid(ui,w,y+h*.71,h*.29,'#ff86ef74',x)
  }else{
    // Wide diagonal reflections with a narrow line along the bevel.
    line([x,y+h*.68,x+w,y-h*.08],'#fffff51c',m*3.8)
    line([x,y+h*.813,x+w,y+h*.053],'#fffde932',m*.59)
  }
  if(style===night){
    ctx.translate(cx,cy)
    ctx.rotate(-.59)
    ctx.beginPath()
    ctx.ellipse(0,0,w*.427,w*.108,0,0,2*Math.PI)
    ctx.strokeStyle='#fff1b794'
    ctx.lineWidth=m*.34
    ctx.stroke()
    dot(-w*.371,w*.052,m*.71,accent)
  }else if(style!==arcade){
    for(const k of [-1,1]){
      const py=cy+k*(h/2-3.25*m)
      line([cx-3.7*m,py,cx-1.4*m,py],accent,m*.34)
      line([cx+1.4*m,py,cx+3.7*m,py],accent,m*.34)
      star(ui,cx,py,m*.9,accent)
    }
  }
  ctx.restore()
}

// One card-back illustration is shared by the stock, backs in motion, and
// the picker preview. No face or card identity is needed for these layers.
function card(ui,style,x,y,w,h,r) {
  if (w<=0 || h<=0) return false
  const {ctx,box,dot,line,backColor}=ui
  const cx=x+w*.5,cy=y+h*.5
  const size=Math.min(w,h*.78)
  const m=Math.max(.45,size*.045)
  const accent=backColor?'#fff0af':style.trim
  const tiny=size<23
  box(x,y,w,h,r,white,ink,Math.min(1.7,m*.65))
  const fill=backColor||(tiny?style.back[1]:shade(ctx,y,h,style.back))
  box(x+m,y+m,w-2*m,h-2*m,Math.max(.6,r-m),fill,null)
  if(detail(ui)&&size>=40)foil(ui,style,x,y,w,h,m,accent)
  if (!tiny) {
    box(x+2*m,y+2*m,w-4*m,h-4*m,r*.48,null,accent,m*.37)
    for (const k of [-1,1]) {
      const px=cx+k*(w/2-3.25*m),py=cy+k*(h/2-3.25*m)
      if (style===arcade) {
        line([px-k*3*m,py,px,py,px,py-3*k*m],accent,m*.53)
        line([w+2*x-px,py,w+2*x-px+k*m,py],accent,m*.6)
      } else {
        star(ui,px,py,m*.88,accent)
        star(ui,2*cx-px,py,m*.58,accent)
      }
    }
  }
  if (style.motif) {
    if(!tiny)dot(cx,cy,size*.313,'#29183d38',accent,m*.43)
    emblem(ui,style,cx,cy,size*.224)
  } else if (style===night) {
    if (!tiny) {
      dot(cx,cy,size*.31,null,'#ffed9f66',m*.37)
      star(ui,cx-size*.22,cy+size*.22,size*.067,white)
      star(ui,cx+size*.21,cy-size*.23,size*.055,white)
    }
    crescent(ui,cx,cy,size*.224,accent)
  } else if (style===arcade) {
    heart(ui,cx,cy,size*.275)
    if (!tiny) for(const k of [-1,1]) line([cx-m,cy+size*.37*k,cx+m,cy+size*.37*k],accent,m*.5)
  } else {
    if (!tiny) {
      line([cx-size*.33,cy,cx,cy-size*.43,cx+size*.33,cy,cx,cy+size*.43,cx-size*.33,cy],
        accent,m*.42,'#ffffff26')
    }
    ui.logo(cx,cy,size*.55)
  }
  return true
}

function evening(ui,w,h,fade,rail) {
  const {ctx,line,dot}=ui
  ctx.fillStyle=shade(ctx,0,h,[fade?'#11184500':'#111845','#424a95','#d592bc'])
  ctx.fillRect(0,0,w,h)
  const x=w*(rail?.316:.566),y=h*(rail?.253:.34),r=Math.min(h*.183,w*(rail?.053:.082))
  for (const d of [2.2,1.55,1.19]) dot(x,y,r*d,'#fff3af12')
  crescent(ui,x,y,r,'#ffebac')
  for(let i=0;i<21;i++){
    const sx=(i*.618+.047)%1,sy=(i*37%23+2)/42
    if(Math.abs(sx-x/w)>.115) star(ui,sx*w,sy*h,h*(i%4?.013:.036),'#fff4d7')
  }
  if(detail(ui)&&h>=55){
    // A shooting star, then two long wisps of cloud below the moon.
    const x=w*(rail?.61:.33)
    line([x,h*.31,x+h*.49,h*.065,x+h*.087,h*.299],null,0,'#ffefcbc2')
    star(ui,x,h*.31,h*.044,'#ffedc4')
    for(const t of [.17,.62]){
      ui.box(w*t,.491*h,h*.435,h*.033,3,'#f9ceff55',null)
      ui.box(w*t+h*.273,.55*h,h*.248,h*.019,3,'#f9ceff66',null)
    }
  }
  for(let i=0;i<2;i++) {
    const points=[-1,h]
    for (let j=0;j<=16;j++) {
      const y=.59+i*.16+.08*Math.sin(j*1.62-i*2)+.06*Math.cos(j*4.83)
      points.push(j*w/16,h*y)
    }
    line([...points,w+1,h],null,0,i?'#1e234b':'#373872')
  }
  // A village silhouette behind the field of play.
  if(detail(ui)&&h>=55){
    for(const t of [.07,.14,.4,.49,.74,.81,.94]){
      const x=w*t,y=h*(.778+Math.cos(t*57)*.04),r=Math.max(3,h*.052)
      line([x-r,h,x-r,y,x,y-r,x+r,y,x+r,h],null,0,'#1e234b')
      ctx.fillStyle='#ffe3ad'
      ctx.fillRect(x-r*.19,y,r*.38,r*.54)
    }
  }
  ctx.fillStyle='#ffc589'
  for (const t of [.07,.09,.114,.421,.44,.47,.74,.75,.78,.81,.839,.94]) {
    ctx.fillRect(w*t,(.83+.04*Math.sin(14*t))*h,Math.max(1,.025*h),Math.max(1,h*.026))
  }
}

function grid(ui,w,y,h,color,x=0) {
  for(let i=-5;i<=5;i++) ui.line([x+w*(.5+i*.061),y,x+w*(.5+i*.175),y+h],color,1)
  for (const f of [0,.085,.21,.39,.65,1]) ui.line([x,y+f*h,x+w,y+f*h],color,1)
}

function sunset(ui,w,h,fade,rail) {
  const {ctx,dot,line}=ui
  ctx.fillStyle=shade(ctx,0,h,[fade?'#2d166200':'#2d1662','#9a369d','#ff687b'])
  ctx.fillRect(0,0,w,h)
  const x=w*(rail?.318:.56),y=h*(rail?.32:.45),r=Math.min(h*.308,w*(rail?.071:.12))
  dot(x,y,r*1.2,'#ffaf6022')
  dot(x,y,r,shade(ctx,y-r,2*r,['#fff8ae','#ffb347','#ff6571']))
  for(let i=0;i<4;i++){
    const py=y+r*.32*i
    line([x-r,py,x+r,py],'#aa368e',r*(.046+.022*i))
  }
  for(let i=0;i<21;i++) {
    const p=(i*37%13)+3
    ctx.fillStyle='#f8b5ff'
    ctx.fillRect(w*(i*.618+.018)%w,p*h*.029,1.4,1.4)
  }
  ctx.save()
  ctx.beginPath()
  ctx.rect(0,0,w,h*.82)
  ctx.clip()
  for(let i=0;i<2;i++) {
    const points=[-1,h]
    for (let j=0;j<23;j++) {
      const v=h*(.64+i*.105+Math.sin(j*1.57-i*.53)*.12+.061*Math.cos(j*4.73+i))
      points.push(j*w/23,v,(j+1)*w/23,v)
    }
    line([...points,w+1,h],i?'#ff60b3':'#ab5dea',.96,i?'#25114e':'#612683')
  }
  ctx.restore()
  ctx.fillStyle='#241244'
  ctx.fillRect(0,h*.82,w,h*.18)
  grid(ui,w,h*.82,h*.18,fade?'#de72fa':'#b54bd2')
  if(detail(ui)&&h>=62){
    // Stepped light panels on the skyline. They share the pixel heart's grid.
    const s=h*.021
    for(const t of [.064,.131,.227,.342,.708,.8,.88,.96]){
      const x=Math.round(t*w)
      ctx.fillStyle='#53efdf'
      ctx.fillRect(x,h*.741,s*1.3,s)
      ctx.fillRect(x+s*2.5,h*.741,s*1.3,s)
      ctx.fillStyle='#ff81d8'
      ctx.fillRect(x,h*.784,s*3.8,s)
    }
  }
}

function bunting(ui,w,h) {
  const {line,dot}=ui
  const n=Math.max(5,Math.min(14,Math.ceil(w/32)))
  let a=0,b=0
  for(let i=1;i<=n;i++) {
    const x=i*w/n,y=h*.2*Math.sin(Math.PI*i/n),mid=(x+a)/2
    const color=['#ff8988',yellow,'#93ffdb','#bfadff'][i%4]
    line([a+3,b,mid,(y+b)*.5+Math.min(w/n*.67,h*.24),x-3,y],null,0,color)
    line([a,b,x,y],'#fff9cb',1.2)
    if(detail(ui)&&h>=50){
      dot(x,y+3,5,'#ffe58438')
      dot(x,y+3,2,'#fff6c1')
    }
    a=x;b=y
  }
  for (let i=0;i<12;i++) {
    const x=w*(i*.618+.035)%w,y=h*(.28+(i*7%11)*.061)
    if(i%3===0) star(ui,x,y,h*.048,'#fff3a4')
    else if(i%2) dot(x,y,h*.021,'#9bf7d8')
    else line([x,y,x+h*.029,y+h*.03],'#ff9e82',h*.028)
  }
}

function garden(ui,style,w,h){
  const {dot,line,ctx}=ui
  const r=Math.min(w*.084,h*.21)
  if(style.motif==='sea'){
    dot(w*.69,h*.44,r*1.4,'#fff0ac26')
    dot(w*.69,h*.44,r,'#ffe49d')
    for(const [layer,fill] of ['#209abb','#0c6fa1','#074377'].entries()){
      const y=h*(.58+layer*.15)
      ctx.beginPath()
      ctx.moveTo(0,h)
      ctx.lineTo(0,y)
      for(let i=0;i<8;i++)ctx.quadraticCurveTo((i+.5)*w/8,y+((i+layer)%2?1:-1)*h*.27,(i+1)*w/8,y)
      ctx.lineTo(w,h)
      ctx.fillStyle=fill
      ctx.fill()
      ctx.strokeStyle='#abf7ed'
      ctx.lineWidth=Math.max(.8,r*.066)
      ctx.stroke()
    }
  }else{
    const lilac=style.motif==='lilac'
    for(const sign of [-1,1]){
      ctx.save()
      if(sign===1){ctx.translate(w,0);ctx.scale(-1,1)}
      line([0,h*.61,w*.105,h*.19,w*.176,h*.12,w*.294,0],style.trim,r*.17)
      for(const [j,t] of [.023,.081,.119,.201,.265].entries()){
        const x=w*t,y=h*(.515-t*2)
        const size=r*(j%2?.72:1)
        if(lilac){
          line([x,y,x,y+size*1.7],'#e9b5fa',size*.113)
          for(let i=0;i<4;i++)dot(x+(i%2?1:-1)*size*.19,y+size*i*.48,size*(.47-i*.072),i<2?'#ac9cff':'#edccff')
        }else{
          flower(ui,x,y,size*.88,j%2?'#ff9eac':'#fff2e3')
        }
      }
      ctx.restore()
    }
  }
  for(let i=0;i<8;i++)star(ui,w*((.618*i+.056)%1),h*(.47+(i*7%9)*.058),r*(i%3?.102:.24),style.trim)
}

function scene(ui,style,w,h,fade=false,rail=false) {
  if(style===night) evening(ui,w,h,fade,rail)
  else if(style===arcade) sunset(ui,w,h,fade,rail)
  else {
    ui.ctx.fillStyle=shade(ui.ctx,0,h,style.felt)
    ui.ctx.fillRect(0,0,w,h)
    if(style.motif)garden(ui,style,w,h)
    else bunting(ui,w,h)
  }
}

function inlay(ui,style,w,h,r,dark){
  const {ctx,box}=ui
  ctx.save()
  if(style===arcade || style===night) {
    ctx.globalAlpha*=dark?.44:.16
    const bh=Math.min(h*.66,w*.46)
    ctx.translate(0,h-bh)
    scene(ui,style,w,bh,true)
  }else if(style.motif){
    ctx.globalAlpha*=dark?.23:.19
    const bh=Math.min(h*.53,w*.43)
    if(style.motif==='sea')ctx.translate(0,h-bh)
    garden(ui,style,w,bh)
  }else{
    ctx.globalAlpha*=dark?.18:.29
    bunting(ui,w,Math.min(84,h*.39))
  }
  ctx.restore()
  // Recess the felt into the rail. Keep the centre clear for names and cards.
  box(1,1,w-2,h-2,r-1,null,dark?'#110e283b':'#40427f20',6)
  box(3,3,w-6,h-6,r-3,null,dark?'#fff5ca58':'#ffffffa3',1.3)
}

function cloth(ui,style,x,y,w,h,r,dark) {
  const {ctx,box,path}=ui
  ctx.save()
  ctx.translate(x,y)
  const colors=dark?style.felt:style.light
  box(0,4,w,h,r,dark?ink:colors[1],null)
  box(0,0,w,h,r,shade(ctx,0,h,colors),dark?ink:'#17163c30',1.5)
  path(1,1,w-2,h-2,r-1)
  ctx.clip()
  if(detail(ui))inlay(ui,style,w,h,r,dark)
  // Keep instructions and stock counts clear on compact dark surfaces.
  if (dark && h<300 && (style===arcade || style===night)) {
    ctx.fillStyle=shade(ctx,h-80,70,['#130f2b00','#130f2b9e'])
    ctx.fillRect(0,h-80,w,80)
  }
  if(style===arcade) {
    box(5,5,w-10,h-10,r-4,null,dark?'#ff86e0a0':'#ffffffbb',1.4)
    box(8,8,w-16,h-16,r-7,null,dark?'#76f3e488':'#ab4b943b',1.3)
  } else {
    ctx.setLineDash?.(style===night?[1,6]:[7,5])
    box(7,7,w-14,h-14,r-6,null,dark?'#ffe49c78':'#ffffffed',1.45)
  }
  ctx.restore()
}

function sky(ui,style,w,h,horizon) {
  if (style!==night && style!==arcade) return false
  const {ctx,path,box}=ui,r=Math.min(24,h*.06)
  ctx.save()
  path(1.5,1.5,w-3,h-3,r)
  ctx.clip()
  scene(ui,style,w,horizon*1.2,false,true)
  const felt=shade(ctx,horizon,h-horizon,style.felt)
  for (const [dy,fill] of [[0,ink],[2,style.trim],[6,style===night?'#ac753d':'#ff58c0'],[9,ink],[11,felt]]) {
    ctx.beginPath()
    ctx.moveTo(0,horizon*1.18+dy)
    ctx.quadraticCurveTo(w/2,horizon*.38+dy,w,horizon*1.18+dy)
    ctx.lineTo(w,h)
    ctx.lineTo(0,h)
    ctx.closePath()
    ctx.fillStyle=fill
    ctx.fill()
  }
  ctx.clip()
  if(style===arcade) grid(ui,w,horizon,h-horizon,'#ea96ff29')
  else {
    const d=Math.min(w,h)*.52
    for(const side of [-1,1]) {
      const x=side<0?-d*.76:w+d*.76, y=.69*h
      for(const m of [1,1.08,1.18]) ui.dot(x,y,d*m,null,'#f0db9638',1)
      star(ui,x-side*d*.864,y-d*.648,5,'#ffefaf93')
      star(ui,x-side*d*.984,y-d*.65,3,'#ffefafad')
    }
  }
  ctx.restore()
  box(1.5,1.5,w-3,h-3,r,null,ink,2.5)
  return true
}

function backdrop(ui,style,w,h) {
  const {ctx,dot,line}=ui
  ctx.save()
  const size=Math.min(w,h,640)
  ctx.globalAlpha*=.12
  if(style===arcade) {
    grid(ui,w,h-size*.39,size*.39,'#7034ac')
    heart(ui,w-size*.054,h*.22,.082*size)
  } else if(style===night) {
    crescent(ui,w-.067*size,h*.19,.112*size,'#6b66c8')
    for (const side of [0,w]) for(const d of [.31,.34,.37]) {
      dot(side,h,d*size,null,'#47439d',1.3)
      star(ui,side+(side?-1:1)*d*size*.707,h-d*size*.707,size*.018,'#454888')
    }
  } else {
    for (const [x,y,k] of [[0,h*.23,1],[w,h*.8,-1]]) {
      dot(x,y,.11*size,null,style.back[0],size*.056)
      star(ui,x+k*.154*size,y-.083*size,.034*size,style.back[1])
      line([x+k*.06*size,y+.16*size,x+k*.08*size,y+.21*size],yellow,6)
    }
  }
  ctx.restore()
}

// The active UI owns its palette. Reuse these hooks across animation frames,
// reading the optional custom back on each draw so it remains independent.
export function installTheme(ui,item) {
  if(ui.surface===item) return
  const style=styles[item.id]
  ui.surface=item
  ui.themeBackdrop=(w,h)=>backdrop(ui,style,w,h)
  ui.themeCloth=(x,y,w,h,r,dark=false)=>cloth(ui,style,x,y,w,h,r,dark)
  ui.themeSky=(w,h,horizon)=>sky(ui,style,w,h,horizon)
  ui.themeBack=(x,y,w,h,r=w*.13)=>card(ui,style,x,y,w,h,r)
}

export function banner(ui,item,x,y,w,h) {
  const {ctx,path}=ui,style=styles[item.id]
  ctx.save()
  ctx.translate(x,y)
  path(0,0,w,h,Math.min(14,h*.21))
  ctx.clip()
  scene(ui,style,w,h)
  const big=h>50
  const size=Math.min(h*.54,w*.16)
  ctx.translate(w*.814,h*.51)
  for(const i of (big?[-1,1,0]:[0])) {
    ctx.save()
    ctx.translate(i*size*.34,i===0?-h*.025:h*.045)
    ctx.rotate(i===0?-.07:i*.36)
    card(ui,style,-size/2,-size*.7,size,1.4*size,size*.133)
    ctx.restore()
  }
  ctx.restore()
}
