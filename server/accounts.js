import { createHash, randomBytes, randomInt } from 'node:crypto'
import { accountStats, accountReport } from './account-reports.js'
import { labelSchema, setLabel, importLabels } from './account-labels.js'
import { sqlite } from './sqlite.js'
import { growthSchema, growth, equip, publicFlair, featIds } from './growth.js'
import { pendingStore } from './settlements.js'

const digest = value => createHash('sha256').update(value).digest('hex')

export function openAccounts(filename) {
  // Native WAL lets long read-only reports coexist with gameplay writes.
  const db = sqlite(filename, { wal: true })
  db.exec(`
    PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS users(
      uid TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, avatar INTEGER NOT NULL,
      created_at INTEGER NOT NULL, recovery_hash TEXT UNIQUE
    );
    CREATE TABLE IF NOT EXISTS devices(
      token_hash TEXT PRIMARY KEY NOT NULL, uid TEXT NOT NULL REFERENCES users(uid)
    );
    CREATE TABLE IF NOT EXISTS results(
      uid TEXT NOT NULL REFERENCES users(uid), match_id TEXT NOT NULL,
      game_id TEXT NOT NULL, mode TEXT NOT NULL CHECK(mode IN ('practice','friends')),
      change INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(uid,match_id)
    );
    CREATE INDEX IF NOT EXISTS user_history ON results(uid, mode, at DESC);
    CREATE INDEX IF NOT EXISTS match_results ON results(match_id);
    ${labelSchema}
    ${growthSchema}
    PRAGMA user_version=3;
  `)

  function transaction(fn) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = fn()
      db.exec('COMMIT')
      return result
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
  function device(uid) {
    const token = randomBytes(32).toString('base64url')
    db.run('INSERT INTO devices(token_hash,uid) VALUES(?,?)', [digest(token), uid])
    return { uid, token }
  }
  function profile(uid) {
    return db.get('SELECT uid,name,avatar FROM users WHERE uid=?', [uid])
  }
  function read(uid) {
    const account = profile(uid)
    if (!account) return null
    account.stats = accountStats(db, uid)
    account.growth = growth(db, uid, account.stats)
    // Keep a full page for each tab even if the other mode was played more recently.
    account.recent = ['friends','practice'].flatMap(mode => db.all(`
      SELECT game_id AS gameId, mode, change, at FROM results
      WHERE uid=? AND mode=? ORDER BY at DESC,rowid DESC LIMIT 10`, [uid, mode]))
      .map(row => ({...row, won: row.change > 0})).sort((a,b) => b.at - a.at)
    return account
  }
  return {
    read, profile,
    equip: (uid,patch) => transaction(()=>equip(db,uid,growth(db,uid,accountStats(db,uid)),patch)),
    publicFlair: uid => publicFlair(growth(db,uid,accountStats(db,uid))),
    setLabel: change => transaction(()=>setLabel(db,change)),
    importLabels: plan => transaction(()=>importLabels(db,plan)),
    pending: pendingStore(filename),
    report: query => accountReport(db, query),
    create({ name, avatar }) {
      return transaction(() => {
        let uid
        do { uid = String(randomInt(10_000_000,100_000_000)) } while (profile(uid))
        db.run('INSERT INTO users(uid,name,avatar,created_at) VALUES(?,?,?,?)',
          [uid,name,avatar,Date.now()])
        return device(uid)
      })
    },
    authenticate(token) {
      if (typeof token !== 'string' || token.length !== 43) return null
      return db.get('SELECT uid FROM devices WHERE token_hash=?', [digest(token)])?.uid ?? null
    },
    update(uid, {name,avatar}) {
      db.run('UPDATE users SET name=?,avatar=? WHERE uid=?', [name,avatar,uid])
    },
    issueKey(uid) {
      const key = randomBytes(16).toString('hex').toUpperCase()
      db.run('UPDATE users SET recovery_hash=? WHERE uid=?', [digest(key),uid])
      return key
    },
    recover(text, currentUid) {
      if (typeof text !== 'string') return null
      const key = text.replace(/[\s-]/g,'').toUpperCase()
      if (!/^[A-F0-9]{32}$/.test(key)) return null
      return transaction(() => {
        const row = db.get('SELECT uid FROM users WHERE recovery_hash=?', [digest(key)])
        if (!row || row.uid === currentUid) return null
        db.run('UPDATE users SET recovery_hash=NULL WHERE uid=?', [row.uid])
        return device(row.uid)
      })
    },
    hasResult(matchId) {
      return !!db.get('SELECT 1 FROM results WHERE match_id=? LIMIT 1',[matchId])
    },
    record(matchId, gameId, mode, rows, now, gathering) {
      transaction(() => {
        if (gathering && /^[a-f0-9]{20}$/.test(gathering)) {
          db.run(`INSERT INTO account_gatherings(match_id,gathering) VALUES(?,?)
            ON CONFLICT(match_id) DO NOTHING`,[matchId,gathering])
        }
        for (const {uid, change, feats} of rows) {
          db.run(`INSERT INTO results(uid,match_id,game_id,mode,change,at) VALUES(?,?,?,?,?,?)
            ON CONFLICT(uid,match_id) DO NOTHING`, [uid,matchId,gameId,mode,change,now])
          if (!Array.isArray(feats) || !feats.length || !db.get('SELECT changes() AS n', []).n) continue
          for (const badge of feats) if (featIds.has(badge)) {
            db.run(`INSERT INTO account_achievements(uid,badge,earned_at) VALUES(?,?,?)
              ON CONFLICT(uid,badge) DO NOTHING`, [uid,badge,now])
          }
        }
      })
    },
    close: () => db.close(),
  }
}
