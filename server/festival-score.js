import { predictionView } from './prediction.js'

// The ledger belongs to one itinerary, never to a wallet or lifetime account.
// Only server snapshots contain the keys below. In particular a new seat for
// the same account inherits its points, not those of a namesake.
const identity = p => p.uid ? 'account:' + p.uid : 'seat:' + p.id
const profile = p => ({ id: p.id, name: p.name, avatar: p.avatar })
const zero = () => ({ attendance: 0, win: 0, mvp: 0, special: 0, prediction: 0 })

function rowFor(rows, seat) {
  const key = identity(seat)
  let row = rows.get(key)
  if (!row) {
    row = {
      played: 0, won: 0, points: 0, last: 0, breakdown: zero(),
      bombs: 0, allIn: 0, rescues: 0, hits: 0, detective: 0,
    }
    rows.set(key, row)
  }
  Object.assign(row, profile(seat))
  return row
}

// Compare the entire winning side, including bots. A tie (or an AI winner)
// doesn't pass the MVP bonus to the first human in the seating order.
function mvp(gameId, game, entries) {
  if (gameId === 'spy') return
  const winners = entries.filter(e => e.result.won)
  if (gameId === 'ddz') return winners.find(e => e.player.id === game.lead?.id)
  function merit({ player, result }) {
    if (gameId === 'poker') return result.change
    if (gameId === 'fuse') return player.helps
    if (gameId === 'sync') return player.hits
    return 1
  }
  winners.sort((a, b) => merit(b) - merit(a))
  if (winners.length === 1 || winners.length > 1 && merit(winners[0]) > merit(winners[1])) return winners[0]
}

// Keep counters for the ceremony. Multiple highlights still earn at most
// one special point per person per stop.
function special(row, { player, result, seat }, gameId, game) {
  switch (gameId) {
    case 'spy':
      // The same bonus for everyone prevents score deltas revealing roles.
      return game.winner === 'spy'
    case 'ddz':
      row.bombs += seat.bombs || 0
      return seat.bombs > 0
    case 'poker': {
      // Voluntary all-in calls count too. Posting a short blind does not.
      const allIn = player.shoved || player.lastAction?.startsWith('全下')
      if (allIn) row.allIn++
      return allIn && result.won
    }
    case 'fuse':
      row.rescues += player.helps
      return player.helps > 0
    case 'dice':
      row.catches=(row.catches||0)+(seat.catches||0)
      return seat.catches>0
    case 'tianji': {
      const wins = player.lanes.filter(lane => lane.won).length
      row.lanesWon = (row.lanesWon || 0) + wins
      return wins === 3
    }
    case 'sketch':
      row.sketches=(row.sketches||0)+player.hits
      return seat.honors.has('一画就懂')
    case 'sync':
      row.hits += player.hits
      return game.total > 0 && player.hits === game.total
    case 'uno':
      if (seat.honors.has('质疑成功') || seat.honors.has('抓漏高手')) {
        row.detective++
        return true
      }
  }
  return false
}

function add(row, component, points) {
  row.breakdown[component] += points
  row.last += points
  row.points += points
}

// The itinerary advances once per completed stop. Read the immutable roster
// captured by party.start, even when someone has since left the room.
export function scoreFestival(festival, room, hand, players) {
  const { game, gameId, match } = room
  if (!festival || !hand?.id || hand.id !== match?.id || hand.gameId !== gameId ||
      game?.phase !== 'ended' || game.voided || match.voided || !players?.length) return false
  const { recorded, rows } = festival.scores ??= { recorded: new Set(), rows: new Map() }
  if (recorded.has(hand.id)) return false
  const entries = players.map(result => ({
    result, seat: hand.seats.get(result.id), player: game.players.find(p => p.id === result.id),
  }))
  const star = mvp(gameId, game, entries)
  const participants = new Set()
  for (const row of rows.values()) row.last = 0
  for (const entry of entries) {
    const { seat, result } = entry
    if (seat.bot || result.bot || participants.has(identity(seat))) continue
    participants.add(identity(seat))
    const row = rowFor(rows, seat)
    row.played++
    add(row, 'attendance', 2)
    if (gameId !== 'spy' && result.won) {
      row.won++
      add(row, 'win', 5)
    }
    if (entry === star) add(row, 'mvp', 2)
    if (special(row, entry, gameId, game)) add(row, 'special', 1)
  }

  // Reuse the game-specific prediction check. Store only the public point,
  // never a guess, a target, or the identity of an unsuccessful observer.
  if (match.guesses?.size) {
    const present = new Map(room.players.filter(p => !p.bot).map(p => [p.uid || p.id, p]))
    for (const key of match.guesses.keys()) {
      const observer = present.get(key) ?? match.observers?.get(key)
      if (!observer || participants.has(identity(observer)) || !predictionView(room, observer)?.hit) continue
      add(rowFor(rows, observer), 'prediction', 1)
    }
  }
  recorded.add(hand.id)
  return true
}

function ceremony(entries, count) {
  const awards = []
  function best(kind, title, metric, explain) {
    const n = entries.reduce((max, e) => Math.max(max, metric(e.row)), 0)
    if (!n) return
    const players = entries.filter(e => metric(e.row) === n).map(e => profile(e.person))
    awards.push({ kind, title, reason: explain(n), players })
  }
  best('mvp', '全场 MVP', r => r.points, n => '本场聚会积分最高，获得 ' + n + ' 分')
  best('bombs', '爆破专家', r => r.bombs, n => '打出 ' + n + ' 次炸弹或王炸')
  best('allIn', '赌怪', r => r.allIn, n => '主动全下 ' + n + ' 次')
  best('rescue', '最佳搭档', r => r.rescues, n => '成功救援队友 ' + n + ' 次')
  best('dice', '识破高手', r=>r.catches||0, n=>'成功识破 '+n+' 次吹牛')
  best('tianji', '排兵布阵', r => r.lanesWon || 0, n => '田忌赛马累计赢下 ' + n + ' 道')
  best('sketch', '猜画达人', r=>r.sketches||0, n=>'猜中 '+n+' 幅画')
  best('sync', '默契之王', r => r.hits, n => '猜中 ' + n + ' 道默契题')
  best('detective', '火眼金睛', r => r.detective, n => '有 ' + n + ' 局成功质疑或抓到漏报')
  best('prediction', '神预言家', r => r.breakdown.prediction, n => '命中 ' + n + ' 次观战预测')
  if (count >= 2) best('attendance', '全勤之星', r => r.played === count ? count : 0,
    n => '参加了全部 ' + n + ' 局比赛')
  return awards
}

export function festivalScores(festival, room, { screen = false, id } = {}) {
  const scores = festival?.scores
  if (!scores) return { ranking: [], awards: [] }
  const present = new Map(room.players.filter(p => !p.bot).map(p => [identity(p), p]))
  const entries = []
  for (const [key, row] of scores.rows) {
    const person = profile(present.get(key) ?? row)
    if (screen) person.id = id ? id(person.id) : 'f' + (entries.length + 1)
    entries.push({ person, row })
  }
  entries.sort((a, b) => b.row.points - a.row.points)
  let rank = 0
  const ranking = entries.map(({ person, row }, index) => {
    const { points, played, won, last, breakdown } = row
    if (!index || points !== entries[index - 1].row.points) rank = index + 1
    return { ...person, rank, points, played, won, last, breakdown: { ...breakdown } }
  })
  return { ranking, awards: ceremony(entries, scores.recorded.size) }
}
