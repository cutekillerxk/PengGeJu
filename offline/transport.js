// Only the event surface used by rooms.js. No browser socket, URL, port
// or connection to another tab is involved.
class Events {
  constructor() { this.handlers = new Map() }
  on(name, fn) { this.handlers.set(name, fn) }
  off(name) { this.handlers.delete(name) }
  once(name, fn) {
    this.on(name, (...args) => {
      this.off(name)
      fn(...args)
    })
  }
  emit(name, ...args) { this.handlers.get(name)?.(...args) }
}

export const WebSocket = { OPEN: 1 }

export class WebSocketServer extends Events {
  constructor({server}) {
    super()
    this.clients = new Set()
    server.on('connect', client => {
      this.clients.add(client)
      this.emit('connection', client, {})
    })
  }
  close() { this.clients.clear() }
}

export function localTransport(receive, disconnected) {
  const server = new Events()
  const client = new Events()
  function terminate() {
    if (client.readyState !== WebSocket.OPEN) return
    client.readyState = 3
    client.emit('close')
    disconnected()
  }
  Object.assign(client, {
    readyState: WebSocket.OPEN, bufferedAmount: 0,
    send: receive, close: terminate, terminate,
    ping() { client.emit('pong') },
  })
  return {
    server,
    open() { server.emit('connect', client) },
    send(data) { client.emit('message', data, false) },
    close() { server.emit('close') },
  }
}
