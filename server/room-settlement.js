import { games } from './game-registry.js'
import { rotate } from './seating.js'
import { send } from './room-protocol.js'

// Only the affected table is paused when both snapshot routes are unavailable.
// A retry must use the actual wall clock for storage and the original end time
// for its immutable account results and party report.
export const settlementRetry = new WeakMap()
// Scores follow the seat through rematches and game changes. They are never
// copied into the engine's initial balances or revealed before settlement.
export function settle(room, now) {
  const { game, gameId } = room
  if (!game || game.phase !== 'ended' || room.scored === game) return
  // Save the final outcome before committing a separate account transaction.
  // Replaying this exact outcome is safe, replaying a live hand is not.
  room.match.endedAt ??= now
  if (room.store) {
    if (settlementRetry.get(room)>now) return
    room.store.mark(room)
    if (room.store.flush(now)===false) {
      if (!settlementRetry.has(room)) for (const p of room.players) {
        send(p.client,{type:'error',message:'本局正在重试保存，完成后自动结算'})
      }
      settlementRetry.set(room,now+1000)
      return
    }
    settlementRetry.delete(room)
  }
  now=room.match.endedAt
  room.scored = game
  if (game.voided) return
  const adapter = games.get(gameId)
  const losers = new Set()
  const results = []
  for (const seat of game.players) {
    const change = adapter.score(game,seat)
    // The hand owns its original roster. Leaving before the last move
    // cannot erase a loss, and a late spectator never inherits a result.
    const uid = room.match?.uids.get(seat.id)
    if (adapter.lost(change, game)) losers.add(seat.id)
    if (uid) results.push({uid,change})
    const p = room.players.find(q => q.id === seat.id)
    if (!p) continue
    const scores = p.scores ??= {}
    const row = scores[gameId] ??= { score: 0, played: 0, won: 0 }
    row.score += change
    row.played++
    if (change > 0) row.won++
    row.change = change
  }
  adapter.settled?.(room)
  rotate(room,losers,adapter.max)
  const status = room.party.finish(room, results, now)
  if (status.pending) for (const p of room.players) if (room.match.uids.has(p.id)) {
    send(p.client,{type:'error',message:'战绩保存延迟，稍后自动补记'})
  }
}
