import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { EventEmitter, once } from 'node:events'
import { createServer, request } from 'node:http'
import WebSocket from 'ws'
import { openAccounts } from '../server/accounts.js'
import { attachRooms } from '../server/rooms.js'
import { makeViewer } from '../server/viewer.js'
import { launchViewer } from '../scripts/player-viewer.js'

// Both ends of the connection are local. No installed credential or cloud
// client is involved: every fixture has a fresh secret and an in-memory DB.
async function fixture(t) {
  const accounts = openAccounts(':memory:')
  const { uid } = accounts.create({ name: '测试用户', avatar: 2 })
  accounts.record('test-only', 'ddz', 'friends', [{ uid, change: 6 }], 100)
  const secret = randomBytes(32).toString('base64url')
  const viewer = makeViewer(createHash('sha256').update(secret).digest('hex'))
  const player = { origin: 'https://game.example.test', cookie: 'test=player' }
  const verifyClient = ({ req }) =>
    req.headers.origin === player.origin && req.headers.cookie === player.cookie
  const server = createServer()
  const stop = attachRooms(server, { accounts, viewer, verifyClient })
  t.after(() => { stop(); server.close(); accounts.close() })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const url = 'ws://127.0.0.1:' + server.address().port + '/ws'
  const auth = { authorization: 'Bearer ' + secret }
  async function connect(headers = {}) {
    const ws = new WebSocket(url, { headers, handshakeTimeout: 2000 })
    await once(ws, 'open')
    return ws
  }
  async function query(...payloads) {
    const ws = await connect(auth)
    const messages = []
    ws.on('message', raw => messages.push(JSON.parse(raw.toString())))
    const closed = once(ws, 'close', { signal: AbortSignal.timeout(3000) })
    for (const payload of payloads) ws.send(payload)
    const [code] = await closed
    return { messages, code }
  }
  return { accounts, uid, player, auth, connect, query }
}

test('无凭据、错误凭据和附带 Origin 的管理连接均在握手阶段拒绝', async t => {
  const { connect, auth, player } = await fixture(t)
  const wrong = { authorization: 'Bearer ' + randomBytes(32).toString('base64url') }
  for (const headers of [
    {}, wrong, { authorization: 'Bearer invalid' }, { authorization: 'Basic test' },
    { ...auth, origin: 'https://other.example.test' }, { ...auth, origin: 'null' },
    { ...player, ...auth }, { ...player, ...wrong },
  ]) await assert.rejects(connect(headers), /401/)
})

test('游戏连接即使在消息里附加管理凭据也无法读取报告，原游戏协议仍可用', async t => {
  const { connect, player, auth, uid } = await fixture(t)
  const ws = await connect(player)
  const exchange = async request => {
    const frame = once(ws, 'message', { signal: AbortSignal.timeout(2000) })
    ws.send(JSON.stringify(request))
    return JSON.parse((await frame)[0].toString())
  }
  for (const msg of [{ uid }, { type: 'report', uid, ...auth }, { type: 'viewer', q: '', ...auth }]) {
    const denied = await exchange(msg)
    assert.equal(denied.type, 'error')
    assert.ok(!('report' in denied) && !('meter' in denied))
  }
  const account = await exchange({ type: 'account', name: '普通玩家', avatar: 1 })
  assert.notEqual(account.account.uid, uid)
  const own = await exchange({ type: 'getAccount', uid, ...auth })
  assert.equal(own.account.uid, account.account.uid)
  assert.deepEqual(own.account.recent, [])
  assert.equal((await exchange({ type: 'ping', time: 10 })).type, 'pong')
  ws.close()
})

test('无 Origin 的合法管理连接只返回一次报告和运行指标，随后正常关闭', async t => {
  const { accounts, uid, query } = await fixture(t)
  const calls = []
  const original = accounts.report
  accounts.report = params => {
    calls.push(params)
    return original(params)
  }
  const params = { uid, mode: 'friends', gameId: 'ddz', page: 1 }
  const { messages, code } = await query(JSON.stringify(params), '{}')
  assert.equal(code, 1000)
  assert.deepEqual(calls, [params])
  assert.equal(messages.length, 1)
  const [{ report, meter }] = messages
  assert.equal(report.user.uid, uid)
  assert.equal(report.recent[0].change, 6)
  assert.equal(typeof meter.douzero, 'boolean')
  assert.equal(meter.modelPlays, 0)
  assert.equal(meter.runtime.online,0)
  assert.equal(meter.runtime.pendingResults,0)
  assert.equal(meter.runtime.rooms,0)
  assert.equal(meter.runtime.backupAt,null)
  assert.deepEqual(meter.runtime.games,{spy:0,ddz:0,poker:0,uno:0,fuse:0,sync:0,dice:0,sketch:0,tianji:0})
  assert.doesNotMatch(JSON.stringify(messages), /token|hash|test-only|recovery/i)
})

test('管理端只统计玩家连接和有真人在线的游戏，不把陪练或自身算入', async t => {
  const {connect,player,query}=await fixture(t)
  const socket=await connect(player)
  const receive=()=>once(socket,'message',{signal:AbortSignal.timeout(3000)})
    .then(([raw])=>JSON.parse(raw.toString()))
  const login=receive()
  socket.send(JSON.stringify({type:'account',name:'在线',avatar:1}))
  assert.equal((await login).type,'account')
  const session=receive()
  socket.send(JSON.stringify({type:'create',gameId:'poker',practice:true}))
  assert.equal((await session).type,'session')
  const snapshot=async()=> (await query('{}')).messages[0].meter.runtime
  const game=await snapshot()
  assert.deepEqual([game.online,game.rooms,game.active,game.games.poker],[1,1,1,1])
  const closed=once(socket,'close')
  socket.close()
  await closed
  const empty=await snapshot()
  assert.deepEqual([empty.online,empty.rooms,empty.active,empty.games.poker],[0,0,0,0])
})

test('管理连接拒绝游戏消息、未知字段、二进制及非法查询，不创建用户或修改资料', async t => {
  const { accounts, uid, query } = await fixture(t)
  const before = accounts.report()
  for (const payload of [
    JSON.stringify({ type: 'ping' }), JSON.stringify({ type: 'create', gameId: 'ddz' }),
    JSON.stringify({ type: 'account', name: '不应创建', avatar: 2 }),
    JSON.stringify({ type: 'updateProfile', uid, name: '不应修改' }),
    '{"page":0}', '{"extra":1}', 'null', '[]', 'bad json', Buffer.from('{}'),
  ]) {
    assert.deepEqual(await query(payload), { code: 1008, messages: [] })
  }
  assert.deepEqual(accounts.report(), before)
})

async function localViewer(t, report) {
  const { url, close } = await launchViewer(report)
  t.after(close)
  const { origin, port, hostname, hash } = new URL(url)
  assert.equal(hostname, '127.0.0.1')
  const ticket = hash.slice(1)
  assert.ok(ticket)
  const auth = { origin, 'x-pgj-view': ticket }
  // Use an explicit loopback endpoint even when testing an unexpected Host.
  function http(path, method = 'GET', headers = {}, body) {
    return new Promise((resolve, reject) => {
      const req = request({ hostname, port, path, method, headers, agent: false }, res => {
        let text = ''
        res.setEncoding('utf8')
        res.on('data', chunk => { text += chunk })
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }))
        res.on('error', reject)
      })
      req.setTimeout(3000, () => req.destroy(Error('本地查询超时')))
      req.on('error', reject)
      req.end(body)
    })
  }
  const post = (headers = auth, body = '{}') => http('/report', 'POST', headers, body)
  return { http, post, auth, ticket }
}

test('本机页面仅开放指定资源，查询要求正确 Host、来源和当前票据', async t => {
  const calls = []
  const result = { report: { total: 0, users: [] }, meter: { modelPlays: 0 } }
  const { http, post, auth, ticket } = await localViewer(t, query => {
    calls.push(query)
    return result
  })
  for (const path of ['/', '/ui.js', '/style.css', '/draw.js', '/characters.js', '/character-art.js']) {
    const response = await http(path)
    assert.equal(response.status, 200)
    assert.equal(response.headers['cache-control'], 'no-store')
    assert.equal(response.headers['referrer-policy'], 'no-referrer')
    assert.match(response.headers['content-security-policy'], /frame-ancestors 'none'/)
    assert.ok(!response.text.includes(ticket))
  }
  assert.equal((await http('/server/accounts.js')).status, 404)
  assert.equal((await http('/report', 'GET', auth)).status, 404)
  for (const headers of [
    {}, { origin: auth.origin }, { 'x-pgj-view': ticket },
    { ...auth, origin: 'https://other.example.test' }, { ...auth, origin: 'null' },
    { ...auth, 'x-pgj-view': 'wrong' }, { ...auth, host: 'other.example.test' },
  ]) assert.equal((await post(headers)).status, 403)
  assert.equal((await post(auth, 'x'.repeat(1025))).status, 400)
  assert.deepEqual(calls, [])
  const params = { q: '小熊', page: 1 }
  const response = await post(auth, JSON.stringify(params))
  assert.equal(response.status, 200)
  assert.match(response.headers['content-type'], /application\/json/)
  assert.equal(response.headers['cache-control'], 'no-store')
  assert.deepEqual(JSON.parse(response.text), result)
  assert.deepEqual(calls, [params])
})

test('本机查询遇到上游错误时隐藏内部异常，服务仍可接受后续请求', async t => {
  let attempts = 0
  const { post } = await localViewer(t, async () => {
    if (++attempts === 1) throw Error('private-detail')
    return { report: {}, meter: {} }
  })
  const denied = await post()
  assert.equal(denied.status, 502)
  assert.ok(!denied.text.includes('private-detail'))
  assert.equal((await post()).status, 200)
})

test('本机同时只代理五个查询，已有查询完成后释放名额', async t => {
  const events = new EventEmitter()
  let calls = 0
  const { post } = await localViewer(t, async () => {
    if (++calls === 5) events.emit('full')
    if (calls <= 5) await once(events, 'release')
    return { report: {}, meter: {} }
  })
  const full = once(events, 'full', { signal: AbortSignal.timeout(2000) })
  const pending = Promise.allSettled(Array.from({ length: 5 }, () => post()))
  try {
    await full
    assert.equal((await post()).status, 429)
    assert.equal(calls, 5)
  } finally {
    events.emit('release')
  }
  for (const response of await pending) assert.equal(response.value?.status, 200)
  assert.equal((await post()).status, 200)
})
