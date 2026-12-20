import test from 'node:test'
import assert from 'node:assert/strict'
import { deserialize, serialize } from 'node:v8'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openAccounts } from '../server/accounts.js'
import { createPartyService } from '../server/party.js'
import * as poker from '../server/games/poker.js'
import * as spy from '../server/games/spy.js'
import * as ddz from '../server/games/ddz.js'
import * as uno from '../server/games/uno.js'

function table(n = 2) {
  return {
    players: ['青梅', '山竹', '杨桃', '荔枝'].slice(0, n).map((name, i) => ({
      id: 'seat-' + i, name, avatar: i, bot: false, uid: 'internal-' + i, token: 'private-' + i,
    })),
  }
}

function start(service, room, gameId, now = 0, options = {}) {
  room.gameId = gameId
  room.game = { poker, spy, ddz, uno }[gameId].create(room.players, options, now)
  room.serial = (room.serial ?? 0) + 1
  room.match = {
    id: 'private-match-' + room.serial,
    uids: new Map(room.players.filter(p => !p.bot).map(p => [p.id, p.uid])),
    mode: room.players.some(p => p.bot) ? 'practice' : 'friends',
  }
  service.start(room, now)
  service.observe(room, now)
  return room.game
}

function persistedPlayers(accounts, room) {
  return room.players.map(p => {
    p.uid = accounts.create(p).uid
    return p.uid
  })
}

test('瞬时失败按原时间和原名单补记，即使提交成功后抛错也只记一次，房间积分不翻倍', t => {
  const accounts = openAccounts(':memory:')
  t.after(() => accounts.close())
  const room = table()
  const [a, b] = persistedPlayers(accounts, room)
  const write = accounts.record
  let attempts = 0
  accounts.record = (...args) => {
    attempts++
    if (attempts === 1) throw Error('写入被锁')
    write(...args)
    if (attempts === 2) throw Error('提交后连接中断')
  }
  const service = createPartyService({ accounts, clock: () => 50 })
  const g = start(service, room, 'poker')
  const results = [{ uid: a, change: -10 }, { uid: b, change: 10 }]
  assert.deepEqual(service.finish(room, results), { pending: false })
  assert.equal(attempts, 0)
  poker.act(g, g.turnId, { type: 'fold' }, 50)
  // A player who left before the last broadcast still belongs to this match.
  room.players.shift()
  assert.deepEqual(service.finish(room, results), { pending: true })
  assert.deepEqual(service.finish(room, results), { pending: true })
  assert.equal(service.count(room), 1)
  assert.equal(service.view(room).players.length, 2)
  assert.equal(service.pending(), 1)
  assert.equal(accounts.read(a).recent.length, 0)
  results[0].change = 500
  room.game = room.match = null
  room.gameId = 'ddz'
  service.tick(1049)
  assert.equal(attempts, 1)
  service.tick(1050)
  assert.equal(attempts, 2)
  assert.equal(service.pending(), 1)
  service.tick(3049)
  assert.equal(attempts, 2)
  service.tick(3050)
  service.tick(99999)
  assert.equal(attempts, 3)
  assert.equal(service.pending(), 0)
  assert.equal(service.view(room).total, 1)
  assert.deepEqual(accounts.read(a).recent, [{ gameId: 'poker', mode: 'friends', at: 50, won: false, change: -10 }])
  assert.deepEqual(accounts.read(b).recent, [{ gameId: 'poker', mode: 'friends', at: 50, won: true, change: 10 }])
})

test('服务重启后继续补记已解散房间，不持久化昵称、头像、令牌或手牌', t => {
  const dir = mkdtempSync(join(tmpdir(), 'penggeju-party-'))
  const file = join(dir, 'accounts.sqlite')
  let accounts = openAccounts(file)
  t.after(() => {
    accounts?.close()
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  })
  const room = table()
  const [a, b] = persistedPlayers(accounts, room)
  const service = createPartyService({ accounts })
  const g = start(service, room, 'poker')
  poker.act(g, g.turnId, { type: 'fold' }, 10)
  accounts.record = () => { throw Error('数据库忙') }
  const rows = [{ uid: a, change: -10 }, { uid: b, change: 10 }]
  service.finish(room, rows.map((r, i) => ({ ...room.players[i], ...r })), 10)
  const queue = file + '.pending'
  const [name] = readdirSync(queue)
  const job = JSON.parse(readFileSync(join(queue, name), 'utf8'))
  assert.match(room.partyData.gathering,/^[a-f0-9]{20}$/)
  assert.deepEqual(job, { id: room.match.id, gameId: 'poker', mode: 'friends', rows, at: 10,
    gathering:room.partyData.gathering })
  accounts.close()
  accounts = null
  accounts = openAccounts(file)
  const resumed = createPartyService({ accounts })
  assert.equal(resumed.pending(), 1)
  resumed.tick(15)
  assert.equal(resumed.pending(), 0)
  assert.equal(accounts.read(a).recent[0].change, -10)
  assert.equal(accounts.read(b).recent[0].change, 10)
  assert.deepEqual(readdirSync(queue), [])
})

test('同桌重进按账号合并，真人、陪练、不同游戏分开计分，跨局只用胜场排名', () => {
  const service = createPartyService()
  const room = table()
  const g = start(service, room, 'poker', 100)
  poker.act(g, g.turnId, { type: 'fold' }, 150)
  service.observe(room, 150)
  service.observe(room, 150)
  service.finish(room, [], 150)
  const initial = service.view(room)
  assert.equal(initial.mvpId, 'seat-1')
  assert.deepEqual(initial.players[0].honors, ['单局大赢家'])
  const id = initial.recent[0].matchId
  const first = service.detail(room, id)
  assert.equal(first.events.filter(e => e.text.includes('弃牌')).length, 1)
  assert.deepEqual(first.players.map(p => p.change), [-10, 10])
  assert.equal(first.duration, 50)
  assert.equal(service.detail(table(), id), null)
  assert.equal(service.detail(room, room.match.id), null)
  assert.doesNotMatch(JSON.stringify([initial, first]), /private|internal|token|uid|cards|handName|deck|\blog\b/)
  room.players[0] = { ...room.players[0], name: '青柠', id: 'new-seat' }
  room.players.push({ id: 'bot', name: '机·白猫', avatar: 5, bot: true })
  const hand = start(service, room, 'poker', 200)
  poker.act(hand, hand.turnId, { type: 'fold' }, 250)
  poker.act(hand, hand.turnId, { type: 'fold' }, 260)
  service.finish(room, [], 260)
  const practice = service.view(room)
  assert.equal(practice.practice, 1)
  assert.equal(practice.players.length, 2)
  assert.equal(practice.players.find(p => p.id === 'new-seat').stats.length, 2)
  assert.deepEqual(practice.recent[0].winners, ['机·白猫'])
  assert.equal(service.detail(room, practice.recent[0].matchId).players.at(-1).bot, true)
  assert.equal(service.detail(room, id).players[0].name, '青梅')
  room.players.pop()
  for (let i = 0; i < 3; i++) {
    const game = start(service, room, 'uno', 300)
    game.phase = 'ended'
    game.endReason = 'time'
    game.winnerIds = ['new-seat']
    service.finish(room, [], 350)
  }
  const report = service.view(room)
  assert.equal(report.total, 5)
  assert.equal(report.mvpId, 'new-seat')
  const leader = report.players[0]
  assert.equal(leader.played, 5)
  assert.equal(leader.streak, 3)
  assert.ok(leader.honors.includes('三连胜'))
  assert.deepEqual(leader.stats.map(s => [s.gameId, s.mode, s.score]),
    [['poker', 'friends', -10], ['poker', 'practice', 0], ['uno', 'friends', 3]])
  // The public responses are snapshots, not handles to the server's log.
  leader.stats[0].score = 700
  report.recent[0].winners.length = 0
  first.events.length = 0
  assert.equal(service.view(room).players[0].stats[0].score, -10)
  assert.equal(service.view(room).recent[0].winners[0], '青柠')
  assert.ok(service.detail(room, id).events.length)
})

test('卧底回顾只记公开票数和胜方，不存词、线索或投票目标，作废局不记', () => {
  const room = table(3)
  const service = createPartyService()
  const g = start(service, room, 'spy', 0, { words: ['私有甲', '私有乙'] })
  for (const p of g.players) spy.act(g, p.id, { type: 'confirm' }, 1)
  while (g.phase === 'speak') spy.act(g, g.turnId, { type: 'done' }, 2)
  const undercover = g.players.find(p => p.role === 'spy')
  const target = g.players.find(p => p.role === 'civilian')
  spy.act(g, undercover.id, { type: 'vote', targetId: target.id }, 10)
  service.observe(room, 10)
  assert.equal(service.view(room).total, 0)
  assert.equal(service.detail(room, room.match.id), null)
  spy.tick(g, g.deadline)
  service.finish(room, [], 40000)
  const report = service.view(room)
  assert.equal(report.mvpId, undercover.id)
  assert.ok(report.players[0].honors.includes('潜伏高手'))
  const detail = service.detail(room, report.recent[0].matchId)
  assert.equal(detail.title, '卧底胜利')
  assert.ok(detail.events.some(e => e.text.includes('1 票')))
  assert.doesNotMatch(JSON.stringify([report, detail]), /私有|targetId|role|clues|Word/)
  const next = start(service, room, 'spy', 50000)
  while (next.phase !== 'ended') {
    spy.tick(next, next.deadline)
    service.observe(room, 50000)
  }
  assert.equal(next.voided, true)
  service.finish(room, [], 400000)
  assert.deepEqual(service.view(room), report)
})

test('真实叫分、炸弹和春天可回顾，中途序列化重启不会重复加入关键操作', () => {
  let room = table(3)
  let service = createPartyService()
  let g = start(service, room, 'ddz')
  const landlord = g.turnId
  ddz.act(g, landlord, { type: 'bid', score: 3, seq: g.seq }, 5)
  service.observe(room, 5)
  room = deserialize(serialize(room))
  g = room.game
  service = createPartyService()
  service.observe(room, 6)
  const me = g.players.find(p => p.id === landlord)
  me.hand = [0, 1, 2, 3].map(id => ({ id, rank: 3 }))
  ddz.act(g, landlord, { type: 'play', ids: [0, 1, 2, 3], seq: g.seq }, 9)
  service.observe(room, 9)
  service.finish(room, [], 9)
  const report = service.view(room)
  assert.equal(report.players[0].stats[0].score, 24)
  assert.deepEqual(report.players[0].honors, ['炸弹高手', '春天赢家'])
  const detail = service.detail(room, report.recent[0].matchId)
  assert.equal(detail.events.filter(e => e.text.includes('当地主')).length, 1)
  assert.equal(detail.events.filter(e => e.text.includes('炸弹')).length, 1)
  assert.match(detail.title, /春天/)
  assert.doesNotMatch(JSON.stringify(detail), /cards|hand|rank|bottom/)
  const restored = deserialize(serialize(room))
  service.finish(restored, [], 10)
  assert.deepEqual(service.view(restored), report)
})

test('UNO 质疑只展示公开结果，手牌和判定依据保密，重复广播不重复授予荣誉', () => {
  const room = table()
  const service = createPartyService()
  const g = start(service, room, 'uno')
  const [a, b] = g.players
  Object.assign(g, { phase: 'play', turnId: a.id, color: 'red', top: { value: '5', color: 'red' } })
  a.hand = [{ id: 'wild', color: 'black', value: 'draw4' }, { id: 'secret', color: 'red', value: '2' },
    { id: 'secret2', color: 'green', value: '9' }]
  b.hand = [{ id: 'finish', color: 'blue', value: '4' }]
  uno.act(g, a.id, { type: 'play', seq: g.seq, cardId: 'wild', color: 'blue' }, 20)
  service.observe(room, 20)
  uno.act(g, b.id, { type: 'challenge', seq: g.seq }, 21)
  service.observe(room, 21)
  service.observe(room, 21)
  assert.deepEqual(service.view(room).players, [])
  uno.act(g, b.id, { type: 'play', seq: g.seq, cardId: 'finish' }, 25)
  service.finish(room, [], 25)
  const report = service.view(room)
  assert.deepEqual(report.players[0].honors, ['质疑成功', '清手达人'])
  const detail = service.detail(room, report.recent[0].matchId)
  assert.equal(detail.events.filter(e => e.text.includes('质疑成功')).length, 1)
  assert.doesNotMatch(JSON.stringify([report, detail]), /hadColor|secret|hand|drawnId|color|w[i]ld/)
})

test('无账号游客按座位区分，近三十局以外的回顾淘汰但保留累计成绩', () => {
  const room = table()
  for (const p of room.players) delete p.uid
  const service = createPartyService()
  let first
  for (let i = 1; i <= 31; i++) {
    const g = start(service, room, 'poker')
    poker.act(g, g.turnId, { type: 'fold' }, 10)
    service.finish(room, [], 10)
    if (i === 1) first = service.view(room).recent[0].matchId
  }
  const report = service.view(room)
  assert.equal(report.total, 31)
  assert.equal(report.players.length, 2)
  assert.equal(report.players[0].won, 31)
  assert.equal(report.players[1].stats[0].score, -310)
  assert.equal(report.recent.length, 30)
  assert.equal(report.recent[0].number, 31)
  assert.equal(report.recent.at(-1).number, 2)
  assert.equal(service.detail(room, first), null)
})
