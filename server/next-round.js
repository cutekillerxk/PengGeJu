import { randomInt } from 'node:crypto'
import { seating } from './seating.js'
import { requireValid } from './room-protocol.js'

const modes = new Set(['free', 'warmup', 'everyone', 'league', 'random'])
const online = p => !p.bot && !!p.client
const between = room => !room.game || room.game.phase === 'ended'

export function clearPoll(room) {
  room.nextRevision = (room.nextRevision ?? 0) + 1
  delete room.nextVotes
  delete room.nextPick
}

// Project the live table into each candidate without changing seats or
// touching the chip wallet. A reserved offline seat cannot be given away.
function project(room, spec, willing) {
  const { id, min, max } = spec
  const allowed = room.players.filter(p => {
    if (p.bot && id==='sketch' && !(room.gameId==='sketch' && room.sketchPractice)) return false
    if (p.bot && (!spec.practiceSize || id === 'spy' && !(room.gameId === 'spy' && room.spyPractice))) return false
    if (id !== 'poker') return true
    return !p.pokerOut && room.bankroll?.get(p.uid || p.id)?.balance !== 0
  })
  const { seated, queue } = seating({ players: allowed }, max)
  const roster = allowed.filter(p => seated.has(p.id) && (online(p) || p.bot))
  const people = roster.filter(online).length
  const bots = roster.length - people
  const wait = allowed.filter(p => online(p) && queue.has(p.id)).length
  let need = Math.max(0, min - roster.length)
  if (!need && id === 'fuse' && roster.length % 2) need = 1
  const viable = people > 0 && need === 0
  return { id, people, bots, wait, need, viable, all: viable && people === willing,
    ready: id === room.gameId && viable && roster.every(p => p.ready), votes: 0 }
}

// Competitive nights use only completed human games in this room. Different
// games use different score units; wins and games played are comparable.
function standings(room) {
  const rows = []
  for (const p of room.party.view(room).players) {
    const row = { name: p.name, won: 0, played: 0 }
    for (const stat of p.stats) if (stat.mode === 'friends') {
      row.won += stat.won
      row.played += stat.played
    }
    if (row.played) rows.push(row)
  }
  return rows.sort((a,b) => b.won - a.won || a.played - b.played).slice(0, 3)
}

export function nextPlan(room, games) {
  if (!between(room) || room.nextIds.length < 2) return null
  const voters = room.players.filter(online)
  const willing = voters.filter(p => p.order).length
  const choices = room.nextIds.map(id => project(room, games.get(id), willing))
  let voted = 0
  // Count the current online roster, not every token that once held a seat.
  if (room.nextVotes) {
    for (const id of room.nextVotes.keys()) {
      if (!room.players.some(p => p.id === id)) room.nextVotes.delete(id)
    }
    for (const player of voters) {
      const choice = choices.find(c => c.id === room.nextVotes.get(player.id))
      if (choice) {
        choice.votes++
        voted++
      }
    }
  }
  const mode = room.nextMode ?? 'free'
  const next = { mode, open: !!room.nextVotes, poll: room.nextRevision ?? 0,
    online: voters.length, willing, voted, choices }
  if (mode === 'league') next.leaders = standings(room)
  if (mode === 'random') next.pick = room.nextPick || null
  return next
}

function shuffle(room, choices) {
  let pool = choices.filter(c => c.all)
  if (!pool.length) pool = choices.filter(c => c.viable)
  requireValid(pool.length, '当前人数还不能开局，请先安排座位')
  if (pool.length > 1) pool = pool.filter(c => c.id !== room.nextPick)
  room.nextPick = pool[randomInt(pool.length)].id
  room.nextRevision = (room.nextRevision ?? 0) + 1
}

// Poll revisions are independent of the game's settings. A vote never resets
// readiness. Only the host can commit a change or end a poll.
export function nextRequest(room, player, request, games) {
  const { action, gameId, mode } = request
  const plan = nextPlan(room, games)
  requireValid(plan && request.serial === room.serial && request.settingsVersion === room.settingsVersion &&
    request.poll === plan.poll, '下一局安排已更新，请重新选择')
  const candidate = plan.choices.find(c => c.id === gameId)
  if (action === 'vote') {
    requireValid(plan.open && candidate && !player.bot, '请在投票期间选择可用游戏')
    room.nextVotes.set(player.id, gameId)
    return
  }
  requireValid(player.id === room.hostId, '仅房主可以安排下一局')
  if (action === 'open') {
    requireValid(plan.mode !== 'random', '随机开局模式不进行投票')
    requireValid(!plan.open && plan.online >= 2, '请等另一位朋友上线再发起投票')
    clearPoll(room)
    room.nextVotes = new Map()
  } else if (action === 'cancel') {
    requireValid(plan.open, '投票已结束')
    clearPoll(room)
  } else if (action === 'mode') {
    requireValid(!plan.open && modes.has(mode), '请在投票前选择主持模式')
    clearPoll(room)
    room.nextMode = mode
    if (mode === 'random' && plan.choices.some(c => c.viable)) shuffle(room, plan.choices)
  } else if (action === 'shuffle') {
    requireValid(!plan.open && plan.mode === 'random', '请在随机开局模式下抽取')
    shuffle(room, plan.choices)
  } else if (action === 'choose') {
    requireValid(candidate, '此游戏当前未开放')
    requireValid(request.start === candidate.ready, '准备状态有变化，请重新确认是否开局')
    if (plan.mode === 'random' && !plan.open)
      requireValid(candidate.id === plan.pick && candidate.viable, '人数有变化，请重新抽取')
    return candidate
  } else requireValid(false, '无效的下一局安排')
}
