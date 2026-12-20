import {requireValid,send} from './room-protocol.js'
import {canSpectateReact,nudgeCooldown,nudgeTarget,spectatorCooldown,spectatorKinds} from './reaction-types.js'

// These effects never enter a snapshot, replay, score, or rematch.
const lastNudge=new WeakMap()
const sentAt=new WeakMap()
const receivedAt=new WeakMap()
const reactions=new WeakMap()
const chorusWindow=4000

export function nudge(room,player,request,now){
  const {serial,decision,game}=room
  requireValid(request.serial===serial && request.decision===decision,'回合已更新')
  const target=nudgeTarget(room,player.id,now)
  requireValid(target && target.id===request.targetId,'现在无法提醒这位玩家')
  // Playing a tool in Fuse changes the decision but keeps the same draw.
  const turn=room.gameId==='fuse'?game.turn:decision
  const previous=lastNudge.get(room)
  requireValid(previous?.serial!==serial || previous.turn!==turn,'这回合已经提醒过了')
  requireValid(now-(sentAt.get(player)??-Infinity)>=nudgeCooldown &&
    now-(receivedAt.get(target)??-Infinity)>=nudgeCooldown,'稍等一下再提醒吧')
  lastNudge.set(room,{serial,turn})
  sentAt.set(player,now)
  receivedAt.set(target,now)
  const message={type:'nudge',serial,decision,id:player.id,targetId:target.id}
  send(target.client,message)
  send(player.client,message)
}

export function canWatchCheer(room,player){
  if(!canSpectateReact(room)||room.seats.has(player.id)||player.bot||player.client?.readyState!==1)return false
  // A person who left a seat and rejoined may still know private cards.
  return !player.uid || !room.match?.uids || ![...room.match.uids.values()].includes(player.uid)
}

export function checkSpectator(room,player,request,now){
  requireValid(request.type==='react' && spectatorKinds.includes(request.kind) &&
    request.targetId==null && !request.offer && canWatchCheer(room,player),'观战中，仅能在指定阶段为全桌加油')
  requireValid(request.serial===room.serial && room.game.deadline>now,'牌局已更新')
  requireValid(player.lastReact==null || now-player.lastReact>=spectatorCooldown,'稍等一下再加油吧')
}

// Only ordinary human gestures can join a chorus. Do not retime a person's
// first gesture if they tap again, or they could sustain a chorus alone.
export function chorusCount(room,player,kind,targetId,now){
  if(player.bot || (room.game && room.game.phase!=='ended' && !canSpectateReact(room)))return 0
  const phase=room.game?.phase??'lobby'
  const scope=[room.serial,room.gameId,phase,room.game?.round].join(':')
  const recent=(reactions.get(room)??[]).filter(r=>r.scope===scope && now-r.at<chorusWindow)
  const matching=recent.filter(r=>r.kind===kind && r.targetId===targetId)
  const id=player.uid||player.id
  if(matching.some(r=>r.id===id))return 0
  recent.push({scope,kind,targetId,id,at:now})
  reactions.set(room,recent)
  return matching.length+1
}
