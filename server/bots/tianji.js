import { randomInt } from 'node:crypto'
import { laneScore, laneValues } from '../games/tianji-rules.js'

// Compare the 6 × 10 distinct arrangements of this hand only, giving
// more weight to the middle and back hands and preferring a safe middle.
function evaluate(first, middle, last) {
  const [high] = laneScore(0, [first])
  const [points] = laneScore(1, middle)
  const [type, top] = laneScore(2, last)
  const triple = [0.15, 0.56, 0.82, 0.88, 0.96, 1][type] + top / 60
  const strengths = [(high-2)/12, points/10.5, triple]
  const score = strengths.reduce((sum, value, i) => sum + value * laneValues[i], 0)
  return {score, bust:points === 0}
}

export function tianjiAction(view, id) {
  const {mine, players, phase, botLevel} = view
  if (!mine) return null
  const me = players.find(p => p.id === id)
  if (phase === 'show' && me?.lanes.length === view.revealed) return {type:'open', lane:view.revealed}
  if (phase !== 'arrange' || me?.done !== false) return null
  const choices = []
  for (const first of mine) {
    const rest = mine.filter(c => c !== first)
    for (let i = 0; i < rest.length; i++) for (let j = i + 1; j < rest.length; j++) {
      const middle = [rest[i], rest[j]]
      const last = rest.filter((_,k) => k !== i && k !== j)
      choices.push({cards:[first, ...middle, ...last], ...evaluate(first, middle, last)})
    }
  }
  choices.sort((a,b) => b.score - a.score)
  const limit = botLevel === 'easy' ? 12 : botLevel === 'hard' ? 1 : 4
  const safe = choices.filter(choice => !choice.bust)
  const pool = safe.length ? safe : choices
  const {cards} = pool[randomInt(Math.min(limit, pool.length))]
  return {type:'lock', cards}
}
