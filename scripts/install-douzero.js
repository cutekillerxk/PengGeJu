// Only the isolated CPU runtime is installed. No Python, GPU or install hooks.
import { mkdir, readFile, copyFile, writeFile, rename, rm } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import { modelDir, weights, revision, validWeight, loadDouzero } from '../server/bots/douzero-model.js'

async function installWeight(role) {
  const path = new URL(role + '.onnx', modelDir)
  if (validWeight(role, await readFile(path).catch(() => null))) return
  const partial = new URL(role + '.tmp-' + process.pid, modelDir)
  for (const host of ['huggingface.co', 'hf-mirror.com']) {
    const url = 'https://' + host + '/palemoky/douzero-baselines/resolve/' + revision + '/models_onnx/douzero_WP/' + role + '.onnx'
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(120000) })
      if (!res.ok) throw Error('HTTP ' + res.status)
      const chunks = []
      let size = 0
      for await (const chunk of res.body) {
        size += chunk.length
        if (size > 6061463) throw Error('模型文件过大')
        chunks.push(chunk)
      }
      const data = Buffer.concat(chunks)
      if (!validWeight(role, data)) throw Error('SHA-256 不符')
      await writeFile(partial, data)
      await rename(partial, path)
      return
    } catch (error) {
      console.warn(role, host, error.message)
      await rm(partial, { force: true })
    }
  }
  throw Error('未能取得 ' + role + ' 模型，保留规则陪练。')
}

await mkdir(modelDir, { recursive: true })
for (const name of ['package.json', 'package-lock.json']) {
  await copyFile(new URL('./douzero-runtime/' + name, import.meta.url), new URL(name, modelDir))
}
const requireRuntime = createRequire(new URL('package.json', modelDir))
let available = false
try { available = requireRuntime('onnxruntime-node').env.versions.node === requireRuntime('./package.json').dependencies['onnxruntime-node'] } catch {}
if (!available) {
  console.log('安装独立的 ONNX Runtime CPU 运行库…')
  const args = ['ci','--omit=dev','--ignore-scripts','--no-audit','--no-fund']
  const opts = { stdio: 'inherit', cwd: fileURLToPath(modelDir), windowsHide: true }
  if (process.env.npm_execpath) execFileSync(process.execPath, [process.env.npm_execpath, ...args], opts)
  else if (process.platform === 'win32') execFileSync('cmd.exe', ['/d','/c','npm.cmd', ...args], opts)
  else execFileSync('npm', args, opts)
}
await Promise.all(Object.keys(weights).map(installWeight))
await loadDouzero()
console.log('DouZero WP 地主、地主上家和地主下家模型均已校验并试算成功。重启服务后生效。')
