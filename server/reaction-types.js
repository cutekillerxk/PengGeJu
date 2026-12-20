// Public constants shared across the room validator and the two clients.
// Gifts are purely decorative. They never transfer a balance or a card.
export const gifts=[
  ['flower','送花','#ffdfeb'],['tomato','扔番茄','#ffddcf'],['egg','扔鸡蛋','#ffefb4'],
  ['toast','碰杯','#ffe5b0'],['highfive','击掌','#caf3e6'],['coin','撒金币','#e3dbff'],
  ['salute','敬礼','#cfedff'],['confetti','撒花','#ffd9f9']
]
export const giftKind=kind=>gifts.some(([key])=>key===kind)
export const reactionCooldown=1800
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
