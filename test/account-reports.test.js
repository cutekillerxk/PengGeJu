import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { openAccounts } from '../server/accounts.js'

function fixture(t) {
  t.mock.method(Date, 'now', () => Date.parse('2026-12-19T01:00:00+08:00'))
  const db = openAccounts(':memory:')
  t.after(() => db.close())
  // Compare the exact wire representation on both SQLite implementations.
  const report = query => JSON.parse(JSON.stringify(db.report(query)))
  const add = (name, avatar = 1) => db.create({ name, avatar }).uid
  return { db, report, add }
}

function sample(t) {
  const { db, report, add } = fixture(t)
  const a = add('Max_🍀', 2), b = add('山%茶'), c = add('小兔'), d = add('小兔')
  function match(at, gameId, mode, ...changes) {
    const rows = changes.map(([uid, change]) => ({ uid, change }))
    db.record('internal-' + at, gameId, mode, rows, at)
  }
  match(100, 'spy', 'friends', [a, 1], [b, 0])
  match(200, 'ddz', 'friends', [a, -4], [b, 2], [c, 2])
  match(300, 'ddz', 'practice', [a, 8], [c, -4])
  match(400, 'uno', 'practice', [a, 0], [b, 1])
  match(500, 'poker', 'friends', [a, 10], [b, -10])
  match(500, 'poker', 'friends', [a, 10], [b, -10])
  return { db, report, a, b, c, d }
}

const summary = { users: 4, active: 3, matches: 5, practice: 2 }
const emptyScores = { spy: 0, uno: 0, ddz: 0, poker: 0, fuse: 0, sync: 0, dice: 0, sketch: 0, tianji: 0 }
const ids = page => page.users.map(p => p.uid)

test('全局概览按局去重，列表按个人分游戏计分，含未完成过游戏的账号', t => {
  const { report, a, b, c, d } = sample(t)
  const page = report()
  assert.deepEqual(page.summary, summary)
  assert.deepEqual(ids(page), [d, c, b, a])
  assert.deepEqual([page.total, page.page, page.pageSize], [4, 1, 12])
  const played = report({ sort: 'played' })
  assert.deepEqual(ids(played), [a, b, c, d])
  assert.deepEqual(ids(report({ sort: 'recent' })), [b, a, c, d])
  const first = played.users[0]
  assert.ok(Number.isSafeInteger(first.createdAt) && first.createdAt > 0)
  assert.deepEqual(first, {
    uid: a, name: 'Max_🍀', avatar: 2, createdAt: first.createdAt, played: 5, won: 3,
    label: 'normal', version: 0,
    lastAt: 500, scores: { spy: 1, uno: 0, ddz: 4, poker: 10, fuse: 0, sync: 0, dice: 0, sketch: 0, tianji: 0 },
  })
  const idle = page.users[0]
  assert.deepEqual(idle, {
    uid: d, name: '小兔', avatar: 1, createdAt: idle.createdAt, played: 0, won: 0,
    label: 'normal', version: 0,
    lastAt: null, scores: emptyScores,
  })
})

test('游戏、模式和昵称联合筛选仅影响列表与分项，不影响全局概览', t => {
  const { report, a, b, c, d } = sample(t)
  const practice = report({ mode: 'practice', sort: 'played' })
  assert.deepEqual(practice.summary, summary)
  assert.equal(practice.total, 3)
  assert.deepEqual(ids(practice), [a, c, b])
  assert.deepEqual(practice.users.map(p => [p.played, p.won, p.lastAt]), [[2, 1, 400], [1, 0, 300], [1, 1, 400]])
  const ddz = report({ gameId: 'ddz', sort: 'recent' })
  assert.deepEqual(ids(ddz), [c, a, b])
  assert.deepEqual(ddz.users.map(p => p.scores.ddz), [-2, 4, 2])
  const filtered = report({ q: '  mAX  ', mode: 'friends', gameId: 'ddz' })
  assert.deepEqual(filtered.summary, summary)
  assert.equal(filtered.total, 1)
  assert.deepEqual(ids(filtered), [a])
  const [row] = filtered.users
  assert.deepEqual([row.played, row.won, row.lastAt], [1, 0, 200])
  assert.deepEqual(row.scores, { ...emptyScores, ddz: -4 })
  assert.deepEqual(ids(report({ q: '兔' })), [d, c])
  assert.deepEqual(ids(report({ q: '兔', gameId: 'ddz', mode: 'practice' })), [c])
  const none = report({ gameId: 'spy', mode: 'practice' })
  assert.deepEqual(none, { summary, analytics: practice.analytics, users: [], total: 0, page: 1, pageSize: 12 })
})

test('拆弹搭档独立记胜，零分败局仍可用真人与陪练条件查询', t => {
  const {db, report, a, b, c} = sample(t)
  db.record('fuse-1','fuse','friends',[{uid:a,change:1},{uid:b,change:0}],600)
  db.record('fuse-2','fuse','practice',[{uid:b,change:1},{uid:c,change:0}],700)
  assert.equal(report().users.find(p=>p.uid===a).scores.fuse,1)
  const friends=report({gameId:'fuse',mode:'friends'})
  assert.equal(friends.total,2)
  assert.deepEqual(friends.users.map(p=>p.scores),[emptyScores,{...emptyScores,fuse:1}])
  assert.deepEqual(report({uid:b,gameId:'fuse'}).recent,[
    {gameId:'fuse',mode:'practice',change:1,at:700,won:true},
    {gameId:'fuse',mode:'friends',change:0,at:600,won:false},
  ])
})

test('搜索匹配账号片段、昵称子串，通配符和引号按普通文本处理', t => {
  const { report, a, b, c, d } = sample(t)
  const q = a.slice(1, 6)
  assert.deepEqual(ids(report({ q })), [d, c, b, a].filter(id => id.includes(q)))
  assert.deepEqual(ids(report({ q: '🍀' })), [a])
  assert.deepEqual(ids(report({ q: '_' })), [a])
  assert.deepEqual(ids(report({ q: '%' })), [b])
  assert.equal(report({ q: "' OR 1=1 --" }).total, 0)
  assert.deepEqual(report().summary, summary)
})

test('详情只过滤对局历史，累计数据始终覆盖所有模式和游戏', t => {
  const { report, a, d } = sample(t)
  const full = report({ uid: a })
  assert.deepEqual(full.user, {
    uid: a, name: 'Max_🍀', avatar: 2, createdAt: full.user.createdAt, label: 'normal', version: 0,
  })
  assert.equal(full.total, 5)
  assert.deepEqual(full.recent.map(r => r.at), [500, 400, 300, 200, 100])
  assert.deepEqual(full.recent.map(r => r.won), [true, false, true, false, true])
  assert.deepEqual(full.stats, [
    { gameId: 'ddz', mode: 'friends', played: 1, won: 0, score: -4 },
    { gameId: 'ddz', mode: 'practice', played: 1, won: 1, score: 8 },
    { gameId: 'poker', mode: 'friends', played: 1, won: 1, score: 10 },
    { gameId: 'spy', mode: 'friends', played: 1, won: 1, score: 1 },
    { gameId: 'uno', mode: 'practice', played: 1, won: 0, score: 0 },
  ])
  const filtered = report({ uid: a, gameId: 'ddz', mode: 'friends', page: 3 })
  assert.deepEqual(filtered, {
    user: full.user, stats: full.stats, total: 1, page: 1, pageSize: 10,
    recent: [{ gameId: 'ddz', mode: 'friends', change: -4, at: 200, won: false }],
  })
  const idle = report({ uid: d })
  assert.deepEqual([idle.stats, idle.recent, idle.total, idle.page], [[], [], 0, 1])
})

test('同时间的记录跨页不遗漏或重复，列表每页十二人，详情每页十局', t => {
  const { db, add, report } = fixture(t)
  const users = Array.from({ length: 26 }, (_, i) => add('测试' + i))
  for (const sort of ['created', 'played', 'recent']) {
    const pages = [1, 2, 3].map(page => report({ q: '测试', page, sort }))
    assert.deepEqual(pages.map(p => p.users.length), [12, 12, 2])
    assert.deepEqual(pages.flatMap(ids), [...users].reverse())
    assert.deepEqual(report({ q: '测试', page: 999, sort }), pages[2])
  }
  const [uid] = users
  for (let i = 0; i < 24; i++) db.record('game-' + i, 'poker', 'friends', [{ uid, change: i }], 100)
  db.record('practice', 'ddz', 'practice', [{ uid, change: 2 }], 200)
  const pages = [1, 2, 3].map(page => report({ uid, page, mode: 'friends' }))
  assert.deepEqual(pages.map(p => p.recent.length), [10, 10, 4])
  assert.ok(pages.every(p => p.pageSize === 10 && p.total === 24))
  assert.deepEqual(pages.flatMap(p => p.recent.map(r => r.change)), Array.from({ length: 24 }, (_, i) => 23 - i))
})

test('查询不泄露凭据、摘要或对局内部编号，不改变登录和恢复状态', t => {
  const { db, report } = fixture(t)
  const { uid, token } = db.create({ name: '小熊', avatar: 1 })
  const key = db.issueKey(uid)
  const matchId = 'private-match-id'
  db.record(matchId, 'ddz', 'friends', [{ uid, change: 2 }], 100)
  const before = db.read(uid)
  const wire = JSON.stringify([report(), report({ uid })])
  const digest = text => createHash('sha256').update(text).digest('hex')
  for (const secret of [token, key, digest(token), digest(key), matchId]) assert.ok(!wire.includes(secret))
  assert.doesNotMatch(wire, /token|hash|recovery|rowid|match_id/i)
  assert.deepEqual(db.read(uid), before)
  assert.equal(db.authenticate(token), uid)
  assert.equal(db.recover(key).uid, uid)
})

test('空库、未知账号和无效查询参数', t => {
  const { report } = fixture(t)
  const empty = {
    summary: { users: 0, active: 0, matches: 0, practice: 0 },
    analytics: {
      scope: 'live', counts: { normal: 0, test: 0, suspect: 0 }, participations: 0,
      daily: [13, 14, 15, 16, 17, 18, 19].map(day => ({
        date: '2026-12-' + day,
        active: 0, matches: 0, participations: 0,
      })),
      games: ['spy', 'uno', 'ddz', 'poker', 'fuse', 'sync', 'dice', 'sketch', 'tianji'].map(gameId => ({
        gameId, matches: 0, practice: 0, active: 0, participations: 0,
      })),
    },
    total: 0, page: 1, pageSize: 12, users: [],
  }
  assert.deepEqual(report(), empty)
  for (const query of [
    null, 'all', [], { q: 7 }, { q: 'x'.repeat(65) }, { q: '\0' },
    { mode: 'solo' }, { gameId: 'all OR 1' }, { sort: 'created; DROP TABLE users' },
    { sort: 'constructor' }, { page: 0 }, { page: 1.5 }, { page: '1' }, { page: 1e20 },
    { uid: '12345678' }, { uid: 12345678 }, { uid: 'not-a-uid' }, { uid: null },
  ]) assert.throws(() => report(query))
  assert.deepEqual(report(), empty)
})
