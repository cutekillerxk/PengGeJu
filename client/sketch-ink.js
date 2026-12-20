import {colors,widths,visitInk} from '../server/games/sketch-ink.js'

// Mobile, spectator and big-screen views all use the same geometry. The
// caller supplies a white sheet so a white pen can erase on every platform.
export function drawInk(ctx,ink,x,y,w,h){
  if(!ink)return
  ctx.save()
  ctx.beginPath()
  ctx.rect(x,y,w,h)
  ctx.clip()
  ctx.translate(x,y)
  ctx.scale(w/512,h/384)
  ctx.lineJoin='round'
  ctx.lineCap='round'
  let open=false
  visitInk(ink,(px,py,style)=>{
    if(style<0){ctx.lineTo(px,py);return}
    if(open)ctx.stroke()
    ctx.beginPath()
    ctx.strokeStyle=colors[style%colors.length]
    ctx.lineWidth=widths[Math.floor(style/colors.length)]
    ctx.moveTo(px,py)
    ctx.lineTo(px+.01,py) // a tap leaves a round mark, including on WeChat
    open=true
  })
  if(open)ctx.stroke()
  ctx.restore()
}
