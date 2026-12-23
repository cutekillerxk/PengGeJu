import { randomInt } from 'node:crypto'
import { requireValid } from '../room-protocol.js'
import { tianjiSpec } from '../game-specs.js'
import { compareScores, laneLabel, laneScore, laneValues } from './tianji-rules.js'

const arrangeMs = 45_000
const openMs = 10_000
const scoredMs = 850
const offsets = [0, 1, 3, 6]

export function create(roster, {botLevel} = {}, now = Date.now()) {
  requireValid(roster.length >= tianjiSpec.min && roster.length <= tianjiSpec.max, '田忌赛马需要 2–8 人')
  const deck = [...'shdc'].flatMap(suit => [...'23456789TJQKA'].map(rank => rank + suit))
  const players = roster.map(({id,name,avatar,bot}) => ({
    id, name, avatar, bot, done:false, auto:false, points:0, lanes:[],
    cards:Array.from({length:6}, () => deck.splice(randomInt(deck.length),1)[0]),
  }))
  return {players, botLevel, laneValues, phase:'arrange', deadline:now + arrangeMs, revealed:0, winnerIds:[]}
}

// Older in-progress tables published the entire lane at once. Preserve
// exactly those cards and never rewrite an already settled result.
export function restore(g, now) {
  if (g.laneValues || g.phase === 'ended') return
  g.laneValues = laneValues
  if (g.phase !== 'show') return
  for (const p of g.players) {
    p.points = p.lanes.reduce((total,lane,i) => total + (lane.won ? laneValues[i] : 0), 0)
  }
  g.phase = 'scored'
  g.clockMs = scoredMs
  g.deadline = now + scoredMs
}

function beginLane(g, now) {
  g.phase = 'show'
  g.deadline = now + openMs
}

// 'revealed' counts fully scored lanes. During 'show' each seat may have
// one additional public hand. No comparison happens until all are open.
function openLane(p, index) {
  const cards = p.cards.slice(offsets[index], offsets[index+1])
  p.lanes.push({cards, label:laneLabel(index, cards), won:false})
}

function scoreLane(g, now) {
  const index = g.revealed
  const scores = g.players.map(p => laneScore(index, p.lanes[index].cards))
  const best = scores.reduce((a,b) => compareScores(a,b) > 0 ? a : b)
  const allEqual = scores.every(score => compareScores(score, best) === 0)
  g.players.forEach((p,i) => {
    const won = !allEqual && compareScores(scores[i], best) === 0
    if (won) p.points += laneValues[index]
    p.lanes[index].won = won
  })
  g.revealed++
  g.phase = 'scored'
  g.deadline = now + scoredMs
}

export function act(g, id, action, now = Date.now()) {
  const player = g.players.find(p => p.id === id)
  if (action?.type === 'open') {
    requireValid(player && g.phase === 'show' && now < g.deadline, '当前不能开牌')
    requireValid(action.lane === g.revealed, '请开当前这道牌')
    requireValid(player.lanes.length === g.revealed, '这道牌已经开过了')
    openLane(player, g.revealed)
    if (g.players.every(p => p.lanes.length > g.revealed)) scoreLane(g, now)
    return
  }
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
    if (g.players.every(p => p.done)) beginLane(g, now)
  }
}

export function tick(g, now = Date.now()) {
  if (g.phase === 'ended' || now < g.deadline) return false
  if (g.phase === 'arrange') {
    for (const p of g.players) if (!p.done) p.auto = p.done = true
  }
  if (g.phase === 'show') {
    for (const p of g.players) if (p.lanes.length === g.revealed) openLane(p, g.revealed)
    scoreLane(g, now)
  } else if (g.revealed < 3) {
    beginLane(g, now)
  } else {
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
  return {phase, deadline, revealed, botLevel, players, laneValues:[...(g.laneValues || [1,1,1])],
    ...(me ? {mine:[...me.cards]} : {}),
    ...(phase === 'ended' ? {winnerIds:[...g.winnerIds]} : {})}
}
