import {gifts} from '../server/reaction-types.js'
import {drawFlight,drawGift} from '../client/gift-art.js'

const games=[...document.querySelectorAll('.tile')]
const pick=items=>items[Math.floor(Math.random()*items.length)]
document.querySelector('.random').href=pick(games).href
const canvas=document.querySelector('.fx')
const ctx=canvas.getContext('2d')
const dock=document.querySelector('.dock')
const poster=document.querySelector('.poster img')
const reduced=matchMedia('(prefers-reduced-motion: reduce)')
let frame
function toss(kind,source){
  cancelAnimationFrame(frame)
  const box=canvas.getBoundingClientRect(),dpr=Math.min(2,devicePixelRatio)
  canvas.width=Math.ceil(box.width*dpr)
  canvas.height=Math.ceil(box.height*dpr)
  ctx.scale(dpr,dpr)
  const center=(node,x,y)=>{
    const rect=node.getBoundingClientRect()
    return {x:rect.left-box.left+x*rect.width,y:rect.top-box.top+y*rect.height}
  }
  const start=center(source,.5,.5)
  const target=center(poster,...pick([[.2,.68],[.51,.59],[.82,.66]]))
  const time=performance.now()
  function draw(now){
    const t=(now-time)/1050
    ctx.clearRect(0,0,box.width,box.height)
    if(t>=1)return
    if(reduced.matches)drawGift(ctx,kind,target.x,target.y,56)
    else drawFlight(ctx,kind,start,target,Math.max(0,t),box.width<600?1.1:1.6)
    frame=requestAnimationFrame(draw)
  }
  frame=requestAnimationFrame(draw)
}
for(const [kind,name,color] of gifts){
  const button=document.createElement('button')
  button.type='button'
  button.title=name
  button.setAttribute('aria-label',name)
  button.style.backgroundColor=color
  const icon=document.createElement('canvas')
  icon.width=icon.height=96
  drawGift(icon.getContext('2d'),kind,48,48,77)
  button.append(icon)
  button.onclick=()=>toss(kind,button)
  dock.append(button)
}
