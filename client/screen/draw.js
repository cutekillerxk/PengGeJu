import {painter} from '../draw.js'

export const $=id=>document.getElementById(id)
export function el(className,...items){
  const node=document.createElement('div')
  node.className=className
  node.append(...items.filter(x=>x!=null))
  return node
}
export function draw(canvas,w,h,paint){
  canvas.width=w*3
  canvas.height=h*3
  const ctx=canvas.getContext('2d')
  ctx.scale(3,3)
  paint(painter(ctx,{}))
  return canvas
}
export function portrait(p,mood){
  const canvas=document.createElement('canvas')
  canvas.className='portrait'
  return draw(canvas,80,80,ui=>p?ui.avatar(p.avatar||0,40,40,79,mood):ui.logo(40,40,68))
}
