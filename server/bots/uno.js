import { points } from '../games/uno.js'

const colors = ['red', 'yellow', 'green', 'blue']

function strongestColor(hand, random) {
  const scores = colors.map(color => {
    const group = hand.filter(c => c.color === color)
    return group.length + (group.some(c => c.value === 'fan') ? group.length - 1 : 0)
  })
  const best = colors.filter((_, i) => scores[i] === Math.max(...scores))
  return best[Math.floor(random() * best.length)]
}

// A known hand can finish on the offered top card with one play. This also
// catches a whole suit going out together when a fan changes hands.
function canFinish(hand, top) {
  const color = top.color === 'black' ? hand[0].color : top.color
  if (hand.length === 1) {
    const [card] = hand
    return card.color === 'black' || card.color === color || card.value === top.value
  }
  return hand.some(c => c.value === 'fan' && (c.color === color || top.value === 'fan') &&
    hand.every(other => other.color === c.color))
}

function noPlay(g, random) {
  if (g.canChallenge && g.botLevel !== 'easy') {
    // Public hand size is a weak prior only. Never inspect the challenged hand.
    const size = g.players.find(p => p.id === g.sourceId)?.count || 0
    const chance = g.botLevel === 'hard' ? Math.min(.85, 1 - .78 ** size) : Math.min(.65, .08 + .07 * size)
    if (random() < chance) return { type: 'challenge' }
  }
  if (g.canAccept) return { type: 'accept' }
  if (g.canDraw) return { type: 'draw' }
  if (g.canPass) return { type: 'keep' }
  return null
}

const danger = p => p.count === 1 ? 24 : p.count === 2 ? 10 : 0

// The actor only knows the hand it would give away. A 7 can choose its
// recipient, whereas a 0 always sends to next and receives from previous.
function exchangeScore(card, remaining, source, next) {
  const giveToNext = card.value === '0' || source.id === next.id
  if (giveToNext && canFinish(remaining, card)) return -200
  const gain = remaining.length - source.count
  if (gain < 0 || (remaining.length === 1 && !giveToNext)) return -10 + 6 * gain
  const interrupt = giveToNext && remaining.length > next.count
  return 1 + 7 * gain + (source.count === 1 ? 8 : 0) + (interrupt ? danger(next) : 0)
}

function playScore(g, card, remaining, next, previous, afterNext) {
  const value = card.value
  const duel = g.players.length === 2
  const penalty = value === 'draw2' || value === 'draw4'
  const skip = value === 'skip' || value === 'reverse'
  if (value === 'draw4' && g.riskyDraw4) return -60
  // A two-seat skip or reversal guarantees the next move; classic penalties
  // do too, since the recipient cannot stack or win a truthful challenge.
  if (duel && (skip || (penalty && g.mode === 'classic')) && canFinish(remaining, card)) return 500
  let score
  if (value === 'fan') score = 3 + 10 * (g.hand.length - 1 - remaining.length)
  else if (value === 'wild') score = 1
  else if (value === 'draw4') score = 2
  else if (penalty || skip) score = penalty ? 6.5 : value === 'skip' ? 6 : 5
  else score = 4 + Number(value) * .08

  if (penalty || skip) {
    const recipient = value === 'reverse' ? previous : afterNext
    const avoided = danger(next) - (duel ? 0 : danger(recipient))
    // A last-card penalty can be stacked in party mode; a skip cannot.
    score += avoided + (duel ? 3 : 0) - (penalty && g.mode === 'party' && danger(next) ? 2 : 0)
    // A skip cannot be stacked onto. Keep a one-card opponent off the lead.
    if (g.botLevel === 'hard' && skip && next.count === 1 && (duel || recipient.count > 1)) score += 12
  }
  if (g.botLevel === 'hard' && canFinish(remaining, card)) score += 7
  if (remaining.length === 1) {
    const [last] = remaining
    if (last.color === 'black') score += 9
    else if (card.color === 'black' || canFinish(remaining, card)) score += 3
  } else if (card.color !== 'black') {
    score += Math.min(4, remaining.filter(c => c.color === card.color).length) * .5
  }
  return Math.max(.5, score)
}

// Score only legal choices from one player's snapshot, including each possible
// exchange partner. Randomness breaks close ties without undoing a forced win.
export function unoAction(g, id, random = Math.random, now = Date.now()) {
  const easy = g.botLevel === 'easy'
  if (g.canCatch) return easy && random() < .6 ? null : { type: 'catch' }
  if (g.turnId !== id) return null
  if (g.canCallUno) return { type: 'uno' }
  if (g.phase === 'color') return { type: 'color', color: strongestColor(g.hand, random) }
  const seat = g.players.findIndex(p => p.id === id)
  const at = d => g.players[(seat + g.players.length + g.direction * d) % g.players.length]
  const next = at(1), previous = at(-1)
  const allowed = new Set(g.playableIds)
  const timeLeft = g.roundEnd == null ? Infinity : g.roundEnd - now
  const horizon = g.botLevel === 'hard' ? 20000 : easy ? 3000 : 10000
  const urgency = Math.max(0, 1 - Math.max(0, timeLeft) / horizon)
  const handPoints = cards => cards.reduce((total, c) => total + points(c), 0)
  const current = urgency ? handPoints(g.hand) : 0
  let best
  function consider(card, remaining, score, source) {
    if (easy) score = random() * 4
    if (urgency) {
      // A swap gives away our remaining cards. Estimate the incoming hand
      // from public size alone (roughly 11 points per card in a fresh deck).
      const saved = current - (source ? 11 * source.count : handPoints(remaining))
      // No second bot turn fits into the last 800 ms. A guaranteed follow-up
      // such as a two-seat skip no longer outweighs the actual score.
      if (timeLeft < 800) score = saved + Math.min(10, score) * .01
      else score += urgency * saved
    }
    score += random() * .2
    const targetId = card.value === '7' ? source?.id : undefined
    if (!best || score > best.score) best = { card, score, targetId }
  }
  for (const card of g.hand) {
    if (!allowed.has(card.id)) continue
    const remaining = g.hand.filter(c => card.value === 'fan' ? c.color !== card.color : c.id !== card.id)
    if (!remaining.length) return { type: 'play', cardId: card.id, uno: true }
    if (g.mode === 'party' && card.value === '7') {
      for (const p of g.players) {
        if (p.id !== id) consider(card, remaining, exchangeScore(card, remaining, p, next), p)
      }
    } else if (g.mode === 'party' && card.value === '0') {
      consider(card, remaining, exchangeScore(card, remaining, previous, next), previous)
    } else consider(card, remaining, playScore(g, card, remaining, next, previous, at(2)))
  }
  if (!best) return noPlay(g, random)
  if (best.score < 0 && (g.canDraw || g.canPass)) return noPlay(g, random)
  const move = { type: 'play', cardId: best.card.id, uno: !easy || random() >= .2 }
  if (best.card.color === 'black') move.color = strongestColor(g.hand, random)
  if (best.targetId != null) move.targetId = best.targetId
  return move
}
