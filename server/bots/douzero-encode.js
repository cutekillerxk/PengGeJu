// Feature layout: https://github.com/kwai/DouZero/blob/main/douzero/env/env.py
// Seat order and pass semantics: https://github.com/kwai/DouZero/blob/main/douzero/env/game.py
const CARDS = 54
const HISTORY = 15

// Our 3..15 are 3..A, 2. DouZero calls the last three ranks 17, 20, 30,
// but the columns are contiguous. A pair occupies the first two bits of its
// rank regardless of suit. The two jokers have just one bit each.
const column = rank => rank <= 15 ? 4 * (rank - 3) : 52 + rank - 16
const copies = rank => rank <= 15 ? 4 : 1

function cards(vector, start, values, byId) {
  for (const value of values) {
    const rank = byId ? byId.get(value) : value
    if (!Number.isInteger(rank) || rank < 3 || rank > 17) throw Error('斗地主牌点无效')
    let bit = start + column(rank)
    const end = bit + copies(rank)
    while (bit < end && vector[bit]) bit++
    if (bit === end) throw Error('同点数牌张数超出牌组')
    vector[bit] = 1
  }
}

function bomb(ranks) {
  return (ranks.length === 4 && ranks.every(rank => rank === ranks[0])) ||
    (ranks.length === 2 && ranks.includes(16) && ranks.includes(17))
}

// Only a player's view, the complete public play history (including passes)
// and an ordered list of legal card-ID groups are needed. No bids in history.
export function encodeDouzero(g, id) {
  const index = g.players.findIndex(p => p.id === g.landlordId)
  if (index < 0 || g.players.length !== 3 || !g.players.some(p => p.id === id))
    throw Error('斗地主座次无效')
  const down = g.players[(index + 1) % 3]
  const up = g.players[(index + 2) % 3]
  const solo = id === g.landlordId
  const role = solo ? 'landlord' : id === down.id ? 'landlord_down' : 'landlord_up'
  // Feature order differs from turn order. The landlord sees up first.
  // Both farmers see landlord first, then their teammate.
  const first = solo ? up : g.players[index]
  const second = solo || id === up.id ? down : up
  const stride = solo ? 373 : 484
  const state = new Float32Array(stride - CARDS)
  const z = new Float32Array(HISTORY * CARDS)
  const byId = new Map(g.hand.map(c => [c.id, c.rank]))
  cards(state, 0, byId.values())

  // The two unseen hands form one multiset. The bottom cards are already in
  // the landlord's hand or in history and must never be subtracted separately.
  const unseen = new Int8Array(18)
  for (let rank = 3; rank <= 17; rank++) unseen[rank] = copies(rank)
  for (const rank of byId.values()) unseen[rank]--
  const played = new Map(g.players.map(p => [p.id, { all: [], last: [] }]))
  let bombs = 0
  const { history } = g
  for (let i = 0; i < history.length; i++) {
    const { id: actor, ranks } = history[i]
    const seat = played.get(actor)
    seat.last = ranks
    seat.all.push(...ranks)
    for (const rank of ranks) unseen[rank]--
    if (bomb(ranks)) bombs++
    // Three consecutive 54-bit actions per timestep, oldest first. Passes
    // occupy a zero slot. Missing early actions are padded on the left.
    const slot = HISTORY - history.length + i
    if (slot >= 0) cards(z, slot * CARDS, ranks)
  }
  for (let rank = 3; rank <= 17; rank++) {
    if (unseen[rank] < 0) throw Error('斗地主手牌与出牌记录冲突')
    const begin = CARDS + column(rank)
    state.fill(1, begin, begin + unseen[rank])
  }

  // A pass clears that seat's last action, but only two consecutive passes
  // clear the move to beat. This is distinct from skipping all past passes.
  const recent = history.at(-1)?.ranks
  const lead = recent?.length ? recent : history.at(-2)?.ranks ?? []
  const a = played.get(first.id)
  const b = played.get(second.id)
  const groups = solo ? [lead, a.all, b.all] : [a.all, b.all, lead, a.last, b.last]
  let offset = 2 * CARDS
  for (const ranks of groups) {
    cards(state, offset, ranks)
    offset += CARDS
  }
  state[offset + first.count - 1] = 1
  offset += solo ? 17 : 20
  state[offset + second.count - 1] = 1
  state[offset + 17 + bombs] = 1

  const actions = g.options.slice()
  if (g.canPass) actions.push([])
  const x = new Float32Array(actions.length * stride)
  for (let i = 0; i < actions.length; i++) {
    x.set(state, i * stride)
    cards(x, i * stride + state.length, actions[i], byId)
  }
  return { role, actions, x, z }
}
