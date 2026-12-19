import {randomInt} from 'node:crypto'

// Seat opposite partners. Ignore a stale layout when players leave or arrive.
export function teamsFor(room,players) {
  const ids=players.map(p=>p.id)
  if(ids.length%2||ids.length<4)return {}
  const order=room.fuseOrder
  const list=order?.length===ids.length && ids.every(id=>order.includes(id)) ? order : ids
  return Object.fromEntries(list.map((id,i)=>[id,1+(i%(list.length/2))]))
}

export function assignTeams(room,players,request) {
  const ids=players.map(p=>p.id)
  if(ids.length<4||ids.length%2)throw Error('需 4 至 10 位玩家，每两人一组')
  if(request.random===true) {
    for(let i=ids.length-1;i>0;i--){
      const j=randomInt(i+1)
      ;[ids[i],ids[j]]=[ids[j],ids[i]]
    }
    room.fuseOrder=ids
    return
  }
  const {order}=request
  if(!Array.isArray(order)||order.length!==ids.length||!ids.every(id=>order.includes(id)))throw Error('上桌人员已变化，请重新分组')
  room.fuseOrder=[...order]
}
