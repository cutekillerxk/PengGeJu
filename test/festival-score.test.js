import test from 'node:test'
import assert from 'node:assert/strict'
import { serialize, deserialize } from 'node:v8'
import { scoreFestival, festivalScores } from '../server/festival-score.js'
import { predict } from '../server/prediction.js'
import * as poker from '../server/games/poker.js'

const person = i => ({ id: 'seat-' + i, uid: 'private-account-' + i, name: '玩家' + i, avatar: i % 8 })
function deal(id, gameId, deltas) {
  const players = deltas.map((_, i) => person(i))
  const game = {
    phase: 'ended', players: players.map(p => ({ ...p, cards: ['private-card'] })),
    winnerIds: players.filter((p, i) => deltas[i] > 0).map(p => p.id),
  }
  const room = {
    players, game, gameId, match: { id, uids: new Map(players.map(p => [p.id, p.uid])) },
    seats: new Set(players.map(p => p.id)), serial: 1, decision: 1,
  }
  const hand = {
    id, gameId, seats: new Map(players.map(p => [p.id, { ...p, honors: new Set() }])),
  }
  const result = players.map((p, i) => ({ id: p.id, won: deltas[i] > 0, change: deltas[i] }))
  return { room, game, hand, result }
}

function finish(festival, { room, hand, result }) {
  const snapshot = structuredClone(room)
  assert.equal(scoreFestival(festival, room, hand, result), true)
  assert.deepEqual(room, snapshot)
  const view = festivalScores(festival, room)
  const screen = festivalScores(festival, room, { screen: true, id: seat => seat.replace('seat-', 's') })
  assert.doesNotMatch(JSON.stringify(screen), /private|seat-|role|target|guess|pick|uid|landlord|farmers/)
  for (const row of view.ranking) {
    assert.equal(Object.values(row.breakdown).reduce((sum, x) => sum + x, 0), row.points)
    assert.ok(row.last >= 0 && row.last <= 10)
  }
  assert.deepEqual(screen.ranking.map(p => p.points), view.ranking.map(p => p.points))
  assert.deepEqual(screen.awards.map(a => a.title), view.awards.map(a => a.title))
  return view
}

test('不计未完成、作废或错局的牌，V8 恢复后也不可重复结算，积分和获奖视图不引用账本', () => {
  const { room, hand, result, game } = deal('private-match', 'uno', [1, 0])
  const f = {}
  const score = () => scoreFestival(f, room, hand, result)
  game.phase = 'play'
  assert.equal(score(), false)
  game.phase = 'ended'
  game.voided = true
  assert.equal(score(), false)
  game.voided = false
  room.match.voided = true
  assert.equal(score(), false)
  room.match.voided = false
  assert.equal(scoreFestival(f, room, { ...hand, id: 'other' }, result), false)
  assert.deepEqual(festivalScores(f, room), { ranking: [], awards: [] })
  const before = finish(f, { room, hand, result })
  const copy = deserialize(serialize(f))
  assert.equal(scoreFestival(copy, room, hand, result), false)
  const view = festivalScores(copy, room)
  assert.deepEqual(before, view)
  view.ranking[0].breakdown.win = 777
  view.awards[0].players[0].name = '不应回写'
  assert.deepEqual(festivalScores(copy, room), before)
})

test('德州实际全下跟注和加注都记次数，只有净赢者拿特殊分，被动盲注不计为主动全下', () => {
  const t = deal('private-allin', 'poker', [1000, -1000])
  const g = t.room.game = poker.create(t.room.players, {}, 1)
  g.players[0].cards = ['As', 'Ah']
  g.players[1].cards = ['3d', '4d']
  g.deck = ['5d','2s','Kc','2d','Ac','Qh','Ad','5s']
  poker.act(g, g.turnId, {type:'raise', amount:1000}, 2)
  poker.act(g, g.turnId, {type:'call'}, 3)
  assert.deepEqual(g.players.map(p => p.stack - p.startStack), [1000,-1000])
  const view = finish({}, t)
  assert.deepEqual(view.ranking.map(p => p.last), [10,2])
  assert.equal(view.awards.find(a => a.kind === 'allIn').players.length, 2)
  const blind = deal('private-blind', 'poker', [0,0])
  for (const p of blind.game.players) Object.assign(p, { lastAction: '小盲 10（全下）', allIn: true, won: 10 })
  const tied = finish({}, blind)
  assert.deepEqual(tied.ranking.map(p => p.points), [2,2])
  assert.ok(!tied.awards.some(a => a.kind === 'allIn'))
})

test('德州边池以净赢最多者为 MVP，多个并列第一时不按座次分配', () => {
  const t = deal('private-side', 'poker', [-30,10,20])
  assert.deepEqual(finish({},t).ranking.map(p => p.points), [9,7,2])
  const tied = finish({},deal('private-side-tie', 'poker', [-30,15,15]))
  assert.deepEqual(tied.ranking.map(p => p.rank), [1,1,3])
  assert.equal(tied.awards[0].players.length, 2)
  assert.ok(tied.ranking.every(p => !p.breakdown.mvp))
})

test('斗地主按率先出完的玩家发 MVP，多炸只加一次分，活动预测仅记命中者一分', () => {
  const t = deal('private-ddz', 'ddz', [-12,6,6])
  const { game, room, hand } = t
  const [landlord, finisher, helper] = game.players
  Object.assign(game,{ landlordId: landlord.id, lead:{id:finisher.id}, phase:'play', deadline:200 })
  hand.seats.get(helper.id).bombs = 3
  const observers = [person(4), person(5)]
  for (const [i, p] of observers.entries()) {
    room.players.push(p)
    predict(room,p,{serial:1,decision:1,choice:i?'landlord':'farmers'},100)
  }
  // The rejoined participant cannot collect an extra spectator bonus.
  room.match.guesses.set(finisher.uid, { id:'farmers' })
  room.match.observers = new Map(observers.map(p => [p.uid,p]))
  room.players = room.players.filter(p => p.id !== observers[0].id)
  game.phase = 'ended'
  const view = finish({}, t)
  assert.deepEqual(view.ranking.map(p => [p.id,p.points]), [[finisher.id,9],[helper.id,8],[landlord.id,2],[observers[0].id,1]])
  assert.equal(view.ranking.at(-1).played,0)
  assert.equal(view.ranking.at(-1).breakdown.prediction,1)
  assert.equal(view.awards.find(a => a.kind === 'prediction').players[0].id,observers[0].id)
  assert.match(view.awards.find(a => a.kind === 'bombs').reason,/3 次/)
})

test('机器人不入榜，不将机器人的单局 MVP 转让给另一位胜方玩家', () => {
  const t = deal('private-bot', 'ddz', [-12,6,6])
  const bot = t.game.players[1]
  bot.bot = true
  t.hand.seats.get(bot.id).bot = true
  t.hand.seats.get(bot.id).bombs = 3
  t.game.lead = {id:bot.id}
  const view = finish({}, t)
  assert.deepEqual(view.ranking.map(p => p.points), [7,2])
  assert.ok(!JSON.stringify(view).includes(bot.name))
})

test('卧底仅发全桌同额的参赛分和阵营奖励，调换身份不改变任何榜单或奖项', () => {
  function play(winner, spy) {
    const t = deal('private-spy', 'spy', [0,1,2].map(i => Number((winner==='spy') === (spy===i))))
    t.game.winner = winner
    t.game.players.forEach((p,i) => { p.role = spy===i?'spy':'civilian' })
    return finish({}, t)
  }
  for (const side of ['spy','civilian']) {
    const first = play(side,0)
    assert.deepEqual(first,play(side,1))
    assert.ok(first.ranking.every(p=>p.won===0 && p.points===(side==='spy'?3:2)))
  }
})

test('拆弹按真实救援次数颁奖，只有胜队的唯一最佳可获额外 MVP 分', () => {
  const t = deal('private-fuse', 'fuse', [1,1,0,0])
  t.game.players.forEach((p,i)=>{p.helps=[1,0,2,0][i]})
  const view = finish({}, t)
  assert.deepEqual(view.ranking.map(p => p.points), [10,7,3,2])
  assert.equal(view.awards.find(a => a.kind === 'rescue').players[0].id, t.game.players[2].id)
  t.game.players[1].helps = 1
  assert.deepEqual(finish({}, t).ranking.map(p => p.points), [8,8,3,2])
})

test('跨游戏累计按账号聚合，改名换座保留积分，离桌玩家本局增分归零，挑战和抓漏报不重复加分', () => {
  const f = {}
  const first = deal('private-sync', 'sync', [1,0,0])
  first.game.total = 5
  first.game.players.forEach((p,i)=>{p.hits=[5,3,1][i]})
  const r = finish(f, first)
  assert.equal(r.ranking[0].points,10)
  const second = deal('private-uno', 'uno', [0,1])
  const [a, b] = second.room.players
  const seat = second.hand.seats.get(a.id)
  seat.honors = new Set(['质疑成功','抓漏高手'])
  second.room.players = [{...a,id:'seat-new',name:'新名字'},{...b,name:first.room.players[2].name}]
  const view = finish(f, second)
  assert.deepEqual(view.ranking.map(p=>[p.id,p.last,p.points]), [['seat-new',3,13],['seat-1',9,11],['seat-2',0,2]])
  assert.deepEqual(view.ranking[0].breakdown, {attendance:4,win:5,mvp:2,special:2,prediction:0})
  assert.deepEqual(view.awards.find(a=>a.kind==='attendance').players.map(p=>p.name),['新名字','玩家2'])
  for (const kind of ['sync','detective','mvp']) {
    assert.equal(view.awards.find(a => a.kind===kind).players[0].id, 'seat-new')
  }
})
