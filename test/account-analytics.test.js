import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openAccounts } from '../server/accounts.js'
import { sqlite } from '../server/sqlite.js'
import { accountReport } from '../server/account-reports.js'

const now = Date.parse('2027-01-02T00:15:00+08:00')
const counts = { normal: 3, test: 1, suspect: 1 }
const ids = page => page.users.map(p => p.uid)

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'pgj-analytics-'))
  const filename = join(dir, 'accounts.sqlite')
  const accounts = openAccounts(filename)
  const reader = sqlite(filename, { readOnly: true })
  t.after(() => {
    reader.close()
    accounts.close()
    rmSync(dir, { recursive: true, force: true, maxRetries: 4 })
  })
  const report = query => JSON.parse(JSON.stringify(accountReport(reader, query, now)))
  const add = name => accounts.create({ name, avatar: 3 }).uid
  const a = add('小熊'), idle = add('未参赛'), tester = add('小熊测试'), suspect = add('小熊观察'), b = add('兔子')
  const play = (id, game, mode, timestamp, ...players) =>
    accounts.record(id, game, mode, players.map((uid, i) => ({ uid, change: i ? 0 : 1 })), Date.parse(timestamp))
  // Exact UTC edges for the Beijing week starting on December 27.
  play('old', 'spy', 'friends', '2026-12-26T15:59:59.999Z', a, b)
  play('mixed', 'ddz', 'friends', '2026-12-26T16:00:00Z', a, tester, suspect)
  play('test-only', 'ddz', 'practice', '2026-12-29T16:00:00Z', tester)
  play('partners', 'uno', 'practice', '2027-01-01T15:59:59.999Z', suspect, tester)
  play('friends', 'ddz', 'friends', '2027-01-01T16:00:00Z', a, suspect, b)
  play('solo', 'ddz', 'practice', '2027-01-01T16:00:00.001Z', a)
  accounts.setLabel({ uid: tester, label: 'test', version: 0 })
  accounts.setLabel({ uid: suspect, label: 'suspect', version: 0 })
  accounts.setLabel({ uid: b, label: 'test', version: 0 })
  accounts.setLabel({ uid: b, label: 'normal', version: 1 })
  return { accounts, report, play, a, b, tester, suspect, idle }
}

test('默认排除测试账号，混合桌按局去重，全局参与人次按结算行计算', t => {
  const { report } = fixture(t)
  const live = report()
  assert.deepEqual(live, report({ scope: 'live', label: 'all' }))
  assert.deepEqual(live.summary, { users: 4, active: 3, matches: 5, practice: 2 })
  assert.deepEqual(live.analytics.games, [
    { gameId: 'spy', matches: 1, practice: 0, active: 2, participations: 2 },
    { gameId: 'uno', matches: 1, practice: 1, active: 1, participations: 1 },
    { gameId: 'ddz', matches: 3, practice: 1, active: 3, participations: 6 },
    { gameId: 'poker', matches: 0, practice: 0, active: 0, participations: 0 },
    { gameId: 'fuse', matches: 0, practice: 0, active: 0, participations: 0 },
    { gameId: 'sync', matches: 0, practice: 0, active: 0, participations: 0 },
    { gameId: 'dice', matches: 0, practice: 0, active: 0, participations: 0 },
    { gameId: 'sketch', matches: 0, practice: 0, active: 0, participations: 0 },
    { gameId: 'tianji', matches: 0, practice: 0, active: 0, participations: 0 },
  ])
  const normal = report({ scope: 'normal' })
  assert.deepEqual(normal.summary, { users: 3, active: 2, matches: 4, practice: 1 })
  assert.deepEqual(normal.analytics.games[1], { gameId: 'uno', matches: 0, practice: 0, active: 0, participations: 0 })
  const all = report({ scope: 'all' })
  assert.deepEqual(all.summary, { users: 5, active: 4, matches: 6, practice: 3 })
  assert.deepEqual(all.analytics.games[2], { gameId: 'ddz', matches: 4, practice: 2, active: 4, participations: 8 })
  for (const [page, scope, participations] of [[live, 'live', 9], [normal, 'normal', 6], [all, 'all', 12]]) {
    assert.equal(page.analytics.scope, scope)
    assert.equal(page.analytics.participations, participations)
    assert.deepEqual(page.analytics.counts, counts)
    assert.equal(page.total, 5)
    assert.deepEqual(page.users, live.users)
  }
})

test('北京时间连续七天跨年补零，跨日结算各归当天，日活与局数分别去重', t => {
  const { report, play, a } = fixture(t)
  const daily = report().analytics.daily
  assert.deepEqual(daily, [
    { date: '2026-12-27', active: 2, matches: 1, participations: 2 },
    { date: '2026-12-28', active: 0, matches: 0, participations: 0 },
    { date: '2026-12-29', active: 0, matches: 0, participations: 0 },
    { date: '2026-12-30', active: 0, matches: 0, participations: 0 },
    { date: '2026-12-31', active: 0, matches: 0, participations: 0 },
    { date: '2027-01-01', active: 1, matches: 1, participations: 1 },
    { date: '2027-01-02', active: 3, matches: 2, participations: 4 },
  ])
  assert.deepEqual(report({ scope: 'all' }).analytics.daily[3],
    { date: '2026-12-30', active: 1, matches: 1, participations: 1 })
  assert.equal(report({ scope: 'normal' }).analytics.daily.at(-2).active, 0)
  play('tomorrow', 'poker', 'friends', '2027-01-02T16:00:00Z', a)
  assert.deepEqual(report().analytics.daily, daily)
})

test('标签与目录筛选可组合，统计范围不隐藏目录或个人历史，标签不进入玩家接口', t => {
  const { accounts, report, a, b, tester, suspect, idle } = fixture(t)
  const normal = report({ label: 'normal' })
  assert.equal(normal.total, 3)
  assert.deepEqual(normal.users.map(p => [p.uid, p.label, p.version]),
    [[b, 'normal', 2], [idle, 'normal', 0], [a, 'normal', 0]])
  assert.deepEqual(ids(report({ label: 'suspect', q: '熊' })), [suspect])
  const filtered = report({ label: 'test', q: '小熊', gameId: 'ddz', mode: 'practice', scope: 'normal' })
  assert.equal(filtered.total, 1)
  assert.deepEqual(ids(filtered), [tester])
  assert.equal(filtered.users[0].played, 1)
  assert.deepEqual(filtered.analytics, report({ scope: 'normal' }).analytics)
  assert.deepEqual(filtered.summary, report({ scope: 'normal' }).summary)
  const detail = report({ uid: tester, label: 'normal', scope: 'normal' })
  assert.equal(detail.total, 3)
  assert.equal(detail.user.label, 'test')
  assert.equal(detail.user.version, 1)
  assert.deepEqual(detail, report({ uid: tester }))
  const before = accounts.read(tester)
  assert.ok(!('label' in before) && !('version' in before))
  accounts.setLabel({ uid: tester, label: 'normal', version: 1 })
  assert.deepEqual(accounts.read(tester), before)
  assert.equal(report({ uid: tester }).user.version, 2)
  assert.equal(report({ label: 'test' }).total, 0)
  assert.deepEqual(report().summary, { users: 5, active: 4, matches: 6, practice: 3 })
})

test('默认范围排除测试账号时，目录仍可单独翻阅多页未参赛测试账号', t => {
  const { accounts, report } = fixture(t)
  const added = Array.from({ length: 13 }, (_, index) => {
    const { uid } = accounts.create({ name: '陪测' + index, avatar: 4 })
    accounts.setLabel({ uid, label: 'test', version: 0 })
    return uid
  })
  const query = { label: 'test', q: '陪测' }
  const first = report(query)
  const last = report({ ...query, page: 999 })
  assert.equal(first.summary.users, 4)
  assert.equal(first.analytics.counts.test, 14)
  assert.deepEqual([first.total, last.page, last.users.length], [13, 2, 1])
  assert.deepEqual([...ids(first), ...ids(last)], added.reverse())
  assert.equal(report({ ...query, gameId: 'ddz' }).total, 0)
})

test('运营查询拒绝未知字段、错误标签和范围，详情查询同样校验', t => {
  const { report, a } = fixture(t)
  const before = report()
  for (const query of [
    { scope: 'test' }, { scope: 'suspect' }, { scope: 'LIVE' }, { scope: null },
    { scope: ['all'] }, { scope: {} }, { scope: 'constructor' }, { scope: 1 },
    { label: null }, { label: 'live' }, { label: ['normal'] }, { label: 'test OR 1' },
    { label: 'constructor' }, { label: 0 }, { version: 0 }, { now },
  ]) {
    assert.throws(() => report(query), /无效查询/)
    assert.throws(() => report({ ...query, uid: a }), /无效查询/)
  }
  assert.deepEqual(report(), before)
})
