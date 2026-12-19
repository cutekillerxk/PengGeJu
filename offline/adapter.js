import { attachRooms } from '../server/rooms.js'
import { gameSpecs } from '../server/game-specs.js'
import { localTransport } from './transport.js'

export const standalone=true
export const storage=()=>new Map()
export function discoverLan(){}

// Keep the normal platform contract: open and all messages arrive after
// connect() returns. Neither side gets references to the other's objects.
export function connect({ open, message, close }) {
  const query = new URLSearchParams(location.search)
  const gameId = gameSpecs.find(g => g.id === query.get('game'))?.id || 'spy'
  let closed = false, started = false
  function stop(leaving = false) {
    if (closed) return
    closed = true
    link.close()
    // No reconnect timer while navigating out of the demo.
    if (leaving) location.replace('../')
    else close()
  }
  const link = localTransport(data => {
    queueMicrotask(() => {
      if (closed) return
      const leaving = JSON.parse(data).type === 'left'
      try { message(data) } finally { if (leaving) stop(true) }
    })
  }, () => stop())
  attachRooms(link.server, {games:[gameId]})
  link.open()
  queueMicrotask(() => { if (!closed) open() })
  return {
    send(data) {
      queueMicrotask(() => {
        if (closed) return
        let type
        try { type = JSON.parse(data)?.type } catch { /* The room protocol reports malformed frames. */ }
        link.send(data)
        if (!closed && !started && type === 'account') {
          started = true
          link.send(JSON.stringify({type:'create', gameId, practice:true}))
        }
      })
    },
    close: () => stop(),
  }
}
