import {ink,white,yellow} from './draw.js'
import {actionTime,clipTable,unit} from './fx-table.js'

// The outcome is public only once somebody has actually received the
// penalty. Never consult a private hand, "risky" flag or localized message.
export function colorAction(ui,g){
  const ms=actionTime(ui,g)
  if(ms===null)return
  const old=ui.motion.old,{id,type}=g.lastEvent||{}
  if(!id||old.turnId!==id)return
  const count=(table,key)=>table.players.find(p=>p.id===key)?.count
  if(type==='challenge'&&old.phase==='penalty'&&old.sourceId){
    const took=who=>count(g,who)>count(old,who)
    if(took(id)||took(old.sourceId))return {ms,challenge:took(id)?'质疑失败':'质疑成功'}
  }
  const play=type==='play'&&g.top?.id!==old.top?.id
  const swap=play&&g.mode==='party'&&['7','0'].includes(g.top.value)
  const call=(play&&!swap&&g.phase!=='uno'&&count(old,id)>1||type==='uno'&&old.phase==='uno')&&count(g,id)===1
  const reverse=play&&g.direction!==old.direction
  const stack=play&&g.drawCount>old.drawCount&&['draw2','draw4'].includes(g.top.value)
  if(call||reverse||stack)return {ms,one:call?id:null,reverse,stack}
}

export function reverseFlow(ui,body,dir,ms){
  const {x,y,w,h,top}=body
  const t=unit(ms/880)
  const {ctx,line}=ui
  clipTable(ui,x-w/2,top,w,h,()=>{
    const rx=w*.462,ry=Math.min(h*.42,93)
    ctx.globalAlpha*=Math.min(1,t*8,(1-t)*4)
    // Canvas angles increase in clockwise order. The two comets turn
    // along the same path, always behind the stock and the discard.
    for(const side of [0,1]){
      const a=(dir*(t*(2-t)*1.65-.33)+side)*Math.PI
      const color=side?'#6e47dc':'#078d77'
      const trail=[]
      const parts=ui.lowFx?6:13
      for(let i=parts;i>=0;i--){
        const b=a-dir*1.21*i/parts
        trail.push(x+rx*Math.cos(b),y+ry*Math.sin(b))
      }
      line(trail,white,6)
      line(trail,color,3)
      ctx.save()
      ctx.translate(x+rx*Math.cos(a),y+ry*Math.sin(a))
      ctx.rotate(Math.atan2(dir*ry*Math.cos(a),-dir*rx*Math.sin(a)))
      line([8,0,-7,-7,-4,0,-7,7],white,2.2,color)
      ctx.restore()
    }
  })
}

export function colorBadge(ui,g,x,y,action){
  const {box,text,line,dot}=ui
  const challenge=action?.challenge
  const pop=challenge||action?.stack
  const t=pop?unit((action.ms-(challenge?0:218))/530):0
  const scale=Math.sin(Math.PI*t)*(1-t)
  const check=challenge==='质疑成功'
  const fill=challenge?(check?'#a1f4d4':'#ffd5cb'):g.stacked?'#9c2040':'#ffc1b9'
  const fg=challenge?(check?'#08584d':'#92213b'):g.stacked?white:'#8f2038'
  const w=94+scale*9
  box(x-w/2,y-11-scale*2,w,22+scale*4,12,fill,challenge?fg:null,1.3)
  if(challenge){
    dot(x-33,y,7.5,fg)
    if(check)line([x-37,y,x-34,y+3,x-29,y-3],white,2)
    else{
      line([x-36,y-3,x-30,y+3],white,1.8)
      line([x-36,y+3,x-30,y-3],white,1.8)
    }
    text(challenge,x+8,y,13+scale,fg,900,'center')
  }else{
    const count='+'+g.drawCount
    text('累计摸',x-20,y,12,fg,800,'center')
    text(count,x+22,y,(count.length>3?15:17)+scale*4,fg,900,'center')
  }
  if(scale>0){
    ui.icon('spark',x+w/2-1,y-9,14*scale,yellow)
    if(!ui.lowFx)ui.icon('spark',x-w/2,y+7,13*scale,ink)
  }
}
