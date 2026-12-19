// Shared with the canvas client for instant feedback while selecting cards.
// Only the server checks that the selected IDs really belong to the player.
const names = {
  single: '单张', pair: '对子', triple: '三张', bomb: '炸弹', rocket: '王炸',
  tripleSingle: '三带一', triplePair: '三带一对', straight: '顺子', pairs: '连对',
  plane: '飞机', planeSingle: '飞机带单', planePair: '飞机带对',
  fourSingles: '四带二', fourPairs: '四带两对',
}

function consecutive(ranks) {
  return ranks[ranks.length - 1] <= 14 && ranks[ranks.length - 1] - ranks[0] === ranks.length - 1
}

export function classify(cards) {
  if (!Array.isArray(cards) || !cards.length || cards.length > 20) return null
  const counts = Array(18).fill(0)
  for (const card of cards) {
    const rank = card?.rank
    if (!Number.isInteger(rank) || rank < 3 || rank > 17 || ++counts[rank] > (rank >= 16 ? 1 : 4)) return null
  }
  const ranks = []
  for (let i = 3; i <= 17; i++) if (counts[i]) ranks.push(i)
  const size = cards.length
  const combo = (type, rank) => ({ type, rank, size, label: names[type] })
  if (ranks.length === 1) return combo(['', 'single', 'pair', 'triple', 'bomb'][size], ranks[0])

  const rocket = counts[16] && counts[17]
  if (rocket && size === 2) return combo('rocket', 17)
  const high = ranks[ranks.length - 1]
  if (consecutive(ranks)) {
    if (size >= 5 && size === ranks.length) return combo('straight', high)
    if (size >= 6 && ranks.every(r => counts[r] === 2)) return combo('pairs', high)
  }

  // Single wings may include a pair, but not both jokers or an entire triple.
  // Paired wings use distinct ranks. A body cannot supply its own wings.
  if (rocket) return null
  const quad = ranks.find(r => counts[r] === 4)
  if (quad) {
    if (size === 6) return combo('fourSingles', quad)
    if (size === 8 && ranks.length === 3 && ranks.every(r => r === quad || counts[r] === 2))
      return combo('fourPairs', quad)
    return null
  }
  const triples = ranks.filter(r => counts[r] === 3)
  const n = triples.length
  if (n === 1) {
    if (size === 4) return combo('tripleSingle', triples[0])
    if (size === 5 && ranks.length === 2) return combo('triplePair', triples[0])
  }
  if (n >= 2 && consecutive(triples)) {
    const top = triples[triples.length - 1]
    if (size === 3 * n) return combo('plane', top)
    if (size === 4 * n) return combo('planeSingle', top)
    if (size === 5 * n && ranks.length === 2 * n) return combo('planePair', top)
  }
  return null
}

export function beats(play, previous) {
  if (!play) return false
  if (!previous) return true
  if (play.type === previous.type) return play.size === previous.size && play.rank > previous.rank
  return play.type === 'rocket' || (play.type === 'bomb' && previous.type !== 'rocket')
}
