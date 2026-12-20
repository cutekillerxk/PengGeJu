import {ink,white,yellow} from './draw.js'

// All drawings share a 48-unit box. The pairs open and close around
// their contact point, so the menu and the animation use the same artwork.
const turn=Math.PI*2, hit=.56
const pink='#ff78a8',red='#ff5249',cream='#fffae9',gold='#ffb31e',mint='#69e0ba',lilac='#b49aff'
const colors={__proto__:null,flower:pink,tomato:red,egg:'#ffd07c',toast:gold,highfive:lilac,coin:yellow,salute:mint,confetti:pink}
const sides=[-1,1]

function paint(c,fill,stroke=ink,width=2.2){
  if(fill){c.fillStyle=fill;c.fill()}
  if(stroke){c.strokeStyle=stroke;c.lineWidth=width;c.stroke()}
}
function dot(c,x,y,r,fill,stroke=null,width){
  c.beginPath();c.arc(x,y,r,0,turn)
  paint(c,fill,stroke,width)
}
function path(c,points,fill,stroke=ink,width){
  c.beginPath();c.moveTo(points[0],points[1])
  for(let i=2;i<points.length;i+=2)c.lineTo(points[i],points[i+1])
  if(fill)c.closePath()
  paint(c,fill,stroke,width)
}
function spark(c,x,y,r,fill,outline=ink){
  const n=r*.29
  path(c,[x,y-r,x+n,y-n,x+r,y,x+n,y+n,x,y+r,x-n,y+n,x-r,y,x-n,y-n],fill,outline,1.45)
}
function flower(c){
  c.beginPath();c.moveTo(-2,6);c.quadraticCurveTo(-3,15,4,21)
  paint(c,null,ink,5)
  paint(c,null,'#6bc660',2)
  for(const s of sides){
    c.beginPath();c.moveTo(s,18)
    c.quadraticCurveTo(2*s,9,14*s,9)
    c.quadraticCurveTo(13*s,20,s,18)
    paint(c,s===1?mint:'#94d94c',ink,2)
  }
  c.translate(0,-4.2);c.scale(.95,.95)
  c.beginPath();c.moveTo(0,-12)
  for(let i=0;i<6;i++){
    c.bezierCurveTo(6,-22,19,-15,10.39,-6)
    c.rotate(turn/6)
  }
  c.closePath()
  paint(c,pink)
  dot(c,-8,-9,2.2,'#ffd5e8');dot(c,-12,0,1.5,'#ffd5e8')
  dot(c,0,0,8.4,yellow,ink,2)
  for(const s of sides)dot(c,3.5*s,-1.2,1.3,ink)
  c.beginPath();c.moveTo(-2,2);c.quadraticCurveTo(0,5.4,2,2)
  paint(c,null,ink,1.6)
}
function tomato(c){
  c.beginPath();c.moveTo(0,-13)
  c.bezierCurveTo(-25,-21,-29,19,0,20)
  c.bezierCurveTo(29,19,25,-21,0,-13)
  paint(c,red)
  c.beginPath();c.moveTo(-14,13);c.quadraticCurveTo(10,21,19,0)
  c.bezierCurveTo(18,18,0,25,-14,13)
  paint(c,'#db3047',null)
  path(c,[-2,-14,-11,-18,-7,-12,-14,-8,-4,-9,0,-4,5,-10,14,-10,7,-14,10,-19,2,-16,3,-21,-1,-21],'#66d478',ink,1.9)
  c.beginPath();c.moveTo(-15,-.5);c.quadraticCurveTo(-15,-3,-12,-5)
  paint(c,null,'#ffdfbe',3.3)
  for(const s of sides){
    path(c,[9*s,.4,5*s,3,9*s,5],null,ink,2.4)
    dot(c,12*s,7,2,'#ff987a')
  }
  c.beginPath();c.moveTo(-3,10);c.quadraticCurveTo(0,6,3,10)
  paint(c,null,ink,2.2)
}
function egg(c){
  c.beginPath();c.moveTo(0,-21)
  c.bezierCurveTo(-15,-21,-29,21,0,21)
  c.bezierCurveTo(29,21,15,-21,0,-21)
  paint(c,cream)
  c.beginPath();c.moveTo(5,-17)
  c.bezierCurveTo(22,-2,14,27,-9,17)
  c.bezierCurveTo(9,19,14,-1,5,-17)
  paint(c,'#f3c898',null)
  dot(c,-6,-10,3,white);dot(c,-9,-6,1.5,white)
  for(const s of sides){
    dot(c,5.7*s,1.2,2.1,ink)
    dot(c,10*s,6,2.2,'#ffa695')
  }
  dot(c,0,7,2.4,gold,ink,1.9)
}
function glass(c){
  c.translate(-8.8,3);c.rotate(.29)
  c.beginPath();c.moveTo(-5,-6)
  c.bezierCurveTo(-14,-7,-14,8,-5,6)
  paint(c,null,ink,6)
  paint(c,null,'#ace4fc',2.2)
  c.beginPath();c.moveTo(-6,-10);c.lineTo(-6,9)
  c.quadraticCurveTo(-6,12,-3,12);c.lineTo(3,12)
  c.quadraticCurveTo(6,12,6,9);c.lineTo(6,-10);c.closePath()
  paint(c,yellow)
  path(c,[-4.8,6,4.8,2,4.8,10,-4.8,10],'#ff9b29',null)
  path(c,[-4,9,4,9],null,cream,2.5)
  path(c,[-2.5,-3,-2.5,4],null,white,2)
  c.beginPath();c.moveTo(-6,-6)
  c.bezierCurveTo(-11,-8,-7,-15,-3,-13)
  c.quadraticCurveTo(1,-18,4,-13)
  c.bezierCurveTo(9,-14,9,-5,4,-6)
  c.quadraticCurveTo(1,-3,-2,-7);c.closePath()
  paint(c,cream,ink,1.9)
}
function palm(c,color){
  c.beginPath();c.moveTo(-15,9)
  c.bezierCurveTo(-17,1,-20,-4,-16,-5)
  c.quadraticCurveTo(-14,-6,-12,-1)
  c.lineTo(-10,-10);c.quadraticCurveTo(-9,-14,-6,-12)
  c.lineTo(-5,-15);c.quadraticCurveTo(-2,-19,-.2,-14)
  c.lineTo(-.2,2);c.quadraticCurveTo(0,9,-7,14);c.closePath()
  paint(c,'#ffcd73')
  path(c,[-6,-12,-7,-5],null,'#cf7d37',1.5)
  path(c,[-12,-1,-10,2],null,ink,1.8)
  path(c,[-15.5,6,-4.5,12,-8,19,-18.5,13],color)
  dot(c,-14.5,11.5,1.4,white)
}
function pair(c,kind,open){
  for(const s of sides){
    c.save();c.scale(s,1);c.translate(-open*7,0);c.rotate(-open*.25)
    if(kind==='toast')glass(c)
    else palm(c,s===1?lilac:mint)
    c.restore()
  }
  if(open<.2){
    for(const s of sides)path(c,[8*s,-15,12*s,-19],null,ink,2.4)
    path(c,[0,-18,0,-22],null,ink,2.5)
  }
}
function coin(c){
  c.rotate(-.22)
  dot(c,0,2,19.6,'#ef8824',ink)
  for(let i=-1;i<=1;i++)path(c,[i*8,16,i*8,20-Math.abs(i)*2],null,ink,1.6)
  dot(c,0,-2,19.6,yellow,ink)
  dot(c,0,-2,14.7,'#ffad1d','#ef8220',1.7)
  path(c,[0,-14,3.7,-6.4,12,-5.5,6,0,7.4,8.3,0,4.3,-7.4,8.3,-6,0,-12,-5.5,-3.7,-6.4],'#fff499',ink,1.8)
  spark(c,-12.8,-13.8,5.2,white)
}
function salute(c){
  // A small parade cap, brass badge and hand at the visor.
  dot(c,-3,4,14,yellow,ink,2.1)
  path(c,[-17,-1,-21,-8,-13,-15,-3,-17,13,-10,13,-3,7,0],mint)
  path(c,[-16,-3,-3,-5,12,-4,14,-1,1,2,-16,1],'#3c4370',ink,2)
  spark(c,-5,-10,5,yellow)
  for(const d of sides)dot(c,-4+d*5,6,1.7,ink)
  path(c,[-7,10,-4,12,-1,10],null,ink,1.8)
  path(c,[11,13,12,6,5,0,8,-3,19,1,20,12],'#ffcf8d')
  path(c,[9,12,21,10,21,17,10,19],mint)
  spark(c,18,-14,5,white)
}
function confetti(c){
  path(c,[-18,19,-9,-11,10,8],yellow)
  path(c,[-12,-2,1,11,-7,14,-15,7],pink,ink,1.8)
  path(c,[-10,-10,-2,-9,9,1,10,8,4,7,-8,-4],'#ef6284',ink,1.7)
  path(c,[-2,-10,-4,-18,-1,-22,3,-20],null,ink,3.2)
  path(c,[12,-2,16,-5,20,-4,21,0],null,ink,3)
  spark(c,8,-13,6,white)
  dot(c,-16,-14,3,lilac,ink,1.6);dot(c,18,9,3,mint,ink,1.6)
}
function icon(c,kind,size,open=0,offer=false){
  c.save();c.scale(size/48,size/48)
  if(kind==='flower')flower(c)
  else if(kind==='tomato')tomato(c)
  else if(kind==='egg')egg(c)
  else if(kind==='coin')coin(c)
  else if(kind==='salute')salute(c)
  else if(kind==='confetti')confetti(c)
  else if(offer){
    c.translate(9,0)
    if(kind==='toast')glass(c)
    else palm(c,lilac)
  }else pair(c,kind,open)
  c.restore()
}
export function drawGift(ctx,kind,x,y,size){
  if(!colors[kind]||!Number.isFinite(size)||size<=0)return
  ctx.save();ctx.translate(x,y)
  ctx.lineCap=ctx.lineJoin='round'
  icon(ctx,kind,size)
  ctx.restore()
}

// Precompute a repeatable burst. No random state or per-particle timers,
// and skipping a frame always produces the same positions on the next one.
const rays=Array.from({length:10},(_,i)=>{
  const angle=i*turn/10-.18, reach=38+(i*11%19)
  return {angle,dx:Math.cos(angle)*reach,dy:Math.sin(angle)*reach}
})
function splat(c,kind,u){
  const yolk=kind==='egg'
  c.save()
  const size=.65+.35*Math.sin(Math.min(1,u*2.6)*Math.PI)+.38*Math.min(1,u*3)
  c.scale(size,size)
  c.beginPath();c.moveTo(0,-13)
  for(let i=0;i<8;i++){
    const reach=18+i*7%10
    c.bezierCurveTo(4,-13,2,-reach,8,-reach)
    c.bezierCurveTo(14,-reach,7,-11.4,9.2,-9.2)
    c.rotate(turn/8)
  }
  c.closePath()
  paint(c,yolk?cream:red,ink,1.6)
  if(yolk){
    dot(c,-1,1,10,gold,ink,1.8)
    dot(c,-4,-2,2.7,'#fff4ab')
  }else{
    dot(c,-6,-6,2.4,'#ffb48d')
    for(const d of sides)path(c,[4*d,3*d,7*d,4*d],null,'#ffdc86',2.8)
    path(c,[6,-5,11,-13,11,-8,16,-9,10,-3],'#70d965',ink,1.3)
  }
  c.restore()
}
function particles(c,kind,u){
  const travel=1-(1-u)**3
  const gravity=kind==='flower'?-12:kind==='coin'?9:15
  const size=Math.min(1,travel*4)*(1-u*.42)
  for(let i=0;i<rays.length;i++){
    const {dx,dy,angle}=rays[i]
    c.save()
    c.translate(dx*travel,dy*travel+gravity*u*u)
    c.scale(size,size)
    if(kind==='confetti'){
      c.rotate(angle+u*8)
      path(c,[-5,-2,6,-2,4,3,-6,3],[pink,mint,lilac,yellow,white][i%5],ink,1.2)
    }else if(kind==='flower'&&i%2===0){
      c.rotate(Math.sin(i+u*4)*.6)
      c.beginPath();c.moveTo(0,6)
      c.bezierCurveTo(-16,-4,-4,-10,0,-4)
      c.bezierCurveTo(4,-10,16,-4,0,6)
      paint(c,i%4===0?pink:'#ffbad7',ink,1.5)
    }else if(kind==='egg'&&i%2===0){
      c.rotate(angle+u*5)
      path(c,[-6,-2,-3,-.4,-1,-4,1,-1,5,-4,4,2,0,5,-4,3],cream,ink,1.6)
    }else if(kind==='tomato'||kind==='egg'){
      c.rotate(angle)
      c.beginPath();c.moveTo(-7,0)
      c.bezierCurveTo(8,-13,8,13,-7,0)
      paint(c,kind==='egg'?gold:i%2?red:'#ff9674',ink,1.4)
    }else if(kind==='coin'&&i%2===0){
      c.rotate(i+u*6)
      c.scale(.38+Math.abs(Math.cos(u*8+i))*.62,1)
      dot(c,0,0,6,yellow,ink,1.7);dot(c,0,0,3,'#ef8d20')
    }else if(kind==='highfive'&&i%3!==0){
      c.rotate(angle)
      path(c,[-6,0,6,0],null,ink,6)
      path(c,[-6,0,6,0],null,i%2?mint:lilac,3.3)
    }else if(kind==='toast'&&i%2===0){
      dot(c,0,0,4.8,'#fff8d5',ink,1.6);dot(c,1.2,1,2,yellow)
    }else{
      c.rotate(u*2+i)
      spark(c,0,0,i%3===0?8:6,i%3===0?yellow:white)
    }
    c.restore()
  }
}
function impact(c,kind,u,offer=false){
  const bounce=Math.sin(Math.PI*u), pulse=Math.sin(Math.PI*Math.min(1,u*2.7))
  if(u<.38){
    c.save()
    c.globalAlpha*=1-u/.38
    dot(c,0,0,18+72*u,null,white,4)
    dot(c,0,0,21+72*u,null,colors[kind],2)
    c.restore()
  }
  if(kind==='tomato'||kind==='egg'){
    if(u<.10){
      c.scale(1+u*3,1-u*4)
      icon(c,kind,40)
    }else splat(c,kind,u-.1)
  }else{
    const together=kind==='toast'||kind==='highfive'
    c.translate(0,kind==='coin'?-15*bounce:-5*bounce)
    c.rotate(together?0:.14*Math.sin(u*turn))
    icon(c,kind,40+13*pulse+4*bounce,Math.max(0,Math.sin((u-.17)*3.8))*.78,offer)
    if(together&&u<.4)spark(c,0,-12,6+pulse*5,yellow)
  }
}

// t is the caller's normalized clock. Keep endpoints in table coordinates;
// scale only affects the artwork and the height of the arc.
export function drawFlight(ctx,kind,from,to,t,scale=1,lowFx=false,offer=false){
  if(!colors[kind]||!(t>=0&&t<1&&scale>0)||!Number.isFinite(scale))return
  ctx.save()
  ctx.lineCap=ctx.lineJoin='round'
  if(t<hit){
    const p=t/hit, dx=to.x-from.x, dy=to.y-from.y
    const distance=Math.hypot(dx,dy)
    const lift=Math.min(72*scale,24*scale+distance*.2)
    // For near-vertical throws bend sideways. For seats along the top of
    // the screen use the open table below them rather than the top margin.
    const vertical=Math.abs(dy)/Math.max(1,distance)
    const bend=(from.x<85*scale?1:-1)*vertical*lift*.8
    const above=Math.min(from.y,to.y)-27*scale
    const arc=above<lift&&vertical<.5 ? lift*.7 : -Math.min(lift*(1-vertical*.8),Math.max(0,above))
    const alpha=ctx.globalAlpha
    const spacing=Math.min(.065,23*scale/Math.max(1,distance))
    for(let i=lowFx||distance<42*scale?0:3;i>=0;i--){
      const q=p-i*spacing
      if(q<0)continue
      const curve=4*q*(1-q)
      const x=from.x+dx*q+bend*curve, y=from.y+dy*q+arc*curve
      if(i){
        ctx.globalAlpha=alpha*(.85-.2*i)
        dot(ctx,x,y,(10-2*i)*scale,colors[kind],white,1.4*scale)
      }else{
        ctx.globalAlpha=alpha
        ctx.translate(x,y)
        const roll=dx<0?-1:1
        if(kind==='tomato'||kind==='egg')ctx.rotate(roll*turn*p)
        else if(kind==='coin')ctx.scale(.24+.76*Math.abs(Math.cos(turn*p)),1)
        else ctx.rotate(roll*Math.sin(p*turn)*.22)
        icon(ctx,kind,(21+19*Math.min(1,p*6)+4*curve)*scale,curve,offer)
      }
    }
  }else{
    const u=(t-hit)/(1-hit)
    ctx.translate(to.x,to.y);ctx.scale(scale,scale)
    ctx.globalAlpha*=Math.min(1,(1-u)*3)
    if(u>0&&!lowFx)particles(ctx,kind,u)
    impact(ctx,kind,u,offer)
  }
  ctx.restore()
}

// Two independent hands/glasses converge on the same point. An accepted
// invitation is the only event that can trigger this paired motion.
export function drawPair(ctx,kind,from,to,center,t,scale=1,lowFx=false,participants=2){
  if(!['pairedFive','pairedToast','joinedToast'].includes(kind)||!(t>=0&&t<1&&scale>0)||!Number.isFinite(scale))return
  const item=kind==='pairedFive'?'highfive':'toast'
  const left=from.x<=to.x?from:to
  const right=left===from?to:from
  ctx.save()
  ctx.lineJoin=ctx.lineCap='round'
  if(t<hit){
    const f=t/hit,p=f*f*(3-2*f),arc=4*p*(1-p)
    for(const sign of [1,-1]){
      const seat=sign===1?left:right
      const x=seat.x+(center.x-seat.x)*p-sign*arc*scale*30
      const y=seat.y+(center.y-seat.y)*p-Math.min(40*scale,Math.max(0,seat.y-34))*arc
      ctx.save()
      ctx.translate(x,y)
      const size=scale*(.71+.5*p+.22*arc)
      ctx.scale(size*sign,size);ctx.rotate(-.34*arc)
      if(item==='toast')glass(ctx)
      else palm(ctx,sign===1?lilac:mint)
      ctx.restore()
    }
  }else{
    const u=(t-hit)/(1-hit)
    ctx.translate(center.x,center.y);ctx.scale(scale*1.4,scale*1.4)
    ctx.globalAlpha*=Math.min(1,(1-u)*3)
    if(u>0&&!lowFx)particles(ctx,item,u)
    if(kind==='joinedToast'&&participants>2&&!lowFx){
      // Fit up to six radial glasses on a small table. The label carries
      // the exact count including the player who initiated the toast.
      const n=Math.min(participants,6)
      for(let i=0;i<n;i++){
        ctx.save()
        ctx.rotate(turn*i/n)
        ctx.translate(8.8,12+Math.sin(u*Math.PI)*12)
        ctx.rotate(-.29)
        glass(ctx)
        ctx.restore()
      }
      spark(ctx,0,0,6+Math.sin(u*Math.PI)*3,yellow)
    }else impact(ctx,item,u)
  }
  ctx.restore()
}
