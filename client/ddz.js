import { springEffect, trickEffect } from './fx-ddz.js'
import { classify, beats } from '../server/games/ddz-combo.js'
import { ink, yellow, white } from './draw.js'
import { dealAt, path, slide, paintCard, selectionLift } from './physical.js'

const paper = '#fffbee'
const mint = '#a1f3d7'
const dark = '#073d39'
const gold = '#ffe08c'
const red = '#d5293e'
const cx = (x, min, max) => Math.max(min, Math.min(max, x))
const signed = n => n > 0 ? '+' + n : String(n)
const face = c => ({ 11:'J', 12:'Q', 13:'K', 14:'A', 15:'2', 16:'小王', 17:'大王' })[c.rank] || String(c.rank)
const title = c => (({ '♠':'黑桃', '♣':'梅花', '♦':'方块', '♥':'红桃' })[c.suit] || '') + face(c)
const person = (room, id) => room.players.find(p => p.id === id)

// A truncated sign, score or multiplier can change the meaning of the result.
function numeric(ui,label,x,y,size,color,align,space) {
  ui.ctx.font = 'bold '+size+'px "PingFang SC", "Microsoft YaHei", sans-serif'
  const scale = Math.min(1,space/ui.ctx.measureText(label).width)
  ui.text(label,x,y,size*scale,color,800,align)
}

function wash(ctx, y, h, ...colors) {
  const grad = ctx.createLinearGradient(0, y, 0, y + h)
  colors.forEach((c, i) => grad.addColorStop(i / (colors.length - 1), c))
  return grad
}

// The hills sit behind a curved brass rail. All art is drawn at screen resolution.
function scenery(ui, w, h, horizon) {
  if(ui.themeSky?.(w,h,horizon))return
  const { ctx:c, line, box, dot, path } = ui
  const r = Math.min(24, h * .06)
  c.save()
  path(1.5, 1.5, w - 3, h - 3, r)
  c.clip()
  c.fillStyle = wash(c, 0, horizon, '#ffb575', '#ffe4ad', '#fff0ba')
  c.fillRect(0, 0, w, h)
  dot(w * .68, horizon * .46, horizon * .31, '#fff1b990')
  dot(w * .68, horizon * .46, horizon * .23, '#fff4c6')
  for (let j = 0; j < 3; j++) {
    let points = [-1, horizon * 1.6]
    for (let i = 0; i <= 24; i++) {
      const v = .65 + j * .125 + .12 * Math.sin(i * 1.34 + j * 5) + .1 * Math.cos(i * 2.16 - j)
      points.push(w * i / 24, v * horizon)
    }
    points.push(w, horizon * 1.6)
    line(points, null, 0, ['#e99869','#c57553','#874e45'][j])
  }
  for (const [x, y, size] of [[.19,.46,.21],[.64,.59,.24],[.57,.27,.1]]) {
    const len = w * size
    box(w * x, horizon * y, len, 3, 2, '#fff0bd', null)
    box(w * x + len * .2, horizon * y + 6, len * .47, 2, 1, '#fff0bd', null)
  }
  for (const k of [1, -1]) {
    c.save()
    c.translate(k > 0 ? 0 : w, 0)
    c.scale(k, 1)
    const l = Math.min(w * .31, horizon * 1.46)
    line([0, 0, 0, 13, l * .39, 7, l * .54, 8, l, -1], null, 0, '#714235')
    for (const [x,y] of [[.45, .12],[.22, .17],[.79,.07],[.62,.1],[.1,.09]]) {
      dot(l * x, horizon * y, horizon * .09, '#da5945')
      dot(l * x + 5, horizon * y - 3, horizon * .09, '#ef7250')
    }
    c.restore()
  }
  if (w>520) {
    for (const [x,y,k] of [[.288,.3,1],[.305,.42,.64],[.273,.43,.54]]) {
      c.save()
      c.translate(w*x,horizon*y)
      c.scale(k,k)
      c.beginPath()
      c.moveTo(-7,-3)
      c.quadraticCurveTo(-2,-3,0,1)
      c.quadraticCurveTo(3,-3,7,-2)
      c.lineWidth=1.7
      c.strokeStyle='#96533d'
      c.stroke()
      c.restore()
    }
  }
  for (const [dy,fill] of [[0,ink],[2,'#ae582e'],[5,'#ffe692'],[9,ink],[11,wash(c,horizon,h - horizon,'#208772','#116653','#07483f')]]) {
    c.beginPath()
    c.moveTo(0, horizon * 1.18 + dy)
    c.quadraticCurveTo(w / 2, horizon * .38 + dy, w, horizon * 1.18 + dy)
    c.lineTo(w, h)
    c.lineTo(0, h)
    c.closePath()
    c.fillStyle = fill
    c.fill()
  }
  const feltTop = horizon*.84+19
  if(h > 290 && feltTop < h*.52) {
    c.strokeStyle='#ffefb422'
    c.lineWidth=1
    c.beginPath()
    c.ellipse(w/2, (h+feltTop)/2, w*.46, (h-feltTop)/2, 0,0,Math.PI*2)
    c.stroke()
    for (const side of [-1,1]) {
      const x=w/2+side*w*.46, y=(h+feltTop)/2
      pip(c, '♦',x,y,14,'#ffe5a04d')
    }
  }
  for (const k of [1, -1]) {
    // Alternating half-moons form a small wave pattern on the felt.
    for (let i = 0; i < 5; i++) {
      for (let j = 0; j < 3 + i; j++) {
        const x = (i % 2 ? 0 : 14) + j * 28
        for (const r of [8, 13]) {
          c.beginPath()
          c.arc(k === 1 ? x : w - x, h - 73 + i * 15, r, Math.PI, 2 * Math.PI)
          c.strokeStyle = '#a3e2bd19'
          c.lineWidth = 1.2
          c.stroke()
        }
      }
    }
  }
  c.restore()
  box(1.5, 1.5, w - 3, h - 3, r, null, ink, 2.5)
}

function crown(ui, x, y, size, fill) {
  const { ctx:c, line, dot } = ui
  c.save()
  c.translate(x, y)
  c.scale(size / 24, size / 24)
  line([-9,7,-12,-6,-5,0,0,-9,5,0,12,-6,9,7], ink, 1.6, fill)
  line([-8,4,8,4], '#ef9541', 2)
  dot(0,.5,1.9,red)
  c.restore()
}

// Vector pips are stable across fonts, including Android emoji fallback.
function pip(c, suit, x, y, d, fill) {
  c.save()
  c.translate(x, y)
  c.scale(d,d)
  c.beginPath()
  if (suit === '♦') {
    c.moveTo(0,-.57)
    c.lineTo(.43,0)
    c.lineTo(0,.57)
    c.lineTo(-.43,0)
  } else {
    if (suit === '♣') {
      for (const [px,py] of [[0,-.25],[-.23,.025],[.23,.025]]) {
        c.moveTo(px + .265,py)
        c.arc(px,py,.265,0,Math.PI*2)
      }
    } else {
      const k = suit === '♥' ? 1 : -1
      c.moveTo(0,.48*k)
      c.bezierCurveTo(-1,-.2*k,-.28,-.71*k,0,-.34*k)
      c.bezierCurveTo(.28,-.71*k,1,-.2*k,0,.48*k)
    }
    if (suit !== '♥') {
      c.moveTo(0,-.14)
      c.lineTo(.19,.45)
      c.lineTo(-.19,.45)
    }
  }
  c.closePath()
  c.fillStyle=fill
  c.fill()
  c.restore()
}

function card(ui, value, x, y, w, h, gap, up = false, stacked = false, display = false) {
  const { box, text, ctx:c } = ui
  const corner = cx(w / 9, 3, 8)
  box(x, y + 2, w, h, corner, '#092e31a0', null)
  box(x, y, w, h, corner, up ? '#fff3b9' : '#fffdf6', up ? '#ffb926' : '#172c40', up ? 2.4 : 1.3)
  if (!value) {
    if(ui.themeBack?.(x,y,w,h,corner))return
    box(x+2, y+2, w-4, h-4, corner-1, ui.backColor||'#c54639', null)
    box(x+4, y+4, w-8, h-8, corner-2, null, gold, .75)
    pip(c, '♦', x+w/2, y+h/2, w*.43, gold)
    pip(c, '♦', x+w/2, y+h/2, w*.18, ui.backColor||'#c54639')
    return
  }
  const color = ['♥','♦'].includes(value.suit) || value.rank === 17 ? red : ink
  const full = gap >= w - 1 && !stacked && (display || w < 42)
  const col = full ? w : Math.min(gap, w * .54)
  const mid = x + col / 2 + (full ? 0 : 1)
  const n = Math.min(col * 1.19, h * (stacked ? .31 : .40), 35)
  const rank = face(value)
  const joker = value.rank > 15
  const font = Math.min(n, rank === '10' ? col * .79 : n)
  const ty = y + (full ? h * .30 : n * .65 + 1)
  if (joker) {
    const sz = Math.min(n*.78, col*.9)
    text(rank[0], mid, ty, sz, color, 900, 'center')
    text('王', mid, ty + sz * 1.08, sz, color, 900, 'center')
  } else {
    text(rank, mid, ty, font, color, 900, 'center', null, .2)
    pip(c, value.suit, mid, full ? y + h * .73 : ty + n * .91, n * .62, color)
  }
  if (!full && gap > w * .76 && h > 50) {
    if (joker) crown(ui,x+w*.68,y+h*.71,w*.42,yellow)
    else if (stacked || gap < w*.95) {
      pip(c,value.suit,x+w*.70,y+h*.70,w*.37,color+'40')
    } else if (h>89) {
      // Mirrored corner rank keeps small sets readable even for a right-hand grip.
      c.save()
      c.translate(x+w,y+h)
      c.rotate(Math.PI)
      text(rank,col/2,ty-y,font*.78,color,900,'center')
      pip(c,value.suit,col/2,ty-y+n*.75,n*.45,color)
      c.restore()
    }
  }
}

const stake = g => '底分 '+(g.baseScore||1)+' × '+g.multiplier+' 倍'

// A seat owns its cards on arrival. No opponent's rank is needed to deal.
function bottomAt(ui,i) {
  return cx((ui.motion.elapsed-135-i*80)/365,0,1)
}
function received(ui,g,p) {
  if(ui.motion?.deal) {
    let n=0
    while(n<p.count&&dealAt(ui,p.id,n)===1)n++
    return n
  }
  if(g.landlordId===p.id&&ui.motion?.old&&!ui.motion.old.landlordId) {
    return p.count-g.bottom.filter((_,i)=>bottomAt(ui,i)<1).length
  }
  return p.count
}
function movingCard(ui,pose,value,flip=1,gap=pose.w,stacked=false) {
  paintCard(ui,pose,(w,h)=>card(ui,value,-w/2,-h/2,w,h,gap,false,stacked),flip)
}
function dealOthers(ui,g,d,me) {
  for(const p of g.players) {
    if(p.id===me?.id)continue
    const to=d.counts.get(p.id)
    if(ui.motion?.deal) {
      for(let i=0;i<p.count;i++){
        const t=dealAt(ui,p.id,i)
        if(t>0&&t<1)movingCard(ui,path(d.deck,to,t),null)
      }
    }else if(ui.motion?.old&&!ui.motion.old.landlordId&&g.landlordId===p.id) {
      g.bottom.forEach((value,i)=>{
        const t=bottomAt(ui,i)
        if(t>0&&t<1)movingCard(ui,path(d.bottom[i],to,t),value)
      })
    }
  }
}

function kitty(ui, g, y, d) {
  const { width:w, box } = ui
  const { wide, dh, oppW } = d
  const dw = Math.floor(dh*.69)
  const bw = wide ? 110 : Math.min(114,w-2*oppW-27)
  const mid = w/2 - (wide ? (bw+9)/2 : 0)
  for (let i=0; i<3; i++) {
    const slot={x:mid+(i-1)*(dw+3),y:y+dh/2,w:dw,h:dh}
    d.bottom.push(slot)
    if(ui.motion?.deal){
      const t=cx((ui.motion.elapsed-ui.motion.duration+465-i*60)/345,0,1)
      if(t===0)continue
      if(t<1){
        d.air.push(()=>movingCard(ui,path(d.deck,slot,t),null))
        continue
      }
    }
    const taking=g.landlordId&&ui.motion?.old&&!ui.motion.old.landlordId
    if(taking&&bottomAt(ui,i)>0&&bottomAt(ui,i)<1){
      box(slot.x-dw/2,y,dw,dh,4,'#74493024','#764a3938',1)
      continue
    }
    // Only show the public reminder after this card reaches the landlord.
    const flip=taking?Math.cos(Math.PI*cx((ui.motion.elapsed-80*i)/135,0,1)):-1
    movingCard(ui,slot,flip>0?null:g.bottom[i],flip)
  }
  const x = wide ? mid+dw*1.5+12+bw/2 : mid
  const cy = wide ? y+dh/2 : y+dh+15
  // The timer and centre already announce the bidding phase. The reserve
  // cards only need a label once someone has set a price.
  if(g.phase==='bid'&&!g.highBid)return
  const label = g.phase==='bid' ? '最高 '+g.highBid+' 分' : stake(g)
  const burst=ui.feedback?.boom && !ui.reducedMotion && ui.tween<1
  const pop=burst?Math.sin(ui.tween*Math.PI):0
  box(x-bw/2-pop*2,cy-12-pop*2,bw+pop*4,24+pop*4,12,burst?'#b62e24':ink,burst?gold:null,1.6)
  numeric(ui,label,x,cy,14+pop*2,burst?white:gold,'center',bw-10)
}

function portrait(ui, p, x, y, r, active, landlord, a) {
  const { dot, avatar, ctx:c, hit } = ui
  dot(x,y,r + 3,active ? yellow : paper,ink,1.5)
  avatar(p.avatar,x,y,2*r,undefined,p.id)
  if (active) {
    c.beginPath()
    const ratio=ui.clock?.ratio??Math.min(1,active/45)
    c.arc(x,y,r+5,-Math.PI*.5,(-.5+2*ratio)*Math.PI)
    c.strokeStyle=active < 6 ? '#ff7958' : yellow
    c.lineWidth=2.8
    c.stroke()
  }
  if (landlord) crown(ui,x,y-r-2,23,yellow)
  ui.seat(p.id,x,y,r)
  const size = Math.max(r+3,21)
  hit('互动 '+p.name,x-size,y-size,size*2,size*2,()=>a.react(p.id))
}

function opponent(ui, p, side, d, g, a, room, seconds, me) {
  const { text, box, width:w } = ui
  const { wide, oppW, oppY, oppH } = d
  const x = side === -1 ? 10 : w-10-oppW
  const active = p.id === g.turnId
  const profile = person(room,p.id)
  const r = wide ? cx(oppW*.16,19,27) : cx(oppW*.23,18,25)
  const ax = wide ? x + (side === -1 ? r+3 : oppW-r-3) : x + oppW/2
  const ay = wide ? oppY + oppH/2 : oppY
  const bx = wide ? x+(side===-1 ? r:0) : x
  const by = wide ? oppY : oppY+12
  const bw = wide ? oppW-r : oppW
  const bh = wide ? oppH : oppH - 12
  box(bx, by, bw, bh, 14, active ? '#073e3a' : '#113c3af5', active ? yellow : '#fbefc4', active ? 2.3 : 1.3)
  const tx = wide ? bx+bw/2 + side*-r*.59 : x+oppW/2
  const tw = wide ? bw-r-13 : oppW-8
  const ty = wide ? by+bh*.31 : ay+r+14
  text(p.name,tx,ty,wide ? 15 : 14,white,800,'center',tw)
  const score = signed(profile?.score || 0)
  const ally = g.landlordId && me && me.id!==g.landlordId && p.id!==g.landlordId
  const role = g.landlordId === p.id ? '地主' : ally ? '队友' : '农民'
  const caption = g.landlordId && tw > 35+score.length*9 ? role+' '+score : score+' 分'
  numeric(ui,profile ? caption : '已离房',tx,ty+19,14,ally?mint:gold,'center',tw)
  portrait(ui,p,ax,ay,r,active ? seconds : 0,g.landlordId===p.id,a)
  const bottom = by+bh
  const remainingX = wide ? ax : ax-side*(r+9)
  const remainingY = wide ? ay+r+10 : ay+r*.68
  box(remainingX-16,remainingY-14,25,18,5,'#d3cbb6',ink,1.2)
  const count=received(ui,g,p)
  d.counts.set(p.id,{x:remainingX,y:remainingY-1,w:19,h:27})
  const alert=count<=2&&!ui.motion?.deal
  const last=g.lastAction?.id===p.id && g.lastAction.cards?.length
  if(alert && last && !ui.reducedMotion && ui.tween<1){
    const r=3+6*ui.tween
    box(remainingX-13-r,remainingY-11-r,27+2*r,21+2*r,6+r,null,ally?mint:gold,3*(1-ui.tween))
  }
  const lastCard=alert&&count===1
  const fill=lastCard?'#b42142':alert?ally?mint:'#ffab6b':paper
  box(remainingX-13,remainingY-11,27,21,5,fill,lastCard?'#ffde7d':ink,lastCard?2:1.3)
  text(lastCard?'1 !':count,remainingX+1,remainingY-1,14,lastCard?white:ink,900,'center')
  const off = profile?.online === false
  const bid = g.phase==='bid' && p.bid!=null
  const label = off ? '离线' : active ? seconds+'s' : bid ? (p.bid ? p.bid+' 分' : '不叫') : p.last?.label
  if (label && (active || off || !p.last?.cards?.length)) {
    const sx = wide ? tx : ax
    const sy = bottom + (wide ? 14 : 10)
    const sw = active ? 48 : 64
    box(sx-sw/2,sy-11,sw,22,11,active || (bid && g.bidderId===p.id) ? yellow : paper,ink,1.2)
    text(label,sx,sy,13,ink,800,'center',sw-6)
  }
}

function self(ui, p, d, g, a, room, seconds, local, refresh) {
  const { text, box, hit, width:w, ctx:c } = ui
  const { wide, selfY:y } = d
  const landlord = g.landlordId === p.id
  const active = p.id === g.turnId
  const role = g.landlordId ? landlord ? '地主' : '农民' : '我'
  const r = wide ? cx(w*.025,16,22) : 18
  const x = 14+r
  portrait(ui,p,x,y,r,active ? seconds : 0,landlord,a)
  const nameX = x+r+10
  const maxName = wide ? d.selfW - nameX - 4 : w - nameX - 153
  const badge = g.landlordId && maxName>80
  if (badge) {
    box(nameX,y-20,31,18,6,landlord ? yellow : mint,null)
    text(role,nameX+15.5,y-11,12,ink,800,'center')
  }
  text(p.name,nameX+(badge?36:0),y-11,badge&&maxName<94 ? 12 : 14,paper,800,'left',maxName-(badge?36:0))
  const score = signed(person(room,p.id)?.score || 0)
  const caption = '本桌 '+score+(maxName>66+score.length*10?' 分':'')
  numeric(ui,caption,nameX,y+10,16,gold,'left',maxName)
  if(!wide||w>730){
    const count=received(ui,g,p)
    const solo=count===1&&!ui.motion?.deal
    const center=wide?w-83:w-91
    if(solo){
      const width=wide?44:66
      box(center-width/2,y-11,width,22,11,'#ac2242',gold,1.4)
      text(wide?'1 张 !':'最后 1 张',center,y,12,white,800,'center')
    }else text(count+' 张',w-60,y,14,paper,800,'right')
  }
  const ex = w - 29
  box(ex-18,y-17,36,34,12,'#08473f','#67baa2',1.2)
  c.beginPath()
  c.moveTo(ex-10,y)
  c.quadraticCurveTo(ex,y-14,ex+10,y)
  c.quadraticCurveTo(ex,y+14,ex-10,y)
  c.strokeStyle=paper
  c.lineWidth=1.8
  c.stroke()
  ui.dot(ex,y,3,paper)
  if (local.hideDdz) ui.line([ex-8,y-8,ex+8,y+8],paper,2.2)
  hit(local.hideDdz?'翻开手牌':'盖住手牌',ex-21,y-21,42,42,()=>{
    local.hideDdz = !local.hideDdz
    refresh()
  })
}

function layout(ui, n) {
  const w = ui.width
  const wide = w > 520
  const h = cx(ui.height || 650, wide ? 253 : 420, wide ? 690 : 810)
  const short = wide && h < 310
  const dh = wide ? cx(h*.124,32,51) : cx(w*.12,33,54)
  const oppW = wide ? cx(w*.214,116,169) : cx((w-3*dh*.69-49)/2,77,118)
  const oppY = wide ? cx(h*.055,15,27) : cx(w*.115,37,51)
  const oppH = wide ? cx(h*.16,45,60) : 48 + cx(oppW*.23,18,25)
  const horizon = wide ? cx(h*.2,49,130) : oppY + 38
  const selfW = wide ? cx(w*.19,128,175) : 0
  const controlH = short ? 36 : wide ? cx(h*.116,39,49) : cx(h*.067,39,50)
  const centerTop = wide ? dh+15 : oppY+oppH+25
  const hasClock=!!ui.actionClock&&!!ui.clock
  const clockH=hasClock&&ui.clock.active?(wide?h<335?32:38:h<500?34:40):0
  const clockGap=clockH?clockH+6:0
  // Preserve every rank instead of making the player scroll a hand of 20 cards.
  const split = !wide && n > Math.max(10, Math.floor((w-63)/24)+1)
  // Keep hand geometry stable when a drag on another player's turn carries
  // into this one. Only the centre of the table gives way to the clock.
  const roomForCards = h - centerTop - controlH - (hasClock?157:136)
  const wideLimit = hasClock ? cx(h-centerTop-controlH-112,60,164) : 164
  const ch = wide ? Math.min(cx(Math.min(h*.30,w*.16),69,164),wideLimit) :
    split ? Math.min(w*.271, 116, roomForCards/1.98) : Math.min(cx(w*.326,92,140),roomForCards/1.16)
  const cw = Math.round(ch*.68)
  const lift = cx(ch*.16,11,20)
  const rowStep = split ? Math.round(ch*.82) : 0
  const handTop = h - 10 - ch - rowStep
  const controlTop = handTop - lift - controlH - 9
  const selfY = wide ? controlTop + controlH/2 : controlTop - 33 - clockGap
  const centerEnd = !n ? h-oppH-55 : wide ? controlTop - 8 - clockGap : selfY-27
  return { wide,h,dh,oppW,oppY,oppH,horizon,selfW,split,ch,cw,lift,rowStep,handTop,
    controlH,controlTop,selfY,centerTop,centerEnd,clockH }
}

// Let the current player take the spotlight when nobody has played a card.
function spotlight(ui, p, x, y, hat, a) {
  const { ctx:c, dot, avatar, hit, icon } = ui
  const bump = Math.sin((ui.tween ?? 1)*Math.PI)
  c.save()
  c.translate(x,y-3*bump)
  c.scale(1+bump*.07,1+bump*.07)
  dot(0,0,56,'#203d3433')
  dot(0,0,47,'#ffe38d21')
  for (const side of [-1,1]) {
    icon('spark',side*49,side*8,side>0?23:15,gold)
    dot(side*43,side*-18,2,gold)
  }
  avatar(p.avatar,0,-7,69,undefined,p.id)
  if(hat)crown(ui,0,-41,37,yellow)
  for(const n of [-1,0,1]) {
    c.save()
    c.translate(0,59)
    c.rotate(n*.39)
    card(ui,null,-14,-47,28,38,28)
    c.restore()
  }
  dot(-31,27,7,paper,ink,1.8)
  dot(31,27,7,paper,ink,1.8)
  c.restore()
  hit('招呼 '+p.name,x-43,y-47,86,94,()=>a.react(p.id))
}

export function replyStatus(combo, lead) {
  if (!combo) return '牌型不成立'
  if (beats(combo,lead)) return '已选'+combo.label
  if (lead.type==='rocket') return '王炸最大，无法跟牌'
  if (lead.type==='bomb' && combo.type!=='bomb') return '需更大的炸弹或王炸'
  if (combo.type!==lead.type) return '牌型不同，需跟'+lead.label
  if (combo.size!==lead.size) return '需跟 '+lead.size+' 张，已选 '+combo.size+' 张'
  return '主体点数不够大'
}

// Keep every streak behind the played cards and inside the public layout.
function tableau(ui,g,d,meId,selected,combo,a) {
  const { text, width:w, icon } = ui
  const { wide,centerTop:top,centerEnd:end,oppW } = d
  const free = end-top
  const mid = w/2
  const lane = wide ? w-2*oppW-32 : w-20
  const names = id => id===meId ? '你' : g.players.find(p=>p.id===id).name
  const bid = g.phase === 'bid'
  const myTurn = g.turnId === meId
  const actor = g.players.find(p=>p.id===g.turnId)
  const ty = (top+end)/2
  if(ui.motion?.deal){
    const left=ui.motion.duration-ui.motion.elapsed
    if(left>335)for(let j=Math.ceil(4*left/ui.motion.duration);j>=0;j--){
      const {x,y,w:dw,h:dh}=d.deck
      card(ui,null,x-dw/2+j*1.3,y-dh/2+j*1.45,dw,dh,dw)
    }
    if(free>102)text(g.redeals?'重新发牌':'发牌中',mid,ty+48,14,gold,800,'center')
    return
  }
  if (!g.lead) {
    const verb = bid ? '叫分' : '先出牌'
    let message = '轮到'+names(g.turnId)+verb
    const size = cx(free*.31,16,24)
    let hint = myTurn ? '点选或滑动选牌' : '可以提前选牌'
    if (!g.hand.length) hint = ''
    if (g.forced && g.players.every(p=>p.count===(p.id===g.landlordId?20:17))) hint = g.lastAction.label
    if (selected) hint = combo?.label || '牌型不成立'
    if(myTurn&&!bid&&combo&&lane>145)hint+=' · 上滑出牌'
    if (bid) {
      hint = g.redeals&&!g.highBid ? '无人叫分，已重新发牌' : ''
      if (myTurn&&d.clockH) message = g.highBid ? '叫更高分或不叫' : '最高分当地主'
    }else if(myTurn&&d.clockH){
      // The turn prompt sits on the action strip. Keep the table for the
      // selected combination, or a short instruction before a first play.
      message = selected ? hint : '你先出牌'
      if(selected)hint=''
    }
    if (d.clockH && free<50) {
      text(hint||message,mid,ty,13,paper,700,'center',lane)
      return
    }
    if (free>210) spotlight(ui,actor,mid,ty-36,bid||g.landlordId===actor.id,a)
    else if (free > 120) {
      if (bid) crown(ui,mid,ty-36,34,yellow)
      else icon('spark',mid,ty-36,28,gold)
    }
    const oy = free > 210 ? 59 : free > 120 ? 10 : 0
    text(message,mid,ty+oy-(hint?size*.53:0),size,myTurn?gold:white,900,'center',lane)
    if(hint)text(hint,mid,ty+oy+size*.72,13,paper,600,'center',lane)
    return
  }
  const lead = g.lead
  const n = lead.cards.length
  // In a short landscape lane the label and cards fit side by side.
  const sidebar=free<52?Math.min(86,lane*.305):0
  const high = sidebar?Math.max(27,free-4):cx(free-24,29,100)
  const cw = Math.floor(high*.7)
  const gap = Math.min(cw+4,(lane-sidebar-cw)/Math.max(1,n-1))
  const width = cw + gap*(n-1)
  const side = g.players.findIndex(p=>p.id===lead.id)
  const x = mid-width/2+sidebar/2
  const y = ty-(high+(sidebar?0:23))/2
  const bomb=lead.type==='bomb'||lead.type==='rocket'
  const shake=trickEffect(ui,g,mid,top,lane,free,high)
  const moving=ui.motion?.old&&g.lastAction?.cards?.length&&g.lastAction.id===lead.id
  lead.cards.forEach((value,i)=>{
    const jolt=shake*(i%2?-.7:1)
    const to={x:x+gap*i+cw/2+jolt,y:y+high/2+Math.abs(jolt),w:cw,h:high}
    const t=moving?cx((ui.motion.elapsed-i*Math.min(22,135/n))/340,0,1):1
    if(t===1)return card(ui,value,to.x-cw/2,to.y-high/2,cw,high,gap)
    // Keep a combination together, but launch every card from its own slot.
    const mine=lead.id===meId
    const slot=mine&&ui.motion.oldSlots.get(value.id)
    const from=slot||d.counts.get(lead.id)||{x:mid,y:d.handTop+d.ch/2,w:32,h:45}
    const pose=path(from,to,t)
    const flip=slot?1:Math.cos(Math.PI*cx(t/.77,0,1))
    d.air.push(()=>movingCard(ui,pose,slot||flip<=0?value:null,flip,
      slot?slot.gap+(gap-slot.gap)*t:Math.min(gap,pose.w),slot&&slot.stacked&&t<.5))
  })
  const source = names(lead.id)+' · '+lead.label+(bomb?' ×2':'')
  const status = selected ? replyStatus(combo,lead)+(myTurn&&beats(combo,lead)&&free>=188&&lane>158?' · 上滑出牌':'') : myTurn && !g.hints.length ? '没有更大的牌' : ''
  const from = g.players[side]
  if(sidebar){
    const tx=mid-lane/2+sidebar/2
    text(names(lead.id),tx,ty-8,12,paper,800,'center',sidebar-4)
    text(status||lead.label,tx,ty+7,12,gold,700,'center',sidebar-4)
  }else if(free>=188){
    const sy = ty+high/2+17
    ui.avatar(from.avatar,mid-58,sy,32,undefined,from.id)
    ui.hit('招呼 '+from.name,mid-78,sy-20,40,40,()=>a.react(from.id))
    text(source,mid-35,sy,15,paper,800,'left',140)
    if(status)text(status,mid,sy+30,14,gold,800,'center',lane)
  } else {
    text(source+(status?'  /  '+status:''),mid,ty+(high+4)/2,13,gold,700,'center',lane)
  }
}

function controls(ui,g,d,meId,seconds,send,selected,combo,local,refresh) {
  const { button,text,width:w } = ui
  const { wide, controlH:h, controlTop:y, selfW } = d
  const bid = g.phase==='bid'
  const ownTurn = g.turnId===meId
  const worker = g.players.find(p=>p.id===g.turnId)
  const hidden = local.hideDdz
  const count = selected.length
  const valid = beats(combo,g.lead)
  const center = y+h/2
  const reset = () => { local.selected=[]; local.hint=0; refresh() }
  const available = wide ? w-selfW-(w>730?108:69) : w-20
  const timerW = wide&&!d.clockH ? 43 : 0
  const left = wide ? selfW : 10
  const clock = (x,cy) => {
    if(d.clockH)return
    ui.dot(x,cy,17,seconds<6?'#ff8869':yellow,ink,1.8)
    text(seconds,x,cy,15,ink,900,'center')
  }
  if (!ownTurn || hidden) {
    const name = worker.name
    const mine = bid && g.players.find(p=>p.id===meId)
    const hint = hidden ? '查看手牌' : bid ? (mine.bid==null ? '' :
      mine.bid ? '你叫了 '+mine.bid+' 分' : '你选择了不叫') :
      count ? '已选 '+count+' 张' : g.lead ? '轮到'+name+'出牌' : ''
    if (hidden) {
      const x = left+(available-118)/2
      if (ownTurn) clock(wide?x-25:w-129,wide?center:d.selfY)
      button(hint,x,y,118,h,()=>{ local.hideDdz=false;refresh() },mint)
    } else if (count && !bid) {
      text(hint,left+available/2-13,center,14,paper,700,'right')
      button('重选',left+available/2+3,y,72,h,reset,mint,{size:14})
    } else {
      text(hint,left+available/2,center,14,mint,700,'center',available)
    }
    return
  }
  const hint = () => {
    if(!g.hints.length)return
    local.selected = g.hints[local.hint % g.hints.length].slice()
    local.hint++
    refresh()
  }
  const actions = []
  const negative = '#e3faf1'
  if (bid) {
    for (const score of [0,1,2,3]) {
      actions.push([score ? score+'分' : '不叫',score===3 ? yellow : score ? mint : negative,
        ()=>send({type:'bid',score}),score>0 && score<=g.highBid])
    }
  } else {
    if (g.canPass) actions.push(['不出',g.hints.length ? negative : yellow,()=>send({type:'pass'})])
    if (!g.canPass || g.hints.length || count) {
      actions.push(['重选',negative,reset,!count],
        ['提示',mint,hint,!g.hints.length],
        ['出牌',yellow,()=>send({type:'play',ids:selected.map(c=>c.id)}),!valid])
    }
  }
  const n = actions.length
  const gap = wide ? 9 : 7
  const bw = Math.min((available - (n-1)*gap - timerW)/n, n<3 ? 119 : 98)
  const width = n*bw+(n-1)*gap
  const x = cx((w-width)/2,left+timerW,left+available-width)
  if (wide) clock(x-24,center)
  else clock(w-129,d.selfY)
  actions.forEach(([label,fill,onClick,disabled],i)=>{
    button(label,x+i*(bw+gap),y,bw,h,onClick,fill,{size:cx(bw*.235,14,18),disabled})
  })
}

function hand(ui, g, d, local, refresh, play) {
  const { width:w, hit, text } = ui
  const { split, handTop, cw, ch, lift, rowStep } = d
  const cards = g.hand
  const total = cards.length
  const boundary = split ? Math.ceil(total/2) : total
  const step = Math.min(cw+4,(w-22-cw)/Math.max(1,boundary-1))
  const start = (w-cw-(boundary-1)*step)/2
  const positions = cards.map((card,i)=>{
    const second = i>=boundary
    const column = i%boundary
    const last = column===boundary-1 || i===total-1
    return {
      x:start+column*step, y:handTop+(second ? rowStep:0),
      width:last ? cw : Math.min(step,cw), height:split&&!second ? rowStep : ch,
    }
  })
  if (local.hideDdz) {
    const x = w/2-17
    const me=g.players.find(p=>p.id===d.playerId)
    const held=Math.min(3,received(ui,g,me))
    for(let i=0;i<held;i++)card(ui,null,x+(i-(held-1)/2)*18,handTop+5,34,49,34)
    if(ui.motion?.deal)for(let i=0;i<cards.length;i++){
      const t=dealAt(ui,d.playerId,i)
      if(t>0&&t<1)d.air.push(()=>movingCard(ui,path(d.deck,{x:w/2,y:handTop+30,w:34,h:49},t),null))
    }
    text('手牌已盖住',w/2,handTop+Math.min(67,ch+2),13,paper,700,'center')
    return
  }
  // Anchor every gesture to its initial hit rectangles. Cards rise while the
  // finger moves; passing back over a range restores the original selection.
  let anchor, before, add, downX, downY, lastColumn, canThrow
  const dragKey=g.seq+'@'+g.turnId
  const choose = (from,to,base,set) => {
    const picked = new Set(base)
    for(let j=Math.min(from,to);j<=Math.max(from,to);j++){
      if(!positions[j].available)continue
      if(set) picked.add(cards[j].id)
      else picked.delete(cards[j].id)
    }
    local.selected=[...picked]
    local.hint=0
    refresh()
  }
  const move = (x,y) => {
    if(anchor == null)return
    const up=downY-y
    if(!local.throwDdz&&Math.abs(x-downX)>Math.max(12,up))canThrow=false
    // A vertical gesture has to leave both rows. A horizontal sweep or a
    // cross-row selection must never commit a play, even on a turn change.
    if(canThrow&&(local.throwDdz||up>18&&y<handTop-lift)){
      const armed=up>=48&&y<handTop-lift-12&&y>=0&&x>=0&&x<=w
      if(armed&&!local.throwDdz?.armed)ui.sound?.('lift')
      local.throwDdz={x,y:cx(y-18,34+ch/2,d.controlTop-d.clockH-ch/2-12),armed,key:dragKey}
      local.selected=before
      local.dragLift=0
      refresh()
      return
    }
    if (Math.abs(x-downX)<5 && Math.abs(y-downY)<5) return choose(anchor,anchor,before,add)
    const lower = split && (Math.abs(y-downY)<rowStep*.38 ? anchor>=boundary : y>=handTop+rowStep-lift/2)
    const shift = lower ? boundary : 0
    const column = cx(Math.floor((x-start)/step),0,(lower ? total-boundary : boundary)-1)
    if(column+shift!==lastColumn){
      ui.sound?.('slide')
      lastColumn=column+shift
    }
    local.dragLift=cx((downY-y)*.22,0,8)
    choose(anchor,column+shift,before,add)
  }
  if(!ui.motion?.deal)ui.drag('滑动选牌',start,handTop-lift,w-2*start,ch+rowStep+lift,{
    // The coordinates are valid until this hand, its order or layout changes.
    // Only a preselected legal play can be thrown on the original turn.
    continues(next) {
      if(canThrow&&(g.seq!==next.seq||g.turnId!==next.turnId))return false
      return g.phase==='play' && next.phase==='play' && g.handNumber===next.handNumber &&
        cards.length===next.hand.length && cards.every((c,i)=>c.id===next.hand[i].id)
    },
    start(x,y) {
      local.throwDdz=null
      before=local.selected.slice()
      downX=x
      downY=y
      for(let i=total-1;i>=0;i--){
        const p=positions[i]
        if(!p.available)continue
        const raised=before.includes(cards[i].id)
        const top=p.y-(raised?lift:0)
        if(x<p.x||x>p.x+cw||y<top||y>top+ch) continue
        lastColumn=anchor=i
        canThrow=raised&&!!play
        ui.sound?.(raised?'drop':'lift')
        add=!raised
        if(!canThrow)choose(i,i,before,add)
        return
      }
    },
    move,
    silent:true,
    end(x,y) {
      move(x,y)
      const thrown=local.throwDdz
      local.throwDdz=null
      anchor=null
      local.dragLift=0
      if(thrown?.armed&&thrown.key===dragKey&&canThrow&&!local.hideDdz){
        local.throwDdz={...thrown,released:ui.now}
        play()
      }
    },
    cancel() { local.throwDdz=null; if(anchor!=null){ local.dragLift=0;local.selected=before; anchor=null; refresh() } }
  })
  const m=ui.motion
  // Save the *painted* location, including selection lift, for the next play.
  // Reflow surviving cards by identity, even when two rows become one.
  positions.forEach((p,i)=>{
    const value=cards[i]
    const raised=local.selected.includes(value.id)
    const y=p.y-selectionLift(ui,local,value.id,raised?lift+(local.dragLift||0):0)
    const to={x:p.x+cw/2,y:y+ch/2,w:cw,h:ch}
    const bottom=m?.old&&!m.old.landlordId&&g.landlordId===g.turnId?
      g.bottom.findIndex(b=>b.id===value.id):-1
    const t=bottom!==-1?bottomAt(ui,bottom):dealAt(ui,d.playerId,i)
    if(t<1){
      if(!t)return
      const from=bottom===-1?d.deck:d.bottom[bottom]
      const pose=path(from,to,t)
      const flip=bottom!==-1?-1:Math.cos(Math.PI*cx((t-.30)/.56,0,1))
      d.air.push(()=>movingCard(ui,pose,flip<=0?value:null,flip,Math.min(p.width,pose.w),split))
      return
    }
    const prior=m?.oldSlots.get(value.id)
    const f=prior&&m.old.hand.length!==total?cx((m.elapsed-55)/285,0,1):1
    const slot=f===1?to:slide(prior,to,f)
    if(raised&&local.throwDdz?.key===dragKey){
      const index=cards.slice(0,i).filter(v=>local.selected.includes(v.id)).length
      const span=Math.min(cw*.64,(w-cw-22)/Math.max(1,local.selected.length-1))
      const offset=span*(local.selected.length-1)/2
      const x=cx(local.throwDdz.x,offset+cw/2+5,w-offset-cw/2-5)
      const pos={x:x-offset+index*span,y:local.throwDdz.y,w:cw,h:ch}
      ui.slots?.set(value.id,{...pos,gap:span})
      d.air.push(()=>movingCard(ui,pos,value,1,span))
      return
    }
    const left=slot.x-slot.w/2,top=slot.y-slot.h/2
    const gap=f===1?p.width:prior.gap+(p.width-prior.gap)*f
    ui.slots?.set(value.id,{...slot,gap,stacked:split})
    if((raised||f<1)&&!ui.reducedMotion){
      ui.ctx.save()
      ui.ctx.translate(slot.x,slot.y)
      ui.ctx.rotate((slot.angle||0)+(raised?(i/(total-1||1)-.5)*.042:0))
      ui.box(-slot.w/2+1,-slot.h/2+6,slot.w,slot.h,5,'#10263b54',null)
      card(ui,value,-slot.w/2,-slot.h/2,slot.w,slot.h,gap,raised,split)
      ui.ctx.restore()
    }else card(ui,value,left,top,slot.w,slot.h,gap,raised,split)
    if(f<1)return
    p.available=true
    hit('选牌 '+title(value)+' #'+(i+1),left,top,p.width,p.height,
      ()=>choose(i,i,local.selected,!raised))
    if(local.bottomUntil>ui.now&&g.bottom.some(v=>v.id===value.id)){
      ui.box(left,top,p.width,5,2,gold,null)
      ui.icon('spark',left+p.width/2,top-6,13,gold)
    }
  })
  if(local.throwDdz?.key===dragKey){
    if(local.throwDdz.released!=null){ui.animating=true;return}
    const {y:cy,armed}=local.throwDdz
    const y=Math.max(18,cy-ch/2-19)
    const x=cx(local.throwDdz.x,63,w-63)
    d.air.push(()=>{
      ui.box(x-58,y-13,116,26,13,armed?gold:paper,ink,1)
      text(armed?'松手出牌':'继续上滑出牌',x,y,14,dark,900,'center')
    })
  }
}

function finalCards(g,p) {
  return p.id===g.lead.id ? g.lead.cards : p.hand
}

function finalPlayer(ui,g,p,meId,room,a,x,end,y,h,nameWidth) {
  const { text } = ui
  const r = cx((h-14)/2,14,24)
  const ax = x+r+9
  const tx = ax+r+11
  const player = person(room,p.id)
  const label = p.id===g.landlordId ? '地主' : '农民'
  const cards = p.id===g.lead.id ? '末手 '+g.lead.label : '余 '+p.hand.length+' 张'
  const offset = h<52 ? 9 : 11
  const name = (p.id===meId ? '我 · ' : '')+p.name
  const delta = signed(p.delta)
  const size = Math.min(cx(h*.4,18,25),95/delta.length)
  const dx = end-12
  portrait(ui,p,ax,y,r,0,false,a)
  text(name,tx,y-offset,h<55?14:16,paper,900,'left',nameWidth)
  numeric(ui,label+' · '+cards,tx,y+offset,12,p.id===g.landlordId ? gold : mint,'left',nameWidth)
  const color = p.delta>0 ? '#ffe065' : '#ffac99'
  text('本局',dx-size*delta.length*.6-5,y-offset,12,color,700,'right')
  text(delta,dx,y-offset,size,color,900,'right')
  numeric(ui,player ? '本桌 '+signed(player.score||0) : '已离房',dx,y+offset,h<52 ? 12 : 14,paper,'right',86)
}

function strip(ui,cards,x,cy,w,h) {
  const fit = Math.floor((w-(cards.length-1)*3)/cards.length)
  if(fit>=h*.46)h=Math.min(h,Math.floor(fit/.69))
  const cw = Math.floor(h*.69)
  const step = Math.min(cw+4,(w-cw)/Math.max(1,cards.length-1))
  const left = x+(w-cw-step*(cards.length-1))/2
  cards.forEach((value,i)=>card(ui,value,left+i*step,cy-h/2,cw,h,step,false,false,true))
}

function preview(ui,cards,x,cy,w,h) {
  const half = Math.ceil(cards.length/2)
  const ch = Math.floor(Math.min((h-5)/2,(w-(half-1)*4)/half/.69))
  if (cards.length*22>w && ch>=32) {
    strip(ui,cards.slice(0,half),x,cy-(ch+5)/2,w,ch)
    strip(ui,cards.slice(half),x,cy+(ch+5)/2,w,ch)
  } else {
    strip(ui,cards,x,cy,w,Math.min(94,h))
  }
  const px = x+w+11
  ui.dot(px,cy-2,6,null,gold,1.8)
  ui.line([px+5,cy+3,px+9,cy+7],gold,2.4)
  ui.line([px-3,cy-2,px+3,cy-2],gold,1.4)
  ui.line([px,cy-5,px,cy+1],gold,1.4)
}

// The enlarged view stays inside the table. Fit a grid of complete, unstacked
// cards to the current orientation without covering the rematch controls.
function inspect(ui,g,p,meId,room,a,h,show) {
  const { width:w,box,button } = ui
  const head = cx(h*.2,46,78)
  const foot = cx(h*.16,34,46)
  const y = h-foot-11
  const cards = finalCards(g,p)
  box(9,7,w-18,head,14,dark,gold,1.6)
  finalPlayer(ui,g,p,meId,room,a,9,w-9,7+head/2,head,w-204)
  // Keep the model diagnostics available in the expanded card view,
  // leaving the result headline for the winner, base and multiplier.
  const info=g.players.some(v=>v.bot)&&
    ((g.botLevel==='easy'?'':'DouZero '+(g.modelPlays||0)+' 次  ·  ')+'规则 '+(g.rulePlays||0)+' 次')
  if(info)ui.text(info,w/2,head+20,12,mint,700,'center',w-20)
  const top = head+(info?32:12)
  const area = y-top-6
  const gap = 5
  let rows=1, cw=0
  for(let n=1;n<=cards.length;n++){
    const columns = Math.ceil(cards.length/n)
    const size = Math.min((w-26+gap)/columns-gap,((area+gap)/n-gap)*.69,92)
    if(size>cw){cw=size;rows=n}
  }
  const columns = Math.ceil(cards.length/rows)
  const ch = Math.floor(cw/.69)
  const first = top+(area-(ch+gap)*rows+gap)/2
  for(let i=0;i<rows;i++){
    const row = cards.slice(i*columns,(i+1)*columns)
    strip(ui,row,13,first+i*(ch+gap)+ch/2,w-26,ch)
  }
  const at = g.players.indexOf(p)
  const center = Math.min(w*.37,154)
  const side = Math.min((w-center-42)/2,98)
  const left = (w-center)/2
  button('上一家',left-side-8,y,side,foot,()=>show(g.players[(at+2)%3]),mint,{size:14})
  button('返回结算',left,y,center,foot,()=>show(null),yellow,{size:15})
  button('下一家',left+center+8,y,side,foot,()=>show(g.players[(at+1)%3]),mint,{size:14})
}

function result(ui,g,meId,room,a,local,refresh) {
  const { width:w,text,box,hit,icon } = ui
  const wide = w>520
  const h = cx(ui.height || 388,wide ? 180 : 335,wide ? 540 : 720)
  const head = wide ? cx(h*.16,33,55) : cx(h*.14,57,89)
  const gap = wide ? cx(h*.024,4,10) : cx(h*.017,6,13)
  const item = (h-head-gap*4)/3
  const left = w<340 ? 9 : 13
  const end = w-left
  const show = p => {local.ddzInspect = p?.id;refresh()}
  const focus = g.players.find(p=>p.id===local.ddzInspect)
  scenery(ui,w,h,head*1.24)
  if(focus) {
    inspect(ui,g,focus,meId,room,a,h,show)
    return h
  }
  const winners = g.winnerIds.includes(g.landlordId) ? '地主获胜' : '农民获胜'
  const heading = g.spring ? winners+' · '+g.spring : winners
  const bots = g.players.some(p=>p.bot)
  const level=g.botLevel==='easy'?'休闲':g.botLevel==='hard'?'高手':'标准'
  const info = stake(g)+(bots?'  ·  '+level:'')
  const font = wide ? cx(w*.032,17,23) : cx(w*.067,19,24)
  const cxTitle = wide ? w*(bots ? .22 : .28) : w/2
  const ty = head*(wide ? .58 : .4)
  box(left,5,end-left,head-4,13,dark,ink,1.5)
  springEffect(ui,g,left,5,end-left,head-4)
  const offset = (g.spring ? 4.2 : 2.6)*font
  crown(ui,cxTitle-offset,ty,21,yellow)
  icon('spark',cxTitle+offset,ty,19,gold)
  text(heading,cxTitle,ty,font,gold,900,'center')
  numeric(ui,info,wide ? w/2+cxTitle-8 : w/2,wide ? ty : head*.78,14,paper,'center',
    wide ? w-2*cxTitle-28 : end-left-16)
  for (const [i,p] of g.players.entries()) {
    const top = head+gap+i*(item+gap)
    const ph = wide ? item : cx(item*.44,42,66)
    const cy = top+ph/2
    const finished = p.id===g.lead.id
    const x = left + cx(w*.26,158,260)
    const ch = Math.floor(wide ? item-12 : item-ph-12)
    const cardY = wide ? cy : top+(item+ph)/2-2
    const arrowX = wide ? end-109 : end-16
    const cardX = wide ? x : left+10
    const rowName = wide ? x-left-2*cx((ph-14)/2,14,24)-23 : w-2*left-164
    box(left,top,end-left,item,14,p.delta>0 ? '#15584f' : '#143e42',p.delta>0 ? gold : '#6fada3',1.6)
    preview(ui,finalCards(g,p),cardX,cardY,arrowX-cardX-13,ch)
    hit((finished?'查看末手 ':'查看余牌 ')+p.name,left,top,end-left,item,()=>show(p))
    finalPlayer(ui,g,p,meId,room,a,left,end,cy,ph,rowName)
  }
  return h
}

export function ddz(ui,g,meId,act,local,refresh,a,room) {
  const finishing=g.phase==='ended'
  if(finishing&&(!ui.motion?.old||ui.motion.elapsed>=575||!g.lead))return result(ui,g,meId,room,a,local,refresh)
  local.ddzInspect = null
  const at = g.players.findIndex(p=>p.id===meId)
  const me = g.players[at]
  const d = layout(ui,finishing?ui.motion.old.hand.length:g.hand.length)
  d.air=[]
  d.bottom=[]
  d.counts=new Map()
  d.playerId=meId
  const dh=cx((d.centerEnd-d.centerTop)*.53,30,68)
  d.deck={x:ui.width/2,y:(d.centerTop+d.centerEnd)/2,w:dh*.7,h:dh}
  ui.cardOrigin={x:ui.width/2,y:(d.centerTop+d.centerEnd)/2}
  ui.handPos={x:ui.width/2,y:d.handTop+d.ch*.45}
  const { wide,h,oppW,oppY,oppH } = d
  const seconds = ui.clock?.seconds??Math.max(0,Math.ceil((g.deadline-Date.now()-(ui.skew||0))/1000))
  const key = g.hand.map(c=>c.id).join(',')
  if (key!==local.cardKey) {
    local.lifts=new Map()
    local.selected=[]
    local.cardKey=key
  }
  if (g.seq!==local.ddzSeq) {
    local.hint=0
    local.ddzSeq=g.seq
  }
  const thrown=local.throwDdz
  if(thrown&&(thrown.key!==g.seq+'@'+g.turnId||local.hideDdz||ui.now-thrown.released>500))local.throwDdz=null
  const send = action => {
    if(action.type!=='play')local.selected=[]
    act({...action,seq:g.seq})
  }
  const selected = g.hand.filter(c=>local.selected.includes(c.id))
  const combo = classify(selected)
  scenery(ui,ui.width,h,d.horizon)
  kitty(ui,g,wide?8:oppY*.72,d)
  const seat = Math.max(0,at)
  opponent(ui,g.players[(seat+2)%3],-1,d,g,a,room,seconds,me)
  opponent(ui,g.players[(seat+1)%3],1,d,g,a,room,seconds,me)
  if(!me)opponent(ui,g.players[0],-1,{...d,oppY:h-oppH-42},g,a,room,seconds)
  if(!local.throwDdz||g.lead)tableau(ui,g,d,meId,!local.hideDdz && !local.throwDdz && selected.length,combo,a)
  if (me) {
    self(ui,me,d,g,a,room,seconds,local,refresh)
    if(d.clockH){
      const width=wide?Math.min(440,ui.width-2*oppW-32):ui.width-20
      ui.actionClock((ui.width-width)/2,d.controlTop-d.clockH-6,width,d.clockH,{dark:true})
    }
    const taking=ui.motion?.old&&!ui.motion.old.landlordId&&g.landlordId===meId&&bottomAt(ui,2)<1
    if(!finishing&&!ui.motion?.deal&&!taking)controls(ui,g,d,meId,seconds,send,selected,combo,local,refresh)
    if(!finishing&&!local.hideDdz&&g.landlordId===meId&&g.hand.some(c=>g.bottom.some(b=>b.id===c.id))){
      const [left,,right]=d.bottom
      ui.hit('定位底牌',left.x-left.w/2,left.y-left.h/2,right.x-left.x+left.w,left.h,()=>{
        local.bottomUntil=ui.now+1900
        ui.sound?.('ready')
        refresh()
      })
    }
    const legal=!finishing&&!taking&&g.phase==='play'&&g.turnId===meId&&beats(combo,g.lead)
    if(g.hand.length)hand(ui,g,d,local,refresh,legal?()=>send({type:'play',ids:selected.map(c=>c.id)}):null)
  } else {
    ui.text('观战中',ui.width/2,h-37,16,paper,700,'center')
  }
  dealOthers(ui,g,d,me)
  for(const paint of d.air)paint()
  return h
}
