import {randomBytes} from 'node:crypto'
import {requireValid,send} from './room-protocol.js'
import {giftKind,offerDuration,reactionCooldown,replies,responseCooldown} from './reaction-types.js'
import {recordExchange} from './social-record.js'
import {checkSpectator,chorusCount,nudge} from './live-social.js'
import {persona} from './bot-traits.js'
import {scheduleReply} from './bots/personality.js'

const presets=new Set(['clap','nice','laugh','think','wow','cheer','legend','monster','sweat','lucky','mercy','brave',
  'smirk','shock','blank','cry'])
// Tickets and transport identities are deliberately absent from snapshots,
// public views, replay events and the paired display.
const pending=new WeakMap()
const lastResponse=new WeakMap()
const active=room=>room.game&&room.game.phase!=='ended'
const voting=room=>room.gameId==='spy'&&room.game?.phase==='vote'
const canRespond=(room,p)=>!!p&&(p.client||p.bot)&&(!active(room)||room.seats.has(p.id)&&
  (room.gameId!=='spy'||room.game.players.some(q=>q.id===p.id&&q.alive)))
const scope=room=>[room.serial,room.gameId,!room.game?'lobby':active(room)?'live':'ended',
  room.gameId==='spy'?room.game?.round:0,room.gameId==='spy'?room.game?.retry:0].join(':')

function collect(room,now){
  const queue=pending.get(room)
  if(!queue)return []
  const key=scope(room)
  const open=voting(room)?[]:queue.filter(o=>
    o.key===key && now<o.expires && !room.restoreAt &&
    room.players.includes(o.from) && room.players.includes(o.to) &&
    o.from.client===o.source && o.to.client===o.recipient &&
    canRespond(room,o.from) && canRespond(room,o.to))
  if(open.length)pending.set(room,open)
  else pending.delete(room)
  return open
}

function publish(room,screens,msg){
  for(const p of room.players)send(p.client,msg)
  if(msg.chorus||msg.spectator)screens.react(room,msg.kind,msg.id,msg.targetId,msg)
  else screens.react(room,msg.kind,msg.id,msg.targetId)
  recordExchange(room,msg)
}

function gesture(room,screens,player,kind,targetId,now,spectator=false,ack=false){
  const msg={type:'react',kind,id:player.id,targetId}
  if(spectator)msg.spectator=true
  else if(ack===true&&(kind==='nice'||kind==='clap'))msg.ack=true
  if(presets.has(kind)){
    const count=chorusCount(room,player,kind,targetId,now)
    if(count>=2){msg.chorus=true;msg.count=count}
  }
  player.lastReact=now
  publish(room,screens,msg)
}

function invite(room,player,kind,targets,now,queue){
  const key=scope(room),count={n:1}
  let stagger=0
  for(const to of targets){
    if(to.bot&&(room.gameId==='spy'||!active(room)))continue
    const ticket=randomBytes(12).toString('hex')
    const botAt=to.bot?now+persona(to).delay+stagger:null
    if(to.bot)stagger+=210
    queue.push({key,ticket,kind,from:player,to,source:player.client,recipient:to.client,
      expires:now+offerDuration,botAt,count})
    if(!to.bot)send(to.client,{type:'reactOffer',serial:room.serial,id:player.id,kind,ticket,expires:now+offerDuration})
  }
  if(queue.length)pending.set(room,queue)
}

function answer(room,screens,queue,o,now){
  queue.splice(queue.indexOf(o),1)
  lastResponse.set(o.to,now)
  const kind=replies[o.kind][0]
  const msg={type:'react',kind,id:o.to.id,targetId:o.from.id}
  if(kind==='joinedToast')msg.count=++o.count.n
  if(kind==='egg'||kind==='tomato')msg.counter=true
  publish(room,screens,msg)
}

export function handleReaction(room,player,request,now,screens){
  if(request.type==='nudge')return nudge(room,player,request,now)
  const {kind,targetId}=request
  const reply=request.type==='reactReply',round=kind==='roundToast',gift=giftKind(kind)
  requireValid(reply||gift||round||presets.has(kind),'请选择互动表情')
  if(active(room)&&!room.seats.has(player.id)){
    checkSpectator(room,player,request,now)
    return gesture(room,screens,player,kind,null,now,true)
  }
  requireValid(canRespond(room,player),'出局后请安静观战')
  if(reply||round||gift)requireValid(!voting(room),'投票期间不能发送道具')
  if(reply||round||request.offer===true||request.serial!==undefined)requireValid(request.serial===room.serial,'牌桌已更新')
  const queue=collect(room,now)
  if(reply){
    // Kind and target come only from the single-use server record.
    const o=queue.find(o=>o.to===player && o.ticket===request.ticket)
    requireValid(o,'互动邀请已失效')
    requireValid(now-(lastResponse.get(player)??-Infinity)>=responseCooldown,'稍等一下再回应吧')
    return answer(room,screens,queue,o,now)
  }
  if(gift)requireValid(typeof targetId==='string'&&targetId!==player.id,'请点其他玩家的头像发送道具')
  if(round)requireValid(targetId==null,'全桌干杯无需指定玩家')
  const target=room.players.find(p=>p.id===targetId)
  requireValid(targetId==null||target&&(!active(room)||room.seats.has(target.id)),'该玩家已离开座位')
  requireValid(player.lastReact==null||now-player.lastReact>=reactionCooldown,'稍等一下再发吧')
  const responding=p=>p!==player&&canRespond(room,p)
  const recipients=round?room.players.filter(responding):gift&&responding(target)?[target]:[]
  if(round){
    requireValid(!queue.some(o=>o.kind==='roundToast'),'已经有人发起干杯啦')
    requireValid(recipients.some(p=>!p.bot||active(room)&&room.gameId!=='spy'),'等朋友入座后再发起干杯')
  }
  gesture(room,screens,player,kind,targetId??null,now,false,request.ack)
  // Clients without the new action use the original one-way protocol.
  if(round||request.offer===true&&replies[kind])invite(room,player,kind,recipients,now,queue)
  else scheduleReply(room,request,player,now)
}

export function flushReactions(room,now,screens){
  if(!pending.has(room))return
  const queue=collect(room,now)
  for(const o of [...queue]){
    if(o.botAt==null||o.botAt>now)continue
    if(now-o.botAt>900){queue.splice(queue.indexOf(o),1);continue}
    if(now-(lastResponse.get(o.to)??-Infinity)>=responseCooldown)answer(room,screens,queue,o,now)
  }
}
