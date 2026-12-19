import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import WebSocket from 'ws'
import { makeInvite } from '../server/invite.js'
import { attachRooms } from '../server/rooms.js'

test('三位内测码保留前导零和邀请房号，网页和 WebSocket 拒绝无效、跨站或过期的凭证', async t => {
  const origin = 'https://friends.example.test'
  const other = 'https://other.example.test'
  const code = '012'
  const config = { code, key: 'ab'.repeat(32), origin }
  const invalid = ['12', '0123', '01a', '01234567']
  let now = 1_800_000_000_000
  const template = readFileSync(new URL('../client/invite.html', import.meta.url), 'utf8')
  for (const value of invalid) {
    assert.throws(() => makeInvite({ ...config, code: value }, template), /内测码/)
  }
  const invite = makeInvite(config, template, () => now)
  const server = createServer((req, res) => {
    if (!invite.handle(req, res, req.url.split('?')[0])) res.end('game')
  })
  const shutdown = attachRooms(server, { verifyClient: invite.verifyClient })
  t.after(() => { shutdown(); server.close(); server.closeAllConnections() })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const host = '127.0.0.1:' + server.address().port
  const get = (path, cookie = '') => fetch('http://' + host + path, { headers: { cookie } })
  const enter = (value, from = origin) => fetch('http://' + host + '/enter', {
    method: 'POST', redirect: 'manual', headers: { origin: from },
    body: new URLSearchParams({ code: value, room: '123456' }),
  })
  async function connect(cookie = '', from = origin) {
    const ws = new WebSocket('ws://' + host + '/ws', { origin: from, headers: { cookie }, handshakeTimeout: 2000 })
    await once(ws, 'open')
    return ws
  }

  const path = '/?room=123456'
  const page = await (await get(path)).text()
  assert.match(page, /name="room" value="123456"/)
  const input = page.match(/<input\b[^>]*name="code"[^>]*>/)?.[0] ?? ''
  assert.match(input, /pattern="\[0-9\]\{3\}"/)
  assert.match(input, /maxlength="3"/)
  for (const value of ['013', ...invalid]) {
    const wrong = await enter(value)
    assert.equal(wrong.status, 403)
    assert.equal(wrong.headers.get('set-cookie'), null)
    const error = await wrong.text()
    assert.match(error, /内测码不对/)
    assert.match(error, /name="room" value="123456"/)
  }
  const cross = await enter(code, other)
  assert.equal(cross.status, 403)
  assert.equal(cross.headers.get('set-cookie'), null)

  const ok = await enter(code)
  assert.equal(ok.status, 303)
  assert.equal(ok.headers.get('location'), path)
  const header = ok.headers.get('set-cookie')
  assert.match(header, /^__Host-pgj=.*; Path=\/; Max-Age=604800; Secure; HttpOnly; SameSite=Lax$/)
  const cookie = header.split(';')[0]
  assert.equal(await (await get(path, cookie)).text(), 'game')
  const rotated = makeInvite({ ...config, code: '013' }, template, () => now)
  assert.equal(rotated.verifyClient({ req: { headers: { origin, cookie } } }), false)
  const ws = await connect(cookie)
  ws.send(JSON.stringify({ type: 'ping', time: 123 }))
  assert.equal(JSON.parse((await once(ws, 'message'))[0]).type, 'pong')
  ws.close()
  await assert.rejects(connect(cookie, other), /401/)

  async function denied(value) {
    assert.equal((await get('/app.js', value)).status, 403)
    await assert.rejects(connect(value), /401/)
  }
  await denied('')
  await denied(cookie.slice(0, -1) + (cookie.endsWith('a') ? 'b' : 'a'))
  now += 7 * 24 * 3600_000
  await denied(cookie)
})
