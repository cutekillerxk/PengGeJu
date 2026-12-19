import { randomInt } from 'node:crypto'
import { classify, beats } from './ddz-combo.js'

const suits = ['♠', '♥', '♣', '♦']
const turnMs = 45_000
const maxRedeals = 2
const descending = (a, b) => b.rank - a.rank || a.id - b.id

function shuffle() {
  const deck = Array.from({ length: 54 }, (_, id) => ({
    id, rank: id < 52 ? 3 + Math.floor(id / 4) : id - 36, suit: id < 52 ? suits[id % 4] : '',
  }))
  for (let i = 53; i > 0; i--) {
    const j = randomInt(i + 1)
    const temp = deck[i]
    deck[i] = deck[j]
    deck[j] = temp
  }
  return deck
}

function next(s, seat) {
  return s.players[(s.players.indexOf(seat) + 1) % 3]
}

function turn(s, seat, now) {
  s.turnId = seat.id
  seat.last = null
  s.deadline = now + turnMs
}

function deal(s, first, now) {
  const deck = shuffle()
  s.history = []
  for (const seat of s.players) {
    seat.hand = deck.splice(-17).sort(descending)
    seat.last = null
    seat.bid = null
  }
  s.bottom = deck
  s.highBid = 0
  s.bidderId = null
  turn(s, first, now)
}

export function create(players, { handNumber = 1, botLevel = 'normal' } = {}, now = Date.now()) {
  if (players.length !== 3 || new Set(players.map(p => p.id)).size !== 3) throw Error('斗地主需要恰好 3 位玩家')
  const seats = players.map(({ id, name, avatar, bot }) => ({
    id, name, avatar, bot: !!bot, delta: 0, plays: 0,
  }))
  const s = {
    players: seats, handNumber, botLevel, phase: 'bid', seq: randomInt(2 ** 40), multiplier: 1,
    redeals: 0, baseScore: 0, forced: false, landlordId: null, lead: null,
    lastAction: null, winnerIds: [], spring: '',
  }
  deal(s, seats[randomInt(3)], now)
  return s
}

function record(s, player, label, auto, cards = []) {
  player.last = { label, cards, auto }
  s.lastAction = { id: player.id, ...player.last }
  // Capture accepted public plays, including a final winning play and both
  // passes before the trick is cleared. Never record bids or unplayed cards.
  if (s.phase === 'play') {
    s.history.push({ id: player.id, ranks: cards.map(c => c.rank).sort((a, b) => a - b) })
  }
}

function bid(s, player, action, now, auto) {
  const { score } = action
  if (action.type !== 'bid' || !Number.isInteger(score) || score < 0 || score > 3)
    throw Error('请选择不叫、1 分、2 分或 3 分')
  if (score && score <= s.highBid) throw Error('请叫更高的分数或选择不叫')
  player.bid = score
  record(s, player, score ? score + ' 分' : '不叫', auto)
  if (score) {
    s.highBid = score
    s.bidderId = player.id
  }
  const following = next(s, player)
  if (score < 3 && following.bid === null) return turn(s, following, now)
  if (!s.highBid && s.redeals < maxRedeals) {
    s.redeals++
    s.lastAction.label = '无人叫分，重新发牌'
    return deal(s, next(s, following), now)
  }
  // After two redeals everyone has opened once. A third all-pass deal
  // assigns that deal's opener at the minimum stake, even on timeouts.
  s.forced = !s.highBid
  s.baseScore = s.highBid || 1
  s.landlordId = s.bidderId ?? following.id
  if (s.forced) s.lastAction.label = '连续三轮无人叫分，首家以 1 分当地主'
  s.phase = 'play'
  const landlord = s.players.find(p => p.id === s.landlordId)
  landlord.hand.push(...s.bottom)
  landlord.hand.sort(descending)
  for (const p of s.players) p.last = null
  turn(s, landlord, now)
}

function finish(s, winner) {
  const solo = winner.id === s.landlordId
  const landlord = s.players.find(p => p.id === s.landlordId)
  if (solo && s.players.every(p => p === landlord || !p.plays)) s.spring = '春天'
  if (!solo && landlord.plays === 1) s.spring = '反春'
  if (s.spring) s.multiplier *= 2
  const points = s.baseScore * s.multiplier
  for (const p of s.players) {
    const won = (p === landlord) === solo
    if (won) s.winnerIds.push(p.id)
    p.delta = (p === landlord ? 2 : 1) * points * (won ? 1 : -1)
  }
  s.phase = 'ended'
  s.turnId = s.deadline = null
}

function play(s, player, action, now, auto) {
  if (action.type === 'pass') {
    if (!s.lead) throw Error('你先出牌，不能不出')
    record(s, player, '不出', auto)
    const following = next(s, player)
    if (following.id === s.lead.id) {
      s.lead = null
      for (const p of s.players) p.last = null
    }
    return turn(s, following, now)
  }
  const { ids } = action
  if (action.type !== 'play' || !Array.isArray(ids) || !ids.length || ids.length > player.hand.length)
    throw Error('请选择要出的牌')
  const cards = player.hand.filter(c => ids.includes(c.id))
  if (cards.length !== ids.length) throw Error('请勿重复选牌或使用手牌之外的牌')
  const combo = classify(cards)
  if (!combo) throw Error('选中的牌不能组成有效牌型')
  if (!beats(combo, s.lead)) throw Error('需要同牌型、同张数且更大，或使用炸弹、王炸')
  player.hand = player.hand.filter(c => !ids.includes(c.id))
  player.plays++
  if (combo.type === 'bomb' || combo.type === 'rocket') s.multiplier *= 2
  record(s, player, combo.label, auto, cards)
  s.lead = { id: player.id, ...combo, cards }
  if (!player.hand.length) return finish(s, player)
  turn(s, next(s, player), now)
}

function apply(s, player, action, now, auto) {
  if (s.phase === 'bid') bid(s, player, action, now, auto)
  else play(s, player, action, now, auto)
  s.seq++
}

export function act(s, id, action, now = Date.now()) {
  if (s.phase === 'ended') throw Error('本局已结束')
  if (id !== s.turnId) throw Error('还没轮到你')
  if (action?.seq !== s.seq || now >= s.deadline) throw Error('回合已更新，请重新操作')
  apply(s, s.players.find(p => p.id === id), action, now, false)
}

export function tick(s, now = Date.now()) {
  if (s.deadline == null || now < s.deadline) return false
  const player = s.players.find(p => p.id === s.turnId)
  const fallback = s.phase === 'bid' ? { type: 'bid', score: 0 } :
    s.lead ? { type: 'pass' } : { type: 'play', ids: [player.hand.at(-1).id] }
  apply(s, player, fallback, now, true)
  return true
}

// A single wing can use two cards of one rank. Paired wings must have
// distinct ranks. Walk each rank at most once, ignoring equivalent suits.
function allWings(body, available, buckets, width, groups, suggest) {
  const picked = [...body]
  function add(start, remaining) {
    if (!remaining) return suggest(picked)
    for (let i = start; i < available.length; i++) {
      const pile = buckets[available[i]]
      const limit = Math.min(2, pile.length, remaining * width)
      for (let take = width; take <= limit; take += width) {
        picked.push(...pile.slice(0, take))
        add(i + 1, remaining - take / width)
        picked.length -= take
      }
    }
  }
  add(0, groups)
}

// Both paths use the same shape checks as act(). Human hints prefer natural
// groups; the bot evaluates every distinct wing combination, never 2^20 subsets.
function choicesFor(hand, lead, exhaustive = false) {
  const buckets = Array.from({ length: 18 }, () => [])
  for (const c of hand) buckets[c.rank].push(c)
  const ranks = []
  for (let r = 3; r <= 17; r++) if (buckets[r].length) ranks.push(r)
  const rocket = buckets[16].length && buckets[17].length
  const choices = []
  function suggest(cards) {
    if (lead && cards.length !== lead.size && cards.length !== 4 && cards.length !== 2) return
    const combo = classify(cards)
    if (!beats(combo, lead)) return
    if (exhaustive) return choices.push(cards.map(c => c.id))
    let cost = combo.rank - (lead ? 0 : cards.length * 2)
    if (combo.type === 'bomb' || combo.type === 'rocket') cost += 100
    if (cards.length === hand.length) cost = -1000
    else {
      const counts = Array(18).fill(0)
      for (const c of cards) counts[c.rank]++
      for (const r of ranks) {
        if (!counts[r]) continue
        if (counts[r] < buckets[r].length) cost += buckets[r].length === 4 ? 140 : 12
        if (rocket && r > 15 && combo.type !== 'rocket') cost += 140
      }
    }
    choices.push({ cost, ids: cards.map(c => c.id) })
  }
  function attach(body, groups) {
    if (hand.length < body.length + groups) return
    const available = ranks.filter(r => !body.some(c => c.rank === r))
    for (const width of [1, 2]) {
      if (lead && lead.size !== body.length + width * groups) continue
      if (exhaustive) {
        allWings(body, available, buckets, width, groups, suggest)
        continue
      }
      const wing = []
      const penalty = r => (buckets[r].length - width) * 12 + r + (rocket && r >= 16 ? 80 : 0)
      available.sort((a, b) => penalty(a) - penalty(b))
      for (const r of available) {
        if (buckets[r].length < width || (rocket && r === 17)) continue
        const count = width === 2 ? 2 : Math.min(2, groups - wing.length)
        wing.push(...buckets[r].slice(0, count))
        if (wing.length === width * groups) {
          suggest([...body, ...wing])
          break
        }
      }
    }
  }
  for (const r of ranks) {
    const pile = buckets[r]
    for (let width = 1; width <= pile.length; width++) {
      const body = pile.slice(0, width)
      suggest(body)
      if (width >= 3) attach(body, width === 3 ? 1 : 2)
      if (width > 3) continue
      const min = [0, 5, 3, 2][width]
      for (let end = r + 1; end <= 14 && buckets[end].length >= width; end++) {
        body.push(...buckets[end].slice(0, width))
        const n = end - r + 1
        if (n < min) continue
        suggest(body)
        if (width === 3) attach(body, n)
      }
    }
  }
  if (rocket) suggest([buckets[16][0], buckets[17][0]])
  if (exhaustive) return choices
  return choices.sort((a, b) => a.cost - b.cost).map(c => c.ids)
}

export function view(s, id) {
  const hand = s.players.find(p => p.id === id)?.hand ?? []
  const mine = s.phase === 'play' && s.turnId === id
  return {
    phase: s.phase, handNumber: s.handNumber, botLevel: s.botLevel, seq: s.seq, deadline: s.deadline, turnId: s.turnId,
    players: s.players.map(({ id, name, avatar, bot, hand, delta, last, bid }) => ({
      id, name, avatar, bot, count: hand.length, delta, last, bid,
      ...(s.phase === 'ended' ? { hand } : {}),
    })),
    hand, landlordId: s.landlordId, bidderId: s.bidderId, bottom: s.landlordId == null ? [] : s.bottom,
    highBid: s.highBid, baseScore: s.baseScore, forced: s.forced,
    multiplier: s.multiplier, redeals: s.redeals, lead: s.lead, canPass: mine && !!s.lead,
    hints: mine ? choicesFor(hand, s.lead) : [],
    winnerIds: s.winnerIds, spring: s.spring, lastAction: s.lastAction,
  }
}

// Not sent to browser clients. Build from this seat's filtered snapshot and
// public history only, so model inference cannot inspect other hands.
export function botView(s, id) {
  const g = view(s, id)
  const history = s.history.map(h => ({ id: h.id, ranks: [...h.ranks] }))
  const options = g.phase === 'play' && g.turnId === id ? choicesFor(g.hand, g.lead, true) : []
  return { ...g, history, options }
}
