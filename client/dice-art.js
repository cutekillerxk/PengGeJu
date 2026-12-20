import {ink,white} from './draw.js'

const pips = [
  [], [4], [0,8], [0,4,8], [0,2,6,8], [0,2,4,6,8], [0,2,3,5,6,8]
]

function dots(ui,face,side,isFront=true) {
  const color=face===1||face===4 ? '#ef3646' : ink
  const step=side*.264
  const r=side*(face===1?.158:.086)
  for (const i of pips[face]) {
    const x=(i%3-1)*step, y=(Math.floor(i/3)-1)*step
    if(isFront && side>=28 && !ui.lowFx)ui.dot(x,y+.8,r+.4,white)
    ui.dot(x,y,r,isFront ? color : '#5c5279')
  }
}

// Adjacent faces follow one right-handed mould: opposite faces sum to 7.
// Each basis vector contains screen X/Y and distance along the viewing axis.
const right=[0,3,3,6,1,3,4], bottom=[0,5,1,5,5,6,5]
export function die(ui,x,y,side,face,{angle=0,tilt=.21,selected=false,flat=false,dim=false}={}) {
  const {ctx,box}=ui
  ctx.save()
  ctx.translate(x,y)
  if(angle)ctx.rotate(angle)
  const h=side/2, r=side*.19, thick=Math.max(1,side*.05)
  const faceFill=selected?'#ffdb57':dim?'#e6e6ed':'#fffdf5'
  if(dim)ctx.globalAlpha*=.69
  if(flat || ui.lowFx || !ctx.transform) {
    box(-h,-h,side,side+2,r,selected?'#df973a':'#c1b5cf',ink,thick)
    box(-h,-h,side,side,r,faceFill,ink,thick)
    dots(ui,face,side)
  } else {
    const c=Math.cos(tilt), s=Math.sin(tilt), a=Math.cos(tilt*1.25), b=Math.sin(tilt*1.25)
    const u=[c,-s*b,s*a], v=[0,a,b], w=[-s,-c*b,c*a]
    const point=(i,j,k)=>[(u[0]*i+w[0]*k)*h,(u[1]*i+v[1]*j+w[1]*k)*h]
    // Fill the seams before drawing the three visible sides.
    const outline=[...point(-1,-1,1),...point(1,-1,1),...point(1,-1,-1),
      ...point(1,1,-1),...point(-1,1,-1),...point(-1,1,1)]
    ui.line(outline,ink,thick,selected?'#e8a039':'#c1b5cf')
    const panel=(normal,horizontal,vertical,value,fill,front=false)=>{
      ctx.save()
      ctx.transform(horizontal[0],horizontal[1],vertical[0],vertical[1],normal[0]*h,normal[1]*h)
      box(-h,-h,side,side,r,fill,front?'#38314f':null,thick*.57)
      dots(ui,value,side,front)
      ctx.restore()
    }
    panel(u,w,v,right[face],selected?'#f9ba49':'#d7cfe9')
    panel(v,u,w,bottom[face],selected?'#dc9631':'#b9adc8')
    panel(w,u,v,face,faceFill,true)
  }
  ctx.restore()
}

function gradient(ctx,r,colors) {
  const grad=ctx.createLinearGradient?.(-r,0,r,0)
  if(!grad)return colors[1]
  colors.forEach((color,i)=>grad.addColorStop(i/(colors.length-1),color))
  return grad
}

function ellipse(ctx,x,y,w,h,fill,stroke,width) {
  ctx.beginPath()
  ctx.ellipse(x,y,w,h,0,0,Math.PI*2)
  ctx.fillStyle=fill
  ctx.fill()
  if(stroke){ctx.lineWidth=width;ctx.strokeStyle=stroke;ctx.stroke()}
}

// The brass bands and crown match the cup on the lobby illustration.
function shell(ui,angle) {
  const {ctx,line}=ui
  ctx.rotate(angle)
  const red=gradient(ctx,47,['#9d1333','#fa3651','#ff8063','#ed293b','#b41336','#801333'])
  const gold=gradient(ctx,47,['#ea8e21','#ffd655','#fff6b8','#ffdc6b','#e39424'])
  const band=(y,r,depth,h,fill)=>{
    ctx.beginPath()
    ctx.moveTo(-r,y)
    ctx.bezierCurveTo(-r,y+depth*1.32,r,y+depth*1.32,r,y)
    ctx.lineTo(r+h*.11,y+h)
    ctx.bezierCurveTo(r,y+h+depth*1.32,-r,y+h+depth*1.32,-r-h*.11,y+h)
    ctx.closePath()
    ctx.fillStyle=fill
    ctx.fill()
    ctx.lineWidth=2.7
    ctx.strokeStyle=ink
    ctx.stroke()
  }
  band(-40,36,8,70,red)
  band(-40,37.6,8,8,gold)
  ellipse(ctx,0,-40,37.6,8,gold,ink,2.7)
  ellipse(ctx,0,-40,30,4,'#c24b2d','#89442e',1.3)
  band(26,46,12,10,gold)
  line([-17,-7,-7,-.5,0,-13,7,-.5,17,-7,12,12,-12,12,-17,-7],ink,2.5,gold)
  line([-10,17,10,17],ink,3)
  line([-28,-23,-31,6],'#ffb89b',3.8)
  ui.dot(-32,14,2.1,'#ffcead')
}

export function cup(ui,x,y,size,sway,lift) {
  const {ctx}=ui
  ctx.save()
  ctx.translate(x,y)
  ctx.scale(size/100,size/100)
  ellipse(ctx,4,37,60,17,'#0a0a203d')
  ellipse(ctx,0,34,58,16,'#10363f','#fff0a1',2)
  ellipse(ctx,0,34,51,13,'#100e236b')
  ctx.translate(sway,-lift)
  shell(ui,sway*.012)
  ctx.restore()
}

// Rise and recede inside the player's own lane.
export function liftCup(ui,x,y,h,t){
  const {ctx}=ui
  ctx.save()
  ctx.translate(x+h*t*.18,y-h*t*.4)
  const scale=.83*h*(1-.84*t)/100
  ctx.scale(scale,scale)
  ctx.globalAlpha*=1-t**3
  shell(ui,t*.3)
  ctx.restore()
}
