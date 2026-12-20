import { ink, white, yellow } from './draw.js'
import {gradient,paper} from './card-table.js'

export const colors = ['red', 'yellow', 'blue', 'green']
export const swatch = { red:'#ff7468', yellow:'#ffd34b', blue:'#69baff', green:'#56deab', black:'#37325e' }
const shadow = { red:'#e84856', yellow:'#f7a937', blue:'#3975e8', green:'#159d86', black:'#272344' }
const wash = { red:'#f5c0b6', yellow:'#eedda3', blue:'#b1d8f4', green:'#adddcc', black:'#827e96' }
const words = { red:'红', yellow:'黄', blue:'蓝', green:'绿' }
const symbols = { skip:'禁止', reverse:'反转', fan:'扇子', draw2:'+2', wild:'万能', draw4:'万能+4' }

export const colorName = color => words[color] ? words[color] + '色' : '待选色'
export const faceName = value => symbols[value] || value
export const cardName = card => (words[card.color] ? colorName(card.color) : '') + faceName(card.value)

// A four-petal paint stamp, with a single outlined centre.
function flower(ui) {
  const {ctx,dot}=ui
  for(const color of colors) {
    dot(0,-10,9,swatch[color],ink,2)
    ctx.rotate(Math.PI/2)
  }
  dot(0,0,6,white,ink,2)
}

function symbol(ui,value,x,y,size,fg) {
  const {ctx,line,dot,text}=ui
  ctx.save()
  ctx.translate(x,y)
  ctx.scale(size/52,size/52)
  if(value==='skip') {
    dot(0,0,14,null,fg,4.6)
    line([-10,10,10,-10],fg,4.6)
  } else if(value==='reverse') {
    for(let side=0;side<2;side++){
      line([-16,-4,-16,-10,5,-10,5,-16,17,-7,5,2,5,-4],fg,1.4,fg)
      ctx.rotate(Math.PI)
    }
  } else if(value==='fan') {
    line([0,13,-18,-3,-13,-11,-5,-15,5,-15,13,-11,18,-3],fg,2.4,'#fff9dc')
    for(const k of [-13,-5,5,13]) line([0,13,k,Math.abs(k)===5?-15:-11],fg,1.8)
    dot(0,13,3,fg)
  } else if(value==='wild') {
    flower(ui)
  } else {
    const label=faceName(value).replace('万能','')
    const font=label.length===1?34:26
    text(label,1.2,1,font,fg===white?'#08051e':'#fff7d7',900,'center',null,2)
    text(label,0,-.5,font,fg,900,'center',null,1.4)
    if(value==='6'||value==='9')line([-7,16,7,16],fg,2.3)
  }
  ctx.restore()
}

export function face(ui,card,x,y,w,h,state='normal') {
  const {box,text}=ui
  const {color,value}=card
  const dark=color==='black', faded=state==='dim', selected=state==='chosen'
  const fg=dark?white:faded?'#5b596c':ink
  const r=Math.min(12,w*.17)
  box(x,y+3,w,h,r,'#31295529',null)
  if(selected)box(x-2.5,y-2.5,w+5,h+5,r+2,ink,null)
  box(x,y,w,h,r,paper,'#3c31531f',1)
  box(x+2,y+2,w-4,h-4,r-2,faded?wash[color]:gradient(ui,y,h,swatch[color],shadow[color]),null)
  ui.line([x+w*.17,y+h*.1,x+w*.32,y+h*.1],'#ffffff91',1.6)
  ui.dot(x+w*.82,y+h*.1,w*.024,'#ffffffb0')
  if(value==='draw4') {
    for(const [i,c] of colors.entries())ui.dot(x+w*(.26+i*.16),y+h*.19,w*.057,swatch[c])
  }
  const bh=Math.round(Math.min(19,Math.max(14,w*.27)))
  const chip=y+h-bh-5
  if(state==='top'&&!dark){
    symbol(ui,value,x+w/2,y+h*.51,w*1.14,fg)
    ui.line([x+w*.64,y+h*.9,x+w*.82,y+h*.9],'#ffffff91',1.7)
    return
  }
  const caption=value==='wild'?'变色':value==='draw4'?'万能':
    ['skip','reverse','fan'].includes(value)?words[color]+symbols[value]:colorName(color)
  symbol(ui,value,x+w/2,y+(chip-y)*(value==='draw4' ? .64 : .555),Math.min(w,(chip-y)*1.08),fg)
  box(x+4,chip,w-8,bh,bh/2,faded?'#fffaf0c2':'#fffdf1eb',null)
  text(caption,x+w/2,chip+bh/2,Math.min(13,Math.floor((w-8)/caption.length)),faded?'#5b596c':ink,800,'center')
}

export function pile(ui,x,y,w,h,count) {
  const {box,line,dot,text}=ui
  for(let i=2;i>=0;i--)box(x-2.2*i,y+2*i,w,h,9,'#fffdfd','#655d943b',1.3)
  const cx=x+w*.5, cy=y+h*.39
  if(!ui.themeBack?.(x,y,w,h,8)){
    box(x+2,y+2,w-4,h-4,8,ui.backColor||gradient(ui,y,h,'#9480f7','#5c4dda'),null)
    box(x+5,y+5,w-10,h-10,6,null,'#ffffff7f',1.2)
    ui.ctx.save()
    ui.ctx.translate(cx,cy)
    ui.ctx.scale(w/60,w/60)
    ui.ctx.translate(-cx,-cy)
    line([cx+1,cy-17,cx-13,cy+3,cx-2,cy+3,cx-4,cy+17,cx+13,cy-4,cx+3,cy-4],ink,2,yellow)
    dot(cx-16,cy-12,2,white)
    dot(cx+15,cy+10,1.6,white)
    ui.ctx.restore()
  }
  if(count!=null){
    box(x+7,y+h-24,w-14,17,9,'#353062',null)
    text(count+' 张',cx,y+h-15.5,w<48?10:11,white,800,'center',w-14)
  }
}
