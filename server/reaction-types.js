// Public constants shared across the room validator and the two clients.
// Gifts are purely decorative. They never transfer a balance or a card.
export const gifts=[
  ['flower','送花','#ffdfeb'],['tomato','扔番茄','#ffddcf'],['egg','扔鸡蛋','#ffefb4'],
  ['toast','碰杯','#ffe5b0'],['highfive','击掌','#caf3e6'],['coin','撒金币','#e3dbff'],
  ['salute','敬礼','#cfedff'],['confetti','撒花','#ffd9f9']
]
export const giftKind=kind=>gifts.some(([key])=>key===kind)
export const reactionCooldown=1800
export const spectatorCooldown=5000
export const spectatorKinds=['cheer','nice','clap']
export const nudgeCooldown=20000
export const nudgeWait=8000
export const nudgeGuard=3000

// Use public phases shared by the server and the phone. Keep new games,
// simultaneous decisions and private prompts closed unless explicitly safe.
function regularTurn({gameId,game},includeBids=false){
  const phase=game?.phase
  if((typeof ENABLE_POKER==='undefined'||ENABLE_POKER)&&gameId==='poker')return ['preflop','flop','turn','river'].includes(phase)
  if((typeof ENABLE_DDZ==='undefined'||ENABLE_DDZ)&&gameId==='ddz')return phase==='play'||includeBids&&phase==='bid'
  if((typeof ENABLE_UNO==='undefined'||ENABLE_UNO)&&gameId==='uno')return phase==='play'
  if((typeof ENABLE_FUSE==='undefined'||ENABLE_FUSE)&&gameId==='fuse')return phase==='play'
  if((typeof ENABLE_DICE==='undefined'||ENABLE_DICE)&&gameId==='dice')return phase==='bid'
  return false
}

// Lobby and end-of-game reactions use the existing full menu for everyone.
export function canSpectateReact(room){
  if(!room.game||room.game.voided)return false
  if((typeof ENABLE_DICE==='undefined'||ENABLE_DICE)&&room.gameId==='dice'&&['show','uncup'].includes(room.game.phase))return true
  if((typeof ENABLE_TIANJI==='undefined'||ENABLE_TIANJI)&&room.gameId==='tianji')return room.game.phase==='show'
  if((typeof ENABLE_SKETCH==='undefined'||ENABLE_SKETCH)&&room.gameId==='sketch')return room.game.phase==='result'
  if((typeof ENABLE_SYNC==='undefined'||ENABLE_SYNC)&&room.gameId==='sync')return room.game.phase==='result'
  return regularTurn(room)
}

export function nudgeTarget(room,meId,now){
  const g=room.game
  if(!g||g.voided||g.turnId===meId||!regularTurn(room,true))return null
  // Extensions increase both values, so the original start time is stable.
  if(!(g.deadline-now>nudgeGuard && now-(g.deadline-g.clockMs)>=nudgeWait))return null
  const seated=id=>room.players.find(p=>p.id===id&&!p.bot&&
    (room.seats ? room.seats.has(id)&&p.client?.readyState===1 : p.playing&&p.online))
  const mine=g.players?.find(p=>p.id===meId)
  if(!seated(meId)||mine?.folded||mine?.alive===false)return null
  return seated(g.turnId)??null
}

// A short simultaneous reveal has no single turn owner. Never inspect hands.
export function raceNudgeTarget(room,meId,targetId,now){
  const g=room.game
  const cups=(typeof ENABLE_DICE==='undefined'||ENABLE_DICE)&&room.gameId==='dice'&&g?.phase==='uncup'
  const lanes=(typeof ENABLE_TIANJI==='undefined'||ENABLE_TIANJI)&&room.gameId==='tianji'&&g?.phase==='show'
  if(!(cups||lanes)||g.voided||meId===targetId||
    !(g.deadline-now>1000&&now-(g.deadline-g.clockMs)>=1100))return null
  const seated=id=>room.players.find(p=>p.id===id&&!p.bot&&
    (room.seats ? room.seats.has(id)&&p.client?.readyState===1 : p.playing&&p.online))
  const me=g.players.find(p=>p.id===meId),target=g.players.find(p=>p.id===targetId)
  if(!seated(meId)||!me||!target)return null
  if(cups ? !me.opened||target.opened :
    me.lanes?.length!==g.revealed+1||target.lanes?.length!==g.revealed)return null
  return seated(targetId)??null
}

export const offerDuration=7500
export const responseCooldown=1200
export const replies={
  __proto__:null,
  toast:['pairedToast','回应碰杯','碰杯'],
  highfive:['pairedFive','回应击掌','击掌'],
  egg:['egg','反击鸡蛋','反击'],
  tomato:['tomato','反击番茄','反击'],
  roundToast:['joinedToast','加入干杯','干杯']
}
export const socialKind=kind=>giftKind(kind)||['roundToast','pairedToast','pairedFive','joinedToast'].includes(kind)
