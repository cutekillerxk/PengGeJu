import { spawn } from 'node:child_process'
import { mkdtemp, mkdir, open, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { requireIsolatedTest, runtimeEnv } from './playtest-server.js'

requireIsolatedTest()

// Only the player-side browser tests. Never forward arbitrary commands,
// addresses, user credentials or the management tool's --cloud option.
const scripts = {
  festival: 'festival-playtest.js', screen: 'screen-playtest.js', next: 'next-playtest.js', growth: 'growth-playtest.js', sync: 'sync-playtest.js',
  dice: 'dice-playtest.js', sketch: 'sketch-playtest.js', tianji: 'tianji-playtest.js',
  gifts: 'gift-playtest.js',
  'spy-bots': 'spy-practice-playtest.js', bots: 'bot-playtest.js', uno: 'uno-playtest.js',
  'ddz-bots': 'ddz-bot-playtest.js', ddz: 'ddz-playtest.js', fuse: 'fuse-playtest.js',
  lobby: 'lobby-playtest.js', live: 'live-playtest.js', exchange: 'exchange-playtest.js', feel: 'feel-playtest.js', motion: 'motion-playtest.js', account: 'account-playtest.js', 'spy-library': 'spy-library-playtest.js',
  'ddz-selection': 'ddz-selection-playtest.js', clock: 'clock-playtest.js', 'poker-help': 'poker-help-playtest.js',
  'poker-social': 'poker-social-playtest.js', play: 'playtest.js', party: 'party-playtest.js',
  wechat: 'wechat-smoke.js', practice: 'practice-playtest.js', tour: 'tour-playtest.js',
  continue: 'continue-playtest.js', rejoin: 'rejoin-playtest.js',
}
const chosen = new Set()
let jobs = 2, check = false
for (const arg of process.argv.slice(2)) {
  if (/^--jobs=[1-4]$/.test(arg)) jobs = Number(arg.at(-1))
  else if (arg === '--check') check = true
  else if (Object.hasOwn(scripts, arg)) chosen.add(arg)
  else throw Error('可选参数为 --jobs=1 到 --jobs=4、--check、' + Object.keys(scripts).join('、'))
}

const queue = chosen.size ? [...chosen] : Object.keys(scripts)
const total = queue.length, results = [], startedAt = Date.now()
await mkdir('.artifacts', { recursive: true })
const dir = await mkdtemp(join('.artifacts', 'playtests-'))
const env = runtimeEnv()
for (const key of ['TEST_BROWSER', 'TEST_DDZ_LEVEL', 'PLAYWRIGHT_BROWSERS_PATH']) {
  if (process.env[key]) env[key] = process.env[key]
}

async function run(name) {
  const log = await open(join(dir, name + '.log'), 'w')
  try {
    const args = [join('scripts', scripts[name])]
    if (check) args.push('--check')
    return await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, args, {
        env, stdio: ['ignore', log.fd, log.fd], windowsHide: true,
      })
      child.once('error', reject)
      child.once('exit', (code, signal) => resolve({ code, signal }))
    })
  } finally {
    await log.close()
  }
}

async function worker() {
  while (queue.length) {
    const name = queue.shift(), start = Date.now()
    const status = await run(name).catch(error => ({ code: 1, error: error.message }))
    const durationMs = Date.now() - start
    results.push({ name, ...status, durationMs })
    console.log('[' + results.length + '/' + total + '] ' + name + ' ' +
      (status.code === 0 ? '通过' : '失败') + ' ' + (durationMs / 1000).toFixed(1) + ' 秒')
  }
}

console.log('本地浏览器测试 ' + total + ' 项，并行 ' + jobs + ' 项，日志保存在 ' + dir)
await Promise.all(Array.from({ length: jobs }, worker))
const failed = results.filter(row => row.code !== 0).length
const report = { startedAt, durationMs: Date.now() - startedAt, total, passed: total - failed, failed, results }
await writeFile(join(dir, 'summary.json'), JSON.stringify(report, null, 2) + '\n')
console.log('通过 ' + report.passed + ' 项，失败 ' + failed + ' 项。汇总见 ' + join(dir, 'summary.json'))
if (failed) process.exitCode = 1
