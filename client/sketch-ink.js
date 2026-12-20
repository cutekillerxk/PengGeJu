import {colors,widths,visitInk} from '../server/games/sketch-ink.js'

// Mobile, spectator and big-screen views all use the same geometry. The
// caller supplies a white sheet so a white pen can erase on every platform.
export function drawInk(ctx,ink,x,y,w,h,tip){
  if(!ink)return
  ctx.save()
  ctx.beginPath()
  ctx.rect(x,y,w,h)
  ctx.clip()
  ctx.translate(x,y)
  ctx.scale(w/512,h/384)
  ctx.lineJoin='round'
  ctx.lineCap='round'
  let open=false,lastX,lastY,color
  visitInk(ink,(px,py,style)=>{
    lastX=px
    lastY=py
    if(style<0){ctx.lineTo(px,py);return}
    if(open)ctx.stroke()
    ctx.beginPath()
    color=colors[style%colors.length]
    ctx.strokeStyle=color
    ctx.lineWidth=widths[Math.floor(style/colors.length)]
    ctx.moveTo(px,py)
    ctx.lineTo(px+.01,py) // a tap leaves a round mark, including on WeChat
    open=true
  })
  if(open)ctx.stroke()
  ctx.restore()
  // Capture the end of the newest public stroke in the existing pass.
  if(tip&&open)Object.assign(tip,{x:lastX/512,y:lastY/384,color})
}
