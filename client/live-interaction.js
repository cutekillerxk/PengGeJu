import {canSpectateReact, nudgeTarget, nudgeCooldown, spectatorKinds} from '../server/reaction-types.js'

// Only a public action can become a suggestion. Do not inspect the viewer’s
// hand, team messages, guesses, individual survey choices or vote targets.
export function publicPlay(id,g) {
  if(!g||g.voided||g.expired||g.phase==='ended'||id==='spy')return
  const {type,id:actor}=g.lastEvent||{}
  if((typeof ENABLE_DDZ==='undefined'||ENABLE_DDZ)&&id==='ddz'&&g.lead?.cards?.length){
    const label=g.lead.type==='rocket'?'王炸':g.lead.type==='bomb'?'炸弹':'出牌'
    return {id:g.lead.id,label}
  }
  if((typeof ENABLE_DICE==='undefined'||ENABLE_DICE)&&id==='dice'){
    if(g.phase==='show'&&g.result)return {id:g.result.winnerId,label:'开盅胜出'}
    if(g.phase==='bid'&&g.bid)return {id:g.bid.id,label:'叫点'}
  }
  if((typeof ENABLE_SKETCH==='undefined'||ENABLE_SKETCH)&&id==='sketch'){
    if(g.phase==='result')return {id:g.turnId,label:'这幅画'}
    const first=g.players?.find(p=>p.solved&&p.gain===3)
    if(g.phase==='draw'&&first)return {id:first.id,label:'率先猜中'}
  }
  if((typeof ENABLE_SYNC==='undefined'||ENABLE_SYNC)&&id==='sync'&&g.phase==='result'){
    if(g.result?.votes>1&&g.result.counts.includes(g.result.votes))return {id:null,label:'全员默契'}
  }
  if((typeof ENABLE_POKER==='undefined'||ENABLE_POKER)&&id==='poker'){
    if(['allIn','raise','call'].includes(type)&&g.players?.some(p=>p.id===actor&&p.allIn))return {id:actor,label:'全下'}
    if(type==='raise'||type==='allIn')return {id:actor,label:type==='raise'?'加注':'全下'}
  }
  if((typeof ENABLE_UNO==='undefined'||ENABLE_UNO)&&id==='uno'&&['play','challenge','catch','uno'].includes(type))
    return {id:actor,label:({challenge:'质疑',catch:'抓漏报',uno:'报牌'})[type]||'出牌'}
  if((typeof ENABLE_FUSE==='undefined'||ENABLE_FUSE)&&id==='fuse'&&['play','save','rescue','gift'].includes(type))
    return {id:actor,label:({save:'拆弹',rescue:'救援',gift:'送牌'})[type]||'出牌'}
}

export function spectating(s) {
  const {room,session}=s
  return !!(room.game&&room.game.phase!=='ended'&&!room.players.find(p=>p.id===session.id)?.playing)
}

export function canCheer(s) {
  return s.room.canCheer===true&&canSpectateReact(s.room)
}

export function clearLive(s){
  s.recent=null
  s.echo=null
  s.reminder=null
}

export function liveChange(s,prev,room,now,mute){
  const g=room.game,old=prev?.game
  if(mute||s.quiet||!prev||prev.code!==room.code||prev.gameId!==room.gameId||
      prev.serial!==room.serial||!!g!==!!old||g?.round!==old?.round||g?.redeals!==old?.redeals){
    clearLive(s)
    return
  }
  if(g?.phase!==old?.phase)s.echo=null
  if(!g)return
  if(g.decision!==old.decision)s.reminder=null
  const play=publicPlay(room.gameId,g)
  if(!play){s.recent=null;return}
  const before=publicPlay(prev.gameId,old)
  if(play.id!==before?.id||play.label!==before?.label)
    s.recent={...play,until:now+6500}
}

export function recentPlay(s,now){
  const play=s.recent
  if(!play||s.quiet||play.until<=now||play.id===s.session.id)return
  if(!play.id)return play
  const p=s.room.players.find(p=>p.id===play.id&&p.playing&&p.online!==false)
  if(p)return {...play,target:p}
}

// A single, disposable slot in the existing header. Never direct a
// spectator’s encouragement to a player or echo a bot’s expression.
export function rememberEcho(s,msg,now){
  if(s.quiet||msg.id===s.session.id){s.echo=null;return}
  if(!canSpectateReact(s.room)||!['nice','clap','cheer','laugh','shock'].includes(msg.kind)||msg.targetId===s.session.id||
    !s.room.players.some(p=>p.id===msg.id&&!p.bot))return
  if(spectating(s)&&(msg.targetId!=null||!spectatorKinds.includes(msg.kind)))return
  s.echo={kind:msg.kind,targetId:msg.targetId,until:now+3600}
}

export function echoPrompt(s,now){
  const e=s.echo
  if(!e||now>=e.until||s.quiet||s.room.game?.voided||!s.room.game)return
  const target=e.targetId!=null&&s.room.players.find(p=>p.id===e.targetId&&p.online!==false)
  if(e.targetId!=null&&!target)return
  const word={nice:'赞',cheer:'加油',laugh:'笑',shock:'震惊',clap:'鼓掌'}[e.kind]
  return {echo:true,target,kind:e.kind,label:'一起'+word+(target?' '+target.name:'')}
}

export function reminderTarget(s,now){
  if(s.quiet||now-(s.lastNudge??-Infinity)<nudgeCooldown)return null
  return nudgeTarget(s.room,s.session.id,now+(s.skew||0))
}

export function receiveNudge(s,msg,now){
  const g=s.room?.game,me=s.session?.id
  const race=(typeof ENABLE_TIANJI==='undefined'||ENABLE_TIANJI)&&s.room?.gameId==='tianji'
  if(!g||!me||s.quiet||g.phase==='ended'||msg.serial!==s.room.serial||
    msg.decision!==g.decision||me!==msg.targetId&&me!==msg.id||
    g.deadline<=now+(s.skew||0)+(race?0:3000))return
  if(race){
    if(g.phase!=='show'||g.players.find(p=>p.id===msg.targetId)?.lanes?.length!==g.revealed||
      g.players.find(p=>p.id===msg.id)?.lanes?.length!==g.revealed+1)return
  }else if(g.turnId!==msg.targetId)return
  const sent=msg.id===me
  const friend=s.room.players.find(p=>p.id===(sent?msg.targetId:msg.id)&&!p.bot&&p.playing)
  if(!friend)return
  if(sent&&!race)s.lastNudge=now
  s.reminder={name:friend.name,avatar:friend.avatar,sent,until:now+2100,...(race?{race:true}:{})}
  return s.reminder
}
