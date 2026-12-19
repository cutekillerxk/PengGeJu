import { on, once } from 'node:events'
import { createServer } from 'node:http'
import { performance } from 'node:perf_hooks'
import WebSocket from 'ws'
import { attachRooms } from '../server/rooms.js'

const server = createServer()
const stop = attachRooms(server)
const clients = []
const durations = []

// Capture every frame, including the session and state sent together on join.
async function receive(client) {
  const { value: [frame] } = await client.frames.next()
  return frame
}

function decode(frame, type) {
  const message = JSON.parse(frame.toString())
  if (message.type !== type) throw new Error(message.message || '未收到预期消息 ' + type)
  return message
}

try {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const url = `ws://127.0.0.1:${server.address().port}/ws`
  let code
  for (let i = 0; i < 12; i++) {
    const socket = new WebSocket(url)
    await once(socket, 'open')
    const frames = on(socket, 'message', { signal: AbortSignal.timeout(15_000) })
    const client = { socket, frames }
    clients.push(client)
    socket.send(JSON.stringify({
      type: i ? 'join' : 'create', gameId: 'spy', code, name: '玩家' + i, avatar: i % 8,
    }))
    code = decode(await receive(client), 'session').code
    for (const frame of await Promise.all(clients.map(receive))) {
      const { room } = decode(frame, 'state')
      if (room.players.length !== i + 1) throw new Error('房间人数不同步')
    }
  }

  // Measure one broadcast at a time. Decode after all 12 sockets receive it.
  for (let round = 0; round < 24; round++) {
    const ready = round % 2 === 0
    for (let i = 1; i < clients.length; i++) {
      const delivery = Promise.all(clients.map(receive))
      const start = performance.now()
      clients[i].socket.send(JSON.stringify({ type: 'ready', ready }))
      const frames = await delivery
      durations.push(performance.now() - start)
      for (const frame of frames) {
        const { room } = decode(frame, 'state')
        if (room.players[i].ready !== ready) throw new Error('准备状态不同步')
      }
    }
  }
  durations.sort((a, b) => a - b)
  const percentile = p => durations[Math.ceil(durations.length * p) - 1].toFixed(2)
  console.log(`本机回环 · ${clients.length} 个 WebSocket 客户端 · ${durations.length} 次准备状态广播`)
  console.log('从发送到全员收到（毫秒），不含外部网络、客户端解码和界面渲染')
  console.log(`P50 ${percentile(0.50)}   P95 ${percentile(0.95)}   P99 ${percentile(0.99)}   最大 ${percentile(1)}`)
} finally {
  for (const { frames } of clients) await frames.return()
  stop()
  server.close()
}
