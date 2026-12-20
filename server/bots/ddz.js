import { persona } from '../bot-traits.js'
import { classify } from '../games/ddz-combo.js'

// Select the policy once, before making the asynchronous request. An ordinary
// table should face a mix of model and human-like rule decisions, without
// waiting for a model that the table isn't going to use.
export function useDdzModel(level, random = Math.random) {
  return level === 'hard' || (level !== 'easy' && random() < .35)
}

function casual(g, plain, options, random) {
  // A casual player usually leads a small single/pair instead of solving the
  // whole hand at once. Keep some variety without deliberately breaking bombs.
  const pool = plain.length ? plain : options
  const pick = n => Math.floor(random() * n)
  if (!g.lead) {
    const groups = pool.filter(o => o.size <= 2 && o.rank < 14 &&
      g.hand.filter(c=>c.rank === o.rank).length === o.size)
    if (groups.length && random() < .72) return groups[pick(Math.min(3,groups.length))]
    return pool[pick(Math.min(4,pool.length))]
  }
  // Save bombs and high cards for a later trick; don't track opponents' last
  // one or two cards or optimise a coordinated finish with the other farmer.
  if (!plain.length && g.hand.length > 5) return null
  if (plain.length && g.hand.length > 4 && plain[0].rank >= 14 && random() < .60) return null
  return pool[pick(Math.min(3,pool.length))]
}

function bidStrength(hand, level) {
  const counts = Array(18).fill(0)
  for (const { rank } of hand) counts[rank]++
  let score = counts[17] * 4 + counts[16] * 3 + counts[15] * 2 + counts[14] * .75
  if (counts[16] && counts[17]) score += 3
  for (let rank = 3; rank <= 15; rank++) {
    if (counts[rank] === 4) score += 5
    if (counts[rank] >= 3) score += .8
    if (rank < 14 && counts[rank] >= 3 && counts[rank + 1] >= 3) score += 2
  }
  if (level === 'hard') {
    // Connected ranks can leave the hand in far fewer turns. Do not count
    // 2 or either joker toward a run.
    let run = 0, pairs = 0, longest = 0, longestPairs = 0
    for (let rank = 3; rank <= 14; rank++) {
      run = counts[rank] ? run + 1 : 0
      pairs = counts[rank] >= 2 ? pairs + 1 : 0
      longest = Math.max(longest, run)
      longestPairs = Math.max(longestPairs, pairs)
    }
    if (longest >= 5) score += Math.min(3, longest - 4)
    if (longestPairs >= 3) score += Math.min(3, longestPairs - 2)
  }
  return score
}

// Neither opponent can answer both jokers. If everything else forms one
// legal lead, this wins on the next turn without knowing either hidden hand.
export function rocketFinish(g) {
  if (g.botLevel !== 'hard' || g.phase !== 'play' || g.hand.length <= 2) return null
  const rocket = g.hand.filter(c => c.rank >= 16)
  if (rocket.length !== 2 || !classify(g.hand.filter(c => c.rank < 16))) return null
  const ids = (g.options ?? g.hints).find(move => move.length === 2 && rocket.every(c => move.includes(c.id)))
  return ids ? { type: 'play', ids, seq: g.seq } : null
}

// Use only the same hand, public counts and private suggestions as a person.
export function chooseDdzAction(g, id, random = Math.random) {
  if (!g || g.phase === 'ended' || g.turnId !== id) return null
  const seq = g.seq
  if (g.phase === 'bid') {
    const strength = bidStrength(g.hand, g.botLevel)
    const opening = g.redeals ? 5 : 7
    const score = g.botLevel === 'easy' ? Number(strength >= opening) :
      strength >= 13 ? 3 : strength >= 10 ? 2 : strength >= opening ? 1 : 0
    return { type: 'bid', score: score > g.highBid ? score : 0, seq }
  }

  const play = ids => ({ type: 'play', ids, seq })
  const pass = { type: 'pass', seq }
  if (!g.hints.length) return pass
  const out = g.hints.find(ids => ids.length === g.hand.length)
  if (out) return play(out)
  const forced = rocketFinish(g)
  if (forced) return forced

  const partner = g.landlordId === id ? null : g.players.find(p => p.id !== id && p.id !== g.landlordId)
  const rivals = g.players.filter(p => p.id !== id && p !== partner)
  const threat = Math.min(...rivals.map(p => p.count))
  const next = g.players[(g.players.findIndex(p => p.id === id) + 1) % 3]
  if (g.lead && g.lead.id === partner?.id) {
    // Let the other farmer keep control unless the landlord is about to go out.
    if (next.id !== g.landlordId || next.count > 2 || g.lead.size !== next.count || g.lead.rank >= 14)
      return pass
  }
  const options = g.hints.map(ids => ({
    ids, ...classify(g.hand.filter(c => ids.includes(c.id))),
  }))
  const plain = options.filter(o => o.type !== 'bomb' && o.type !== 'rocket')
  // Vary similar public choices only on a standard rule turn. A forced
  // finish, partner support, high difficulty and model decisions take priority.
  if(g.botLevel==='normal' && threat>3 && g.hand.length>5 &&
      (!partner||partner.count>2) && plain.length>1){
    const actor=g.players.find(p=>p.id===id)
    if(actor?.bot){
      const style=persona(actor).style
      if(style==='bold'&&!g.lead){
        const run=plain.find(m=>m.size>=5&&m.rank<15)
        if(run)return play(run.ids)
      }
      if(style==='careful'&&g.lead){
        const low=plain.filter(m=>m.rank<14).sort((a,b)=>a.rank-b.rank)[0]
        if(low)return play(low.ids)
      }
    }
  }
  if (g.botLevel === 'easy' || (g.botLevel === 'normal' && random() < .48)) {
    const picked = casual(g,plain,options,random)
    return picked ? play(picked.ids) : pass
  }
  if (g.botLevel === 'hard') {
    const close = plain.find(o => !rivals.some(p => p.count === o.size) &&
      classify(g.hand.filter(c => !o.ids.includes(c.id))))
    if (close) return play(close.ids)
  }
  // Lead a small single or pair to a partner who can potentially finish.
  if (!g.lead && next === partner && partner.count <= 2) {
    const gift = plain.find(o => o.size === partner.count && o.rank < 13)
    if (gift) return play(gift.ids)
  }
  if (g.lead && !plain.length && threat > 3 && g.hand.length > options[0].size + 2) return pass

  // When an opponent has one or two cards left, avoid feeding them an easy finish.
  if (threat <= 2) {
    if (!g.lead) {
      const safe = plain.find(o => rivals.every(p => p.count !== o.size))
      if (safe) return play(safe.ids)
    }
    if (plain.length && rivals.some(p => p.count === plain[0].size)) {
      const high = plain.filter(o => o.size === plain[0].size).sort((a, b) => b.rank - a.rank)[0]
      return play(high.ids)
    }
  }
  return play(options[0].ids)
}
