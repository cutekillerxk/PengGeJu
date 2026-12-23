import { randomInt } from 'node:crypto'
import { perCup, minimum, diceTotal, matches } from '../games/dice-rules.js'

// Tail of the binomial distribution for unseen dice. No access to the deal.
export function probability(g, count, face) {
  const wild = face !== 1 && g.wild
  const p = wild ? 1/3 : 1/6
  const n = diceTotal(g) - perCup
  const needed = count - g.mine.filter(v => matches(v,face,wild)).length
  if (needed <= 0) return 1
  if (needed > n) return 0
  let term = (1-p)**n, sum = 0
  for (let i=0; i<=n; i++) {
    if (i >= needed) sum += term
    term *= (n-i)/(i+1) * p/(1-p)
  }
  return Math.min(1,sum)
}

export function diceAction(g, id) {
  if (g.phase === 'uncup' && g.players.some(p => p.id === id && !p.opened)) {
    return {type:'open',round:g.round}
  }
  if (g.phase !== 'bid' || g.turnId !== id || !g.mine) return null
  const random = () => randomInt(1000)/1000
  const {round,bid} = g
  const easy = g.botLevel === 'easy', hard = g.botLevel === 'hard'
  const open = {type:'challenge',round}
  const trust = bid ? probability(g,bid.count,bid.face) : 1
  if (trust === 0) return open
  // Confident calls can jump a step. Easier bots bluff more and are more
  // willing to let the previous player get away with a dubious claim.
  const bluff = random() < (easy ? .32 : hard ? .1 : .17)
  let move = null, best = -Infinity
  for (let face=1; face<=6; face++) {
    const low = minimum(g,face)
    for (let count=low; count<=Math.min(low+2,diceTotal(g)); count++) {
      const chance = probability(g,count,face)
      const value = chance + (count-low)*(bluff ? .22 : .04) + random()*(easy ? .52 : hard ? .1 : .24)
      if (value > best) {
        best = value
        move = {type:'bid',round,count,face}
      }
    }
  }
  if (!move) return open
  const threshold = (easy ? .2 : hard ? .42 : .31) + (random()-.5)*.2
  if (bid && !bluff && trust < threshold) return open
  return move
}
