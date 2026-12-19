// Public constants shared across the room validator and the two clients.
// Gifts are purely decorative. They never transfer a balance or a card.
export const gifts=[
  ['flower','送花','#ffdfeb'],['tomato','扔番茄','#ffddcf'],['egg','扔鸡蛋','#ffefb4'],
  ['toast','碰杯','#ffe5b0'],['highfive','击掌','#caf3e6'],['coin','撒金币','#e3dbff']
]
export const giftKind=kind=>gifts.some(([key])=>key===kind)
export const reactionCooldown=1800
