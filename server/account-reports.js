import { gameSpecs } from './game-specs.js'

const modes = ['all', 'friends', 'practice']
const games = ['all', ...gameSpecs.map(g => g.id)]
const fields = new Set(['uid', 'q', 'mode', 'gameId', 'page', 'sort', 'scope', 'label'])
const labels = ['normal', 'test', 'suspect']
const scopes = new Map([
  ['live', ['normal', 'suspect']],
  ['normal', ['normal']],
  ['all', labels],
])
const labelSql = "COALESCE(l.label, 'normal')"
const userSource = 'FROM users u LEFT JOIN account_labels l ON l.uid=u.uid'
const userFields = `u.uid, u.name, u.avatar, u.created_at AS createdAt,
  ${labelSql} AS label, COALESCE(l.version, 0) AS version`
const orders = new Map([
  ['created', 'u.created_at DESC, u.rowid DESC'],
  ['played', 'played DESC, u.created_at DESC, u.rowid DESC'],
  ['recent', 'lastAt DESC, u.created_at DESC, u.rowid DESC'],
])

export function accountStats(db, uid) {
  return db.all(`SELECT game_id AS gameId, mode, COUNT(*) AS played,
    SUM(change>0) AS won, SUM(change) AS score FROM results WHERE uid=?
    GROUP BY game_id,mode ORDER BY game_id,mode`, [uid])
}

function pagination(total, requested, pageSize) {
  const page = Math.min(requested, Math.max(1, Math.ceil(total / pageSize)))
  return { total, page, pageSize }
}

function details(db, uid, filter, values, requested) {
  const user = db.get(`SELECT ${userFields} ${userSource} WHERE u.uid=?`, [uid])
  if (!user) throw Error('账号不存在')
  const source = 'FROM results r WHERE r.uid=?' + filter
  const params = [uid, ...values]
  const { total } = db.get('SELECT COUNT(*) AS total ' + source, params)
  const paging = pagination(total, requested, 10)
  const recent = db.all(`SELECT game_id AS gameId, mode, change, at ${source}
    ORDER BY at DESC, r.rowid DESC LIMIT ? OFFSET ?`,
    [...params, paging.pageSize, (paging.page - 1) * paging.pageSize])
    .map(row => ({ ...row, won: row.change > 0 }))
  // The category totals are for the whole account, regardless of the selected history tab.
  return { user, stats: accountStats(db, uid), recent, ...paging }
}

const dayMs = 86_400_000
const beijingOffset = 8 * 3_600_000

function overview(db, scope, now) {
  const counts = { normal: 0, test: 0, suspect: 0 }
  for (const row of db.all(`SELECT ${labelSql} AS label, COUNT(*) AS n
    ${userSource} GROUP BY ${labelSql}`, [])) counts[row.label] = row.n

  // Filter seats before counting distinct hands. A mixed table still counts
  // once if at least one participant belongs to the requested population.
  const included = scopes.get(scope)
  const users = included.reduce((n, label) => n + counts[label], 0)
  const source = `FROM results r LEFT JOIN account_labels l ON l.uid=r.uid
    WHERE ${labelSql} IN (${included.map(() => '?').join(',')})`
  const activity = `COUNT(DISTINCT r.uid) AS active, COUNT(DISTINCT r.match_id) AS matches,
    COUNT(*) AS participations`
  const totals = `${activity}, COUNT(DISTINCT CASE WHEN r.mode='practice' THEN r.match_id END) AS practice`
  const { participations, ...summary } = db.get(`SELECT ${totals} ${source}`, included)
  const rows = db.all(`SELECT r.game_id AS gameId, ${totals} ${source} GROUP BY r.game_id`, included)
  const games = gameSpecs.map(({ id }) => rows.find(row => row.gameId === id)
    ?? { gameId: id, matches: 0, practice: 0, active: 0, participations: 0 })

  // Derive the seven calendar days independently of the server's timezone.
  // Bind millisecond bounds so results at midnight belong to exactly one day.
  const start = (Math.floor((now + beijingOffset) / dayMs) - 6) * dayMs - beijingOffset
  const daily = Array.from({ length: 7 }, (_, i) => ({
    date: new Date(start + i * dayMs + beijingOffset).toISOString().slice(0, 10),
    active: 0, matches: 0, participations: 0,
  }))
  const days = db.all(`SELECT CAST((r.at - ?) / ? AS INTEGER) AS dayIndex, ${activity}
    ${source} AND r.at >= ? AND r.at < ? GROUP BY dayIndex`,
    [start, dayMs, ...included, start, start + 7 * dayMs])
  for (const { dayIndex, ...row } of days) Object.assign(daily[dayIndex], row)
  return { summary: { users, ...summary }, analytics: { scope, counts, daily, games, participations } }
}

function directory(db, { q, label, scope, filter, values, requested, order }, now) {
  const { summary, analytics } = overview(db, scope, now)
  // Search treats '%' and '_' literally. Only a game or mode filter requires
  // a settlement, so idle accounts remain visible in name and label searches.
  const conditions = []
  const params = [...values]
  if (q) {
    conditions.push('(instr(u.uid, ?) > 0 OR instr(lower(u.name), lower(?)) > 0)')
    params.push(q, q)
  }
  if (label !== 'all') {
    conditions.push(`${labelSql}=?`)
    params.push(label)
  }
  const search = conditions.length ? ' WHERE ' + conditions.join(' AND ') : ''
  const join = (filter ? ' JOIN' : ' LEFT JOIN') + ' results r ON r.uid=u.uid' + filter
  const { counts } = analytics
  let total = label === 'all' ? counts.normal + counts.test + counts.suspect : counts[label]
  if (filter) {
    total = db.get(`SELECT COUNT(DISTINCT u.uid) AS total ${userSource}${join}${search}`, params).total
  } else if (q) {
    total = db.get(`SELECT COUNT(*) AS total ${userSource}${search}`, params).total
  }
  const paging = pagination(total, requested, 12)
  const users = db.all(`SELECT ${userFields},
    COUNT(r.uid) AS played, SUM(CASE WHEN r.change>0 THEN 1 ELSE 0 END) AS won, MAX(r.at) AS lastAt,
    SUM(CASE WHEN r.game_id='spy' THEN r.change ELSE 0 END) AS spy,
    SUM(CASE WHEN r.game_id='uno' THEN r.change ELSE 0 END) AS uno,
    SUM(CASE WHEN r.game_id='ddz' THEN r.change ELSE 0 END) AS ddz,
    SUM(CASE WHEN r.game_id='poker' THEN r.change ELSE 0 END) AS poker,
    SUM(CASE WHEN r.game_id='fuse' THEN r.change ELSE 0 END) AS fuse,
    SUM(CASE WHEN r.game_id='sync' THEN r.change ELSE 0 END) AS sync
    ${userSource}${join}${search} GROUP BY u.uid
    ORDER BY ${order} LIMIT ? OFFSET ?`,
    [...params, paging.pageSize, (paging.page - 1) * paging.pageSize])
    .map(({ spy, uno, ddz, poker, fuse, sync, ...user }) => ({ ...user, scores: { spy, uno, ddz, poker, fuse, sync } }))
  return { summary, analytics, ...paging, users }
}

export function accountReport(db, query = {}, now = Date.now()) {
  if (!query || typeof query !== 'object' || Array.isArray(query) ||
      Object.keys(query).some(key => !fields.has(key))) throw Error('无效查询')
  const { uid, q = '', mode = 'all', gameId = 'all', page = 1, sort = 'created' } = query
  const { scope = 'live', label = 'all' } = query
  if ((uid !== undefined && (typeof uid !== 'string' || !/^[1-9]\d{7}$/.test(uid))) ||
      typeof q !== 'string' || q.length > 64 || /[\p{Cc}\p{Cs}]/u.test(q) ||
      !modes.includes(mode) || !games.includes(gameId) || !orders.has(sort) ||
      !scopes.has(scope) || (label !== 'all' && !labels.includes(label)) ||
      !Number.isSafeInteger(page) || page < 1 || page > 1_000_000) throw Error('无效查询')

  // Only fixed SQL fragments and the whitelisted ordering above are interpolated.
  let filter = ''
  const values = []
  if (mode !== 'all') {
    filter += ' AND r.mode=?'
    values.push(mode)
  }
  if (gameId !== 'all') {
    filter += ' AND r.game_id=?'
    values.push(gameId)
  }
  if (uid !== undefined) return details(db, uid, filter, values, page)
  return directory(db, {
    q: q.trim().normalize(), label, scope, filter, values, requested: page, order: orders.get(sort),
  }, now)
}
