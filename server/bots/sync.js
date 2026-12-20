import { randomInt } from 'node:crypto'

// A bot has no access to other votes or to the unrevealed question list.
// Share a mild preference per question so the simulated crowd has a trend.
export function syncAction(view,id) {
  const {phase,round,question,options,mine,botLevel}=view
  const seat=view.players.find(p=>p.id===id)
  if(!seat||seat.done||phase==='ended'||!mine)return null
  if(phase==='result')return {type:phase,round}
  const n=options.length
  const trend=[...question].reduce((s,ch)=>s+ch.codePointAt(0),0)%n
  const roll=randomInt(100)
  const favorite=phase==='answer'?36:botLevel==='easy'?0:botLevel==='hard'?60:30
  const index=roll<favorite?trend:
    phase==='predict'&&roll<favorite+24?mine.answer:randomInt(n)
  return {type:phase,round,index}
}
