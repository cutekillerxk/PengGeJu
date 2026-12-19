import { existsSync } from 'node:fs'
import { fork } from 'node:child_process'
import { modelDir } from './douzero-model.js'
import { rocketFinish } from './ddz.js'

let active, nextKey = 0
const pending = new Map()
export const hasDouzero = () => !!active?.connected

function resolveRequest(key, action) {
  const item = pending.get(key)
  if (!item) return
  pending.delete(key)
  clearTimeout(item.timer)
  item.resolve(action)
}

export function stopDouzero() {
  const child = active
  active = undefined
  for (const key of pending.keys()) resolveRequest(key, null)
  if (child?.connected) child.disconnect()
}

function launchWorker() {
  if (process.env.DDZ_MODEL === 'off' || !existsSync(new URL('landlord.onnx', modelDir))) return null
  return fork(new URL('./douzero-worker.js', import.meta.url), [], {
    execArgv: [], windowsHide: true, stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
  })
}

export async function startDouzero(launch = launchWorker) {
  if (hasDouzero()) return true
  const child = launch()
  if (!child) return false
  return new Promise(resolve => {
    let closed = false
    function fail(message) {
      if (closed) return
      closed = true
      clearTimeout(timer)
      if (active === child) stopDouzero()
      if (!child.killed && child.exitCode === null) child.kill()
      if (message) console.warn('斗地主改用规则陪练。', message)
      resolve(false)
    }
    const timer = setTimeout(() => fail('加载模型超时'), 12000)
    child.on('error', error => fail(error.message))
    child.on('exit', () => fail(active === child ? '推理进程已退出' : null))
    child.on('disconnect', () => fail(active === child ? '推理连接已断开' : null))
    child.on('message', msg => {
      if (closed) return
      if (msg.ready) {
        clearTimeout(timer)
        active = child
        child.unref()
        child.channel.unref()
        resolve(true)
      } else if (msg.key) {
        if (msg.error) console.warn('DouZero 本次改用规则', msg.error)
        resolveRequest(msg.key, msg.action || null)
      } else fail(msg.error)
    })
  })
}

// A room only uses the result on its own scheduled turn. An overloaded or
// unavailable model must never delay that turn or other rooms' broadcasts.
export function requestDouzero(view, id) {
  if (!hasDouzero() || pending.size >= 24 || view.phase !== 'play' || view.turnId !== id ||
      view.botLevel === 'easy') return Promise.resolve(null)
  const forced = rocketFinish(view)
  if (forced) return Promise.resolve({ ...forced, source: 'finish' })
  const key = ++nextKey
  return new Promise(resolve => {
    const timer = setTimeout(() => resolveRequest(key, null), 750)
    pending.set(key, { timer, resolve })
    try {
      active.send({ key, view, id }, error => { if (error) resolveRequest(key, null) })
    } catch { resolveRequest(key, null) }
  })
}
