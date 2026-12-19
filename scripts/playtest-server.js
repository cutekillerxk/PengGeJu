import { fork } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

export function requireIsolatedTest() {
  if (process.env.TEST_URL) {
    throw Error('联机测试只使用自动创建的临时服务，请移除 TEST_URL 后重试')
  }
}

// Pass only runtime settings to child processes. In particular, never
// inherit a developer's data directory, cloud credentials or server flags.
export function runtimeEnv() {
  const keys = /^(path|home|userprofile|systemroot|windir|temp|tmp|tmpdir|appdata|localappdata|programfiles(?:\(x86\))?|programdata|lang|tz|ld_library_path)$/i
  return Object.fromEntries(Object.entries(process.env).filter(([key]) => keys.test(key)))
}

export async function startPlaytestServer({ check = false, douzero = false } = {}) {
  requireIsolatedTest()
  const dataDir = await mkdtemp(join(resolve(tmpdir()), 'penggeju-playtest-'))
  let child, exited, closing
  async function stop() {
    try {
      if (!child) return
      if (child.connected) child.disconnect()
      const timer = setTimeout(() => child.kill('SIGKILL'), 5000)
      try { await exited } finally { clearTimeout(timer) }
    } finally {
      await rm(dataDir, { recursive: true, force: true, maxRetries: 5 })
    }
  }
  const close = () => closing ??= stop()
  try {
    const args = check ? ['--playtest', '--check'] : ['--playtest']
    child = fork(new URL('../server/index.js', import.meta.url), args, {
      execArgv: [], windowsHide: true, stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
      env: {
        ...runtimeEnv(), PORT: '0', HOST: '127.0.0.1', LAN_IP: '127.0.0.1',
        PG_DATA_DIR: dataDir, DDZ_MODEL: douzero ? 'on' : 'off',
      },
    })
    // On Node 18 for Windows a parent-initiated IPC disconnect can deliver
    // "exit" without "close". A failed spawn delivers only "error"/"close".
    exited = new Promise(resolve => {
      child.once('exit', resolve)
      child.once('close', resolve)
    })
    // A port from our own IPC channel is the only acceptable destination.
    // Never probe a user-provided URL, even one claiming to be a test server.
    const url = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('启动临时服务超时')), 25000)
      child.once('error', reject)
      exited.then(() => {
        clearTimeout(timer)
        reject(Error('临时服务未启动，请检查开发版构建'))
      })
      child.once('message', ({ type, address, port }) => {
        clearTimeout(timer)
        if (type !== 'listening' || address !== '127.0.0.1' || !Number.isInteger(port) || port < 1 || port > 65535)
          return reject(Error('临时服务未绑定本机回环端口'))
        resolve('http://127.0.0.1:' + port)
      })
    })
    return { url, dataDir, close }
  } catch (error) {
    await close()
    throw error
  }
}
