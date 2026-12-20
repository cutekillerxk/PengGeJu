import { randomInt } from 'node:crypto'

const COLORS = ['red', 'yellow', 'blue', 'green']
const COLOR_NAMES = { red: '红', yellow: '黄', blue: '蓝', green: '绿' }
const WAIT = { color: 5000, play: 15000, drawn: 5000, penalty: 8000, uno: 2000 }
const isNumber = card => card.value.length === 1
export const points = card => isNumber(card) ? Number(card.value) : card.color === 'black' ? 50 : 20

function shuffle(cards) {
  for (let i = cards.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    const tmp = cards[i]
    cards[i] = cards[j]
    cards[j] = tmp
  }
  return cards
}

function makeDeck(party) {
  const cards = []
  for (const color of COLORS) {
    cards.push({ color, value: '0' })
    for (let i = 0; i < 2; i++) {
      for (const value of [...'123456789', 'skip', 'reverse', 'draw2']) cards.push({ color, value })
    }
    if (party) cards.push({ color, value: 'fan' })
  }
  for (let i = 0; i < 4; i++) {
    cards.push({ color: 'black', value: 'wild' }, { color: 'black', value: 'draw4' })
  }
  // Card IDs are assigned after shuffling and do not encode a face or color.
  return shuffle(cards).map((card, i) => ({ ...card, id: 'u' + i }))
}

function next(s, player, steps = 1) {
  const n = s.players.length
  return s.players[(s.players.indexOf(player) + s.direction * steps + n) % n]
}

function wait(s, phase, player, now) {
  s.phase = phase
  s.turnId = player.id
  s.deadline = Math.min(now + WAIT[phase], s.roundEnd ?? Infinity)
}

function restock(s) {
  if (!s.deck.length && s.discard.length) {
    s.deck = shuffle(s.discard)
    s.discard = []
  }
}

function take(s, player, count) {
  for (let i = 0; i < count; i++) {
    restock(s)
    if (!s.deck.length) return i
    player.hand.push(s.deck.pop())
  }
  return count
}

// A pending +N can be challenged, stacked or cut short by an empty deck.
// Keep only the actual payment for this action, outside the network view.
function payPenalty(s, player, amount) {
  const count = take(s, player, amount)
  s.lastPenaltyDraw = { seq: s.seq + 1, id: player.id, count }
  return count
}

function legal(s, card) {
  return card.color === 'black' || card.color === s.color || card.value === s.top.value
}

function playable(s, card) {
  if (s.phase === 'play') return legal(s, card)
  if (s.phase === 'drawn') return card.id === s.drawnId
  if (s.phase === 'penalty' && s.mode === 'party') {
    return card.value === 'draw4' || (s.top.value === 'draw2' && card.value === 'draw2')
  }
  return false
}

function finish(s, reason, winner = null) {
  s.phase = 'ended'
  s.turnId = s.deadline = s.penalty = s.drawnId = null
  s.endReason = reason
  for (const player of s.players) {
    player.score = player.hand.reduce((sum, card) => sum + points(card), 0)
  }
  // A player going out beats even a player holding only zeroes.
  for (const player of s.players) {
    player.rank = player === winner ? 1 : 1 + s.players.filter(p => p === winner || p.score < player.score).length
  }
  s.winnerIds = s.players.filter(p => p.rank === 1).map(p => p.id)
}

function beginTurn(s, player, now) {
  if (s.timed && s.roundEnd == null) s.roundEnd = now + 300_000
  restock(s)
  // No draw pile and no legal play: advance immediately rather than timing out
  // one seat at a time. Stop after one full circuit.
  for (let i = 0; i < s.players.length; i++) {
    if (s.deck.length || player.hand.some(card => legal(s, card))) {
      wait(s, 'play', player, now)
      return
    }
    s.message = player.name + ' 无牌可摸，跳过'
    player = next(s, player)
  }
  s.message = '所有人均无牌可摸或出，按剩牌分结算'
  finish(s, 'blocked')
}

export function create(players, options = {}, now = Date.now()) {
  const { mode = 'party', challenge = true, timed = false, previousDealerId } = options
  if (players.length < 2 || players.length > 10) throw new Error('UNO 需要 2 至 10 人')
  if (!['party', 'classic'].includes(mode) || typeof challenge !== 'boolean' || typeof timed !== 'boolean') {
    throw new Error('无效的 UNO 房规')
  }
  const deck = makeDeck(mode === 'party')
  const seats = players.map(({ id, name, avatar }) => ({
    id, name, avatar, hand: deck.splice(-7), rank: null, score: null
  }))
  const previous = seats.findIndex(p => p.id === previousDealerId)
  const dealerIndex = previous < 0 ? randomInt(seats.length) : (previous + 1) % seats.length
  const dealer = seats[dealerIndex]
  const aside = []
  while (['draw4', 'fan'].includes(deck.at(-1).value)) aside.push(deck.pop())
  const top = deck.pop()
  if (aside.length) {
    deck.push(...aside)
    shuffle(deck)
  }
  const s = {
    mode, challenge, timed, dealerId: dealer.id, dealerIndex, botLevel: options.botLevel ?? 'normal',
    players: seats, deck, discard: [], top, color: top.color, direction: 1,
    seq: randomInt(2 ** 40), drawnId: null, penalty: null, roundEnd: null,
    message: '每人 7 张，先出完获胜', winnerIds: [], endReason: null
  }
  const first = next(s, dealer)
  switch (top.value) {
    case 'wild':
      s.color = null
      s.message = '首翻万能牌，' + first.name + ' 先选色再出牌'
      wait(s, 'color', first, now)
      break
    case 'reverse':
      s.direction = -1
      s.message = '首翻反转，发牌者先出'
      beginTurn(s, dealer, now)
      break
    case 'draw2':
    case 'skip':
      if (top.value === 'draw2') take(s, first, 2)
      s.message = first.name + (top.value === 'draw2' ? ' 摸 2 张并跳过' : ' 被跳过')
      beginTurn(s, next(s, first), now)
      break
    default:
      beginTurn(s, first, now)
  }
  return s
}

function chooseColor(s, player, color, now) {
  if (!COLORS.includes(color)) throw new Error('请选择一种颜色')
  s.color = color
  s.message = player.name + ' 选择了' + COLOR_NAMES[color] + '色'
  beginTurn(s, player, now)
}

function drawOne(s, player, now, automatic = false) {
  if (!take(s, player, 1)) throw new Error('没有可摸的牌，请出牌')
  const card = player.hand.at(-1)
  s.message = player.name + ' 摸了 1 张'
  if (!automatic && legal(s, card)) {
    s.drawnId = card.id
    wait(s, 'drawn', player, now)
  } else beginTurn(s, next(s, player), now)
}

function keep(s, player, now) {
  s.message = player.name + ' 保留了摸到的牌'
  s.drawnId = null
  beginTurn(s, next(s, player), now)
}

function challengeable(s) {
  return s.phase === 'penalty' && s.challenge && !s.penalty.stacked && s.top.value === 'draw4'
}

function accept(s, player, now) {
  const count = payPenalty(s, player, s.penalty.count)
  s.penalty = null
  s.message = player.name + ' 摸 ' + count + ' 张并跳过'
  beginTurn(s, next(s, player), now)
}

function challengeDraw4(s, player, now) {
  if (!challengeable(s)) throw new Error('本次罚摸不能质疑')
  const success = s.penalty.hadColor
  const recipient = success ? s.players.find(p => p.id === s.penalty.sourceId) : player
  const count = payPenalty(s, recipient, success ? 4 : 6)
  s.penalty = null
  s.message = (success ? '质疑成功，' : '质疑失败，') + recipient.name + ' 摸 ' + count + ' 张'
  beginTurn(s, success ? player : next(s, player), now)
}

// This continuation runs after any UNO call window. The public duration of a
// penalty response never depends on whether its recipient holds stackable cards.
function continuePlay(s, player, now) {
  if (s.penalty) {
    const target = next(s, player)
    if (s.mode === 'classic' && (s.top.value === 'draw2' || !s.challenge)) {
      accept(s, target, now)
    } else wait(s, 'penalty', target, now)
    return
  }
  const skip = s.top.value === 'skip' || (s.top.value === 'reverse' && s.players.length === 2)
  beginTurn(s, next(s, player, skip ? 2 : 1), now)
}

function play(s, player, action, now) {
  const { cardId, color, targetId, uno = false } = action
  const index = player.hand.findIndex(c => c.id === cardId)
  const card = player.hand[index]
  if (!card || !playable(s, card)) throw new Error('这张牌当前不能出')
  if (typeof uno !== 'boolean') throw new Error('报 UNO 的参数无效')
  const last = player.hand.length === 1
  const swap = !last && s.mode === 'party' && card.value === '7'
  const rotate = !last && s.mode === 'party' && card.value === '0'
  const other = s.players.find(p => p.id === targetId)
  if (swap && (!other || other === player)) throw new Error('请选择另一名玩家换手')
  if (!last && card.color === 'black' && !COLORS.includes(color)) throw new Error('请先选择颜色')

  // Record the original color check before discarding or applying any catch.
  // A +4 stacked on another penalty can never be challenged.
  if (card.value === 'draw2' || card.value === 'draw4') {
    const check = !s.penalty && card.value === 'draw4' && s.challenge
    s.penalty = {
      count: (s.penalty?.count ?? 0) + (card.value === 'draw2' ? 2 : 4),
      sourceId: player.id, stacked: !!s.penalty,
      previousColor: check ? s.color : null,
      hadColor: check && player.hand.some(c => c.color === s.color)
    }
  }
  player.hand.splice(index, 1)
  s.drawnId = null
  s.discard.push(s.top)
  s.top = card
  s.color = card.color === 'black' ? (COLORS.includes(color) ? color : s.color) : card.color
  s.message = player.name + ' 出了一张牌'
  if (card.value === 'fan') {
    for (const c of player.hand) if (c.color === card.color) s.discard.push(c)
    player.hand = player.hand.filter(c => c.color !== card.color)
    s.message = player.name + ' 清掉了全部' + COLOR_NAMES[card.color] + '牌'
  }
  if (!player.hand.length) {
    s.message = player.name + ' 出完了手牌'
    if (s.penalty) {
      const target = next(s, player)
      const count = payPenalty(s, target, s.penalty.count)
      s.message += '，' + target.name + ' 摸 ' + count + ' 张'
    }
    finish(s, 'empty', player)
    return
  }

  if (swap) {
    const hand = player.hand
    player.hand = other.hand
    other.hand = hand
    s.message = player.name + ' 和 ' + other.name + ' 交换了手牌'
  } else if (rotate) {
    const hands = s.players.map(p => p.hand)
    s.players.forEach((p, i) => { next(s, p).hand = hands[i] })
    s.message = '全桌按当前方向传递手牌'
  } else if (card.value === 'reverse') {
    s.direction *= -1
    s.message = player.name + ' 反转了方向'
  } else if (card.value === 'skip') {
    s.message = next(s, player).name + ' 被跳过'
  } else if (s.penalty) {
    s.message = (s.penalty.stacked ? '正在叠加，累计 ' : '下家待摸 ') + s.penalty.count + ' 张'
  } else if (card.color === 'black') {
    s.message = player.name + ' 指定了' + COLOR_NAMES[s.color] + '色'
  }

  if (!swap && !rotate && player.hand.length === 1) {
    if (!uno) {
      s.message = player.name + ' 只剩 1 张，尚未报 UNO'
      wait(s, 'uno', player, now)
      return
    }
    s.message = player.name + ' 报了 UNO'
  }
  continuePlay(s, player, now)
}

function resolveUno(s, actor, type, now) {
  const player = s.players.find(p => p.id === s.turnId)
  if (type === 'catch' && actor !== player) {
    const count = take(s, player, 2)
    s.message = actor.name + ' 抓到漏报，' + player.name + ' 摸 ' + count + ' 张'
  } else if (type === 'uno' && actor === player) {
    s.message = player.name + ' 补报了 UNO'
  } else throw new Error('不能执行此报牌操作')
  continuePlay(s, player, now)
}

// Only describe public effects. Never send drawn cards or the challenge proof.
function event(s, player, type, auto = false) {
  let text = s.message.startsWith(player.name + ' ') ? s.message.slice(player.name.length + 1) : s.message
  if (type === 'play' && text === '出了一张牌') text = '出了' + COLOR_NAMES[s.top.color] + ' ' + s.top.value
  if (type === 'play' && s.top.value === 'skip' && text.endsWith(' 被跳过')) text = '跳过了' + text.slice(0,-4)
  if (type === 'draw') text = '摸了 1 张'
  s.lastEvent = { id: player.id, type, text: (auto ? '超时 · ' : '') + text }
}

export function act(s, playerId, action, now = Date.now()) {
  const player = s.players.find(p => p.id === playerId)
  if (!player) throw new Error('观战玩家不能操作')
  if (s.phase === 'ended') throw new Error('本局已经结束')
  if (now >= s.deadline) throw new Error('操作已超时')
  if (action?.seq !== s.seq) throw new Error('牌局已更新，请按当前局面操作')
  const { type } = action
  if (s.phase === 'uno') resolveUno(s, player, type, now)
  else if (s.turnId !== player.id) throw new Error('还没轮到你')
  else if (type === 'play') play(s, player, action, now)
  else if (type === 'color' && s.phase === 'color') chooseColor(s, player, action.color, now)
  else if (type === 'draw' && s.phase === 'play') drawOne(s, player, now)
  else if (type === 'keep' && s.phase === 'drawn') keep(s, player, now)
  else if (type === 'accept' && s.phase === 'penalty') accept(s, player, now)
  else if (type === 'challenge') challengeDraw4(s, player, now)
  else throw new Error('当前阶段不能这样操作')
  event(s, player, type)
  if(type==='play'&&s.mode==='party'&&s.top.value==='7'&&player.hand.length)
    s.lastEvent.targetId=action.targetId
  s.seq++
  return true
}

function automaticTurn(s, player, now) {
  const legalCards = player.hand.filter(c => legal(s, c))
  const card = legalCards.find(isNumber)
    ?? legalCards.find(c => c.color !== 'black')
    ?? legalCards.find(c => c.value === 'wild')
    ?? legalCards.find(c => c.value === 'draw4' && (!s.challenge || !player.hand.some(h => h.color === s.color)))
  if (!card) return drawOne(s, player, now, true)
  const count = color => player.hand.filter(c => c.color === color).length
  const color = COLORS.reduce((best, c) => count(c) > count(best) ? c : best)
  play(s, player, { cardId: card.id, color, targetId: next(s, player).id, uno: true }, now)
}

function finishTimed(s) {
  s.message = '时间到，按剩牌分结算'
  if (s.penalty) {
    // If a catch window is open, turnId still points to the offender, not the
    // recipient. Resolve the penalty against the actual next seat.
    const target = next(s, s.players.find(p => p.id === s.penalty.sourceId))
    const count = payPenalty(s, target, s.penalty.count)
    s.message = '时间到，' + target.name + ' 摸 ' + count + ' 张后结算'
  }
  finish(s, 'time')
}

export function tick(s, now = Date.now()) {
  if (s.phase === 'ended' || now < s.deadline) return false
  const player = s.players.find(p => p.id === s.turnId)
  const phase = s.phase, top = s.top
  if (s.roundEnd != null && now >= s.roundEnd) finishTimed(s)
  else if (s.phase === 'play') automaticTurn(s, player, now)
  else if (s.phase === 'drawn') keep(s, player, now)
  else if (s.phase === 'color') chooseColor(s, player, COLORS[randomInt(4)], now)
  else if (s.phase === 'penalty') accept(s, player, now)
  else if (s.phase === 'uno') {
    s.message = '抓漏报时间结束'
    continuePlay(s, player, now)
  }
  // A missed declaration expires without an actor. Let the client show the
  // resolved message, including any immediate penalty in classic mode.
  if (phase === 'uno' || (s.roundEnd != null && now >= s.roundEnd)) s.lastEvent = null
  else event(s, player, phase === 'play' ? (s.top === top ? 'draw' : 'play')
    : phase === 'drawn' ? 'keep' : phase === 'penalty' ? 'accept' : 'color', true)
  s.seq++
  return true
}

export function view(s, playerId) {
  const me = s.players.find(p => p.id === playerId)
  const active = !!me && s.turnId === playerId
  const playableCards = active ? me.hand.filter(c => playable(s, c)) : []
  return {
    mode: s.mode, challenge: s.challenge, timed: s.timed, dealerId: s.dealerId, botLevel: s.botLevel,
    lastEvent: s.lastEvent ? { ...s.lastEvent } : null,
    phase: s.phase, seq: s.seq, turnId: s.turnId, deadline: s.deadline, roundEnd: s.roundEnd,
    players: s.players.map(({ id, name, avatar, hand, rank, score }) => ({
      id, name, avatar, count: hand.length, rank, score
    })),
    hand: me ? me.hand.map(c => ({ ...c })) : [],
    playableIds: playableCards.map(c => c.id),
    drawnId: active ? s.drawnId : null,
    top: { ...s.top }, color: s.color, direction: s.direction, deckCount: s.deck.length,
    drawCount: s.penalty?.count ?? 0, stacked: s.penalty?.stacked ?? false,
    sourceId: s.penalty?.sourceId ?? null, previousColor: s.penalty?.previousColor ?? null,
    canDraw: active && s.phase === 'play' && !!(s.deck.length || s.discard.length),
    canPass: active && s.phase === 'drawn',
    canAccept: active && s.phase === 'penalty',
    canChallenge: active && challengeable(s),
    canCallUno: active && s.phase === 'uno',
    canCatch: !!me && !active && s.phase === 'uno',
    riskyDraw4: s.challenge && !s.penalty && playableCards.some(c => c.value === 'draw4')
      && me.hand.some(c => c.color === s.color),
    message: s.message, endReason: s.endReason, winnerIds: [...s.winnerIds]
  }
}
