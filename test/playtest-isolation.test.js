import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import WebSocket from 'ws'
import { launchPlaytest, openLobby } from '../scripts/open-lobby.js'
import { runtimeEnv, startPlaytestServer } from '../scripts/playtest-server.js'

function environment(t, overrides) {
  const previous = Object.entries(overrides).map(([key]) => [key, process.env[key]])
  t.after(() => {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  })
  Object.assign(process.env, overrides)
}

test('公网和已有回环服务地址都在创建临时服务或打开网页前被拒绝', async t => {
  environment(t, { TEST_URL: '' })
  const page = { context: () => ({ browser: () => ({}) }), goto: () => assert.fail('不应导航') }
  for (const url of ['https://example.invalid', 'http://localhost:8788', 'http://127.0.0.1:8788']) {
    process.env.TEST_URL = url
    await assert.rejects(launchPlaytest(), /移除 TEST_URL/)
    await assert.rejects(openLobby(page, url, { keepGuide: true }), /临时服务以外/)
  }
})

test('玩家联机脚本统一使用自建服务，独立模拟夹具保留回环绑定', () => {
  const dir = new URL('../scripts/', import.meta.url)
  const files = readdirSync(dir).filter(file => /^(?:.*-)?playtest\.js$|^wechat-smoke\.js$/.test(file))
  for (const name of files) {
    const source = readFileSync(new URL(name, dir), 'utf8')
    if (name === 'viewer-playtest.js') {
      assert.doesNotMatch(source, /cloudReports|PG_LABEL_DIGEST|PG_VIEWER_DIGEST/)
      assert.match(source, /openAccounts\(':memory:'\)/)
      assert.match(source, /requireIsolatedTest\(\)/)
      continue
    }
    assert.doesNotMatch(source, /TEST_URL|PG_INVITE_CODE/, name)
    if (name === 'quality-playtest.js') {
      // The canvas fixture has no listening server. Both HTTP and WebSocket
      // are intercepted locally, including attempts at outbound navigation.
      assert.match(source, /requireIsolatedTest\(\)/)
      assert.ok(source.includes("const base='http://127.0.0.1/'"))
      assert.ok(source.includes("context.route('**/*'")&&source.includes('return route.abort()'))
      assert.ok(source.includes('context.routeWebSocket(/.*/')&&source.includes('return ws.close()'))
      assert.doesNotMatch(source, /https:\/\/|wss?:\/\/|route\.continue\(|connectToServer\(|\.listen\(/)
    } else if (['ddz-selection-playtest.js', 'poker-social-playtest.js'].includes(name)) {
      assert.match(source, /requireIsolatedTest\(\)/, name)
      assert.match(source, /listen\(0,\s*'127\.0\.0\.1'\)/, name)
    } else {
      assert.match(source, /await launchPlaytest\(/, name)
      assert.match(source, /await close\(\)/, name)
    }
  }
})

test('并行服务独立分配端口和临时数据库，关闭及启动失败后不留数据', async t => {
  const root = mkdtempSync(join(resolve(tmpdir()), 'pgj-playtest-check-'))
  let first, second
  t.after(async () => {
    await Promise.all([first?.close(), second?.close()])
    rmSync(root, { recursive: true, force: true, maxRetries: 5 })
  })
  const decoy = join(root, 'development')
  environment(t, {
    TMPDIR: root, TMP: root, TEMP: root, TEST_URL: '', HOST: '0.0.0.0', PORT: '8788',
    PG_DATA_DIR: decoy, STATE_DIRECTORY: decoy, CREDENTIALS_DIRECTORY: decoy,
    PG_INVITE_CODE: 'fixture', PG_VIEWER_DIGEST: 'fixture', PG_LABEL_DIGEST: 'fixture',
  })
  assert.deepEqual(Object.keys(runtimeEnv()).filter(key => /^(HOST|PORT|PG_.*|STATE_DIRECTORY|CREDENTIALS_DIRECTORY)$/i.test(key)), [])
  // A fresh source checkout without a web build must not fall back to a live server.
  if (!existsSync(new URL('../web/games.json', import.meta.url))) {
    await assert.rejects(startPlaytestServer(), /临时服务未启动/)
    assert.deepEqual(readdirSync(root), [])
    return
  }
  first = await startPlaytestServer()
  second = await startPlaytestServer()
  assert.notEqual(first.url, second.url)
  assert.notEqual(first.dataDir, second.dataDir)
  for (const service of [first, second]) {
    assert.match(service.url, /^http:\/\/127\.0\.0\.1:\d+$/)
    assert.equal(dirname(service.dataDir), root)
    assert.ok(existsSync(join(service.dataDir, 'accounts.sqlite')))
    assert.ok(existsSync(join(service.dataDir, 'rooms.sqlite')))
    const socket = new WebSocket(service.url.replace('http:', 'ws:') + '/ws')
    try {
      await once(socket, 'open')
      socket.send(JSON.stringify({ type: 'account', name: '联机隔离', avatar: 0 }))
      const [frame] = await once(socket, 'message', { signal: AbortSignal.timeout(5000) })
      assert.equal(JSON.parse(frame).type, 'account')
    } finally {
      socket.terminate()
    }
  }
  await Promise.all([first.close(), first.close()])
  assert.equal(existsSync(first.dataDir), false)
  assert.equal(existsSync(second.dataDir), true)
  await second.close()
  assert.deepEqual(readdirSync(root), [])
  environment(t, { TEST_BROWSER: 'nonexistent-for-isolation-check' })
  await assert.rejects(launchPlaytest(), /nonexistent-for-isolation-check/)
  assert.equal(existsSync(decoy), false)
  // Playwright can leave an empty browser profile after an invalid channel.
  assert.deepEqual(readdirSync(root).filter(name => name.startsWith('penggeju-playtest-')), [])
})
