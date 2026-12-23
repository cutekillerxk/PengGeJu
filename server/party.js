import { games } from './game-registry.js'
import { completeStage } from './festival.js'
import { randomBytes } from 'node:crypto'
import { START as pokerStart } from './games/poker.js'
import { settlementQueue } from './settlements.js'
import { exchangeHighlights } from './social-record.js'
import { selectMoments, matchMoments, featuredMoments } from './moments.js'

const RECENT = 30
const EVENTS = 24

function book(room) {
  return room.partyData ??= {
    total: 0, practice: 0, players: new Map(), recent: [], current: null,
  }
}

const identity = p => p.uid ? 'account:' + p.uid : 'seat:' + p.id
const profile = p => ({ id: p.id, name: p.name, avatar: p.avatar })

function add(hand, at, text) {
  // Retain the opening and the latest highlights, even for very long games.
  if (hand.events.length === EVENTS) hand.events.splice(1, 1)
  hand.events.push({ at, text })
}

function spyEvents(hand, g, now) {
  if (g.tiebreak && g.round !== hand.tied) {
    hand.tied = g.round
    add(hand, now, '第 ' + g.round + ' 轮平票，进入加赛')
  }
  for (const p of g.players) {
    if (p.alive || hand.out.has(p.id)) continue
    hand.out.add(p.id)
    add(hand, now, p.name + ' 得 ' + p.votes + ' 票，出局')
  }
}

function ddzEvents(hand, g, now) {
  if (g.redeals > hand.redeals) {
    hand.redeals = g.redeals
    add(hand, now, '无人叫分，重新发牌')
  }
  if (g.landlordId && !hand.landlord) {
    hand.landlord = g.landlordId
    add(hand, now, hand.seats.get(g.landlordId).name + ' 以 ' + g.baseScore + ' 分当地主')
  }
  const event = g.lastAction
  if (!event?.cards.length) return
  const seat = hand.seats.get(event.id)
  if (g.lead?.type === 'bomb' || g.lead?.type === 'rocket') {
    seat.honors.add('炸弹高手')
    seat.bombs = (seat.bombs || 0) + 1
  }
  if (event.cards.length >= 4 || g.lead?.type === 'rocket' || g.phase === 'ended') {
    add(hand, now, seat.name + (event.auto ? ' 超时打出' : ' 打出') + event.label)
  }
}

function unoEvents(hand, g, now) {
  const event = g.lastEvent
  const paid = g.lastPenaltyDraw?.seq === g.seq ? g.lastPenaltyDraw : null
  const seat = event && hand.seats.get(event.id)
  if (event?.type === 'challenge') {
    const ok = paid ? paid.id !== event.id : event.text.startsWith('质疑成功')
    if (ok) seat.honors.add('质疑成功')
    add(hand, now, seat.name + (ok ? ' 质疑成功' : ' 质疑失败'))
  } else if (event?.type === 'catch') {
    seat.honors.add('抓漏高手')
    add(hand, now, seat.name + ' 抓到漏报 UNO')
  } else if (event?.type === 'play') {
    const special = { draw4: '+4', draw2: '+2', fan: '清色牌', reverse: '反转牌', skip: '跳过牌' }
    const face = special[g.top.value]
    if (face) {
      const stack = g.penalty?.stacked ? '，累计待摸 ' + g.penalty.count + ' 张' : ''
      add(hand, now, seat.name + ' 打出 ' + face + stack)
    } else if (g.mode === 'party' && g.endReason !== 'empty') {
      if (g.top.value === '7') add(hand, now, seat.name + ' 交换手牌')
      if (g.top.value === '0') add(hand, now, '全桌传递手牌')
    }
    if (event.text === '报了 UNO') add(hand, now, seat.name + ' 报了 UNO')
  } else if (event?.type === 'uno') add(hand, now, seat.name + ' 补报 UNO')
  if (paid?.count) {
    add(hand, now, hand.seats.get(paid.id).name + ' 罚摸了 ' + paid.count + ' 张')
    if (paid.count > (hand.largestDraw?.count ?? 0)) hand.largestDraw = { id: paid.id, count: paid.count }
  }
}

function syncEvents(hand, g, now) {
  if (!g.result || hand.tallied === g.round) return
  hand.tallied = g.round
  if (g.result.votes === g.players.length && g.result.counts.includes(g.players.length)) {
    hand.unanimous = (hand.unanimous ?? 0) + 1
    add(hand, now, '第 ' + g.round + ' 题，全桌选到了一起')
  }
}

function tianjiEvents(hand, g, now) {
  if (!['show', 'scored', 'ended'].includes(g.phase)) return
  const names = ['前道高牌', '中道十点半', '后道炸金花']
  // The journal starts with the deal, followed by one event per lane.
  // Preserve existing timestamps when resuming an old in-progress table
  // whose original one-point awards have been upgraded to weighted scores.
  for (let i = 0; i < g.revealed && i < names.length; i++) {
    const winners = g.players.filter(p => p.lanes[i].won)
    const value = g.laneValues?.[i] ?? 1
    const result = winners.length ? winners.map(p => p.name).join('、') + (winners.length > 1 ? ' 各得 ' : ' 得 ') + value + ' 分' :
      i === 1 && g.players.every(p => p.lanes[i].label === '爆牌') ? '全桌爆牌，不计分' : '全桌平手，不计分'
    const text = names[i] + ' · ' + result
    if (hand.events[i + 1]) hand.events[i + 1].text = text
    else add(hand, now, text)
  }
}

function pokerEvents(hand, g, now) {
  const e = g.lastEvent
  if (e && ['allIn', 'raise', 'fold', 'call'].includes(e.type)) {
    // The poker engine's public action label includes the actual raise target,
    // not the sum spent on this and earlier streets.
    add(hand, now, hand.seats.get(e.id).name + ' ' + e.text)
  }
  const street = { flop: '翻牌', turn: '转牌', river: '河牌' }[g.phase]
  if (street && g.phase !== hand.phase) add(hand, now, street + '，底池 ' + g.pot + ' 分')
}

function title(gameId, g) {
  if (gameId === 'tianji') {
    if (!g.winnerIds.length) return '三道比完 · 全桌平局'
    const best = Math.max(...g.players.map(p => p.points))
    return (g.winnerIds.length > 1 ? '并列获胜' : '胜出') + ' · ' + best + ' 分'
  }
  if (gameId === 'dice') return g.winnerIds.length ? '开盅 '+g.total+' 轮 · 最高 '+Math.max(...g.players.map(p=>p.points))+' 分' : '开盅平局'
  if (gameId === 'sketch') return '猜中 '+g.players.reduce((n,p)=>n+p.hits,0)+' 人次 · 最高 '+Math.max(...g.players.map(p=>p.score))+' 分'
  if (gameId === 'sync') return g.winnerIds.length ? '最高猜中 ' + Math.max(...g.players.map(p=>p.hits)) + ' 题' : '本局无人猜中'
  if (gameId === 'spy') return g.winner === 'spy' ? '卧底胜利' : '平民胜利'
  if (gameId === 'uno') return { time: '限时结算', blocked: '按剩牌分结算', empty: '率先出完手牌' }[g.endReason]
  if (gameId === 'ddz') {
    const side = g.winnerIds.includes(g.landlordId) ? '地主胜利' : '农民胜利'
    return side + (g.spring ? ' · ' + g.spring : '')
  }
  if (gameId === 'fuse') return '搭档胜出 · '+g.players.reduce((v,p)=>v+p.saves,0)+' 次排险'
  if (g.players.every(p => p.stack === (p.startStack ?? pokerStart))) return '平分底池'
  return (g.showdown ? '摊牌' : '未摊牌') + ' · 底池 ' + g.pot
}

function credit(data, hand, seat, g, change) {
  const key = identity(seat)
  let row = data.players.get(key)
  if (!row) {
    row = { played: 0, won: 0, streak: 0, bestStreak: 0, stats: [], honors: new Set(), biggest: 0 }
    data.players.set(key, row)
  }
  Object.assign(row, profile(seat))
  const { gameId, mode } = hand
  let stat = row.stats.find(s => s.gameId === gameId && s.mode === mode)
  if (!stat) {
    stat = { gameId, mode, played: 0, won: 0, score: 0 }
    row.stats.push(stat)
  }
  stat.score += change
  stat.played++
  row.played++
  const player = g.players.find(p => p.id === seat.id)
  row.farmerWins = gameId === 'ddz' && change > 0 && g.landlordId !== seat.id ? (row.farmerWins || 0) + 1 : 0
  row.shoveWins = gameId === 'poker' && change > 0 && player.shoved ? (row.shoveWins || 0) + 1 : 0
  if (gameId === 'sync' && player.hits > 0 && player.hits === g.total) seat.honors.add('预言家')
  if (gameId === 'tianji' && player.lanes.filter(l => l.won).length === 3) seat.honors.add('三道全胜')
  for (const honor of seat.honors) row.honors.add(honor)
  if (change <= 0) {
    row.streak = 0
    return
  }
  stat.won++
  row.won++
  row.streak++
  seat.streak = row.streak
  row.bestStreak = Math.max(row.streak, row.bestStreak)
  if (gameId === 'spy') row.honors.add(g.winner === 'spy' ? '潜伏高手' : '平民之光')
  if (gameId === 'ddz' && g.spring) row.honors.add(g.spring + '赢家')
  if (gameId === 'uno' && g.endReason === 'empty') row.honors.add('清手达人')
  if (gameId === 'fuse') row.honors.add('拆弹搭档')
  if (gameId === 'poker') row.biggest = Math.max(row.biggest, change)
  if (row.bestStreak >= 3) row.honors.add('三连胜')
  if (new Set(row.stats.filter(s => s.won).map(s => s.gameId)).size >= 2) row.honors.add('多面手')
}

// The match owns its seats even if a participant has left. Only public
// milestones enter the account journal. Never persist cards or answers.
function achievements(hand, seat, row, player, won) {
  const keys = []
  if (row.streak === 3) keys.push('triple')
  if (row.played === 10) keys.push('regular')
  if (hand.gameId === 'spy' && won && player.alive && player.role === 'spy') keys.push('actor')
  if (seat.honors.has('质疑成功') || seat.honors.has('抓漏高手')) keys.push('detective')
  if (seat.bombs >= 2) keys.push('collector')
  if (row.farmerWins === 3) keys.push('farmer')
  if (row.shoveWins === 2) keys.push('allin')
  if (seat.honors.has('救援之星')) keys.push('hero')
  if (seat.honors.has('预言家')) keys.push('prophet')
  return keys
}

function summarize(data, hand, g, results, now) {
  const { gameId, mode } = hand
  const changes = new Map(results.map(r => [r.uid, r.change]))
  const feats = new Map()
  const players = g.players.map(p => {
    const seat = hand.seats.get(p.id)
    const change = changes.get(seat.uid) ?? games.get(gameId).score(g,p)
    if (!seat.bot) {
      credit(data, hand, seat, g, change)
      if (seat.uid) feats.set(seat.uid, achievements(hand,seat,data.players.get(identity(seat)),p,change>0))
    }
    const roundScore=gameId==='sketch'?p.score:gameId==='dice'||gameId==='tianji'?p.points:undefined
    return { ...profile(seat), bot: seat.bot, change, won: change > 0,
      ...(roundScore==null?{}:{roundScore}) }
  })
  const winners = players.filter(p => p.won).map(p => p.name)
  const summary = {
    matchId: randomBytes(10).toString('hex'), number: ++data.total, gameId, mode,
    at: now, duration: Math.max(0, now - hand.startedAt), winners, title: title(gameId, g),
  }
  if (mode === 'practice') data.practice++
  if (gameId === 'ddz') add(hand, now, '底分 ' + g.baseScore + '，结算 ' + g.multiplier + ' 倍')
  if (gameId === 'poker' && g.showdown) {
    for (const w of g.winners) add(hand, now, hand.seats.get(w.id).name + ' 以' + w.handName + ' 分得 ' + w.amount + ' 分')
  }
  add(hand, now, summary.title)
  const moments = selectMoments(hand, g, players)
  data.recent.unshift({ summary, players, events: hand.events, moments })
  if (data.recent.length > RECENT) data.recent.pop()
  return results.map(({uid,change})=>({ uid, change, feats:feats.get(uid) }))
}

// Only explicitly public fields leave this module. In particular, do not
// include account IDs, actual match keys, private words, votes or hole cards.
function view(room) {
  const data = book(room)
  const present = new Map(room.players.filter(p => !p.bot).map(p => [identity(p), p]))
  const players = []
  let biggest = 0
  for (const row of data.players.values()) biggest = Math.max(biggest, row.biggest)
  for (const [key, row] of data.players) {
    const { played, won, streak, bestStreak } = row
    const honors = [...row.honors]
    if (biggest > 0 && biggest === row.biggest) honors.unshift('单局大赢家')
    players.push({
      ...profile(present.get(key) ?? row), played, won, streak, bestStreak,
      honors, stats: row.stats.map(s => ({ ...s })),
    })
  }
  // Scores have different units across games. Rank by wins, then win rate.
  players.sort((a, b) => b.won - a.won || b.won / b.played - a.won / a.played || b.bestStreak - a.bestStreak)
  const recent = data.recent.map(({ summary }) => ({ ...summary, winners: [...summary.winners] }))
  const social=exchangeHighlights(room)
  return { ...(social.length?{social}:{}), total: data.total, practice: data.practice, players, mvpId: players[0]?.won ? players[0].id : null,
    recent, moments: featuredMoments(data.recent) }
}

function detail(room, matchId) {
  const item = room.partyData?.recent.find(r => r.summary.matchId === matchId)
  if (!item) return null
  return structuredClone({ ...item.summary, players: item.players, events: item.events, moments: matchMoments(item) })
}

export function createPartyService({ accounts, clock = Date.now } = {}) {
  const queue = settlementQueue(accounts)

  function start(room, now = clock()) {
    const data = book(room)
    const { game, gameId, match } = room
    if (!game || !match || data.current?.id === match.id) return
    if (accounts) data.gathering ??= randomBytes(10).toString('hex')
    const seats = new Map()
    for (const p of game.players) {
      const player = room.players.find(q => q.id === p.id)
      seats.set(p.id, { ...profile(p), bot: !!(player?.bot ?? p.bot), uid: match.uids.get(p.id), honors: new Set() })
    }
    const hand = data.current = {
      id: match.id, mode: match.mode, gameId, seats, startedAt: now, events: [],
      phase: game.phase, out: new Set(), redeals: 0, seq: game.seq,
    }
    add(hand, now, seats.size + ' 人开局')
  }

  function observe(room, now = clock()) {
    const { game: g, match, partyData: data } = room
    const hand = data?.current
    if (!hand || hand.finished) return
    if (!g || hand.id !== match?.id || g.voided || match.voided) {
      data.current = null
      return
    }
    if(hand.gameId==='dice' && g.result && hand.tallied!==g.round){
      hand.tallied=g.round
      const seat=hand.seats.get(g.result.winnerId)
      const caught=g.result.winnerId===g.result.challengerId
      if(caught){
        seat.catches=(seat.catches||0)+1
        seat.honors.add('识破吹牛')
      }
      add(hand,now,'第 '+g.round+' 轮，叫 '+g.bid.count+' 颗 '+g.bid.face+' 点，实有 '+g.result.actual+' 颗，'+seat.name+(caught?' 识破吹牛':' 守住叫点'))
    }else if(hand.gameId==='sketch' && g.phase==='result' && hand.tallied!==g.round){
      hand.tallied=g.round
      const artist=hand.seats.get(g.turnId),count=g.players.filter(p=>p.solved).length
      if(count && count===g.players.filter(p=>p.id!==g.turnId&&!p.bot).length)artist.honors.add('一画就懂')
      add(hand,now,'第 '+g.round+' 题，'+artist.name+' 作画，'+count+' 人猜中')
    }else if (hand.gameId === 'tianji') tianjiEvents(hand, g, now)
    else if (hand.gameId === 'sync') syncEvents(hand, g, now)
    else if (hand.gameId === 'spy') spyEvents(hand, g, now)
    else if (hand.gameId === 'poker') {
      const key = [g.phase, g.turnId, g.pot, g.lastEvent?.id].join('/')
      if (key !== hand.lastKey) pokerEvents(hand, g, now)
      hand.lastKey = key
    } else if (g.seq !== hand.seq) {
      if(hand.gameId==='fuse'){
        const e=g.lastEvent
        if(e&&(e.alarm||['rescue','decline','double','gift','reverse'].includes(e.type)))add(hand,now,e.text)
        if(e?.type==='rescue')hand.seats.get(e.id).honors.add('救援之星')
      }else if (hand.gameId === 'ddz') ddzEvents(hand, g, now)
      // A timeout can settle a penalty without a player action.
      else if (hand.gameId === 'uno') unoEvents(hand, g, now)
      hand.seq = g.seq
    }
    hand.phase = g.phase
  }

  function finish(room, results, now = clock()) {
    const { game, match, partyData: data } = room
    const hand = data?.current
    if (!hand || hand.id !== match?.id || game?.phase !== 'ended' || game.voided || match.voided) {
      return { pending: false }
    }
    if (!hand.finished) {
      observe(room, now)
      const rows = summarize(data, hand, game, results, now)
      completeStage(room, hand, data.recent[0].players)
      queue.submit(hand.id, hand.gameId, hand.mode, rows, now, data.gathering)
      data.current = { id: hand.id, finished: true }
    }
    return { pending: queue.has(hand.id) }
  }

  return {
    start, observe, finish, view, detail, count: room => room.partyData?.total ?? 0,
    tick: (now = clock()) => queue.tick(now), pending: queue.size,
    recorded: id=>queue.has(id)||!!accounts?.hasResult?.(id),
  }
}
