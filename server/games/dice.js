import { randomInt } from 'node:crypto'
import { requireValid } from '../room-protocol.js'
import { perCup, minimum, diceTotal, matches } from './dice-rules.js'

const bidMs = 20000
const uncupMs = 7000
const showMs = 950

function shake(g, now) {
  if (g.round) {
    // A quick challenge may end a round before the far side of a large
    // table acts. Choose among the least active seats, clockwise from the
    // previous opener. Equal participation gives a normal rotation.
    const least = Math.min(...g.players.map(p => p.turns))
    for (let i=0; i<g.players.length; i++) {
      g.opener = (g.opener + 1) % g.players.length
      if (g.players[g.opener].turns === least) break
    }
  }
  g.round++
  for (const player of g.players) {
    player.dice = Array.from({length:perCup}, () => randomInt(1,7))
    player.lastBid = null
    player.opened = false
  }
  g.turnId = g.players[g.opener].id
  g.phase = 'bid'
  g.deadline = now + bidMs
  g.wild = true
  g.bid = g.result = null
  g.openCount = 0
  g.challengerId = null
}

export function create(roster, {botLevel} = {}, now = Date.now()) {
  requireValid(roster.length >= 2 && roster.length <= 8, '吹牛骰子需要 2–8 人')
  const players = roster.map(({id,name,avatar,bot}) => ({id,name,avatar,bot,points:0,turns:0}))
  const g = {players, botLevel, round:0, total:3, opener:randomInt(players.length), winnerIds:[]}
  shake(g, now)
  return g
}

function uncover(g, player) {
  player.opened = true
  g.openCount += player.dice.filter(v => matches(v,g.bid.face,g.wild)).length
}

function challenge(g, now) {
  // Challenging is also the challenger's reveal. Every other seat acts
  // independently against one fixed deadline, including on reconnect.
  g.phase = 'uncup'
  g.challengerId = g.turnId
  g.turnId = null
  g.openCount = 0
  g.deadline = now + uncupMs
  uncover(g, g.players.find(p => p.id === g.challengerId))
}

function score(g, now) {
  const {id,count} = g.bid
  const {challengerId,openCount:actual} = g
  const winnerId = actual >= count ? id : challengerId
  const loserId = winnerId === id ? challengerId : id
  g.result = {actual, challengerId, winnerId, loserId}
  for (const p of g.players) {
    if (p.id === challengerId) p.turns++
    if (p.id === winnerId) p.points++
    if (p.id === loserId) p.points--
  }
  if (g.round < g.total) {
    g.phase = 'show'
    g.deadline = Math.min(now,g.deadline) + showMs
  } else {
    g.phase = 'ended'
    g.deadline = null
    const best = Math.max(...g.players.map(p => p.points))
    // A cycle of three challenges can leave the entire table on zero.
    g.winnerIds = g.players.filter(p => best > 0 && p.points === best).map(p => p.id)
  }
}

function bid(g, count, face, now) {
  requireValid(Number.isInteger(face) && face >= 1 && face <= 6, '请选择 1 到 6 点')
  requireValid(Number.isInteger(count) && count >= minimum(g,face) && count <= diceTotal(g),
    g.bid ? '请叫更多颗，或同样颗数叫更大点数' : '起叫至少比人数多 1 颗')
  const index = g.players.findIndex(p => p.id === g.turnId)
  g.bid = {id:g.turnId,count,face}
  g.players[index].turns++
  g.players[index].lastBid = {count,face}
  if (face === 1) g.wild = false
  g.turnId = g.players[(index + 1) % g.players.length].id
  g.deadline = now + bidMs
}

export function act(g, id, action, now = Date.now()) {
  requireValid(action?.round === g.round, '本轮已结束')
  if (g.phase === 'uncup') {
    const player = g.players.find(p => p.id === id)
    requireValid(player && !player.opened && action.type === 'open' && now < g.deadline, '当前不能开盅')
    uncover(g, player)
    if (g.players.every(p => p.opened)) score(g, now)
    return
  }
  requireValid(g.phase === 'bid' && id === g.turnId && now < g.deadline, '当前不能操作')
  if (action.type === 'challenge') {
    requireValid(g.bid, '还没有人起叫')
    challenge(g, now)
  } else {
    requireValid(action.type === 'bid', '请选择加叫或开盅')
    bid(g, action.count, action.face, now)
  }
}

export function tick(g, now = Date.now()) {
  if (g.phase === 'ended' || now < g.deadline) return false
  if (g.phase === 'show') shake(g, now)
  else if (g.phase === 'uncup') {
    for (const p of g.players) if (!p.opened) uncover(g, p)
    score(g, now)
  } else if (g.bid) challenge(g, now)
  else bid(g, minimum(g,2), randomInt(2,7), now)
  return true
}

export function view(g, id) {
  const {phase, round, total, turnId, deadline, wild, bid, result, botLevel} = g
  const mine = g.players.find(p => p.id === id)
  const opening = phase === 'uncup'
  const players = g.players.map(({id,name,avatar,bot,points,lastBid,dice,opened}) => ({
    id,name,avatar,bot,points,lastBid:lastBid && {...lastBid},
    ...(opening ? {opened:!!opened} : {}),
    ...(result || (opening && opened) ? {dice:[...dice]} : {})
  }))
  return {phase, round, total, turnId, deadline, wild, botLevel, players,
    bid:bid && {...bid}, result:result && {...result}, winnerIds:[...g.winnerIds],
    ...(opening ? {openCount:g.openCount,challengerId:g.challengerId} : {}),
    ...(phase === 'bid' && mine ? {mine:[...mine.dice]} : {})}
}
