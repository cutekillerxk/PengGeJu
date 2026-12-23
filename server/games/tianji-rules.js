// The phone previews and the server use the same rank vectors. Suits are
// relevant only for detecting a flush, never for breaking ties.
const ranks = '23456789TJQKA'
const types = ['散牌', '对子', '顺子', '同花', '同花顺', '豹子']
const rank = card => ranks.indexOf(card[0]) + 2
export const laneValues = Object.freeze([1, 2, 3])

function halfPointValue(n) {
  if (n === 14) return 1
  return n > 10 ? 0.5 : n
}

export function laneScore(index, cards) {
  if (index === 0) return [rank(cards[0])]
  if (index === 1) {
    const points = halfPointValue(rank(cards[0])) + halfPointValue(rank(cards[1]))
    return [points > 10.5 ? 0 : points]
  }
  const [a,b,c] = cards.map(rank).sort((x,y) => y - x)
  if (a === c) return [5, a]
  if (a === b || b === c) return [1, b, a === b ? c : a]
  const flush = cards.every(card => card[1] === cards[0][1])
  const lowAce = a === 14 && b === 3 && c === 2
  if (lowAce || a - c === 2) return [flush ? 4 : 2, lowAce ? 3 : a]
  return [flush ? 3 : 0, a, b, c]
}

export function compareScores(left, right) {
  for (let i = 0; i < left.length; i++) {
    if (left[i] !== right[i]) return left[i] - right[i]
  }
  return 0
}

export function laneLabel(index, cards) {
  if (!Array.isArray(cards) || cards.length !== index + 1 || !Array.from(cards).every(Boolean)) return ''
  const [value] = laneScore(index, cards)
  if (index === 0) return value === 10 ? '10' : cards[0][0]
  if (index === 1) return value ? value + ' 点' : '爆牌'
  return types[value]
}
