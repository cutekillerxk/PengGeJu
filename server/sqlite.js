import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)

// Production runs Node 24. Older development machines can use the same SQLite
// file format and transactions without installing a compiler or changing Node.
export function sqlite(filename, { readOnly = false, wal = false } = {}) {
  const native = process.getBuiltinModule?.('node:sqlite')
  const Database = native?.DatabaseSync ?? require('node-sqlite3-wasm').Database
  const db = new Database(filename, { readOnly })
  // All gameplay storage runs on the event loop. A single locked profile,
  // word pack or snapshot must not consume a player's entire reaction window.
  try {
    db.exec('PRAGMA busy_timeout=15')
    if (native && wal && !readOnly) db.exec('PRAGMA journal_mode=WAL')
  } catch (error) {
    db.close()
    throw error
  }
  if (!native) return db
  const statements = new Map()
  function prepare(sql) {
    if (!statements.has(sql)) statements.set(sql, db.prepare(sql))
    return statements.get(sql)
  }
  return {
    exec: sql => db.exec(sql), close: () => db.close(),
    run: (sql, values) => prepare(sql).run(...values),
    get: (sql, values) => prepare(sql).get(...values),
    all: (sql, values) => prepare(sql).all(...values),
  }
}
