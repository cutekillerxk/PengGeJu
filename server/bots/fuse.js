// Seat order, the two teammates' cards and their shared scan are the only
// inputs. Never inspect the deck or reconstruct another team's hand.
export function fuseAction(g,id,random=Math.random){
  const move=(type,extra={})=>({type,seq:g.seq,...extra})
  if(g.phase==='rescue'){
    if(g.rescuerId!==id)return null
    return move(g.canRescue?'rescue':'decline')
  }
  if(g.phase==='ended'||g.turnId!==id)return null
  const easy=g.botLevel==='easy',hard=g.botLevel==='hard'
  const alive=g.players.filter(p=>p.alive)
  const index=alive.findIndex(p=>p.id===g.drawId)
  if(index<0)return null
  const next=sign=>alive[(index+alive.length+sign*g.direction)%alive.length]
  const friendly=next(1).team===g.team
  if(g.phase==='route'){
    // On the first of two draws it is our team that draws immediately.
    const ours=g.remaining>1||friendly
    const chance=easy?.35:hard?1:.72
    const slot=!ours&&random()<chance?'front':random()<.7?'back':'middle'
    return move('route',{slot})
  }
  if(g.toolsUsed>=2)return move('draw')
  const has=card=>g.hand.includes(card)
  const hot=g.peek[0]==='alarm'||g.deckCount===g.danger
  const risk=g.danger/g.deckCount
  const canAttack=!friendly&&g.remaining===1&&has('double')
  if(hot){
    if(canAttack)return move('double')
    if(has('reverse')&&next(-1).team!==g.team)return move('reverse')
    if(!friendly&&has('skip'))return move('skip')
    if(has('bottom')&&g.deckCount>g.peek.length&&risk<1)return move('bottom')
    if(has('shuffle')&&risk<1)return move('shuffle')
    if(has('skip'))return move('skip')
    if(has('reverse'))return move('reverse')
    return move('draw')
  }
  if(!g.peek.length&&has('scan')&&(!easy||random()<.45))return move('scan')
  if(hard&&canAttack&&g.peek[1]==='alarm'&&g.peek[0]!=='kit')return move('double')
  if(!easy&&has('gift')&&alive.some(p=>p.id===g.partnerId)){
    const card=['kit','skip','reverse','scan','bottom','shuffle'].find(c=>
      !g.partnerHand.includes(c)&&g.hand.indexOf(c)!==g.hand.lastIndexOf(c))
    if(card)return move('gift',{card})
  }
  if(!g.peek.length&&!easy&&risk>(has('kit')?.55:.25)){
    if(canAttack)return move('double')
    if(hard&&!friendly&&has('skip'))return move('skip')
    if(hard&&has('reverse')&&next(-1).team!==g.team)return move('reverse')
  }
  return move('draw')
}
