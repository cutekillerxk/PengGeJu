import { games } from '../game-registry.js'

// Only filtered seat snapshots reach a bot policy.
export function chooseBotAction(gameId, view, id, now = Date.now()) {
  if (!view || view.phase === 'ended') return null
  return games.get(gameId)?.bot(view,id,now) ?? null
}
