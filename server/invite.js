import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

const maxAge = 7 * 24 * 3600
const cookie = '__Host-pgj'
const safeRoom = value => /^\d{6}$/.test(value) ? value : ''
const same = (a, b) => Buffer.byteLength(a) === Buffer.byteLength(b) &&
  timingSafeEqual(Buffer.from(a), Buffer.from(b))

// Only used by the HTTPS friends deployment. Nginx limits attempts on /enter.
export function makeInvite({ code, key, origin }, template, now = Date.now) {
  if (typeof code !== 'string' || !/^\d{3}$/.test(code) || !/^[a-f0-9]{64}$/.test(key) ||
      !origin?.startsWith('https://') || new URL(origin).origin !== origin)
    throw new Error('检查内测码、签名密钥和 HTTPS 地址')
  const sign = value => createHmac('sha256', Buffer.from(key, 'hex'))
    .update([origin, code, value].join('|')).digest('base64url')

  function valid(req) {
    const entry = (req.headers.cookie ?? '').split(/;\s*/).find(p => p.startsWith(cookie + '='))
    if (!entry) return false
    const token = entry.slice(cookie.length + 1)
    const parts = /^(\d{10})\.([\w-]{22})\.([\w-]{43})$/.exec(token)
    if (!parts || Number(parts[1]) * 1000 <= now()) return false
    return same(parts[3], sign(parts[1] + '.' + parts[2]))
  }
  function page(res, room, error = '') {
    res.setHeader('Referrer-Policy', 'same-origin')
    res.writeHead(error ? 403 : 200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(template.replace('__ROOM__', safeRoom(room)).replace('__ERROR__', error))
  }
  async function enter(req, res) {
    if (req.headers.origin !== origin ||
        req.headers['content-type']?.split(';')[0] !== 'application/x-www-form-urlencoded')
      return res.writeHead(403).end()
    let body = ''
    for await (const chunk of req) {
      if (chunk.length + body.length > 512) return res.writeHead(413).end()
      body += chunk.toString('ascii')
    }
    const form = new URLSearchParams(body)
    const room = safeRoom(form.get('room'))
    if (!same(form.get('code') ?? '', code)) return page(res, room, '内测码不对，请核对后再试。')
    const value = (Math.floor(now() / 1000) + maxAge) + '.' + randomBytes(16).toString('base64url')
    res.setHeader('Set-Cookie', cookie + '=' + value + '.' + sign(value) +
      '; Path=/; Max-Age=' + maxAge + '; Secure; HttpOnly; SameSite=Lax')
    res.writeHead(303, { Location: room ? '/?room=' + room : '/' }).end()
  }
  return {
    verifyClient: ({ req }) => req.headers.origin === origin &&
      (req.headers['sec-websocket-protocol'] === 'pgj-screen-v1' || valid(req)),
    handle(req, res, path) {
      res.setHeader('Cache-Control', 'private, no-store')
      if (path === '/enter' && req.method === 'POST') {
        enter(req, res).catch(() => res.destroy())
        return true
      }
      if (!['GET', 'HEAD'].includes(req.method)) {
        res.writeHead(405).end()
        return true
      }
      if (['/health','/screen.html','/screen.css','/screen.js'].includes(path) || valid(req)) return false
      if (path === '/' || path === '/index.html') {
        page(res, new URLSearchParams(req.url.split('?')[1]).get('room'))
      } else res.writeHead(403).end()
      return true
    }
  }
}
