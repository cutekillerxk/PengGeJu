import { createServer } from 'node:http'
import { networkInterfaces } from 'node:os'
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { attachRooms } from './rooms.js'
import { openAccounts } from './accounts.js'
import { openSpyLibrary } from './spy-library.js'
import { makeInvite } from './invite.js'
import { makeViewer } from './viewer.js'
import { roomStore } from './room-store.js'
import { startDouzero, stopDouzero } from './bots/douzero.js'

const friends = process.argv.includes('--friends')
const playtest = process.argv.includes('--playtest')
if (playtest && (!process.send || friends || process.argv.includes('--release') ||
    !process.env.PG_DATA_DIR || process.env.HOST !== '127.0.0.1' || process.env.PORT !== '0')) {
  throw Error('请通过 scripts 中的联机测试启动临时服务')
}
const invite = friends ? makeInvite(
  JSON.parse(readFileSync(join(process.env.CREDENTIALS_DIRECTORY, 'access.json'), 'utf8')),
  readFileSync(new URL('../client/invite.html', import.meta.url), 'utf8')
) : null
const port = Number(process.env.PORT || (process.argv.includes('--release') ? 8787 : 8788))
const root = new URL(friends ? '../dist/friends/web/' : process.argv.includes('--release') ? '../dist/release/web/' :
  playtest && process.argv.includes('--check') ? '../.artifacts/check/web/' : '../web/', import.meta.url)
const games = JSON.parse(readFileSync(new URL('games.json',root),'utf8'))
const assets = new Map(['index.html','app.js','screen.html','screen.js','screen.css','assets/click.wav',...['party',...games].map(id=>'assets/'+id+(friends?'.webp':'.png'))].map(name=>[
  '/'+name, readFileSync(new URL(name,root))
]))
const addresses = Object.entries(networkInterfaces()).filter(([name]) => !/virtual|vmware|vethernet|wsl|loopback/i.test(name))
  .flatMap(([,list])=>list).filter(i=>i.family==='IPv4' && !i.internal && !i.address.startsWith('169.254.')).map(i=>i.address)
const local = process.env.LAN_IP || addresses[0]
const server = createServer((req,res) => {
  const path = req.url.split('?')[0] || '/'
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Referrer-Policy','no-referrer')
  res.setHeader('Cache-Control','no-cache')
  if (invite?.handle(req, res, path)) return
  if (path === '/health' || path === '/lan') {
    const host = req.headers.host?.split(':')[0]
    res.setHeader('Content-Type','application/json')
    res.end(JSON.stringify(path==='/health'? {ok:true} :
      {ip: ['localhost','127.0.0.1'].includes(host) && ['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress) ? local : null}))
    return
  }
  const content=assets.get(path==='/'?'/index.html':path)
  if (!content) { res.writeHead(404); res.end(); return }
  if (friends && path.startsWith('/assets/')) res.setHeader('Cache-Control','private, max-age=86400')
  res.setHeader('Content-Type', path.endsWith('.css') ? 'text/css; charset=utf-8' : path.endsWith('.js') ? 'text/javascript; charset=utf-8' : path.endsWith('.png') ? 'image/png' : path.endsWith('.webp') ? 'image/webp' : path.endsWith('.wav') ? 'audio/wav' : 'text/html; charset=utf-8')
  res.end(content)
})
if (games.includes('ddz')) {
  const ready = await startDouzero().catch(error => { console.warn(error.message); return false })
  console.log('斗地主陪练 · ' + (ready ? 'DouZero WP，三个位置已就绪' : '本地规则'))
}
const dataRoot = process.env.PG_DATA_DIR || (friends ? process.env.STATE_DIRECTORY || '/var/lib/penggeju' : '.data')
mkdirSync(dataRoot,{recursive:true,mode:0o700})
const accountFile = join(dataRoot,'accounts.sqlite')
const accounts = openAccounts(accountFile)
const library = games.includes('spy') ? openSpyLibrary(join(dataRoot,'spy-words.sqlite')) : null
const viewer = friends && process.env.PG_VIEWER_DIGEST ? makeViewer(process.env.PG_VIEWER_DIGEST, accountFile, process.env.PG_LABEL_DIGEST) : null
const closeRooms=attachRooms(server,{games,verifyClient:invite?.verifyClient,accounts,viewer,library,
  backupFile:join(dataRoot,'backup-status.json'),
  store:roomStore(join(dataRoot, 'rooms.sqlite')),
  allowSpyPractice: !process.argv.includes('--release')})
server.listen(port,friends ? '127.0.0.1' : process.env.HOST || '0.0.0.0',()=>{
  if (playtest) return process.send({type:'listening', ...server.address()})
  if (friends) return console.log('碰个局 · 好友内测服务已启动，监听本机端口 '+port)
  console.log('碰个局 · 浏览器试玩 http://127.0.0.1:'+port)
  if (local) console.log('同一 Wi-Fi 下用手机打开 http://'+local+':'+port)
})
function shutdown() {
  closeRooms()
  stopDouzero()
  server.close()
  accounts.close()
  library?.close()
}
process.once('SIGINT',shutdown)
process.once('SIGTERM',shutdown)
if (playtest) process.once('disconnect',shutdown)
