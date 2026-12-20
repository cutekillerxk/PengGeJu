import {POCKET_FLIGHT} from './card-motion.js'
import {TOUCHDOWN} from './physical.js'

// A state update can contain a physical action and a high-priority cue
// (e.g. the next player's turn). Retain both, without repeating a generic flip.
// Only public seat counts, public action types and motion times are used.
function action(old,g,event,motion){
  if(event?.deal){
    const hits=[]
    if(motion?.deal){
      for(const row of motion.starts.values()){
        for(const t of row)hits.push(t+motion.flight*(g.board?POCKET_FLIGHT:1)*TOUCHDOWN)
      }
      hits.sort((a,b)=>a-b)
    }
    return ['deal',hits]
  }
  if(!old||g.voided||old.phase==='ended'||old.handNumber!==g.handNumber)return
  const previous=id=>old.players.find(p=>p.id===id)
  if(g.board){
    if(g.players.some(p=>p.total>previous(p.id)?.total))return ['chip']
    if(g.board.length>old.board?.length)return ['flip']
    if(g.players.some(p=>p.folded&&!previous(p.id)?.folded))return ['slide']
    return
  }
  if(old.seq===g.seq&&old.decision===g.decision)return
  const {type,id,alarm}=g.lastEvent||{}
  if(type==='shuffle')return ['shuffle']
  const moving=motion?.old===old
  const stagger=(kind,count,flight,gap,start=0)=>{
    const hits=[]
    if(moving)for(let i=0;i<count;i++)hits.push(start+i*gap+flight*TOUCHDOWN)
    return [kind,hits]
  }
  if(g.landlordId&&!old.landlordId)return stagger('draw',3,365,80,135)
  const n=g.lastAction?.cards?.length
  if(n)return stagger('play',n,340,Math.min(22,135/n))
  if(g.top&&type==='play'&&g.top.id!==old.top?.id){
    const count=g.top.value==='fan'?previous(id)?.count-g.players.find(p=>p.id===id)?.count:1
    return stagger('play',count,365,Math.min(56,215/Math.max(count-1,1)))
  }
  if(g.top&&event?.drawId){
    const count=g.players.find(p=>p.id===event.drawId).count-previous(event.drawId).count
    return stagger('draw',count,395,Math.min(56,365/Math.max(count-1,1)))
  }
  if(type==='draw'||type==='bottom'){
    const start=type==='bottom'?.29:0
    return stagger('draw',1,(alarm?.39:.86-start)*motion?.duration,0,start*motion?.duration)
  }
  if(['scan','skip','reverse','double','gift'].includes(type)){
    return stagger('play',1,(type==='scan'?.39:.64)*motion?.duration,0)
  }
}

export function soundScene(play,{old,g,event,tone,motion}){
  const physical=action(old,g,event,motion)
  if(physical)play(...physical)
  if(!tone||physical&&(tone===physical[0]||tone==='play'||tone==='flip'||
    tone==='reveal'&&physical[0]==='deal'))return
  play(tone)
}
