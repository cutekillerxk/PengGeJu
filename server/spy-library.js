import { createHash, randomBytes, randomInt } from 'node:crypto'
import { sqlite } from './sqlite.js'
import { builtinWords } from './spy-words.js'

export class LibraryError extends Error {}

function requireValid(condition, message) {
  if (!condition) throw new LibraryError(message)
}

const digest = text => createHash('sha256').update(text).digest('hex')
const builtinRevision = digest(JSON.stringify(builtinWords))
const newRevision = () => randomBytes(16).toString('hex')
const packIdValid = id => typeof id === 'string' && /^[0-9a-f]{16}$/.test(id)
const unavailable = '此词库不可用，请重新选择'
const stale = '词库版本已变更，请重新打开后再编辑'
const canonical = text => text.normalize('NFKC').toLowerCase()

function scope(type, key) {
  requireValid(typeof key === 'string' && key.length <= 256 && key.trim() &&
    !/[\p{Cc}\p{Cs}]/u.test(key), '无法确认房间或玩家身份')
  return digest(type + '\0' + key)
}

function text(input, max, message) {
  requireValid(typeof input === 'string' && !/[<>\p{Cc}\p{Cs}\p{Cf}\p{Zl}\p{Zp}]/u.test(input), message)
  const value = input.trim().normalize()
  requireValid(value && [...value].length <= max, message)
  return value
}

// A reversed pair or change of case is still a duplicate within a pack.
function pairKey(a, b) {
  const keys = [a, b].map(canonical).sort()
  requireValid(keys[0] !== keys[1], '一对词语不能相同')
  return digest(JSON.stringify(keys))
}

function validatePairs(pairs) {
  requireValid(Array.isArray(pairs) && pairs.length >= 1 && pairs.length <= 100, '每个词库需要 1 至 100 对词')
  const seen = new Set()
  const rows = []
  for (const pair of pairs) {
    requireValid(Array.isArray(pair) && pair.length === 2, '每组需要两个词语')
    const [a, b] = Array.from(pair, word => text(word, 10, '每个词语需要 1 至 10 个有效字符'))
    const key = pairKey(a, b)
    requireValid(!seen.has(key), '同一词库中有重复词对，交换顺序也算重复')
    seen.add(key)
    rows.push({ a, b, key })
  }
  return rows
}

export function openSpyLibrary(filename, { pickIndex = randomInt } = {}) {
  const db = sqlite(filename)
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

  function insertWords(id, rows) {
    for (const { a, b, key, theme = '', level = 0 } of rows) {
      db.run('INSERT INTO spy_words(pack_id,pair_key,a,b,theme,level) VALUES(?,?,?,?,?,?)',
        [id, key ?? pairKey(a, b), a, b, theme, level])
    }
  }

  try {
    db.exec(`
      PRAGMA foreign_keys=ON;
      CREATE TABLE IF NOT EXISTS spy_packs(
        id TEXT PRIMARY KEY NOT NULL, owner TEXT NOT NULL, name TEXT NOT NULL, revision TEXT
      );
      CREATE INDEX IF NOT EXISTS spy_owner ON spy_packs(owner);
      CREATE TABLE IF NOT EXISTS spy_words(
        pack_id TEXT NOT NULL REFERENCES spy_packs(id) ON DELETE CASCADE,
        pair_key TEXT NOT NULL, a TEXT NOT NULL, b TEXT NOT NULL,
        theme TEXT NOT NULL, level INTEGER NOT NULL, PRIMARY KEY(pack_id,pair_key)
      );
    `)
    // Refresh only the built-in pack. Old draw history is neither read nor
    // written, and existing custom packs remain intact during upgrades.
    if (db.get('SELECT revision FROM spy_packs WHERE id=?', [''])?.revision !== builtinRevision) {
      transaction(() => {
        db.run('DELETE FROM spy_packs WHERE id=?', [''])
        db.run('INSERT INTO spy_packs(id,owner,name,revision) VALUES(?,?,?,?)', ['', '', '内置词库', builtinRevision])
        insertWords('', builtinWords)
      })
    }
  } catch (error) {
    db.close()
    throw error
  }

  function catalog(owner) {
    const key = scope('player', owner)
    const words = db.all(`SELECT theme,COUNT(*) AS count FROM spy_words
      WHERE pack_id='' GROUP BY theme ORDER BY MIN(rowid)`, [])
    const packs = db.all(`SELECT p.id,p.name,COUNT(*) AS count FROM spy_packs p
      JOIN spy_words w ON w.pack_id=p.id WHERE p.owner=? GROUP BY p.id ORDER BY p.rowid DESC`, [key])
    return { themes: words.map(w => w.theme), words, packs }
  }

  function readPack(owner, id) {
    requireValid(packIdValid(id), unavailable)
    const key = scope('player', owner)
    return transaction(() => {
      const pack = db.get('SELECT name,revision FROM spy_packs WHERE id=? AND owner=?', [id, key])
      requireValid(pack, unavailable)
      // Older custom packs have no revision. Only an authorized first read
      // can issue one, and a null revision is never accepted for writing.
      if (pack.revision === null) {
        pack.revision = newRevision()
        db.run('UPDATE spy_packs SET revision=? WHERE id=? AND owner=?', [pack.revision, id, key])
      }
      const pairs = db.all('SELECT a,b FROM spy_words WHERE pack_id=? ORDER BY rowid', [id])
        .map(row => [row.a, row.b])
      return { id, name: pack.name, pairs, revision: pack.revision }
    })
  }

  function save(owner, input) {
    const key = scope('player', owner)
    const { packId = '', revision } = input ?? {}
    requireValid(packId === '' || packIdValid(packId), unavailable)
    const name = text(input?.name, 16, '词库名称需要 1 至 16 个有效字符')
    const rows = validatePairs(input?.pairs)
    return transaction(() => {
      const existing = db.all('SELECT id,name FROM spy_packs WHERE owner=?', [key])
      if (packId) requireValid(existing.some(p => p.id === packId), unavailable)
      else requireValid(existing.length < 10, '每人最多保存 10 个词库，请先删除不再使用的词库')
      requireValid(!existing.some(p => p.id !== packId && canonical(p.name) === canonical(name)), '你已有同名词库，请换一个名称')
      const id = packId || randomBytes(8).toString('hex')
      if (packId) {
        requireValid(typeof revision === 'string' && /^[0-9a-f]{32}$/.test(revision), stale)
        const result = db.run('UPDATE spy_packs SET name=?,revision=? WHERE id=? AND owner=? AND revision=?',
          [name, newRevision(), id, key, revision])
        requireValid(result.changes === 1, stale)
        db.run('DELETE FROM spy_words WHERE pack_id=?', [id])
      } else {
        db.run('INSERT INTO spy_packs(id,owner,name,revision) VALUES(?,?,?,?)', [id, key, name, newRevision()])
      }
      insertWords(id, rows)
      return { id, name, count: rows.length }
    })
  }

  function remove(owner, id) {
    requireValid(packIdValid(id), unavailable)
    const result = db.run('DELETE FROM spy_packs WHERE id=? AND owner=?', [id, scope('player', owner)])
    requireValid(result.changes === 1, unavailable)
    return true
  }

  function draw(input) {
    const { owner, settings = {} } = input ?? {}
    const key = scope('player', owner)
    requireValid(settings && typeof settings === 'object' && !Array.isArray(settings), '请选择有效的词库设置')
    const { theme = '', packId = '' } = settings
    requireValid(typeof theme === 'string' && theme.length <= 64 &&
      (packId === '' || packIdValid(packId)), '请选择有效的词库设置')
    if (packId) {
      requireValid(db.get('SELECT 1 FROM spy_packs WHERE id=? AND owner=?', [packId, key]), unavailable)
    }
    // Choose from individual pairs, not themes. Every round is a fresh
    // sample with replacement, including for a one-pair custom pack.
    const filter = "FROM spy_words WHERE pack_id=? AND (?='' OR theme=?)"
    const args = [packId, packId ? '' : theme, theme]
    const { total } = db.get('SELECT COUNT(*) AS total ' + filter, args)
    requireValid(total, '此主题下没有词对，请换个主题')
    const row = db.get('SELECT a,b ' + filter + ' ORDER BY rowid LIMIT 1 OFFSET ?', [...args, pickIndex(total)])
    requireValid(row, unavailable)
    return [row.a, row.b]
  }

  return { catalog, readPack, save, remove, draw, close: () => db.close() }
}
