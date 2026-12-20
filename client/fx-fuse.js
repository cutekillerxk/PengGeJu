import {ink,white,yellow} from './draw.js'
import {actionTime,blast,burst,clipTable,unit} from './fx-table.js'

const mint='#8df4c8',red='#ff6457'

// Only public phase, timer, draw and elimination data drive the fuse.
// Two teammates with different private rescue options look identical.
export function alarmScene(ui,g){
  const ms=actionTime(ui,g)
  const {type,alarm,targetId,id}=g.lastEvent||{}
  const time=type==='bottom'?612:type==='draw'?351:0
  const age=ms===null?null:ms-time
  if(g.phase==='rescue'){
    const left=unit((g.deadline-ui.now)/6000)
    return {kind:'danger',left:Number.isFinite(left)?left:1,age}
  }
  if(g.phase==='route'){
    // Contact with the public shield occurs towards the end of the flight.
    const contact=type==='rescue'?604:type==='bottom'?815:790
    const cut=ms===null?1:unit((ms-contact+108)/186)
    return {kind:'safe',cut,age}
  }
  const out=type==='decline'?targetId:alarm?id:null
  if(out&&ms!==null&&ui.motion.old.players.some(p=>p.id===out&&p.alive)&&
    g.players.some(p=>p.id===out&&!p.alive))return {kind:'out',age}
}

function scissors(ui,t){
  const {ctx,dot,line}=ui
  ctx.save()
  ctx.translate(22+(1-t)*11,-32-(1-t)*8)
  ctx.rotate(-.33)
  for(const sign of [-1,1]){
    ctx.save()
    ctx.rotate(sign*(.52-.46*unit(t*1.8)))
    line([-16,0,-5,-2,5,-1,5,1,-16,0],ink,1.2,white)
    dot(9,0,5,mint,ink,1.5)
    dot(9,0,2,ink)
    ctx.restore()
  }
  dot(0,0,2.1,yellow,ink,1)
  ctx.restore()
}

export function drawAlarm(ui,scene,x,y,size){
  const {ctx,dot,box,line,icon}=ui
  const {kind,age}=scene
  const danger=kind==='danger',out=kind==='out'
  const open=danger?1:out?0:scene.cut
  const snipped=!danger&&open>.56
  const k=age===null?1:unit(age/175)
  const burn=1-(scene.left??1)
  const flicker=ui.reducedMotion?0:Math.sin((ui.now||0)*.024)
  ctx.save()
  ctx.translate(x,y)
  const scale=size/100*(1+.1*Math.sin(k*Math.PI))
  ctx.scale(scale,scale)
  if(out){
    blast(ui,0,0,58,age/435)
    ctx.restore()
    return
  }
  if(!snipped){
    const length=1-.81*burn
    const sy=-15-18*length,sx=3+length*20
    line([0,-15,3,-21,sx,sy],ink,6)
    line([0,-15,3,-21,sx,sy],'#f9ac6a',2.8)
    dot(sx,sy,8+flicker*1.5,'#ff915348')
    icon('spark',sx,sy,14+flicker*2,yellow)
    if(!ui.lowFx&&!ui.reducedMotion)for(let i=0;i<3;i++){
      const t=((ui.now||0)/400+i/3)%1
      dot(sx+(i-1)*13*t,sy-14*t,1.8*(1-t),white)
    }
  }else{
    line([0,-14,7,-26],ink,5)
    line([0,-14,7,-26],mint,2)
    burst(ui,3,2,42,(open-.56)/.44,mint)
  }
  const rim=snipped?mint:yellow
  box(-8,-19,17,13,3,ink,rim,1.8)
  dot(0,10,29,ink,rim,2.4)
  dot(-3,5,19,'#2e3450')
  line([-18,3,-15,-2,-10,-5],'#d7dfff',3.6)
  if(snipped)line([-9,11,-2,18,12,3],mint,5.5)
  else{
    box(-2,-1,6,15,3,red,null)
    dot(1,19,3.2,red)
    dot(0,10,34,null,'#fff2dd40',2.8)
    ctx.beginPath()
    ctx.arc(0,10,34,-Math.PI/2,Math.PI*(1.5-2*burn))
    ctx.strokeStyle=burn>.62?red:yellow
    ctx.lineWidth=3.4
    ctx.stroke()
  }
  if(!danger&&open>0&&open<1)scissors(ui,open)
  ctx.restore()
}

// The final explosion remains inside the small illustration, leaving all
// scores and next-round buttons legible from the first result frame.
export function finale(ui,g,x,y,w){
  const scene=alarmScene(ui,g)
  if(scene?.kind==='out'&&scene.age!==null)
    clipTable(ui,x,y,w,w,()=>blast(ui,x+w/2,y+w/2,w*.51,scene.age/430))
}
