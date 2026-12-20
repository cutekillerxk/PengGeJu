import {send} from '../room-protocol.js'
import {giftKind} from '../reaction-types.js'
import {persona} from '../bot-traits.js'

// One short-lived response per table. It only knows public identities and
// the directed gesture. Never schedule a reply based on cards or choices.
const replies=new WeakMap()

export function scheduleReply(room,request,sender,now){
  if(!giftKind(request.kind)||sender.bot||room.gameId==='spy'||!room.game||room.game.phase==='ended')return
  const target=room.players.find(p=>p.id===request.targetId&&p.bot)
  if(!target||!room.seats.has(target.id)||!room.seats.has(sender.id))return
  const last=replies.get(room)
  if(last&&last.serial===room.serial&&now-last.at<4500)return
  const trait=persona(target)
  const tease=request.kind==='egg'||request.kind==='tomato'
  replies.set(room,{at:now,due:now+trait.delay,serial:room.serial,id:target.id,targetId:sender.id,
    kind:tease?trait.tease:trait.thanks})
}

export function flushReply(room,now){
  const reply=replies.get(room)
  if(!reply||!reply.due||reply.due>now)return
  const delay=now-reply.due
  reply.due=0
  const {serial,kind,id,targetId}=reply
  if(delay>850||room.serial!==serial||!room.game||room.game.phase==='ended'||room.gameId==='spy'||
    !room.players.some(p=>p.id===id&&p.bot)||!room.players.some(p=>p.id===targetId&&p.client)||
    !room.seats.has(id)||!room.seats.has(targetId))return
  for(const p of room.players)send(p.client,{type:'react',kind,id,targetId})
  return {kind,id,targetId}
}
