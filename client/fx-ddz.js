import {ink,white,yellow} from './draw.js'
import {actionTime,blast,burst,clipTable,unit} from './fx-table.js'

const coral='#ff6558',mint='#7be7be'

function rocket(ui,x,y,w,h,cardH,t){
  const {ctx,dot,line,box}=ui
  const ascent=unit((t-.08)/.77)
  const up=ascent*(.54+.46*ascent)
  const size=Math.min(1.22,h/123)
  const travel=h*.49
  const bottom=y+h*.18
  // Slide off the pad and take off just outside the incoming pair of jokers.
  const end=Math.min(w*.42,cardH*.84+40)
  const lateral=1-(1-unit(t/.365))**3
  const drift=8*size*Math.sin(Math.PI*up)
  burst(ui,x,bottom,Math.min(h*.28,55),(t-.08)/.64)
  ctx.save()
  ctx.translate(x+end*lateral+drift,bottom-up*travel)
  ctx.scale(size,size)
  ctx.rotate(.72*(1-lateral)+Math.cos(up*Math.PI)*.12)
  ctx.globalAlpha*=unit((.875-t)*7)
  for(let i=0;i<(ui.lowFx?3:8);i++){
    const a=(i/8+3*t)%1
    const tail=Math.min(40,(h*.32+up*travel)/size-28)
    dot(Math.sin(i*8.4)*a*10,19+a*tail,3+a*5,i%2?'#fffce1a6':'#ffe4be70')
  }
  line([-6,14,0,31+Math.sin(42*t)*4,6,14],ink,1.5,coral)
  line([-3,13,0,24+Math.sin(42*t)*3,3,13],null,1,yellow)
  for(const side of [-1,1]){
    ctx.save()
    ctx.scale(side,1)
    line([6,-2,14,7,15,18,6,12],ink,1.8,coral)
    ctx.restore()
  }
  box(-6,10,12,6,2,'#83c6eb',ink,1.6)
  line([0,-24,6,-15,9,-4,8,9,6,12,-6,12,-8,9,-9,-4,-6,-15],ink,1.9,white)
  line([-6,-15,0,-24,6,-15],ink,1.6,coral)
  line([-7,6,7,6],coral,3.5)
  dot(0,-4,5,'#40c2ed',ink,1.5)
  dot(-1.5,-5.5,1.6,white)
  ctx.restore()
  burst(ui,x+end,bottom-travel,Math.min(46,h*.35),(t-.74)/.26)
}

function airplane(ui,x,y,w,h,t){
  const {ctx,line,dot,box}=ui
  const arc=Math.sin(Math.PI*t)
  const size=Math.min(1.24,h/47,w/220)
  const px=x-w/2-48*size+(w+96*size)*t
  const py=y-arc*Math.min(h*.19,15)
  ctx.save()
  ctx.translate(px,py)
  ctx.scale(size,size)
  ctx.rotate(-.21*Math.cos(Math.PI*t))
  for(let i=-1;i<2;i++)line([-112,i*7,-19,i*5],i?'#fff8cfad':yellow,i?2:3.4)
  if(!ui.lowFx)for(let i=0;i<7;i++)dot(-32-i*12,Math.sin(i*1.7)*10,3+i*.6,'#cfebff7f')
  // Far wing and tail, cabin, near wing, then the spinning propeller.
  line([-3,-4,-15,-22,-6,-22,12,-4],ink,1.8,'#ff994e')
  line([-21,-1,-30,-15,-22,-15,-11,-2],ink,1.6,coral)
  box(-9,-11,19,13,6,'#6eddfa',ink,2)
  line([-28,-5,14,-6,22,-3,22,4,13,8,-4,7,-28,1],ink,2,yellow)
  line([-27,-2,17,1],coral,3)
  line([-3,3,-15,20,-5,20,12,4],ink,1.8,white)
  line([-11,16,-4,16],coral,3.4)
  line([23,-13*Math.cos(t*64),23,13*Math.cos(t*64)],ink,3.4)
  dot(23,0,4.6,coral,ink,1.7)
  ctx.restore()
}

// Clip everything to the centre lane, behind the public cards. On short
// screens the plane crosses while the cards are still travelling there.
export function trickEffect(ui,g,mid,top,width,height,cardH){
  const ms=actionTime(ui,g),{type,id}=g.lead
  if(ms==null||height<23||!g.lastAction?.cards?.length||
      g.lastAction.id!==id||ui.motion.old.turnId!==id)return 0
  // Reserve the source / response line below the trick on every layout.
  const laneH=height<52?height:Math.min(height-22,(height+cardH)/2-7)
  const y=top+height/2-(height<52?0:11)
  const rocketHand=type==='rocket'
  const speed=g.phase==='ended'?560:860
  const t=ms/speed
  if(t>=1)return 0
  if(type==='plane'||type==='planeSingle'||type==='planePair'){
    const sky=height-cardH>81
    const progress=sky?t:ms/395
    if(progress<1)clipTable(ui,mid-width/2,top,width,laneH,()=>{
      const lane=sky?y-cardH/2-top:laneH
      airplane(ui,mid,top+lane*.63,width,lane,progress)
    })
    return 0
  }
  if(!rocketHand&&type!=='bomb')return 0
  const onset=rocketHand?.14:.26
  clipTable(ui,mid-width/2,top,width,laneH,()=>{
    if(rocketHand)rocket(ui,mid,top+laneH/2,width,laneH,cardH,t)
    else{
      const shock=(t-onset)/.56
      blast(ui,mid,y,Math.min(width*.47,cardH*1.55,Math.max(69,height*.49)),shock)
      if(height<cardH+86)for(const d of [-1,1])
        burst(ui,mid+d*cardH*1.38,y,Math.min(43,cardH*.54),shock-.04)
    }
  })
  // A small damped displacement applies to the trick only, not hand/hits.
  const shock=unit((t-.42)/.38)
  return ui.lowFx?0:Math.sin(shock*18)*(1-shock)*Math.min(4,cardH*.052)
}

export function springEffect(ui,g,x,y,w,h){
  const ms=actionTime(ui,g)
  if(!g.spring||ms==null||ms<575)return
  const t=unit((ms-575)/325)
  const {ctx,dot,line}=ui
  const reverse=g.spring==='反春'
  clipTable(ui,x,y,w,h,()=>{
    ctx.globalAlpha*=Math.min(1,t*7,(1-t)*5)
    for(const sign of [-1,1]){
      ctx.save()
      ctx.translate(x+w/2+sign*(w/2-24),y+h/2)
      ctx.scale(sign,1)
      for(let i=0;i<(ui.lowFx?2:6);i++){
        const u=unit(t*1.35-.058*i)
        const px=-i*10*u,py=(reverse?-1:1)*(Math.sin(i*4)*h*.4-8+8*u)
        ctx.save()
        ctx.translate(px,py)
        ctx.rotate((reverse?-1:1)*(i+u*4))
        if(i%2)line([0,-7,5,0,0,7,-5,0],ink,1,mint)
        else{
          for(let j=0;j<5;j++){
            dot(0,-5,3.8,reverse?mint:'#ff9fab')
            ctx.rotate(2*Math.PI/5)
          }
          dot(0,0,3.4,yellow)
        }
        ctx.restore()
      }
      ctx.restore()
    }
  })
}
