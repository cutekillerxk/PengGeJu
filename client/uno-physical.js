import {path,paintCard,seatPoint,slide} from './physical.js'
import {cardStep} from './card-motion.js'
import {clamp,gradient} from './card-table.js'
import {face} from './uno-cards.js'
import {ink,white,yellow} from './draw.js'

const progress=(ms,start,duration)=>clamp((ms-start)/duration,0,1)
const stagger=(ms,i,n,start,duration,span=330)=>
  progress(ms,start+i*Math.min(56,span/Math.max(1,n-1)),duration)
const cardKey=id=>'uno.card.'+id
const seatKey=id=>'uno.seat.'+id
const at=(x,y,w=12,h=17,angle=0)=>({x,y,w,h,angle})

// Unlike the stacked deck, a moving card has just one physical edge.
export function back(ui,w,h){
  const {box,ctx,line,dot}=ui
  const x=-w/2,y=-h/2,r=Math.min(9,w*.16)
  if(ui.themeBack?.(x,y,w,h,r))return
  box(x,y,w,h,r,white,'#655d9488',1)
  const inset=Math.min(2,w*.08)
  box(x+inset,y+inset,w-inset*2,h-inset*2,r*.8,
    w<18?'#6854d6':gradient(ui,y,h,'#9480f7','#5c4dda'),null)
  if(w>20)box(x+5,y+5,w-10,h-10,5,null,'#ffffff7f',1.2)
  ctx.save()
  ctx.translate(0,-h*.06)
  ctx.scale(w/60,w/60)
  line([1,-17,-13,3,-2,3,-4,17,13,-4,3,-4],ink,2,yellow)
  dot(-16,-12,2,white)
  dot(15,10,1.6,white)
  ctx.restore()
}

function paint(ui,pose,card,state,flip=1){
  paintCard(ui,pose,(w,h)=>{
    if(card)face(ui,card,-w/2,-h/2,w,h,state)
    else back(ui,w,h)
  },flip)
}

// Build transfers from *public* counts and the one private hand. Opponents'
// cards do not have local identities, even during a full clockwise rotation.
export function transfers(ui,g,me,order=g.hand){
  const m=ui.reducedMotion?null:ui.motion
  const old=m&&!m.deal?m.old:null
  const moves=[]
  const counts=new Map(g.players.map(p=>[p.id,p.count]))
  let deckCount=g.deckCount
  const add=(from,to,t,card=null,index=0)=>{
    // Sorting the hand during a deal must not change a card's arc.
    const id=card?.id
    const seed=typeof id==='string'&&id?id.charCodeAt(id.length-1):index
    moves.push({from,to,t,card,lane:seed%3-1})
    if(from!=null&&t===0)counts.set(from,counts.get(from)+1)
    if(to!=null&&t<1)counts.set(to,counts.get(to)-1)
    if(from==null&&t===0)deckCount++
  }
  // Only the viewer has card IDs. For all other seats a draw gets the
  // ordinal of its public slot, never a synthetic rank or other face data.
  function draw(p,i,delay,duration){
    const card=p.id===me?.id?(m.deal?order:g.hand)[i]:null
    const key=card?cardKey(card.id):seatKey(p.id)+'.'+i
    const t=cardStep(ui,key,delay,duration)
    if(m.tracks?.has(key))add(null,p.id,t,card,i)
  }
  if(m?.deal){
    for(const p of g.players){
      for(let i=0;i<p.count;i++)draw(p,i,m.starts.get(p.id)?.[i],m.flight)
    }
    add(null,null,progress(m.elapsed,Math.max(0,m.duration-330),310),g.top)
  }else if(old){
    const e=g.lastEvent
    const source=old.players.find(p=>p.id===e?.id)
    const play=e?.type==='play'&&source&&old.top.id!==g.top.id
    const next=id=>{
      const n=g.players.length
      return g.players[(g.players.findIndex(p=>p.id===id)+g.direction+n)%n].id
    }
    const exchange=play&&g.mode==='party'&&source.count>1&&['7','0'].includes(g.top.value)
    if(play){
      const actor=source.id
      const fan=g.top.value==='fan'
      const removed=fan?source.count-g.players.find(p=>p.id===actor).count:1
      const extras=fan&&actor===me?.id?old.hand.filter(c=>c.id!==g.top.id&&c.color===g.top.color):[]
      for(let i=0;i<removed;i++){
        const t=stagger(m.elapsed,i,removed,0,365,215)
        add(actor,null,t,i===removed-1?g.top:extras[i]??null,i)
      }
      if(exchange){
        const target=e.targetId??next(actor)
        for(const p of old.players){
          if(g.top.value==='7'&&p.id!==actor&&p.id!==target)continue
          const to=g.top.value==='0'?next(p.id):p.id===actor?target:actor
          const n=p.count-Number(p.id===actor)
          const cards=p.id===me?.id?old.hand.filter(c=>c.id!==g.top.id):to===me?.id?g.hand:[]
          for(let i=0;i<n;i++)add(p.id,to,stagger(m.elapsed,i,n,260,390,195),cards[i]??null,i)
        }
      }
    }
    if(!exchange)for(const p of g.players){
      const prior=old.players.find(q=>q.id===p.id)?.count??p.count
      const n=Math.max(0,p.count-prior)
      if(!n&&!m.tracks)continue
      const gap=Math.min(56,(play?205:365)/Math.max(1,n-1))
      const start=play?265:0
      for(let i=0;i<p.count;i++)draw(p,i,i>=prior?start+(i-prior)*gap:undefined,395)
    }
  }
  return {moves,counts,deckCount}
}

export function cardMotion(ui,g,me,hidden,order=g.hand,action){
  const lift=action?.one?Math.sin(Math.PI*clamp((action.ms-85)/760,0,1))**2:0
  const {moves,counts,deckCount}=transfers(ui,g,me,order)
  const m=ui.reducedMotion?null:ui.motion,old=m&&!m.deal?m.old:null
  const incoming=new Map(),targets=new Map()
  const slots=ui.slots??new Map()
  const before=m?.oldSlots
  const previous=id=>before?.get(cardKey(id))
  const top=moves.find(v=>v.to===null&&v.card?.id===g.top.id)
  for(const v of moves)if(me&&v.to===me.id&&v.card)incoming.set(v.card.id,v)
  const count=id=>counts.get(id)
  const sliding=(from,to,ms=290)=>old&&from&&m.elapsed<ms?slide(from,to,progress(m.elapsed,0,ms)):to
  function seat(id,x,y){
    const pose=at(x,y,10,14,.11)
    slots.set(seatKey(id),pose)
    const n=Math.min(3,count(id))
    for(let i=0;i<n;i++)paint(ui,at(x+(i-n+1)*2.8,y+(n-i-1)*.3,10,14,.13-(n-1-i)*.17))
  }
  function surface(name,pose){
    const result=sliding(before?.get(name),pose,240)
    slots.set(name,result)
    return result
  }
  function discard(){
    const card=top&&top.t<1?old?.top:g.top
    if(card)paint(ui,slots.get('uno.discard'),card,'top')
    return card
  }
  function hand(card,pose,state){
    const v=incoming.get(card.id)
    if(v&&v.t<1){
      targets.set(card.id,{pose,state})
      return null
    }
    const current=v||pose.dragging?pose:sliding(previous(card.id),pose)
    if(lift&&me?.id===action.one&&!pose.dragging){
      current.y-=lift*Math.min(9,pose.h*.13)
      current.angle=(current.angle||0)-.14*lift
      current.lift=lift
    }
    slots.set(cardKey(card.id),{...current,hidden})
    paint(ui,current,hidden?null:card,state)
    return current
  }
  function endpoint(id){
    const spot=slots.get(seatKey(id))??seatPoint(ui,id)??{x:ui.width/2,y:ui.height-30}
    return at(spot.x,spot.y,12,17,spot.angle)
  }
  function finish(){
    const deck=slots.get('uno.deck'),dest=slots.get('uno.discard')
    for(const v of moves){
      const {from,to,t,card}=v
      if(t>=1)continue
      const mine=me&&from===me.id
      const original=mine&&card&&previous(card.id)
      if(t===0&&!original)continue
      const target=me&&to===me.id&&card&&targets.get(card.id)
      const a=from===null?(to===me?.id&&before?.get('deckPull')||deck):original||before?.get(seatKey(from))||endpoint(from)
      const b=to===null?dest:target?.pose??endpoint(to)
      const pose=path(a,b,t,v.lane)
      if(from===null&&b.w<20){
        const scale=1-.31*pose.lift
        pose.w*=scale
        pose.h*=scale
      }
      if(a.w<20&&b.w<20){
        pose.w+=pose.lift*24
        pose.h+=pose.lift*34
      }
      // A private face turns away when it leaves this hand. Only the public
      // discard or a visible destination slot may turn towards the viewer.
      const publicCard=v===top
      const visible=original&&!original.hidden&&!hidden
      const reveal=publicCard||target&&!hidden
      const turn=visible&&!reveal?1-progress(t,.03,.33):!visible&&reveal?progress(t,.42,.39):visible?1:0
      const flip=Math.cos(Math.PI*turn)
      const style=publicCard&&t>.62?'top':target?.state
      paint(ui,pose,turn>.5?card:null,style,flip)
      if(target)slots.set(cardKey(card.id),{...pose,hidden:turn<=.5})
    }
  }
  return {deckCount,count,seat,surface,discard,hand,finish,action}
}
