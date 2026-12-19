import { gameSpecs } from './game-specs.js'
import { createHash } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

// A locked SQLite file must not prevent saving the retry. Only failed writes
// touch this directory, which lives beside the accounts file, outside web root.
export function pendingStore(filename) {
  if (filename === ':memory:') return null
  const dir = filename + '.pending'
  const key = id => createHash('sha256').update(id).digest('hex') + '.json'
  return {
    save(job) {
      mkdirSync(dir, { recursive: true, mode: 0o700 })
      const file = join(dir, key(job.id))
      writeFileSync(file + '.tmp', JSON.stringify(job), { mode: 0o600 })
      renameSync(file + '.tmp', file)
    },
    remove(id) {
      rmSync(join(dir, key(id)), { force: true })
    },
    *load() {
      let names
      try {
        names = readdirSync(dir)
      } catch (error) {
        if (error.code !== 'ENOENT') console.warn('无法读取待补记战绩目录', error.code)
        return
      }
      for (const name of names) {
        if (!/^[a-f\d]{64}\.json$/.test(name)) continue
        try {
          const job = JSON.parse(readFileSync(join(dir, name), 'utf8'))
          if (key(job.id) !== name || !Number.isSafeInteger(job.at) ||
              !['friends', 'practice'].includes(job.mode) ||
              !gameSpecs.some(game => game.id === job.gameId) ||
              !Array.isArray(job.rows) || !job.rows.length || job.rows.length > 12 ||
              !job.rows.every(r => /^[1-9]\d{7}$/.test(r.uid) && Number.isSafeInteger(r.change))) {
            throw Error('无效战绩')
          }
          yield job
        } catch {
          console.warn('待补记战绩文件损坏，已保留原文件', name)
        }
      }
    },
  }
}

// Jobs contain only the immutable original scores, never a reference to a
// room, open socket, or game. A closed room therefore cannot cancel a retry.
export function settlementQueue(accounts) {
  const jobs = new Map()
  const store = accounts?.pending
  for (const job of store?.load() ?? []) jobs.set(job.id, { job, saved: true, due: 0, delay: 1000 })

  function attempt(entry, now) {
    const { job } = entry
    try {
      accounts.record(job.id, job.gameId, job.mode, job.rows, job.at)
    } catch {
      if (!entry.saved && store) {
        try {
          store.save(job)
          entry.saved = true
        } catch {
          if (!jobs.has(job.id)) console.warn('待补记战绩暂时仅保留在内存')
        }
      }
      entry.due = now + entry.delay
      entry.delay = Math.min(60_000, entry.delay * 2)
      // A permanently bad row cannot monopolize the first slot on every tick.
      jobs.delete(job.id)
      jobs.set(job.id, entry)
      return
    }
    jobs.delete(job.id)
    // A crash after COMMIT, or a failed unlink, is safe. The account store
    // ignores duplicate (uid, match_id) rows when this job is replayed.
    if (entry.saved) {
      try {
        store.remove(job.id)
      } catch {
        console.warn('战绩已补记，待补记文件尚未清除')
      }
    }
  }

  return {
    submit(id, gameId, mode, results, now) {
      if (!accounts || !results.length || jobs.has(id)) return
      const rows = results.map(({ uid, change }) => ({ uid, change }))
      attempt({ job: { id, gameId, mode, rows, at: now }, saved: false, delay: 1000 }, now)
    },
    tick(now) {
      // Bound synchronous SQLite work per maintenance pass.
      for (const entry of jobs.values()) {
        if (entry.due > now) continue
        attempt(entry, now)
        break
      }
    },
    has: id => jobs.has(id),
    size: () => jobs.size,
  }
}
