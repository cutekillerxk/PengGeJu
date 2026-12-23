import { festivalView } from './festival.js'
import { teamsFor } from './fuse-teams.js'
import { games } from './game-registry.js'
import { laneLabel, laneValues as weights } from './games/tianji-rules.js'
import { nextPlan } from './next-round.js'
import { isOnline } from './room-sessions.js'
import { seating } from './seating.js'

// All identifiers on the TV are local to this pairing. The same person can
// appear in the current roster, the immutable deal and the party leaderboard.
export function screenIds() {
  const ids = new Map()
  return id => {
    if (id == null) return null
    if (!ids.has(id)) ids.set(id, 's' + (ids.size + 1))
    return ids.get(id)
  }
}

const ddzCards = cards => cards.map(({rank, suit}) => ({rank, suit}))

// This is a separate public projection, never an engine's player/spectator
// view. In particular, an ended game does not lift the privacy boundary.
function table(room, id, profile) {
  const g = room.game
  if (!g) return null
  const ended = g.phase === 'ended'
  const base = {
    phase: g.phase, turnId: id(g.turnId), deadline: g.deadline, clockMs: g.clockMs,
    handNumber: room.handNumber, seq: g.seq, voided: !!g.voided,
    winnerIds: ended && room.gameId !== 'spy' ? (g.winnerIds ?? g.winners.map(w => w.id)).map(id) : [],
  }
  const roster = fields => g.players.map(p => ({...profile(p), ...fields(p)}))
  switch (room.gameId) {
    case 'ddz': {
      const last = g.lastAction
      return {
        ...base, landlordId: id(g.landlordId), bottom: g.landlordId ? ddzCards(g.bottom) : [],
        highBid: g.highBid, baseScore: g.baseScore, multiplier: g.multiplier, spring: g.spring,
        lead: g.lead ? {id:id(g.lead.id),label:g.lead.label,cards:ddzCards(g.lead.cards)} : null,
        lastAction: last ? {id: id(last.id), label: last.label, cards: ddzCards(last.cards)} : null,
        players: roster(p => ({count: p.hand.length, bid: p.bid, delta: p.delta})),
      }
    }
    case 'poker':
      return {
        ...base, board: [...g.board], pot: g.pot, currentBet: g.currentBet,
        smallBlind: g.smallBlind, bigBlind: g.bigBlind, dealerId: id(g.dealerId),
        smallBlindId: id(g.smallBlindId), bigBlindId: id(g.bigBlindId),
        players: roster(p => ({
          stack: p.stack, bet: p.bet, folded: p.folded, allIn: p.allIn,
          lastAction: p.lastAction, shoved:!!p.shoved, won: p.won, shownCard: p.shownCard ?? null,
        })),
      }
    case 'uno':
      return {
        ...base, top: {color: g.top.color, value: g.top.value}, color: g.color, direction: g.direction,
        deckCount: g.deck.length, drawCount: g.penalty?.count ?? 0, roundEnd: g.roundEnd,
        players: roster(p => ({count: p.hand.length, rank: p.rank, score: p.score})),
      }
    case 'fuse':
      return {
        ...base, direction: g.direction, deckCount: g.deck.length, danger: g.deck.filter(c => c === 'alarm').length,
        remaining: g.remaining, drawId: id(g.drawId), rescuerId: id(g.rescuerId),
        players: roster(p => ({team: p.team, alive: p.alive, count: p.hand.length, saves: p.saves})),
      }
    case 'spy':
      return {
        ...base, round: g.round, tiebreak: g.tiebreak, spyCount: g.spyCount,
        winner: ended ? g.winner : null,
        players: roster(p => ({alive: p.alive, confirmed: p.confirmed, voted: p.targetId != null, votes: p.votes})),
      }
    case 'tianji': {
      // Only completed lanes contribute to the scoreboard. During a reveal,
      // one seat may have turned its cards over before any other seat has.
      const valid = !g.voided && (g.phase === 'show' || g.phase === 'scored' || ended) &&
        Number.isInteger(g.revealed) && g.revealed >= 0 && g.revealed <= 3
      const revealed = valid ? g.revealed : 0
      const limit = valid && g.phase === 'show' ? Math.min(3, revealed + 1) : revealed
      const laneValues = g.laneValues ? [...weights] : [1, 1, 1]
      return {
        ...base, revealed, laneValues,
        players: roster(p => {
          const lanes = p.lanes.slice(0, limit).map((lane, i) => {
            const cards = lane.cards.slice(0, i + 1)
            return {cards, label: laneLabel(i, cards), won: i < revealed && !!lane.won}
          })
          const points = lanes.reduce((sum, lane, i) => sum + (lane.won ? laneValues[i] : 0), 0)
          return {done: !!p.done, auto: !!p.auto, points, lanes}
        }),
      }
    }
    case 'sketch': {
      const show = ended || g.phase==='result'
      return {
        ...base, round:g.round, total:g.total, ink:g.ink, rev:g.rev,
        ...(g.phase==='choose'?{}:{category:g.category, length:g.length}),
        ...(show?{word:g.word}:{}),
        ...(g.phase==='draw'&&g.hint?{hint:{index:g.hint.index,until:g.hint.until}}:{}),
        ...(show&&g.badges?{badgeCount:g.badges.reduce((n,v)=>n+v,0)}:{}),
        players:roster(p=>({solved:p.solved, score:p.score, hits:p.hits,...(show&&p.order?{order:p.order}:{})})),
      }
    }
    case 'dice': {
      const show = (ended || g.phase==='show') && !!g.result
      const opening = g.phase==='uncup'
      const {bid,result}=g
      return {
        ...base, round:g.round, total:g.total, wild:g.wild,
        bid:bid?{id:id(bid.id),count:bid.count,face:bid.face}:null,
        ...(opening?{openCount:g.openCount,challengerId:id(g.challengerId)}:{}),
        result:show&&result?{actual:result.actual,winnerId:id(result.winnerId),loserId:id(result.loserId),
          challengerId:id(result.challengerId)}:null,
        players:roster(p=>({points:p.points,...(show||opening&&p.opened?{dice:[...p.dice]}:{})})),
      }
    }
    case 'sync': {
      const q = g.questions[g.round - 1]
      const r = (ended || g.phase === 'result') && g.result
      return {
        ...base, round: g.round, total: g.total, question: q.question, options: [...q.options],
        result: r ? {votes: r.votes, counts: [...r.counts], leading: [...r.leading]} : null,
        agreement: ended && g.pairs ? Math.round(g.matched / g.pairs * 100) : null,
        players: roster(p => ({done: p.done, hits: p.hits})),
      }
    }
    default:
      return null
  }
}

// Combining the winners' names (or a change in wins/streaks) with the winning
// side would reveal identities. Recompute only the TV standings from per-game
// totals; phone reports and the underlying account records remain unchanged.
function partyView(room, ids) {
  const report = room.partyData ? room.party.view(room) : null
  const rows = report?.players ?? []
  const rankingExcludesSpy = rows.some(p => p.stats.some(s => s.gameId === 'spy'))
  const ranking = []
  for (const p of rows) {
    let {played, won, streak, bestStreak} = p
    if (rankingExcludesSpy) {
      for (const stat of p.stats) if (stat.gameId === 'spy') {
        played -= stat.played
        won -= stat.won
      }
      streak = bestStreak = null
    }
    if (played) ranking.push({id: ids(p.id), name:p.name, avatar:p.avatar, played, won, streak, bestStreak})
  }
  if (rankingExcludesSpy) {
    ranking.sort((a,b) => b.won - a.won || a.played - b.played || a.name.localeCompare(b.name))
  }
  const highlights = []
  for (const {kind, gameId, number, title, text, player} of report?.moments ?? []) {
    if (rankingExcludesSpy && kind === 'streak') continue
    if (gameId === 'spy') {
      const result = report.recent.find(item => item.number === number && item.gameId === 'spy')
      if (result && kind === 'spy') highlights.push({
        kind, gameId, number, title:'阵营对决', text:result.title, player:null,
      })
    } else {
      highlights.push({kind, gameId, number, title, text, player: player ? {name:player.name, avatar:player.avatar} : null})
    }
    if (highlights.length === 6) break
  }
  return {
    partyCount: report?.total ?? 0, rankingExcludesSpy, ranking:ranking.slice(0, 10), highlights,
    recent: (report?.recent ?? []).slice(0, 3).map(({number, gameId, title, winners}) =>
      ({number, gameId, title, winners:gameId === 'spy' ? [] : [...winners]})),
  }
}

export function screenRoom(room, {ids, recap, view=recap?'recap':'table'}, next) {
  const {gameId, game, players, seats} = room
  const {seated, queue} = seating(room, games.get(gameId).max)
  const teams = gameId !== 'fuse' ? null : game ? Object.fromEntries(game.players.map(p => [p.id, p.team])) :
    teamsFor(room, players.filter(p => seated.has(p.id) && isOnline(p)))
  const bots = new Set(players.filter(p => p.bot).map(p => p.id))
  const profile = p => ({id: ids(p.id), name: p.name, avatar: p.avatar, bot: !!p.bot || bots.has(p.id)})
  // Pairing between broadcasts must not prune stale votes or initialize a
  // party report in the room. Normal broadcasts reuse the current tally.
  if (next === undefined) next = nextPlan({...room, nextVotes: room.nextVotes && new Map(room.nextVotes)}, games)
  return {
    gameId, serial: room.serial, hostId: ids(room.hostId), view, recap:view==='recap',
    festival:festivalView(room,next,ids),
    players: players.map(p => ({
      ...profile(p), online: isOnline(p), ready: !!p.ready, playing: seats.has(p.id),
      seated: seated.has(p.id), queue: queue.get(p.id) || 0, ...(teams ? {team: teams[p.id] ?? null} : {}),
    })),
    game: table(room, ids, profile),
    next: next ? {
      mode: next.mode, open: next.open, online: next.online, voted: next.voted, pick: next.pick ?? null,
      choices: next.choices.map(({id, votes, viable}) => ({id, votes, viable})),
    } : null,
    ...partyView(room, ids),
  }
}
