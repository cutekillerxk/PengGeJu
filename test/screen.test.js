import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once, on } from 'node:events'
import WebSocket from 'ws'
import { attachRooms } from '../server/rooms.js'
import { openAccounts } from '../server/accounts.js'
import { roomStore } from '../server/room-store.js'
import { makeInvite } from '../server/invite.js'
import { sender } from '../test-support/protocol.js'

// Real WebSocket clients. Neither changing the clock nor persisting snapshots
// ever touches the development server, users, or production room files.
async function setup(t, persistent = false) {
  let now = 1_800_000_000_000
  let http, stop
  const accounts = persistent ? openAccounts(':memory:') : null
  const db = persistent ? roomStore(':memory:') : null
  const store = db && {...db, close:db.flush}
  async function boot() {
    http = createServer()
    stop = attachRooms(http, {accounts, store, games:['poker','uno','ddz','dice','sketch'], clock:() => now})
    http.listen(0, '127.0.0.1')
    await once(http, 'listening')
  }
  async function shutdown() {
    stop()
    await new Promise(resolve => http.close(resolve))
  }
  await boot()
  t.after(async () => {
    await shutdown()
    db?.close(now)
    accounts?.close()
  })
  async function connect(screen = true) {
    const ws = new WebSocket('ws://127.0.0.1:' + http.address().port + '/ws', screen ? 'pgj-screen-v1' : [])
    await once(ws, 'open')
    const messages = on(ws, 'message', {signal:AbortSignal.timeout(10000)})
    t.after(() => messages.return())
    const send = sender(ws)
    async function read(type, matches = () => true) {
      for (;;) {
        const m = JSON.parse((await messages.next()).value[0])
        if (m.type === type && matches(m)) return m
        assert.ok(!screen && m.type === 'state', '等待 ' + type + ' 时收到 ' + JSON.stringify(m))
      }
    }
    return {ws, send, read,
      state:async () => (await read(screen ? 'screenState' : 'state')).room,
      control(action) { send({type:'screen', action}); return read('screenStatus') },
    }
  }
  async function phone(name, code) {
    const p = await connect(false)
    if (accounts) {
      p.send({type:'account', name, avatar:1})
      const {token, account} = await p.read('account')
      p.login = token
      p.uid = account.uid
    }
    p.send({type:code ? 'join' : 'create', name, avatar:1, code, gameId:'poker'})
    return Object.assign(p, await p.read('session'), {room:await p.state()})
  }
  const a = await phone('青梅')
  const b = await phone('荔枝', a.code)
  a.room = await a.state()
  async function pair() {
    const tv = await connect()
    const {code, status, expiresAt} = await a.control('open')
    assert.equal(status, 'pairing')
    assert.match(code, /^\d{6}$/)
    assert.notEqual(code, a.code)
    assert.equal(expiresAt, now + 300000)
    tv.send({type:'pair', code})
    const {token} = await tv.read('paired')
    assert.match(token, /^[\w-]{43}$/)
    const live = await a.read('screenStatus')
    assert.equal(live.status, 'live')
    assert.ok(!live.code)
    return Object.assign(tv, {code, token, room:await tv.state()})
  }
  return {a,b,connect,pair, advance:ms => { now += ms }, async restart() { await shutdown(); await boot() }}
}

test('免邀请码仅对同源大屏协议生效，普通、跨站和复合协议均不可借用', async t => {
  const origin = 'https://friends.example.test'
  const invite = makeInvite({origin,key:'ab'.repeat(32),code:'012'},'')
  const http = createServer()
  const stop = attachRooms(http, {games:['poker'],verifyClient:invite.verifyClient})
  http.listen(0,'127.0.0.1')
  await once(http,'listening')
  t.after(() => { stop(); http.close() })
  async function connect(protocol, from = origin) {
    const ws = new WebSocket('ws://127.0.0.1:' + http.address().port + '/ws', protocol, {origin:from})
    await once(ws,'open')
    return ws
  }
  await assert.rejects(connect([]),/401/)
  await assert.rejects(connect(['other','pgj-screen-v1']),/401/)
  await assert.rejects(connect('pgj-screen-v1','https://other.example.test'),/401/)
  const tv = await connect('pgj-screen-v1')
  tv.send(JSON.stringify({type:'create',gameId:'poker',name:'青梅',avatar:1}))
  const first = JSON.parse((await once(tv,'message'))[0])
  assert.equal(first.type,'error')
  assert.match(first.message,/大屏/)
})

test('大屏不占座、不创建账号、不能用房号观看，账号、座位、控制与观看协议相互隔离', async t => {
  const {a,b,connect,pair} = await setup(t, true)
  b.send({type:'screen', action:'open'})
  assert.match((await b.read('error')).message, /房主/)
  const unknown = await connect()
  for (const msg of [
    {type:'account', name:'冒名', avatar:0}, {type:'join', code:a.code}, {type:'pair', code:a.code},
  ]) {
    unknown.send(msg)
    await unknown.read('error')
  }
  unknown.send({type:'resume', code:a.code, token:a.token})
  await unknown.read('screenClosed')
  const tv = await pair()
  const {players,hostId} = tv.room
  assert.deepEqual(players.map(p => [p.name,p.seated,p.ready]), [['青梅',true,true],['荔枝',true,false]])
  assert.equal(hostId, players[0].id)
  assert.equal(tv.room.next.online, 2)
  assert.ok(!('code' in tv.room))
  for (const p of [a,b]) for (const value of [p.id,p.uid,p.login,p.token])
    assert.ok(!JSON.stringify(tv.room).includes(value))
  for (const type of ['act','react','predict','party']) {
    tv.send({type})
    assert.match((await tv.read('error')).message, /仅供观看/)
  }
  const second = await connect()
  second.send({type:'pair', code:tv.code})
  await second.read('error')
  a.send({type:'next',action:'open',serial:0,settingsVersion:0,poll:a.room.next.poll})
  const open = await tv.state()
  assert.ok(open.next.open)
  const vote = await b.state()
  b.send({type:'next',action:'vote',gameId:'uno',serial:0,settingsVersion:0,poll:vote.next.poll})
  const tally = await tv.state()
  assert.equal(tally.next.voted, 1)
  assert.equal(tally.next.choices.find(c => c.id === 'uno').votes, 1)
  assert.ok(!('mine' in tally.next))
  assert.ok(!('prediction' in tally))
  await a.control('close')
  await tv.read('screenClosed')
})

test('断线续连一次换一票，只保留一个屏幕，刷新配对码、房主转让、房间关闭均撤销旧权限', async t => {
  const {a,b,connect,pair} = await setup(t)
  const tv = await pair()
  tv.ws.close()
  const offline = await a.read('screenStatus')
  assert.equal(offline.status, 'reconnecting')
  assert.equal(offline.expiresAt - offline.now, 300000)
  const again = await connect()
  again.send({type:'resume', token:tv.token})
  const {token} = await again.read('paired')
  assert.notEqual(token, tv.token)
  assert.deepEqual(await again.state(), tv.room)
  assert.equal((await a.read('screenStatus')).status, 'live')
  const stale = await connect()
  stale.send({type:'resume', token:tv.token})
  await stale.read('screenClosed')
  const replacement = await connect()
  replacement.send({type:'resume', token})
  await again.read('screenClosed')
  await replacement.read('paired')
  await replacement.state()
  await a.read('screenStatus')
  const next = await pair()
  await replacement.read('screenClosed')
  a.send({type:'transfer',id:b.id})
  await next.read('screenClosed')
  assert.equal((await a.read('screenStatus')).status, 'off')
  assert.equal((await b.control('status')).status, 'off')
  const revoked = await connect()
  revoked.send({type:'resume', token:next.token})
  await revoked.read('screenClosed')
  const last = await connect()
  const {code} = await b.control('open')
  last.send({type:'pair', code})
  await last.read('paired')
  await last.state()
  a.send({type:'leave'})
  await a.read('left')
  await last.state()
  b.send({type:'leave'})
  await last.read('screenClosed')
})

test('仅绑定中的屏幕可退出，立即通知手机并作废续连票据', async t => {
  const {a,connect,pair} = await setup(t)
  const tv = await pair()
  const guest = await connect()
  guest.send({type:'unpair'})
  await guest.read('error')
  assert.equal((await a.control('status')).status,'live')
  tv.send({type:'unpair'})
  await tv.read('screenClosed')
  assert.equal((await a.read('screenStatus')).status,'off')
  guest.send({type:'resume',token:tv.token})
  await guest.read('screenClosed')
})

test('配对与续连在五分钟边界过期，换连接不能绕开错误码限速', async t => {
  const {a,connect,pair,advance} = await setup(t)
  const {code} = await a.control('open')
  advance(300000)
  const old = await connect()
  old.send({type:'pair',code})
  await old.read('error')
  assert.equal((await a.read('screenStatus')).status,'off')
  advance(60001)
  const open = await a.control('open')
  for (let batch=0; batch<2; batch++) {
    const bad = await connect()
    for (let i=0;i<5;i++) {
      bad.send({type:'pair',code:a.code})
      assert.match((await bad.read('error')).message,/不正确/)
    }
  }
  const limited = await connect()
  limited.send({type:'pair', code:open.code})
  assert.match((await limited.read('error')).message,/过多/)
  advance(60001)
  const tv = await pair()
  tv.ws.close()
  await a.read('screenStatus')
  advance(300000)
  const timedOut = await connect()
  timedOut.send({type:'resume',token:tv.token})
  await timedOut.read('screenClosed')
  assert.equal((await a.read('screenStatus')).status,'off')
})

test('配对信息不会随 SQLite 房间快照恢复', async t => {
  const {a,connect,pair,restart} = await setup(t,true)
  const tv = await pair()
  await restart()
  const expired = await connect()
  expired.send({type:'resume',token:tv.token})
  await expired.read('screenClosed')
  const phone = await connect(false)
  phone.send({type:'account',token:a.login})
  await phone.read('account')
  phone.send({type:'resume',code:a.code,token:a.token})
  await phone.read('session')
  assert.equal((await phone.control('status')).status,'off')
})

test('从准备、行动、结算到全屏回顾，下一局自动恢复直播，牌局中禁止开启回顾', async t => {
  const {a,b,pair} = await setup(t, true)
  const tv = await pair()
  b.send({type:'ready',ready:true})
  assert.ok((await tv.state()).players.every(p=>p.ready))
  a.send({type:'start'})
  const deal = await tv.state()
  assert.equal(deal.game.phase,'preflop')
  assert.equal(deal.game.clockMs,30000)
  assert.equal(deal.game.turnId,deal.players[0].id)
  assert.ok(!JSON.stringify(deal).includes('cards'))
  a.send({type:'screen',action:'recap'})
  assert.match((await a.read('error')).message,/结束/)
  a.send({type:'showCard',serial:deal.serial,index:0})
  const shown = await tv.state()
  assert.ok(shown.game.players[0].shownCard)
  assert.equal(shown.game.players[1].shownCard,null)
  await a.read('warning')
  a.send({type:'act',action:{type:'fold'}})
  const end = await tv.state()
  assert.equal(end.game.phase,'ended')
  assert.equal(end.partyCount,1)
  assert.deepEqual(end.game.winnerIds,[deal.players[1].id])
  assert.equal(end.ranking[0].name,'荔枝')
  assert.equal(end.ranking[0].won,1)
  assert.equal(end.recent[0].gameId,'poker')
  assert.ok(end.highlights.length)
  assert.ok(!JSON.stringify(end).includes('matchId'))
  assert.ok((await a.control('recap')).recap)
  assert.ok((await tv.state()).recap)
  a.send({type:'start'})
  assert.equal((await a.read('screenStatus')).recap,false)
  const next = await tv.state()
  assert.equal(next.recap,false)
  assert.equal(next.serial,2)
})

// Exercise the real WS boundary with the same state receipts the phone sends.
function contest(room,action,fields={}){
  return {type:'festival',action,serial:room.serial,settingsVersion:room.settingsVersion,
    revision:room.festival.revision,...fields}
}
const series={mode:'league',length:3,plan:['poker','uno','ddz']}

test('赛程控制保护旧请求和房主转让，关闭投票后保留合法赛程',async t=>{
  const {a,b,pair}=await setup(t)
  const tv=await pair()
  const open=contest(a.room,'begin',series)
  b.send(open)
  assert.match((await b.read('error')).message,/房主/)
  a.send(open)
  const ready=await a.state()
  assert.equal(ready.festival.phase,'ready')
  assert.equal((await tv.state()).festival.round,1)
  a.send(open)
  assert.match((await a.read('error')).message,/更新/)
  a.send({type:'next',action:'open',poll:ready.next.poll,serial:0,settingsVersion:ready.settingsVersion})
  assert.match((await a.read('error')).message,/赛程/)
  a.send({type:'switch',gameId:'ddz',settingsVersion:ready.settingsVersion})
  assert.match((await a.read('error')).message,/赛程/)
  a.send({type:'transfer',id:b.id})
  await tv.read('screenClosed')
  assert.equal((await a.read('screenStatus')).status,'off')
  const next=(await b.read('state',m=>m.room.hostId===b.id)).room
  assert.equal(next.festival.phase,'ready')
  const skip=contest(next,'skip')
  a.send(skip)
  assert.match((await a.read('error')).message,/房主/)
  b.send(skip)
  const row=await b.state()
  assert.deepEqual(row.festival.skipped,[1])
  assert.equal(row.gameId,'uno')
})

test('聚会大屏转发匿名互动，依序切换积分、牌局、颁奖与回顾，旧消息不覆盖手动选择',async t=>{
  const {a,b,pair}=await setup(t,true)
  const tv=await pair()
  a.send(contest(a.room,'begin',series))
  const ready=await a.state()
  await tv.state()
  b.send({type:'screen',action:'view',view:'scores'})
  assert.match((await b.read('error')).message,/房主/)
  a.send({type:'screen',action:'view',view:'awards'})
  assert.match((await a.read('error')).message,/颁奖/)
  a.send({type:'screen',action:'view',view:'scores'})
  assert.equal((await a.read('screenStatus')).view,'scores')
  assert.equal((await tv.state()).view,'scores')
  b.send({type:'ready',ready:true,settingsVersion:ready.settingsVersion})
  await a.state()
  await tv.state()
  a.send({type:'start'})
  assert.equal((await a.read('screenStatus')).view,'table')
  const deal=await tv.state()
  assert.equal(deal.view,'table')
  a.send({type:'react',kind:'flower',targetId:b.id})
  const reaction=await tv.read('screenReact')
  assert.deepEqual(reaction,{type:'screenReact',id:deal.players[0].id,targetId:deal.players[1].id,kind:'flower',serial:1})
  await a.read('react')
  a.send({type:'screen',action:'view',view:'scores'})
  assert.match((await a.read('error')).message,/结束/)
  a.send({type:'act',action:{type:'fold'}})
  const result=await a.state()
  await tv.state()
  a.send({type:'start'})
  assert.match((await a.read('error')).message,/下一轮/)
  a.send(contest(result,'finish'))
  const phone=await a.state()
  assert.equal(phone.festival.awards[0].players[0].id,b.id)
  assert.equal((await a.read('screenStatus')).view,'awards')
  const stage=await tv.state()
  assert.equal(stage.view,'awards')
  assert.equal(stage.festival.awards[0].players[0].id,deal.players[1].id)
  assert.deepEqual(stage.festival.ranking.map(p=>p.points),[9,2])
  for(const p of [a,b])for(const value of [p.id,p.uid,p.login,p.token])
    assert.ok(!JSON.stringify(stage).includes(value))
  a.send({type:'screen',action:'view',view:'recap'})
  assert.equal((await a.read('screenStatus')).view,'recap')
  assert.ok((await tv.state()).recap)
  a.send({type:'lobby'})
  assert.equal((await tv.state()).view,'recap')
  const lobby=await a.state()
  a.send(contest(lobby,'free'))
  const reset=await a.state()
  assert.equal(reset.festival.phase,'free')
  assert.equal(reset.partyCount,1)
  assert.deepEqual(reset.festival.ranking,[])
})

test('SQLite 恢复跨游戏赛程和积分，重启后结算不重入，保留德州筹码和聚会战报',async t=>{
  const {a,b,connect,restart}=await setup(t,true)
  a.send(contest(a.room,'begin',series))
  const ready=await a.state()
  b.send({type:'ready',ready:true,settingsVersion:ready.settingsVersion})
  await a.state()
  a.send({type:'start'})
  await a.state()
  a.send({type:'act',action:{type:'fold'}})
  const result=await a.state()
  assert.equal(result.festival.completed,1)
  assert.equal(result.partyCount,1)
  await restart()
  const host=await connect(false)
  host.send({type:'account',token:a.login})
  await host.read('account')
  host.send({type:'resume',code:a.code,token:a.token})
  await host.read('session')
  const restored=await host.state()
  assert.deepEqual(restored.festival.ranking,result.festival.ranking)
  assert.deepEqual(restored.game.players.map(p=>p.stack),result.game.players.map(p=>p.stack))
  assert.equal(restored.festival.phase,'between')
  assert.equal(restored.partyCount,1)
  const request=contest(restored,'advance')
  host.send(request)
  const next=await host.state()
  assert.equal(next.gameId,'uno')
  assert.equal(next.festival.round,2)
  assert.deepEqual(next.festival.ranking,result.festival.ranking)
  host.send(request)
  assert.match((await host.read('error')).message,/已更新/)
})

test('画猜真人房只传增量笔迹，重连取回完整画布，猜词与绘画共用一段时钟',async t=>{
  const {a,b,connect,pair,advance}=await setup(t)
  a.send({type:'switch',gameId:'sketch'})
  const lobby=await a.state()
  await b.state()
  a.send({type:'bots',count:1})
  assert.match((await a.read('error')).message,/真人/)
  b.send({type:'ready',ready:true,settingsVersion:lobby.settingsVersion})
  await Promise.all([a.state(),b.state()])
  a.send({type:'start'})
  const [first,viewer]=await Promise.all([a.state(),b.state()])
  const tv=await pair()
  const [player,guesser]=first.game.turnId===a.id?[a,b]:[b,a]
  const sheet=first.game.turnId===a.id?first:viewer
  assert.equal(sheet.game.choices.length,3)
  assert.ok(!tv.room.game.choices)
  player.send({type:'act',action:{type:'choose',index:0,round:1}})
  const [artist,guest,screen]=await Promise.all([player.state(),guesser.state(),tv.state()])
  assert.ok(artist.game.word&&!guest.game.word&&!screen.game.word)
  for(let base=0;base<12;base++){
    const chunk=base?'ABC':'~AAAA'
    advance(180)
    player.send({type:'act',action:{type:'ink',round:1,base,chunk}})
    for(const p of [player,guesser,tv]){
      const msg=await p.read('sketchInk')
      assert.deepEqual(msg,{type:'sketchInk',match:artist.serial,round:1,rev:base+1,chunk})
    }
  }
  const replacement=await connect()
  replacement.send({type:'resume',token:tv.token})
  await replacement.read('paired')
  assert.equal((await a.read('screenStatus')).status,'live')
  const restored=await replacement.state()
  assert.equal(restored.game.ink,'~AAAA'+'ABC'.repeat(11))
  assert.equal(restored.game.deadline,screen.game.deadline)
  assert.equal(restored.game.clockMs,60000)
  assert.ok(!restored.game.word&&!restored.game.choices)
  player.send({type:'act',action:{type:'undo',round:1,base:12}})
  const [undo,,erased]=await Promise.all([player.state(),guesser.state(),replacement.state()])
  assert.equal(erased.game.ink,'')
  assert.equal(undo.game.decision,guest.game.decision)
  player.send({type:'act',action:{type:'ink',round:1,base:13,chunk:'~AAAA'}})
  for(const p of [player,guesser,replacement])await p.read('sketchInk')
  guesser.send({type:'act',action:{type:'guess',round:1,text:artist.game.word}})
  const revealed=await replacement.state()
  assert.equal(revealed.game.phase,'result')
  assert.equal(revealed.game.word,artist.game.word)
})
