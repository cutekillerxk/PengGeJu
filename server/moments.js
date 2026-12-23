import { classify } from './games/ddz-combo.js'
import { badges } from './games/sketch-signals.js'

// Build captions from public outcomes only. Never forward an engine object,
// a free-form event message, a prompt, or anything from the account journal.
function pokerMoments(g, players, offer) {
  const leader = players.filter(p => p.won).sort((a, b) => b.change - a.change)[0]
  const result = leader ? leader.name + ' 净赢 ' + leader.change + ' 筹码' : '所有人筹码不变'
  // A shove can be refunded when nobody calls. Conversely, an all-in call
  // isn't a raise and a short blind isn't a voluntary all-in.
  const allIn = g.players.filter(p => p.shoved || p.lastAction?.startsWith('全下'))
  if (allIn.length > 1) offer(80, 'allIn', '全下对决', allIn.length + ' 人全下，' + result, leader)
  else if (allIn.length) {
    const actor = allIn[0]
    const text = actor.id === leader?.id
      ? actor.name + ' 全下后净赢 ' + leader.change + ' 筹码'
      : actor.name + ' 全下，' + result
    offer(70, 'allIn', '全下时刻', text, actor)
  }
  const rare = g.showdown && g.winners.find(w => ['皇家同花顺', '同花顺', '四条', '葫芦'].includes(w.handName))
  if (rare) {
    const p = players.find(q => q.id === rare.id)
    offer(85, 'showdown', '摊牌见真章', p.name + ' 亮出' + rare.handName + '，分得 ' + rare.amount + ' 筹码', p)
  }
  if (!allIn.length && !rare) {
    offer(10, 'finish', g.showdown ? '摊牌时刻' : '不战而胜', '底池 ' + g.pot + '，' + result, leader)
  }
}

function ddzMoments(g, players, offer) {
  const landlord = g.winnerIds.includes(g.landlordId)
  const finisher = players.find(p => p.id === g.lead?.id)
  const result = '本局结算 ' + g.multiplier + ' 倍'
  if (g.spring) {
    offer(85, 'spring', landlord ? '地主春天' : '农民反春',
      (landlord ? '两位农民都没能出牌，' : '地主只出了一手牌，') + result, finisher)
  }
  // Passes preserve a run. A non-bomb play breaks it. Use the accepted play
  // history so that resuming midway or observing the same move cannot skew it.
  let run = 0, longest = 0, first, solo
  for (const { id, ranks } of g.history ?? []) {
    if (!ranks.length) continue
    const type = classify(ranks.map(rank => ({ rank })))?.type
    if (type !== 'bomb' && type !== 'rocket') { run = 0; continue }
    if (!run) first = id
    if (id !== first) first = null
    if (++run > longest) { longest = run; solo = first }
  }
  if (longest >= 2) {
    const p = players.find(q => q.id === solo)
    offer(80 + longest, 'bombs', '连环炸弹', (p?.name ?? '全桌') + ' 连出 ' + longest + ' 炸，' + result, p)
  } else if (!g.spring) {
    const side = landlord ? '地主' : '农民'
    const text = finisher ? finisher.name + ' 率先出完牌，' : side + ' 获胜，'
    offer(15, 'finish', side + '胜利', text + result, finisher)
  }
}

function unoMoments(hand, g, players, offer) {
  const seats = [...hand.seats.values()]
  const challenger = seats.find(s => s.honors.has('质疑成功'))
  const catcher = seats.find(s => s.honors.has('抓漏高手'))
  const draw = hand.largestDraw
  if (challenger) offer(65, 'challenge', '质疑成功', challenger.name + ' 看穿了 +4，把罚摸还给出牌者', challenger)
  if (catcher) offer(55, 'catch', '抓到漏报', catcher.name + ' 抢在对手补报 UNO 前抓到了漏报', catcher)
  if (draw?.count >= 4) {
    const p = hand.seats.get(draw.id)
    offer(60 + draw.count, 'penalty', '最大罚摸', p.name + ' 一次罚摸了 ' + draw.count + ' 张牌', p)
  }
  const winners = players.filter(p => p.won)
  if (g.endReason === 'empty' && winners.length === 1) {
    const p = winners[0]
    offer(20, 'finish', '清手获胜', p.name + ' 打出最后一张牌，拿下本局', p)
  } else if (winners.length) {
    const p = winners.length === 1 ? winners[0] : null
    offer(10, 'finish', '剩牌决胜', p ? p.name + ' 以最低剩牌分胜出' : winners.length + ' 位玩家并列第一', p)
  }
}

function fuseMoments(g, offer) {
  const hero = g.players.filter(p => p.helps > 0).sort((a, b) => b.helps - a.helps)[0]
  if (hero) {
    const mate = g.players.find(p => p.team === hero.team && p !== hero)
    offer(80 + hero.helps, 'rescue', '搭档救援', hero.name + ' 替 ' + mate.name + ' 拆弹 ' + hero.helps + ' 次', hero)
  }
  const winners = g.players.filter(p => g.winnerIds.includes(p.id))
  const survivor = winners.find(p => p.alive)
  if (survivor) {
    const both = winners.every(p => p.alive)
    const names = winners.map(p => p.name).join(' 和 ')
    offer(both ? 40 : 20, 'finish', both ? '双双过关' : '守到最后',
      names + (both ? ' 一起坚持到了最后' : ' 携手赢下本局'), both ? null : survivor)
  }
}

function syncMoments(hand, g, offer) {
  if (hand.unanimous) offer(80 + hand.unanimous, 'unison', '全桌默契',
    g.total + ' 道题中，有 ' + hand.unanimous + ' 道题全桌选到了一起')
  const perfect = g.players.filter(p => p.hits === g.total)
  if (perfect.length) {
    const p = perfect.length === 1 ? perfect[0] : null
    offer(75, 'perfect', '预测全中', (p?.name ?? perfect.length + ' 位玩家') + ' 连续猜中了 ' + g.total + ' 道题', p)
  } else if (!hand.unanimous && g.pairs) {
    offer(15, 'finish', '默契指数', '参与作答的玩家，两两选到一起的比例为 ' + Math.round(100 * g.matched / g.pairs) + '%')
  }
}

function tianjiMoments(g, offer) {
  const winners = g.players.filter(p => g.winnerIds.includes(p.id))
  if (!winners.length) return offer(20, 'finish', '不分高下', '三道比完，全桌同分，打成平局')
  const p = winners[0]
  if (winners.length > 1) return offer(45, 'finish', '并驾齐驱',
    winners.length + ' 位玩家各得 ' + p.points + ' 分，并列第一')
  if (p.lanes.filter(lane => lane.won).length === 3)
    return offer(82, 'sweep', '三道全胜', p.name + ' 从高牌一路赢到炸金花，拿满 ' + p.points + ' 分', p)
  if (p.lanes[1].won && p.lanes[2].won && !p.lanes[0].won && g.players.some(q => q.lanes[0].won))
    return offer(74, 'comeback', '后来居上', p.name + ' 前道落后，连赢十点半和炸金花，逆转夺冠', p)
  if (p.lanes[2].won && g.players.some(q => !q.lanes[2].won && q.points > p.points - (g.laneValues?.[2] ?? 1)))
    return offer(74, 'comeback', '后道逆袭', p.name + ' 靠炸金花反超，以 ' + p.points + ' 分胜出', p)
  offer(35, 'finish', '排兵布阵', p.name + ' 以 ' + p.points + ' 分拿下本局', p)
}

export function selectMoments(hand, g, players) {
  const entries = []
  function offer(score, kind, title, text, p) {
    const player = p ? { name: p.name, avatar: p.avatar } : null
    entries.push({ score, kind, title, text, player })
  }
  switch (hand.gameId) {
    case 'poker': pokerMoments(g, players, offer); break
    case 'ddz': ddzMoments(g, players, offer); break
    case 'uno': unoMoments(hand, g, players, offer); break
    case 'fuse': fuseMoments(g, offer); break
    case 'tianji': tianjiMoments(g, offer); break
    case 'dice': {
      const top=[...hand.seats.values()].sort((a,b)=>(b.catches||0)-(a.catches||0))[0]
      if(top.catches)offer(55,'caught','当场识破',top.name+' 成功识破了 '+top.catches+' 次吹牛',top)
      else offer(45,'steady','稳稳守住','这一局每次开盅都守住了叫点')
      break
    }
    case 'sketch': {
      if(g.featured){
        const {artist,round,votes,badges:counts}=g.featured
        const author=hand.seats.get(artist)
        const award=counts.filter(n=>n===Math.max(...counts)).length>1?'人气作品':badges[counts.indexOf(Math.max(...counts))]
        if(author)offer(72,'artist',award,author.name+' 的第 '+round+' 题作品收获 '+votes+' 枚徽章',author)
      }
      const artists=[...hand.seats.values()].filter(p=>p.honors.has('一画就懂'))
      if(artists.length)offer(68,'artist','一画就懂',artists[0].name+' 画的这一题，大家都猜中了',artists[0])
      else offer(44,'sketch','画猜接力','全桌累计猜中 '+g.players.reduce((n,p)=>n+p.hits,0)+' 人次')
      break
    }
    case 'sync': syncMoments(hand, g, offer); break
    case 'spy': {
      if (g.winner === 'spy') {
        const spies = g.players.filter(p => p.alive && g.winnerIds.includes(p.id))
        const p = spies.length === 1 ? spies[0] : null
        offer(65, 'spy', '潜伏成功', (p?.name ?? spies.length + ' 名卧底') + ' 潜伏 ' + g.round + ' 轮，卧底获胜', p)
      } else {
        offer(35, 'spy', '揪出卧底', '平民用了 ' + g.round + ' 轮，找出了 ' + g.spyCount + ' 名卧底')
      }
      break
    }
  }
  const streak = [...hand.seats.values()].filter(p => p.streak >= 3).sort((a, b) => b.streak - a.streak)[0]
  if (streak) offer(85 + streak.streak, 'streak', '连胜不停', streak.name + ' 已经连续赢了 ' + streak.streak + ' 局', streak)
  return entries.sort((a, b) => b.score - a.score).slice(0, 3)
}

function project({ gameId, matchId, number, at }, { kind, title, text, player }) {
  return { gameId, matchId, number, at, kind, title, text, player: player && { name: player.name, avatar: player.avatar } }
}

export function matchMoments(item) {
  return (item.moments ?? []).map(m => project(item.summary, m))
}

export function featuredMoments(recent) {
  // The eligible pool is bounded by the retained recaps (30 × 3). Prefer a
  // variety of games, then of stories, then other rounds. Newest wins ties.
  const candidates = recent.flatMap(({ summary, moments = [] }) => moments.map(m => ({ summary, m })))
  candidates.sort((a, b) => b.m.score - a.m.score)
  const selected = [], seen = new Set()
  for (const field of ['gameId', 'kind', 'matchId']) {
    for (const { summary, m } of candidates) {
      const key = m.kind === 'streak' ? 'streak:' + m.player.name : summary.gameId + ':' + m.text
      if (seen.has(key)) continue
      const item = project(summary, m)
      if (selected.some(p => p[field] === item[field])) continue
      seen.add(key)
      selected.push(item)
      if (selected.length === 6) return selected
    }
  }
  return selected
}
