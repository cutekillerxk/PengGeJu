import { randomInt } from 'node:crypto'

const RANKS = '23456789TJQKA'
const SUITS = 'shdc'
const CATEGORIES = ['高牌', '一对', '两对', '三条', '顺子', '同花', '葫芦', '四条', '同花顺']
const STREETS = ['preflop', 'flop', 'turn', 'river']
const STREET_NAMES = ['翻牌前', '翻牌', '转牌', '河牌']
const MOVE_MS = 30_000
export const START = 1000
export const SMALL_BLINDS = Object.freeze([10, 50, 100])

function shuffle() {
  const cards = [...SUITS].flatMap(suit => [...RANKS].map(rank => rank + suit))
  for (let i = cards.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    const swap = cards[i]
    cards[i] = cards[j]
    cards[j] = swap
  }
  return cards
}

// Rank vectors use the category first, then the exact tie breakers in order.
function compare(a, b) {
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return a[i] - b[i]
  }
  return 0
}

function straightHigh(ranks) {
  const values = new Set(ranks)
  if (values.has(14)) values.add(1)
  let streak = 0
  for (let rank = 14; rank >= 1; rank--) {
    streak = values.has(rank) ? streak + 1 : 0
    if (streak === 5) return rank + 4
  }
  return 0
}

// Evaluate the best five out of five, six or seven cards. Suits never break a tie.
export function evaluate(cards) {
  const counts = Array(15).fill(0)
  const suits = { s: [], h: [], d: [], c: [] }
  for (const [rank, suit] of cards) {
    const value = RANKS.indexOf(rank) + 2
    counts[value]++
    suits[suit].push(value)
  }
  const ranks = []
  for (let r = 14; r >= 2; r--) if (counts[r]) ranks.push(r)
  const flush = Object.values(suits).find(group => group.length >= 5)
  const straightFlush = flush && straightHigh(flush)
  const quad = ranks.find(r => counts[r] === 4)
  const trip = ranks.find(r => counts[r] === 3)
  const pairs = ranks.filter(r => counts[r] >= 2 && r !== trip)
  const straight = straightHigh(ranks)
  let score
  if (straightFlush) score = [8, straightFlush]
  else if (quad) score = [7, quad, ranks.find(r => r !== quad)]
  else if (trip && pairs.length) score = [6, trip, pairs[0]]
  else if (flush) score = [5, ...flush.sort((a, b) => b - a).slice(0, 5)]
  else if (straight) score = [4, straight]
  else if (trip) score = [3, trip, ...ranks.filter(r => r !== trip).slice(0, 2)]
  else if (pairs.length >= 2) {
    score = [2, pairs[0], pairs[1], ranks.find(r => r !== pairs[0] && r !== pairs[1])]
  } else if (pairs.length) score = [1, pairs[0], ...ranks.filter(r => r !== pairs[0]).slice(0, 3)]
  else score = [0, ...ranks.slice(0, 5)]
  return {
    score,
    handName: straightFlush === 14 ? '皇家同花顺' : CATEGORIES[score[0]]
  }
}

function note(s, message) {
  s.log.push(message)
  if (s.log.length > 12) s.log.shift()
}

function invest(s, p, amount) {
  if (!Number.isSafeInteger(amount) || amount <= 0 || amount > p.stack) throw Error('可用筹码不足')
  p.stack -= amount
  p.bet += amount
  p.total += amount
  p.allIn = p.stack === 0
  s.pot += amount
}

function blind(s, player, name, amount) {
  invest(s, player, Math.min(amount, player.stack))
  player.lastAction = name + ' ' + player.bet + (player.allIn ? '（全下）' : '')
  return player.name + ' ' + player.lastAction
}

export function create(players, options = {}, now = Date.now()) {
  if (!Array.isArray(players) || players.length < 2 || players.length > 9) {
    throw new Error('德州扑克需要 2 至 9 人')
  }
  const n = players.length
  if (players.some(p => p.id == null) || new Set(players.map(p => p.id)).size !== n) {
    throw new Error('玩家信息无效')
  }
  const smallBlind = options?.smallBlind === undefined ? SMALL_BLINDS[0] : options.smallBlind
  if (!SMALL_BLINDS.includes(smallBlind)) throw Error('盲注可选 10/20、50/100 或 100/200')
  const bigBlind = 2 * smallBlind
  // The room supplies each player's carry-over before posting the blinds.
  // A busted player must rebuy or watch, never silently get a fresh stack.
  let total = 0
  for (const { stack = START } of players) {
    if (!Number.isSafeInteger(stack) || stack < 1 || !Number.isSafeInteger(total + stack)) {
      throw new Error('请带正整数筹码上桌，输光后可选择补码或观战')
    }
    total += stack
  }
  const handNumber = Number.isSafeInteger(options?.handNumber) && options.handNumber > 0
    ? options.handNumber : 1
  const previous = players.findIndex(p => p.id === options?.previousDealerId)
  const dealer = previous < 0 ? (handNumber - 1) % n : (previous + 1) % n
  // Heads-up: the dealer posts the small blind and acts first before the flop.
  const small = n === 2 ? dealer : (dealer + 1) % n
  const big = (small + 1) % n
  const s = {
    phase: 'preflop', handNumber, dealerId: players[dealer].id, botLevel: options?.botLevel ?? 'normal',
    smallBlind, bigBlind, smallBlindId: players[small].id, bigBlindId: players[big].id,
    turnId: null, deadline: null, board: [], deck: shuffle(),
    currentBet: bigBlind, lastRaise: bigBlind, raiseCount: 0, lastRaiserId: null,
    pot: 0, winners: [], showdown: false, log: [],
    players: players.map(({ id, name, avatar, bot, stack = START }) => ({
      id, name, avatar, bot:!!bot, cards: [], shownCard: null, stack, startStack: stack, bet: 0, total: 0, shoved: false,
      folded: false, allIn: false, actedAt: null, lastAction: '', won: 0
    }))
  }
  for (let i = 0; i < n * 2; i++) s.players[(dealer + 1 + i) % n].cards.push(s.deck.pop())
  const sb = blind(s, s.players[small], '小盲', smallBlind)
  const bb = blind(s, s.players[big], '大盲', bigBlind)
  note(s, sb + '，' + bb)
  advance(s, big, now)
  return s
}

function legalFor(s, p) {
  const due = s.currentBet - p.bet
  const max = p.bet + p.stack
  const min = s.currentBet + s.lastRaise
  // One short all-in does not reopen betting. Several may add up to a full raise.
  const reopened = p.actedAt === null || s.currentBet - p.actedAt >= s.lastRaise
  const opponent = s.players.some(other => other !== p && !other.folded && !other.allIn)
  const raise = reopened && opponent && max > s.currentBet
  return {
    check: due === 0, call: Math.min(due, p.stack),
    minRaise: raise && max >= min ? min : null,
    maxRaise: raise && max >= min ? max : null,
    allIn: raise || max <= s.currentBet
  }
}

// Unmatched chips belong to the bettor. They do not count as a won pot.
function refund(s) {
  const [first, second] = [...s.players].sort((a, b) => b.bet - a.bet)
  const excess = first.bet - second.bet
  if (!excess) return
  first.bet -= excess
  first.total -= excess
  first.stack += excess
  first.allIn = false
  s.pot -= excess
  note(s, first.name + ' 收回未跟注的 ' + excess + ' 分')
}

// Seven public cards at showdown. Prefer a board-only solution when there
// are several equal best hands. No comparison here affects the payout.
export function winningMask(board, hole) {
  if (board.length !== 5 || hole.length !== 2) return 0
  const cards = [...board, ...hole]
  const best = evaluate(cards).score
  for (let i = 6; i > 0; i--) {
    for (let j = i - 1; j >= 0; j--) {
      const five = cards.filter((_, k) => k !== i && k !== j)
      if (compare(evaluate(five).score, best) === 0) return 127 ^ (1 << i) ^ (1 << j)
    }
  }
  return 0
}

function finish(s, live) {
  s.phase = 'ended'
  s.turnId = null
  s.deadline = null
  s.currentBet = 0
  s.raiseCount = 0
  s.lastRaiserId = null
  s.showdown = live.length > 1
  for (const p of s.players) p.bet = 0
  const hands = new Map()
  if (!s.showdown) {
    live[0].won = s.pot
  } else {
    for (const p of live) hands.set(p, evaluate([...s.board, ...p.cards]))
    // Order clockwise from the button for any odd chips in a split pot.
    const first = s.players.findIndex(p => p.id === s.dealerId) + 1
    const seats = [...s.players.slice(first), ...s.players.slice(0, first)]
    // Folded chips stay in the current pot. Creating a split for every folded
    // contribution could award more than one odd chip for the same tied pot.
    const levels = [...new Set(live.map(p => p.total))].sort((a, b) => a - b)
    let previous = 0
    for (const level of levels) {
      const amount = seats.reduce((sum, p) =>
        sum + Math.max(0, Math.min(p.total, level) - previous), 0)
      previous = level
      if (!amount) continue
      const eligible = seats.filter(p => !p.folded && p.total >= level)
      const winners = []
      for (const p of eligible) {
        const diff = winners.length ? compare(hands.get(p).score, hands.get(winners[0]).score) : 1
        if (diff > 0) winners.length = 0
        if (diff >= 0) winners.push(p)
      }
      const share = Math.floor(amount / winners.length)
      winners.forEach((p, index) => { p.won += share + Number(index < amount % winners.length) })
    }
  }
  for (const p of live) {
    if (!p.won) continue
    if (s.showdown) p.winningMask = winningMask(s.board, p.cards)
    p.stack += p.won
    const handName = hands.get(p)?.handName ?? '其他玩家弃牌'
    s.winners.push({ id: p.id, amount: p.won, handName })
    note(s, p.name + ' 赢得 ' + p.won + ' 分（' + handName + '）')
  }
}

function dealStreet(s, next) {
  s.deck.pop() // Burn before each street.
  const count = next === 1 ? 3 : 1
  for (let i = 0; i < count; i++) s.board.push(s.deck.pop())
  note(s, STREET_NAMES[next] + '，底池 ' + s.pot + ' 分')
}

// No additional betting, confirmations or bot jobs. The invited seat rotates,
// but any live player can open a street or finish the entire deal immediately.
function invite(s, live, after, now, first) {
  const seats = live.filter(p => p.runout && !p.bot)
  const index = seats.findIndex(p => p.id === after)
  s.openerId = seats[(index + 1) % seats.length].id
  s.deadline = now + (s.board.length === 4 ? 1650 : first ? 1450 : 900)
}

function openStreet(s, playerId, now, all = false) {
  const live = s.players.filter(p => !p.folded)
  for (const p of live) p.tabled = true
  const actor = live.find(p => p.id === playerId)
  let next = s.board.length === 0 ? 1 : s.board.length - 1
  const text = all ? '一键开完' : '开了' + STREET_NAMES[next]
  s.lastEvent = actor ? { id: actor.id, type: all ? 'fastRunout' : 'runout', text } : null
  if (actor) note(s, actor.name + ' ' + text)
  do {
    dealStreet(s, next++)
  } while (all && s.board.length < 5)
  if (s.board.length === 5) return finish(s, live)
  invite(s, live, playerId ?? s.openerId, now, false)
}

function runout(s, playerId, action, now) {
  const p = s.players.find(p => p.id === playerId)
  if (!p || p.folded) throw Error('只有在局玩家可以开牌')
  if (action?.type === 'tableCards') {
    if (p.tabled) throw Error('已摊牌')
    p.tabled = true
    s.lastEvent = { id: playerId, type: 'tableCards', text: '摊开了底牌' }
    note(s, p.name + ' 摊开了底牌')
    return
  }
  if (action?.type === 'fastRunout') return openStreet(s, playerId, now, true)
  if (action?.type !== 'runout' || action.board !== s.board.length) throw Error('请按当前牌面开牌')
  openStreet(s, playerId, now)
}

function advance(s, after, now) {
  while (true) {
    const live = s.players.filter(p => !p.folded)
    const active = live.filter(p => !p.allIn)
    if (live.length > 1) {
      // Keep the nominal big blind while two players can still bet. When
      // everyone else is all-in, only the actual live wager can be called.
      if (active.length === 1) s.currentBet = Math.max(...live.map(p => p.bet))
      for (let i = 1; i <= s.players.length; i++) {
        const p = s.players[(after + i) % s.players.length]
        if (p.folded || p.allIn) continue
        if (p.bet < s.currentBet || (active.length > 1 && p.actedAt === null)) {
          s.turnId = p.id
          s.deadline = now + MOVE_MS
          return
        }
      }
    }
    refund(s)
    if (live.length === 1 || s.phase === 'river') return finish(s, live)
    const next = STREETS.indexOf(s.phase) + 1
    s.phase = STREETS[next]
    s.currentBet = 0
    s.lastRaise = s.bigBlind ?? 20
    s.raiseCount = 0
    s.lastRaiserId = null
    for (const p of s.players) {
      p.bet = 0
      p.actedAt = null
      if (!p.folded && !p.allIn) p.lastAction = ''
    }
    // Legacy clients and unattended tables keep the immediate settlement.
    if (active.length <= 1 && live.some(p => p.runout && !p.bot)) {
      s.phase = 'runout'
      s.turnId = null
      for (const p of live) p.tabled = p.bot
      invite(s, live, null, now, true)
      return
    }
    dealStreet(s, next)
    after = s.players.findIndex(p => p.id === s.dealerId)
  }
}

function move(s, playerId, action, now, automatic) {
  const index = s.players.findIndex(p => p.id === playerId)
  if (index < 0 || playerId !== s.turnId) throw new Error('还没轮到你')
  const p = s.players[index]
  const legal = legalFor(s, p)
  let label
  switch (action?.type) {
    case 'fold':
      p.folded = true
      label = '弃牌'
      break
    case 'check':
      if (!legal.check) throw new Error('请跟注或弃牌')
      label = '过牌'
      break
    case 'call':
      if (!legal.call) throw new Error('当前可以过牌')
      invest(s, p, legal.call)
      label = (p.allIn ? '全下跟注 ' : '跟注 ') + legal.call
      break
    case 'allIn':
    case 'raise': {
      const allIn = action.type === 'allIn'
      const amount = allIn ? p.bet + p.stack : action.amount
      if (allIn && !legal.allIn) throw new Error('当前不能全下')
      if (!allIn && (legal.minRaise === null || !Number.isSafeInteger(amount) ||
        amount < legal.minRaise || amount > legal.maxRaise)) {
        throw new Error('加注总额超出允许范围')
      }
      const previous = s.currentBet
      const added = amount - p.bet
      invest(s, p, added)
      if (amount > previous) {
        if (p.allIn) p.shoved = true
        // Track full raises on this street, excluding blinds and short all-ins.
        if (amount - previous >= s.lastRaise) {
          s.raiseCount++
          s.lastRaiserId = p.id
        }
        s.lastRaise = Math.max(s.lastRaise, amount - previous)
        s.currentBet = amount
      }
      label = amount <= previous ? '全下跟注 ' + added :
        (p.allIn ? '全下至 ' : previous ? '加注至 ' : '下注 ') + amount
      break
    }
    default:
      throw new Error('无效的操作')
  }
  if (action.runout === true) p.runout = true
  p.actedAt = s.currentBet
  p.lastAction = (automatic ? '超时' : '') + label
  s.lastEvent = { id: p.id, type: action.type, text: p.lastAction }
  note(s, p.name + ' ' + p.lastAction)
  advance(s, index, now)
}

export function act(s, playerId, action, now = Date.now()) {
  if (s.phase === 'ended') throw new Error('本局已结束')
  if (now >= s.deadline) throw new Error('本次操作已超时')
  if (s.phase === 'runout') return runout(s, playerId, action, now)
  move(s, playerId, action, now, false)
}

// Showing a hole card is independent of the betting action. Keep even a
// folded player's choice public through the end of the hand.
export function showCard(s, playerId, index) {
  const p = s.players.find(player => player.id === playerId)
  if (!p) throw Error('本手未上桌，不能亮牌')
  if (p.shownCard) throw Error('每手只能亮一张牌')
  if (index !== 0 && index !== 1) throw Error('请选择自己的一张手牌')
  p.shownCard = p.cards[index]
}

export function tick(s, now = Date.now()) {
  if (s.phase === 'ended' || now < s.deadline) return false
  if (s.phase === 'runout') {
    // Catch up in a single tick after a delayed timer. Never extend the
    // reveal window just because a participant disconnected or did nothing.
    do openStreet(s, null, s.deadline)
    while (s.phase === 'runout' && now >= s.deadline)
    return true
  }
  const p = s.players.find(player => player.id === s.turnId)
  move(s, s.turnId, { type: p.bet === s.currentBet ? 'check' : 'fold' }, now, true)
  return true
}

export function view(s, playerId) {
  const current = s.players.find(p => p.id === s.turnId && p.id === playerId)
  const legal = current ? legalFor(s, current) : null
  // Count dead money too, but never promise a short stack an inaccessible
  // side pot. This is the claimable pot after calling, before future action.
  const cap = current ? current.total + legal.call : 0
  const contestablePot = current ? s.players.reduce((sum, p) =>
    sum + (p === current ? cap : Math.min(cap, p.total)), 0) : null
  return {
    phase: s.phase, deadline: s.deadline, turnId: s.turnId, handNumber: s.handNumber, botLevel: s.botLevel,
    ...(s.phase === 'runout' ? { openerId: s.openerId } : {}),
    lastEvent: s.lastEvent ? { ...s.lastEvent } : null,
    dealerId: s.dealerId, smallBlindId: s.smallBlindId, bigBlindId: s.bigBlindId,
    smallBlind: s.smallBlind ?? 10, bigBlind: s.bigBlind ?? 20, pot: s.pot, currentBet: s.currentBet,
    raiseCount: s.raiseCount, lastRaiserId: s.lastRaiserId,
    board: [...s.board], log: [...s.log], winners: s.winners.map(w => ({ ...w })),
    legal, contestablePot,
    players: s.players.map(p => {
      const tabled = s.phase === 'runout' && !p.folded && !!p.tabled
      const visible = p.id === playerId || tabled || (s.showdown && !p.folded)
      return {
        id: p.id, name: p.name, avatar: p.avatar, stack: p.stack, startStack: p.startStack, bet: p.bet,
        total: p.total, folded: p.folded, allIn: p.allIn,
        ...(s.phase === 'runout' ? { tabled } : {}),
        cards: visible ? [...p.cards] : [], shownCard: p.shownCard ?? null, lastAction: p.lastAction, won: p.won,
        ...(s.showdown && !p.folded && p.won && p.winningMask ? { winningMask: p.winningMask } : {}),
        handName: visible && s.board.length >= 3 ? evaluate([...p.cards, ...s.board]).handName : ''
      }
    })
  }
}
