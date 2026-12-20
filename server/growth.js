import { appearances } from './look-catalog.js'

// A result row, not a mutable balance, is the unit of XP. This also gives
// existing accounts credit for all historical games without a backfill job.
export const growthSchema = `
  CREATE TABLE IF NOT EXISTS account_looks(
    uid TEXT PRIMARY KEY REFERENCES users(uid),
    title TEXT NOT NULL DEFAULT '', frame TEXT NOT NULL DEFAULT '',
    theme TEXT NOT NULL DEFAULT '', back TEXT NOT NULL DEFAULT '', fx TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE IF NOT EXISTS account_gatherings(
    match_id TEXT PRIMARY KEY, gathering TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS account_achievements(
    uid TEXT NOT NULL REFERENCES users(uid), badge TEXT NOT NULL,
    earned_at INTEGER NOT NULL, PRIMARY KEY(uid,badge)
  );
`

// Per-hand feats are derived from server-owned, completed games only.
// Their IDs, never a card, vote, or private answer, may enter a retry file.
const feats = [
  ['triple','连胜达人','同桌连赢 3 局'],
  ['regular','聚会钉子户','同桌累计玩 10 局'],
  ['actor','影帝','卧底存活到最后并获胜'],
  ['detective','火眼金睛','成功质疑一次或抓到漏报'],
  ['collector','炸弹收藏家','一局打出两次炸弹或王炸'],
  ['farmer','地主终结者','同桌连续三局以农民获胜'],
  ['allin','赌怪','同桌连续两手主动全下并获利'],
  ['hero','救命恩人','成功救援一次队友'],
  ['prophet','预言家','默契挑战中全题猜中'],
]
export const featIds = new Set(feats.map(([id]) => id))

const milestones = [
  ['debut','初来乍到','加入游戏厅'],
  ['starter','开局搭子','完成第一局游戏'],
  ['team','老朋友','完成 3 局纯真人对局'],
  ['versatile','多面手','在三款不同游戏中取胜'],
]

const threshold = level => (level-1) * (level+2) * 5
const blank = () => ({title:'',frame:'',theme:'',back:'',fx:''})

export function growth(db, uid, stats) {
  let xp = 0, played = 0, friends = 0
  const wins = new Set()
  for (const row of stats) {
    const live = row.mode === 'friends'
    xp += row.played * (live ? 10 : 4) + row.won * (live ? 3 : 1)
    played += row.played
    if (live) friends += row.played
    if (row.won) wins.add(row.gameId)
  }
  let level = 1
  while (threshold(level+1) <= xp) level++
  const earned = new Set(db.all('SELECT badge FROM account_achievements WHERE uid=?',[uid]).map(r=>r.badge))
  earned.add('debut')
  if (played) earned.add('starter')
  if (friends >= 3) earned.add('team')
  if (wins.size >= 3) earned.add('versatile')
  const badges = [...milestones,...feats].map(([id,title,hint]) => ({id,title,hint,unlocked:earned.has(id)}))
  // Group by a random, server-private room lifetime ID. Never return a
  // reusable invitation code, a roster, or join keys for a participant.
  const gatherings=db.all(`SELECT MIN(r.at) AS firstAt, MAX(r.at) AS lastAt,
    COUNT(*) AS played, SUM(r.change>0) AS won, GROUP_CONCAT(DISTINCT r.game_id) AS games
    FROM results r JOIN account_gatherings g ON g.match_id=r.match_id
    WHERE r.uid=? GROUP BY g.gathering ORDER BY lastAt DESC, firstAt DESC, g.gathering LIMIT 5`,[uid])
    .map(row=>({...row, games:row.games.split(',').sort()}))
  const state = {level, xp, base:threshold(level), next:threshold(level+1), badges, look:blank(), gatherings}
  const saved = db.get('SELECT title,frame,theme,back,fx FROM account_looks WHERE uid=?',[uid])
  for (const [key,value] of Object.entries(saved ?? {})) {
    if (canWear(state,key,value)) state.look[key] = value
  }
  return state
}

function canWear(state,key,value) {
  if (key === 'title') return value === '' || state.badges.some(b=>b.id === value && b.unlocked)
  return Object.hasOwn(appearances,key) &&
    appearances[key].some(item=>item.id === value && item.level <= state.level)
}

export function equip(db, uid, state, patch) {
  if (!patch || Array.isArray(patch) || typeof patch !== 'object' ||
    !Object.keys(patch).length || !Object.entries(patch).every(([k,v])=>canWear(state,k,v))) return false
  const {title,frame,theme,back,fx} = {...state.look,...patch}
  db.run(`INSERT INTO account_looks(uid,title,frame,theme,back,fx) VALUES(?,?,?,?,?,?)
    ON CONFLICT(uid) DO UPDATE SET title=excluded.title,frame=excluded.frame,
    theme=excluded.theme,back=excluded.back,fx=excluded.fx`,[uid,title,frame,theme,back,fx])
  return true
}

export function publicFlair(state) {
  const {frame,title:id} = state.look
  const title = state.badges.find(b=>b.id===id && b.unlocked)?.title || ''
  return title || frame ? {title,frame} : null
}
