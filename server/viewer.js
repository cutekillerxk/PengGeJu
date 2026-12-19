import { createHash, timingSafeEqual } from 'node:crypto'
import { validChange } from './account-labels.js'
import { Worker } from 'node:worker_threads'

// Use disjoint native capabilities. Each socket handles either one read or
// one versioned label change. Neither credential enters the room protocol.
export function makeViewer(digest, filename, labelDigest) {
  let running = 0
  if (!/^[a-f0-9]{64}$/.test(digest)) throw Error('管理凭据摘要格式错误')
  const expected = Buffer.from(digest,'hex')
  if (labelDigest!==undefined && (!/^[a-f0-9]{64}$/.test(labelDigest) || labelDigest===digest))
    throw Error('分类凭据必须独立配置')
  const editor = labelDigest ? Buffer.from(labelDigest,'hex') : null
  const accepted = new WeakSet()
  const editing = new WeakSet()
  return {
    gate(verifyPlayer) {
      return info => {
        const {req} = info
        const header = req.headers.authorization
        if (!header) return !!verifyPlayer?.(info)
        if (req.headers.origin || !/^Bearer [A-Za-z0-9_-]{43}$/.test(header)) return false
        const presented = createHash('sha256').update(header.slice(7)).digest()
        if (editor && timingSafeEqual(editor,presented)) editing.add(req)
        else if (!timingSafeEqual(expected,presented)) return false
        accepted.add(req)
        return true
      }
    },
    owns: req => accepted.has(req),
    serve(socket, accounts, meter, req) {
      const write = editing.has(req)
      socket.alive = true
      socket.on('error', () => socket.terminate())
      const timer = setTimeout(() => socket.terminate(), 6000)
      socket.once('close', () => clearTimeout(timer))
      socket.once('message', (raw,binary) => {
        if (binary) return socket.close(1008)
        try {
          const query = JSON.parse(raw.toString())
          if (write) {
            if (query?.action!=='setLabel') return socket.close(1008)
            const {action,...change} = query
            if (!validChange(change)) return socket.close(1008)
            let report
            try { report=accounts.setLabel(change) }
            catch { report={ok:false,reason:'busy'} }
            socket.send(JSON.stringify({report}))
            socket.close(1000)
            return
          }
          if (!query || typeof query !== 'object' || Array.isArray(query) ||
              Object.keys(query).some(k => !['q','mode','gameId','sort','page','uid','scope','label'].includes(k))) {
            return socket.close(1008)
          }
          const reply = report => {
            if (socket.readyState !== 1) return
            socket.send(JSON.stringify({report,meter,canLabel:!!editor}))
            socket.close(1000)
          }
          // Standalone in-memory fixtures have no file a worker can open.
          if (!filename) return reply(accounts.report(query))
          if (running >= 5) return socket.close(1013)
          const job = new Worker(new URL('./report-worker.js', import.meta.url), {
            workerData:{filename, query}, execArgv:[], env:{},
          })
          running++
          const cancel = () => { job.terminate().catch(() => {}) }
          socket.once('close', cancel)
          job.once('message', reply)
          job.once('error', () => socket.close(1008))
          job.once('exit', () => {
            running--
            socket.off('close', cancel)
            if (socket.readyState === 1) socket.close(1011)
          })
        } catch {
          socket.close(1008)
        }
      })
    },
  }
}
