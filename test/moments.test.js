import test from 'node:test'
import assert from 'node:assert/strict'
import { serialize, deserialize } from 'node:v8'
import { createPartyService } from '../server/party.js'
import { festivalScores } from '../server/festival-score.js'
import { games } from '../server/game-registry.js'

// Real game engines with in-memory rooms. No accounts, endpoints or disk.
function table() {
  let service = createPartyService(), room = {}, now = 0, serial = 0
  const people = ['青梅', '山竹', '杨桃', '荔枝'].map((name, i) => ({
    name, avatar: i, id: 'seat-' + i, uid: 'private-uid-' + i, token: 'private-token-' + i,
  }))
  const report = () => service.view(room)
  const detail = id => service.detail(room, id)
  const engine = () => games.get(room.gameId).engine
  function start(gameId, n, options) {
    room.players = people.slice(0, n)
    room.gameId = gameId
    room.match = {
      id: 'private-match-' + ++serial, mode: room.players.some(p => p.bot) ? 'practice' : 'friends',
      uids: new Map(room.players.filter(p => !p.bot).map(p => [p.id, p.uid])),
    }
    room.game = engine().create(room.players, options, ++now)
    service.start(room, now)
    return room.game
  }
  function observe() {
    service.observe(room, now)
    service.observe(room, now)
  }
  function act(type, extra = {}, id = room.game.turnId) {
    const g = room.game
    engine().act(g, id, { type, seq: g.seq, round: g.round, ...extra }, ++now)
    observe()
  }
  function timeout() {
    now = room.game.deadline
    engine().tick(room.game, now)
    observe()
  }
  function restart() {
    service = createPartyService()
    room = deserialize(serialize(room))
    observe()
    return room.game
  }
  function finish() {
    assert.equal(room.game.phase, 'ended')
    const before = report().total
    service.finish(room, [], now)
    const snapshot = report()
    service.finish(room, [], now + 1)
    assert.deepEqual(report(), snapshot)
    assert.equal(snapshot.total, before + 1)
    const recap = detail(snapshot.recent[0].matchId)
    assert.ok(recap.moments.length >= 1 && recap.moments.length <= 3)
    assert.ok(snapshot.moments.length <= 6)
    for (const m of [...recap.moments, ...snapshot.moments]) {
      assert.deepEqual(Object.keys(m).sort(), ['at','gameId','kind','matchId','number','player','text','title'])
      if (m.player) assert.deepEqual(Object.keys(m.player).sort(), ['avatar','name'])
      assert.doesNotMatch(JSON.stringify(m), /private|seat-|undefined|NaN|私密/)
      const d = detail(m.matchId)
      assert.deepEqual([m.number, m.at, m.gameId], [d.number, d.at, d.gameId])
      assert.deepEqual(d.moments.find(x => x.kind === m.kind), m)
    }
    return recap
  }
  return { people, start, act, timeout, restart, finish, report, detail, get room() { return room } }
}

function playPoker(t) {
  const g = t.start('poker', 2)
  g.players[0].cards = ['As', 'Ah']
  g.players[1].cards = ['3d', '4d']
  g.deck = ['5d','2s','Kc','2d','Ac','Qh','Ad','5s']
  t.act('raise', { amount: 1000 })
  t.act('call')
  return t.finish()
}

test('全下跟注与加注按实结算，区分摊牌、退回超额和被动盲注，离桌重启仍归原座位', () => {
  const t = table()
  const d = playPoker(t)
  assert.match(d.moments.find(m => m.kind === 'allIn').text, /2 人全下，青梅 净赢 1000/)
  assert.match(d.moments.find(m => m.kind === 'showdown').text, /四条/)
  // Random hex match IDs can contain the substring "3d" or "4d".
  assert.doesNotMatch(JSON.stringify(d,(k,v)=>k==='matchId'?undefined:v), /As|Ah|3d|4d/)
  const g = t.start('poker', 2)
  g.players[0].cards = ['私密底牌', '私密底牌']
  t.act('allIn')
  assert.equal(t.report().total, 1)
  t.room.players.shift()
  t.restart()
  t.act('fold')
  assert.match(t.finish().moments[0].text, /青梅 全下后净赢 20/)
  for (const p of t.people) p.stack = 10
  t.start('poker', 2)
  assert.ok(!t.finish().moments.some(m => m.kind === 'allIn'))
})

function playDdz(t, interrupt = false) {
  const g = t.start('ddz', 3)
  t.act('bid', { score: 3 })
  const p = g.players.find(p => p.id === g.turnId)
  p.hand = [3,3,3,3,16,17].map((rank, id) => ({ id, rank }))
  if (interrupt) p.hand.push({ id: 6, rank: 5 })
  t.act('play', { ids: [0,1,2,3] })
  t.act('pass')
  t.restart()
  t.act('pass')
  if (interrupt) {
    t.act('play', { ids: [6] })
    t.act('pass')
    t.act('pass')
  }
  t.act('play', { ids: [4,5] })
  return t.finish()
}

test('炸弹接王炸计连炸，过牌保持连续性，普通出牌打断，春天按实际倍数展示', () => {
  const t = table()
  const first = playDdz(t)
  assert.match(first.moments.find(m => m.kind === 'bombs').text, /连出 2 炸，本局结算 8 倍/)
  assert.equal(first.moments.filter(m => m.kind === 'spring').length, 1)
  assert.ok(!playDdz(t, true).moments.some(m => m.kind === 'bombs'))
})

function prepareUno(t, options) {
  const g = t.start('uno', 2, options)
  const [a,b] = g.players
  Object.assign(g, { phase: 'play', direction: 1, turnId: a.id, color: 'red',
    top: { color: 'red', value: '3' }, discard: [], roundEnd: null })
  a.hand = [{ id: '4', color: 'black', value: 'draw4' }, { id: '2', color: 'blue', value: '2' }]
  b.hand = [{ id: '5', color: 'blue', value: '5' }]
  return g
}

function playUno(t) {
  const g = prepareUno(t)
  const [a,b] = g.players
  a.hand[0] = { id: '私密牌号', color: 'red', value: 'draw2' }
  b.hand = [{ id: '4', color: 'black', value: 'draw4' }]
  g.deck.length = 3
  t.act('play', { cardId: '私密牌号', uno: true })
  assert.equal(t.room.partyData.current.largestDraw, undefined)
  t.act('play', { cardId: '4' })
  assert.equal(g.lastPenaltyDraw.count, 5)
  assert.ok(!('lastPenaltyDraw' in games.get('uno').engine.view(g, a.id)))
  return t.finish()
}

test('UNO 末张叠加只记牌库实际支付的 5 张，不把待摸 6 张当成已罚摸', () => {
  const d = playUno(table())
  assert.match(d.moments.find(m => m.kind === 'penalty').text, /青梅 一次罚摸了 5 张/)
  assert.equal(d.events.filter(e => e.text.includes('罚摸了')).length, 1)
})

test('UNO 经典直接结算、补报超时与全局超时均能定位下家，质疑成功让出牌者罚摸', () => {
  for (const mode of ['automatic', 'window', 'timer', 'challenge']) {
    const t = table()
    const g = prepareUno(t, { mode: 'classic', challenge: mode === 'challenge' })
    if (mode === 'timer') g.roundEnd = 99
    if (mode === 'challenge') g.players[0].hand[1].color = 'red'
    t.act('play', { cardId: '4', color: 'blue', uno: !['timer','window'].includes(mode) })
    if (mode === 'window' || mode === 'timer') t.timeout()
    if (mode === 'challenge') t.act('challenge')
    t.restart()
    if (mode !== 'timer') t.act('play', { cardId: mode === 'challenge' ? '5' : '2' })
    const d = t.finish()
    assert.equal(d.moments.find(m => m.kind === 'penalty').player.name, mode === 'challenge' ? '青梅' : '山竹')
    assert.equal(d.moments.some(m => m.kind === 'challenge'), mode === 'challenge')
    assert.equal(d.events.filter(e => e.text.includes('罚摸了')).length, 1)
    assert.doesNotMatch(JSON.stringify(d), /hadColor|drawnId|sourceId|color/)
  }
})

test('UNO 抓漏报后质疑失败，先记录质疑再罚摸，不误发质疑成功', () => {
  const t = table()
  const g = prepareUno(t)
  g.roundEnd = 60
  t.act('play', { cardId: '4', color: 'blue' })
  t.act('catch', {}, g.players[1].id)
  t.act('challenge')
  t.timeout()
  const d = t.finish()
  assert.equal(d.moments.find(m => m.kind === 'catch').player.name, '山竹')
  assert.match(d.moments.find(m => m.kind === 'penalty').text, /山竹 一次罚摸了 6 张/)
  assert.ok(!d.moments.some(m => m.kind === 'challenge'))
  assert.match(d.events.map(e => e.text).join(' '), /质疑失败 山竹 罚摸了 6 张/)
})

function playFuse(t) {
  const g = t.start('fuse', 4)
  for (const p of g.players) p.hand = []
  g.players[2].hand = ['kit', '私密道具']
  g.deck = ['alarm', 'alarm', 'alarm']
  t.act('draw')
  t.act('rescue', {}, g.rescuerId)
  t.act('route', { slot: 'front' })
  for (let i = 0; i < 2; i++) {
    t.act('draw')
    t.act('decline', {}, g.rescuerId)
  }
  t.act('draw')
  return t.finish()
}

function playSpy(t) {
  const g = t.start('spy', 3, { words: ['私密词一','私密词二'] })
  for (const p of g.players) t.act('confirm', {}, p.id)
  while (g.phase === 'speak') t.act('done')
  const [a,b] = g.players.filter(p => p.role === 'civilian')
  for (const p of g.players) t.act('vote', { targetId: p === a ? b.id : a.id }, p.id)
  return t.finish()
}

test('救援与潜伏使用结局公开数据，隐藏搭档手牌、炸弹位置、词语和个人票型', () => {
  const t = table()
  const fuse = playFuse(t)
  assert.match(fuse.moments.find(m => m.kind === 'rescue').text, /杨桃 替 青梅 拆弹 1 次/)
  const spy = playSpy(t)
  assert.match(spy.moments.find(m => m.kind === 'spy').text, /潜伏 1 轮，卧底获胜/)
  assert.doesNotMatch(JSON.stringify([t.report(),fuse,spy]), /私密|targetId|role|front|clues|peek/)
})

function playSync(t) {
  let g = t.start('sync', 3, { custom: '私密问题|私密选项甲|私密选项乙' })
  while (g.phase !== 'ended') {
    for (const p of g.players) {
      if (g.round === 2 && p === g.players[2]) t.timeout()
      else t.act('answer', { index: Number(g.round > 2 && p === g.players[2]) }, p.id)
    }
    for (const p of g.players.filter(p => !p.done)) t.act('predict', { index: 0 }, p.id)
    if (g.round === 1) g = t.restart()
    t.timeout()
  }
  return t.finish()
}

test('默契仅计全员一致，弃权不充当共识，重启不重复，隐藏自定义题目、选项和答案', () => {
  const t = table()
  const d = playSync(t)
  assert.match(d.moments.find(m => m.kind === 'unison').text, /有 1 道题/)
  assert.match(d.moments.find(m => m.kind === 'perfect').text, /2 位玩家/)
  assert.equal(d.events.filter(e => e.text.includes('选到了一起')).length, 1)
  assert.doesNotMatch(JSON.stringify([d,t.report()]), /私密|guess|answer|leading|options|questions/)
  const before = t.report()
  const g = t.start('sync', 3)
  while (g.phase !== 'ended') t.timeout()
  assert.equal(g.voided, true)
  createPartyService().finish(t.room, [])
  assert.deepEqual(t.report(), before)
})

test('六种游戏均保留可跳转的代表时刻，返回值修改不污染重启快照，旧记录回退空列表', () => {
  const t = table()
  for (const play of [playDdz,playPoker,playSpy,playUno,playFuse,playSync]) play(t)
  const report = t.report()
  assert.equal(new Set(report.moments.map(m => m.gameId)).size, 6)
  const original = structuredClone(report)
  const item = report.moments.find(m => m.player)
  item.player.name = '已修改'
  t.detail(item.matchId).moments.length = 0
  t.restart()
  assert.deepEqual(t.report(), original)
  for (const row of t.room.partyData.recent) delete row.moments
  t.restart()
  assert.deepEqual(t.report().moments, [])
  assert.deepEqual(t.detail(item.matchId).moments, [])
  assert.ok(playPoker(t).moments.length)
})

test('连胜跨游戏和重入按真人账号延续，筛掉重复文案和过期局，陪练没有个人连胜', () => {
  const t = table()
  playUno(t)
  for (let i = 0; i < 31; i++) {
    if (i === 1) Object.assign(t.people[1], { id: 'seat-new', name: '蓝莓' })
    t.start('poker', 2)
    t.act('fold')
    const d = t.finish()
    if (i === 1) assert.match(d.moments[0].text, /蓝莓 已经连续赢了 3 局/)
  }
  const report = t.report()
  assert.equal(report.moments.length, 2)
  assert.match(report.moments[0].text, /32 局/)
  assert.ok(report.moments.every(m => m.number > 2))
  t.people[1].bot = true
  for (let i = 0; i < 3; i++) {
    t.start('poker', 2)
    t.act('fold')
    assert.ok(!t.finish().moments.some(m => m.kind === 'streak'))
  }
})

test('骰子和画猜连续赛程分别记录本局分与战绩，跨轮重启仍只记一次，不保存词和笔迹',()=>{
  const t=table()
  let g=t.start('dice',2)
  const event=t.room.festival={phase:'ready',mode:'league',plan:['dice','sketch'],round:1,completed:0,match:t.room.match.id}
  const champion=g.players[0].id
  for(let n=0;n<3;n++){
    for(const p of g.players)p.dice.fill(5)
    // 玩家 0 不论先后手都赢，有一次或两次开盅识破吹牛。
    t.act('bid',{face:g.turnId===champion?5:4,count:3})
    t.act('challenge')
    t.act('open',{},g.bid.id)
    if(n<2)t.timeout()
  }
  const dice=t.finish()
  assert.deepEqual(dice.players.map(p=>[p.roundScore,p.change]),[[3,1],[-3,0]])
  assert.equal(dice.events.filter(e=>e.text.includes('实有')).length,3)
  assert.equal(event.completed,1)
  assert.equal(event.phase,'between')
  g=t.start('sketch',2)
  Object.assign(event,{phase:'ready',round:2,match:t.room.match.id})
  const chunk='~AAAAABC'
  for(let n=0;n<2;n++){
    t.act('choose',{index:0})
    t.act('ink',{base:0,chunk})
    if(n===0)g=t.restart()
    t.act('guess',{text:g.word},g.players[1-n].id)
    for(const p of g.players)t.act('result',{},p.id)
  }
  const sketch=t.finish()
  assert.deepEqual(sketch.players.map(p=>[p.roundScore,p.change]),[[4,1],[4,1]])
  assert.equal(sketch.events.filter(e=>e.text.includes('作画')).length,2)
  assert.equal(t.room.festival.completed,2)
  assert.equal(t.room.festival.phase,'awards')
  const raw=JSON.stringify(sketch)
  assert.ok(!raw.includes(chunk)&&!raw.includes('"word"')&&!raw.includes('"choices"'))
  const {ranking,awards}=festivalScores(t.room.festival,t.room)
  assert.deepEqual(ranking.map(r=>r.breakdown.special),[2,1])
  assert.ok(awards.some(a=>a.kind==='dice'))
  assert.equal(awards.find(a=>a.kind==='sketch').players.length,2)
})
