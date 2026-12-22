import { randomInt } from 'node:crypto'
import { requireValid } from '../room-protocol.js'
import { tianjiSpec } from '../game-specs.js'
import { compareScores, laneLabel, laneScore } from './tianji-rules.js'

const arrangeMs = 45_000
const showMs = 4_000
const offsets = [0, 1, 3, 6]

export function create(roster, {botLevel} = {}, now = Date.now()) {
  requireValid(roster.length >= tianjiSpec.min && roster.length <= tianjiSpec.max, '田忌赛马需要 2–8 人')
  const deck = [...'shdc'].flatMap(suit => [...'23456789TJQKA'].map(rank => rank + suit))
  const players = roster.map(({id,name,avatar,bot}) => ({
    id, name, avatar, bot, done:false, auto:false, points:0, lanes:[],
    cards:Array.from({length:6}, () => deck.splice(randomInt(deck.length),1)[0]),
  }))
  return {players, botLevel, phase:'arrange', deadline:now + arrangeMs, revealed:0, winnerIds:[]}
}

// Only score the lane being opened. Scores, automatic locks and published
// cards survive a restore without ever having to replay a reveal.
function reveal(g, now) {
  const index = g.revealed
  const cards = g.players.map(p => p.cards.slice(offsets[index], offsets[index+1]))
  const scores = cards.map(row => laneScore(index, row))
  const best = scores.reduce((a,b) => compareScores(a,b) > 0 ? a : b)
  const allEqual = scores.every(score => compareScores(score, best) === 0)
  g.players.forEach((p,i) => {
    const won = !allEqual && compareScores(scores[i], best) === 0
    if (won) p.points++
    p.lanes.push({cards:cards[i], label:laneLabel(index, cards[i]), won})
  })
  g.revealed++
  g.phase = 'show'
  g.deadline = now + showMs
}

export function act(g, id, action, now = Date.now()) {
  const player = g.players.find(p => p.id === id)
  requireValid(player && g.phase === 'arrange' && now < g.deadline, '当前不能排牌')
  requireValid(!player.done, '已经锁定，请等待其他人')
  requireValid(action?.type === 'arrange' || action?.type === 'lock', '请选择排牌或锁定')
  const {cards} = action
  // Six slots and all six distinct original cards imply an exact permutation.
  requireValid(Array.isArray(cards) && cards.length === 6 && player.cards.every(c => cards.includes(c)),
    '请使用自己的全部 6 张牌，每张只能使用一次')
  player.cards = [...cards]
  if (action.type === 'lock') {
    player.done = true
    if (g.players.every(p => p.done)) reveal(g, now)
  }
}

export function tick(g, now = Date.now()) {
  if (g.phase === 'ended' || now < g.deadline) return false
  if (g.phase === 'arrange') {
    for (const p of g.players) if (!p.done) p.auto = p.done = true
  }
  if (g.revealed < 3) reveal(g, now)
  else {
    const best = Math.max(...g.players.map(p => p.points))
    const winners = g.players.filter(p => p.points === best)
    g.winnerIds = winners.length === g.players.length ? [] : winners.map(p => p.id)
    g.phase = 'ended'
    g.deadline = null
  }
  return true
}

export function view(g, id) {
  const {phase, deadline, revealed, botLevel} = g
  const me = g.players.find(p => p.id === id)
  const players = g.players.map(({id,name,avatar,bot,done,auto,points,lanes}) => ({
    id, name, avatar, bot, done, auto, points,
    lanes:lanes.map(({cards,label,won}) => ({cards:[...cards], label, won})),
  }))
  return {phase, deadline, revealed, botLevel, players,
    ...(me ? {mine:[...me.cards]} : {}),
    ...(phase === 'ended' ? {winnerIds:[...g.winnerIds]} : {})}
}
