// Adapted from Fullhouse Deep CFR bot/features.py and bot/bot.py.
// Copyright (c) 2026 Advit Arora. MIT license, see fullhouse-LICENSE.txt.
import { evaluate } from '../games/poker.js'

const STREETS = ['preflop', 'flop', 'turn', 'river']
const rank = card => '23456789TJQKA'.indexOf(card[0])
const STRAIGHTS = Array.from({ length: 9 }, (_, start) =>
  Array.from({ length: 5 }, (_, i) => start + i))
STRAIGHTS.push([12, 0, 1, 2, 3]) // A-2-3-4-5

// Convert our best-five ranking to the upstream eval7 score: category at bit
// 24 and up to five zero-based tiebreak ranks in descending four-bit fields.
function strength(cards) {
  const { score } = evaluate(cards)
  let packed = score[0] << 24
  for (let i = 1; i < score.length; i++) packed |= (score[i] - 2) << (20 - 4 * i)
  return packed / 135004160
}

function draws(f, cards, hole) {
  const ranks = new Set(cards.map(rank))
  const outs = new Set()
  for (const window of STRAIGHTS) {
    const missing = window.filter(r => !ranks.has(r))
    if (missing.length === 1) outs.add(missing[0])
  }
  const flush = [...'cdhs'].find(suit => cards.filter(c => c[1] === suit).length === 4)
  if (flush) {
    const highest = Math.max(...cards.filter(c => c[1] === flush).map(rank))
    f[2] = 1
    f[6] = Number(hole.some(c => c[1] === flush && rank(c) === highest))
  }
  f[3] = Number(outs.size >= 2)
  f[4] = Number(outs.size === 1)
  f[5] = (outs.size * 4 + (flush ? 9 - Math.min(2, outs.size) : 0)) / 20
}

function cardFeatures(f, hole, board, street, tables) {
  const [a, b] = hole.map(rank)
  const hi = Math.max(a, b), lo = Math.min(a, b)
  const suited = hole[0][1] === hole[1][1]
  f[0] = hi === lo ? tables.paired[hi] : (suited ? tables.suited : tables.offsuit)[hi * 13 + lo]
  f[7] = hi / 12
  f[8] = lo / 12
  f[9] = Number(suited)
  f[10] = Number(hi === lo)
  f[11] = Math.max(0, hi - lo - 1) / 12
  if (!board.length) return

  const cards = [...hole, ...board]
  f[1] = strength(cards)
  if (street < 3) draws(f, cards, hole)
  const ranks = board.map(rank)
  const unique = new Set(ranks)
  let close = 0
  for (let i = 0; i < ranks.length; i++) {
    for (let j = i + 1; j < ranks.length; j++) {
      if (Math.abs(ranks[i] - ranks[j]) <= 2) close++
    }
  }
  f[12] = Number(unique.size < ranks.length)
  f[13] = Number(board.every(c => c[1] === board[0][1]))
  f[14] = ranks.filter(r => r > hi).length / 5
  f[15] = (2 * close) / (ranks.length * (ranks.length - 1))
  f[16] = Number(STRAIGHTS.some(window => window.filter(r => unique.has(r)).length >= 3))
}

// Python round() resolves a half-chip tie toward the nearest even integer.
function halfPot(amount) {
  const floor = Math.floor(amount / 2)
  return amount % 2 && floor % 2 ? floor + 1 : floor
}

function actionMenu(g, me, owed, maxOpponent) {
  const { check, minRaise, maxRaise, allIn } = g.legal
  const actions = [
    owed > 0 ? { type: 'fold' } : null,
    { type: check ? 'check' : 'call' },
    null, null, null
  ]
  if (minRaise == null || me.stack <= owed) return actions
  const afterCall = g.pot + owed
  const raiseTo = increment => {
    const amount = me.bet + owed + increment
    return amount >= minRaise && amount < maxRaise ? { type: 'raise', amount } : null
  }
  actions[2] = raiseTo(halfPot(afterCall))
  actions[3] = raiseTo(afterCall)
  // The trained action abstraction reserves jams for low effective SPR.
  const effective = Math.min(me.stack, maxOpponent || me.stack)
  if (allIn && effective / Math.max(g.pot, 1) < 4) actions[4] = { type: 'allIn' }
  return actions
}

/** Accept only the active seat's poker.view() snapshot. */
export function encodePoker(g, id, tables) {
  const seat = g.players.findIndex(p => p.id === id)
  const dealer = g.players.findIndex(p => p.id === g.dealerId)
  const street = STREETS.indexOf(g.phase)
  const me = g.players[seat]
  if (g.players.length !== 6 || street < 0 || dealer < 0 || !g.legal ||
      g.turnId !== id || !me || me.cards.length !== 2) {
    throw new Error('Fullhouse 需要六人桌当前行动者的视图')
  }
  const f = new Float32Array(51)
  cardFeatures(f, me.cards, g.board, street, tables)
  f[17 + street] = 1
  f[21 + (seat - dealer + 6) % 6] = 1

  // The training stack is 100 big blinds. A fresh 50 BB seat here encodes as 0.5.
  const unit = g.bigBlind * 100
  const active = g.players.filter(p => !p.folded)
  const opponents = active.filter(p => p.id !== id)
  const stacks = opponents.map(p => p.stack).sort((a, b) => b - a)
  const owed = Math.max(0, g.currentBet - me.bet)
  f[27] = g.pot / unit
  f[28] = me.stack / unit
  f[29] = Math.min(10, Math.min(me.stack, ...stacks) / Math.max(1, g.pot)) / 10
  f[30] = owed > 0 ? owed / (g.pot + owed) : 0
  stacks.forEach((stack, i) => { f[31 + i] = stack / unit })

  const aggression = g.currentBet > (street === 0 ? g.bigBlind : 0)
  f[36] = Math.min(4, g.raiseCount || Number(aggression)) / 4
  f[37] = Number(g.lastRaiserId != null || aggression)
  f[38] = Number(g.lastRaiserId === id)
  f[39] = me.bet / unit
  f[40] = me.total / unit
  f[41] = g.currentBet / Math.max(g.pot, 1)
  f[42] = owed / Math.max(me.stack, 1)
  f[43] = Math.max(0, ...opponents.map(p => p.bet)) / unit
  f[44] = Math.max(0, ...opponents.map(p => p.total)) / unit
  f[45] = active.length / 6
  const actions = actionMenu(g, me, owed, stacks[0])
  actions.forEach((action, i) => { f[46 + i] = Number(action !== null) })
  if (!f.every(Number.isFinite)) throw new Error('Fullhouse 特征编码无效')
  return { features: f, actions }
}
