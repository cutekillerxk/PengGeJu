import { games } from './game-registry.js'
import { planBots } from './bot-scheduler.js'

export function canExtend(room, id, now) {
  const g = room.game
  return !!g && g.turnId === id && g.phase !== 'ended' && g.deadline > now &&
    games.get(room.gameId).allowExtend(g) && !room.extended.has(id) &&
    (!g.roundEnd || g.deadline < g.roundEnd)
}

export function applyAction(room, id, action, now) {
  const {game,gameId} = room
  const {phase,turn,deadline} = game
  games.get(gameId).engine.act(game, id, action, now)
  // Swaps, locks and individual flips share a deadline. Keep all other
  // seats' scheduled actions and decision stamps until the phase changes.
  if (game.phase === phase && (gameId === 'tianji' || (gameId === 'dice' && phase === 'uncup'))) return
  // Showing one's hand is independent of opening the next street.
  if (gameId === 'poker' && phase === 'runout' && action.type === 'tableCards') return
  // Preserve the original time budget across concurrent confirmations and
  // skills on the same draw. A skill can grant extra time without a new turn.
  const shared = game.phase===phase && (gameId==='sync'||gameId==='sketch'||gameId==='spy'&&['reveal','vote'].includes(phase))
  const sameDraw = gameId==='fuse' && phase==='play' && game.phase===phase && turn===game.turn
  if (!shared) {
    game.clockMs = sameDraw && game.clockMs ? game.clockMs + game.deadline - deadline :
      Math.max(0,game.deadline - now)
  }
  // Independent votes and confirmations share a window. One player's click
  // must not invalidate another player's concurrent vote.
  if (!shared) room.decision++
  planBots(room, now)
}

export function advance(room, now) {
  const { game, gameId } = room
  if (!game || game.phase === 'ended' || game.deadline == null || game.deadline > now) return false
  const interlude = gameId === 'tianji' && game.phase === 'scored' ||
    gameId === 'dice' && game.phase === 'show' || gameId === 'poker' && game.phase === 'runout'
  if (!games.get(gameId).engine.tick(game, now)) return false
  game.clockMs = Math.max(0,game.deadline - now)
  room.decision++
  room.timeoutDecision = interlude ? null : room.decision
  planBots(room, now)
  return true
}
