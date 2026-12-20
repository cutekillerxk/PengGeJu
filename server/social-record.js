// Only completed public exchanges contribute. Neither pending invitations nor
// account identifiers belong in a recap. Keep the same lifetime as the room.
const labels={
  pairedToast:['最佳酒友','碰杯'],
  pairedFive:['默契搭档','击掌'],
  joinedToast:['全场气氛组','一起干杯'],
  counter:['最佳损友','上演反击'],
  ovation:['捧场王','撒花或致敬']
}

export function recordExchange(room,msg){
  const kind=msg.counter&&['egg','tomato'].includes(msg.kind)?'counter':
    ['confetti','salute'].includes(msg.kind)?'ovation':msg.kind
  if(!Object.hasOwn(labels,kind))return
  const person=id=>room.players.find(p=>p.id===id&&!p.bot)
  const a=person(msg.id),b=person(msg.targetId)
  if(!a||!b||a===b)return
  const list=kind==='ovation'?[a]:[a,b].sort((x,y)=>x.id<y.id?-1:1)
  const key=JSON.stringify([kind,...list.map(p=>p.id)])
  const rows=room.socialLedger??=new Map()
  const entry=rows.get(key)
  if(!entry&&rows.size>=256)return
  rows.set(key,{kind,n:(entry?.n||0)+1,people:list.map(({name,avatar})=>({name,avatar}))})
}

export function exchangeHighlights(room){
  const best=new Map()
  for(const row of room.socialLedger?.values()||[]){
    if(!Object.hasOwn(labels,row.kind)||row.n<1||row.n<=(best.get(row.kind)?.n||0))continue
    best.set(row.kind,row)
  }
  return [...best.values()].sort((a,b)=>b.n-a.n).slice(0,3).map(({kind,n,people})=>{
    const [title,action]=labels[kind]
    return {title,caption:people.map(p=>p.name).join(' 和 ')+' '+action+' '+n+' 次',avatars:people.map(p=>p.avatar)}
  })
}
