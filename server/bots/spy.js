import { spyClues } from './spy-clues.js'

const pick = (items, random) => items[Math.floor(random() * items.length)]

function describe(g, id, { shared, details }, random) {
  const used = new Set(g.clues.map(c => c.text))
  // Save one telling detail for a later round or a runoff.
  if (g.round === 1 && !g.tiebreak) {
    const pool = g.botLevel === 'easy' ? details :
      g.botLevel === 'hard' ? shared : [...shared, ...details.slice(0, 2)]
    const opening = pool.filter(text => !used.has(text))
    if (opening.length) return pick(opening, random)
    if (g.botLevel === 'easy') {
      const common = shared.filter(text => !used.has(text))
      if (common.length) return pick(common, random)
    }
  }
  const fresh = details.filter(text => !used.has(text))
  if (fresh.length) return pick(fresh, random)

  // Several players can have the same word. After the short clues run out,
  // pair an observation with a detail and avoid echoing recent speakers.
  const mine = g.clues.filter(c => c.id === id)
  const recent = g.clues.slice(-2)
  const current = new Set(g.clues.filter(c => c.round === g.round && c.tiebreak === g.tiebreak).map(c => c.text))
  const choices = []
  for (const common of shared) {
    for (const detail of details) {
      const text = common + '，' + detail
      if (text.length > 22 || current.has(text)) continue
      const cost = (used.has(text) ? 40 : 0) + 3 * Math.max(0, text.length - 16)
        + 6 * mine.filter(c => c.text.includes(detail)).length
        + 4 * recent.filter(c => c.text.includes(common) || c.text.includes(detail)).length
      choices.push({ text, cost })
    }
  }
  if (!choices.length) return pick(details, random)
  const best = Math.min(...choices.map(c => c.cost))
  return pick(choices.filter(c => c.cost === best), random).text
}

function vote(g, id, { shared, details }, random) {
  const familiar = [...shared, ...details]
  const tickets = []
  for (const player of g.players) {
    if (!player.alive || player.id === id || !g.candidateIds.includes(player.id)) continue
    // Voice-only seats have the same weight as a seat whose clues fit.
    // An unfamiliar clue is weak evidence, never a guaranteed vote.
    const unusual = g.clues.filter(c => c.id === player.id &&
      c.text.split('，').some(part => !familiar.includes(part)))
    const weight = 4 + Math.min(2, unusual.length) * (g.botLevel === 'easy' ? 0 : g.botLevel === 'hard' ? 6 : 2)
    for (let n = 0; n < weight; n++) tickets.push(player.id)
  }
  return tickets.length ? { type: 'vote', targetId: pick(tickets, random) } : null
}

// The only word available to this seat is the one in its filtered view.
export function spyAction(g, id, random = Math.random) {
  const me = g.players.find(p => p.id === id)
  if (!g.practice || !me?.alive || !me.bot) return null
  if (g.phase === 'reveal' && !me.confirmed) return { type: 'confirm' }
  const clues = spyClues.get(g.word)
  if (!clues) return null
  if (g.phase === 'speak' && g.turnId === id) {
    return g.spoken ? { type: 'done' } : { type: 'clue', text: describe(g, id, clues, random) }
  }
  if (g.phase === 'vote' && !me.voted) return vote(g, id, clues, random)
  return null
}
