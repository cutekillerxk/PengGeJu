import { WebSocket } from 'ws'

// Distinguish messages a client can act on from unexpected service failures.
export class RequestError extends Error {}

export function requireValid(value, message) {
  if (!value) throw new RequestError(message)
}

export function send(client, message) {
  if (client?.readyState !== WebSocket.OPEN) return
  if (client.bufferedAmount > 512 * 1024) return client.terminate()
  client.send(JSON.stringify(message))
}
