import { readFileSync } from 'node:fs'
import { performance } from 'node:perf_hooks'
import { gameSpecs } from './game-specs.js'

export const MAINTENANCE_MS = 250
const WINDOW_MS = 60_000

// Only two timestamps are allowed across the local backup / viewer boundary.
function backupTimes(file) {
  const timestamp = value => Number.isSafeInteger(value) && value > 0 ? value : null
  let data
  if (file) {
    try { data = JSON.parse(readFileSync(file, 'utf8')) } catch {}
  }
  return { backupAt:timestamp(data?.backupAt), backupFailedAt:timestamp(data?.backupFailedAt) }
}

// Measure actual lateness of the room timer using a monotonic clock. The
// timer only adds a sample. Aggregate and sort on authenticated reads only.
export function createRuntime({clock = Date.now, monotonic = () => performance.now(), backupFile} = {}) {
  let last = monotonic()
  const samples = []
  const clients = new WeakSet()
  function sample() {
    const now = monotonic()
    samples.push({ at:now, ms:Math.max(0, now - last - MAINTENANCE_MS) })
    last = now
    while (samples.length > WINDOW_MS / MAINTENANCE_MS || samples[0].at < now - WINDOW_MS) samples.shift()
  }
  function snapshot({sockets, rooms, settlementRetry, pendingResults, aiFallbacks}) {
    const games = Object.fromEntries(gameSpecs.map(({id}) => [id,0]))
    let online = 0, live = 0, active = 0, pendingRooms = 0
    for (const client of sockets) if (clients.has(client) && client.readyState === 1) online++
    for (const room of rooms.values()) {
      if (settlementRetry.has(room)) pendingRooms++
      if (!room.players.some(p => !p.bot && p.client?.readyState === 1)) continue
      live++
      if (room.game && room.game.phase !== 'ended' && Object.hasOwn(games,room.gameId)) {
        games[room.gameId]++
        active++
      }
    }
    const cutoff = monotonic() - WINDOW_MS
    const values = samples.filter(s => s.at >= cutoff).map(s => s.ms).sort((a,b) => a-b)
    const p95 = values[Math.ceil(0.95 * values.length)-1]
    return {
      now:clock(), online, rooms:live, active, games, pendingRooms, pendingResults, aiFallbacks,
      loopP95Ms:p95 == null ? null : Math.round(p95 * 10) / 10,
      rssMiB:Math.round(process.memoryUsage.rss() / 1048576),
      ...backupTimes(backupFile),
    }
  }
  return {sample, snapshot, track:client => clients.add(client)}
}
