// Next-hand preference is separate from the immutable roster of the current deal.
// An explicit request retains its place across reconnects. Spectators never
// enter the line just because they are connected.
export function enroll(room, player) {
  if (!player.order) player.order = ++room.tail
  player.invited = false
}

export function watch(player) {
  player.order = 0
  player.ready = false
  player.invited = false
}

export function seating(room, max) {
  const humans = room.players.filter(p => !p.bot && p.order).sort((a,b) => a.order-b.order)
  const seated = new Set(humans.slice(0,max).map(p => p.id))
  const queue = new Map(humans.slice(max).map((p,i) => [p.id,i+1]))
  const slots = Math.min(max-seated.size, Math.max(0, 12-room.players.filter(p=>!p.bot).length))
  for (const p of room.players) if (p.bot && !(room.gameId==='poker' && p.pokerOut) && seated.size < max) seated.add(p.id)
  return {seated,queue,slots}
}

export function rotate(room, losers, max) {
  if (!room.rotation) return
  const {queue,seated} = seating(room,max)
  const waiting=room.players.filter(p=>queue.has(p.id) && p.client && p.ready)
    .sort((a,b)=>a.order-b.order)
  // Yield one place per waiting friend, starting with the longest-seated loser.
  for (const p of room.players.filter(p=>!p.bot && seated.has(p.id) && losers.has(p.id)).sort((a,b)=>a.order-b.order)) {
    if (!waiting.length) break
    waiting.shift().order = p.order
    p.order = ++room.tail
  }
}
