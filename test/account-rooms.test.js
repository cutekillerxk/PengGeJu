import test from 'node:test'
import assert from 'node:assert/strict'
import { once, on } from 'node:events'
import { createServer } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import WebSocket from 'ws'
import { openAccounts } from '../server/accounts.js'
import { attachRooms } from '../server/rooms.js'
import { roomStore } from '../server/room-store.js'
import { sender } from '../test-support/protocol.js'

// The real socket and account store share a fixture. Only the game clock is fake.
async function fixture(t, { snapshots = false } = {}) {
  let now = 1_800_000_000_000
  const dir = snapshots ? mkdtempSync(join(tmpdir(), 'penggeju-room-')) : null
  let accounts, server, stop, store
  async function boot() {
    accounts = openAccounts(dir ? join(dir, 'accounts.sqlite') : ':memory:')
    store = dir ? roomStore(join(dir, 'rooms.sqlite')) : null
    server = createServer()
    stop = attachRooms(server, { accounts, store, clock: () => now })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
  }
  async function shutdown() {
    stop?.()
    if (server?.listening) await new Promise(resolve => server.close(resolve))
    accounts?.close()
    accounts = stop = store = null
  }
  async function restart(elapsed) {
    await shutdown()
    now += elapsed
    await boot()
  }
  t.after(async () => {
    await shutdown()
    if (dir) rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  })
  await boot()

  async function connect() {
    const socket = new WebSocket('ws://127.0.0.1:' + server.address().port + '/ws')
    const frames = on(socket, 'message', { signal: AbortSignal.timeout(10000) })
    t.after(() => frames.return())
    await once(socket, 'open')
    const send = sender(socket)
    async function take(type, matches = () => true) {
      for (;;) {
        const msg = JSON.parse((await frames.next()).value[0].toString())
        if (msg.type === type && matches(msg)) return msg
        // Another seat may have acted while this client wasn't reading.
        assert.equal(msg.type, 'state', '等待 ' + type + ' 时收到 ' + (msg.message || msg.type))
      }
    }
    const state = async (matches = () => true) => (await take('state', m => matches(m.room))).room
    return { socket, send, take, state, act: action => send({ type: 'act', action }) }
  }

  async function login(name, enter) {
    const client = await connect()
    client.send({ type: 'account', name, avatar: 2 })
    if (enter) client.send(enter) // The app may send the two frames back to back.
    const { account, token } = await client.take('account')
    assert.ok(account.uid && token)
    assert.equal(account.name, name)
    assert.equal(account.avatar, 2)
    return { ...client, uid: account.uid, credential: token }
  }

  async function start(gameId, count, uno) {
    const players = []
    for (let i = 0; i < count; i++) {
      const p = await login('队员' + i, i ? { type: 'join', code: players[0].code } : { type: 'create', gameId })
      const { id, code, token } = await p.take('session')
      Object.assign(p, { id, code, seatToken: token })
      let lobby = await p.state()
      if (i === 0 && uno) {
        p.send({ type: 'settings', uno })
        lobby = await p.state(r => r.uno.timed)
      }
      if (i) p.send({ type: 'ready', ready: true, settingsVersion: lobby.settingsVersion })
      players.push(p)
    }
    const host = players[0]
    await host.state(r => r.players.length === count && r.players.every(p => p.ready))
    host.send({ type: 'start' })
    for (const p of players) p.game = (await p.state(r => r.game)).game
    return players
  }

  function check(player, ...rows) {
    const account = accounts.read(player.uid)
    assert.equal(account.recent.length, rows.reduce((sum, r) => sum + r.played, 0))
    for (const expected of rows) {
      const row = account.stats.find(r => r.gameId === expected.gameId && r.mode === expected.mode)
      assert.ok(row, expected.gameId + ' 缺少 ' + expected.mode + ' 战绩')
      for (const key of ['played', 'won', 'score']) assert.equal(row[key], expected[key], key)
    }
    assert.equal(account.stats.filter(r => r.played).length, rows.length)
  }
  function snapshot() {
    store.flush(now)
    return store.load(now, 300_000)
  }
  function failNextRecord() {
    const write = accounts.record
    accounts.record = () => {
      accounts.record = write
      throw Error('模拟临时锁库')
    }
  }
  function stopAfterFinalSnapshot() {
    const mark = store.mark
    store.mark = room => { if(!room.scored)mark(room) }
  }
  return { connect, login, start, check, restart, snapshot, failNextRecord, stopAfterFinalSnapshot, advance: ms => { now += ms } }
}

const result = (gameId, score, mode = 'friends', played = 1, won = Number(score > 0)) =>
  ({ gameId, mode, played, won, score })

test('成长外观仅账号本人可管理，伪造等级和称号无效，进房只广播已选择的公开信息', async t=>{
  const {login}=await fixture(t)
  const host=await login('主持')
  for (const look of [{xp:999},{frame:'orbit'},{title:'prophet'},{title:'<script>'}]) {
    host.send({type:'updateProfile',look})
    assert.match((await host.take('error')).message,/解锁/)
  }
  host.send({type:'updateProfile',look:{title:'debut',frame:'leaf',theme:'sea'}})
  const own=(await host.take('account')).account
  assert.equal(own.growth.level,1)
  assert.equal(own.growth.look.theme,'sea')
  const {code}=await createSpyRoom(host)
  const guest=await login('另一位',{type:'join',code,flair:{title:'伪造',frame:'sun'}})
  await guest.take('session')
  const view=await guest.state()
  assert.deepEqual(view.players[0].flair,{title:'初来乍到',frame:'leaf'})
  assert.equal(view.players[1].flair,undefined)
  for(const p of view.players){
    assert.ok(!('uid' in p) && !('growth' in p) && !('xp' in p) && !('theme' in p))
  }
  host.send({type:'updateProfile',look:{title:''}})
  assert.match((await host.take('error')).message,/退出房间/)
})

test('房间内非房主也能切换自己的已解锁主题，其他玩家的外观与资料不受影响', async t => {
  const { login, connect } = await fixture(t)
  const host = await login('主持')
  const { code } = await createSpyRoom(host)
  const guest = await login('青杏')
  guest.send({ type: 'updateProfile', look: { title: 'debut', frame: 'leaf' } })
  const prior = (await guest.take('account')).account.growth.look
  guest.send({ type: 'join', code })
  await guest.take('session')
  const lobby = await guest.state()
  for (const theme of ['night', '', 'arcade']) {
    guest.send({ type: 'updateProfile', uid: host.uid, look: { theme } })
    const { account, token } = await guest.take('account')
    assert.equal(token, undefined)
    assert.equal(account.uid, guest.uid)
    assert.deepEqual(account.growth.look, { ...prior, theme })
  }
  host.send({ type: 'getAccount' })
  const owner = (await host.take('account')).account
  assert.equal(owner.uid, host.uid)
  assert.equal(owner.growth.look.theme, '')
  guest.send({ type: 'ready', ready: true, settingsVersion: lobby.settingsVersion })
  const visible = await host.state(r => r.players[1]?.ready)
  assert.equal(visible.settingsVersion, lobby.settingsVersion)
  assert.deepEqual(visible.players[1].flair, { title: '初来乍到', frame: 'leaf' })
  assert.ok(!('theme' in visible.players[1]) && !('growth' in visible.players[1]))
  const phone = await connect()
  phone.send({ type: 'account', token: guest.credential })
  assert.equal((await phone.take('account')).account.growth.look.theme, 'arcade')
})

test('对局中仅允许单独更新个人主题，拒绝锁定主题和夹带的昵称、头像或其他装扮', async t => {
  const { start } = await fixture(t)
  const [host, guest] = await start('poker', 2)
  guest.send({ type: 'updateProfile', look: { theme: 'night' } })
  const saved = (await guest.take('account')).account
  assert.equal(saved.growth.look.theme, 'night')
  for (const patch of [
    { name: '改名' }, { avatar: 3 }, { look: { frame: 'leaf' } },
    { look: { theme: 'sea', frame: 'leaf' } }, { look: { theme: 'sea', title: 'debut' } },
    { look: { theme: 'sea', back: '' } }, { look: { theme: 'sea', fx: '' } },
    { name: '改名', look: { theme: 'sea' } }, { avatar: 3, look: { theme: 'sea' } },
    { look: { theme: 'lilac' } }, { look: { theme: 'unknown' } }, { look: { theme: 42 } },
  ]) {
    guest.send({ type: 'updateProfile', ...patch })
    assert.match((await guest.take('error')).message, /退出房间|解锁/)
  }
  guest.send({ type: 'getAccount' })
  assert.deepEqual((await guest.take('account')).account, saved)
  host.act({ type: 'fold' })
  const ended = await host.state(r => r.game.phase === 'ended')
  assert.equal(ended.players[1].name, saved.name)
  assert.equal(ended.players[1].avatar, saved.avatar)
})

async function createSpyRoom(client) {
  client.send({ type: 'create', gameId: 'spy' })
  const session = await client.take('session')
  await client.state()
  return session
}

async function readPack(client, packId) {
  client.send({ type: 'spyRead', packId })
  return (await client.take('spyPack')).pack
}

async function selectPack(client, packId, settingsVersion = 0) {
  client.send({ type: 'spySettings', theme: '', packId, settingsVersion })
  await client.take('spyApplied')
  const room = await client.state()
  assert.equal(room.spySettings.packId, packId)
  assert.ok(!('level' in room.spySettings))
  return room.settingsVersion
}

test('卧底词库能保存并私信回读超过 4096 字节的百对中文词，其他账号不能代读或改写', async t => {
  const { login } = await fixture(t)
  const owner = await login('青杏')
  const { code } = await createSpyRoom(owner)
  const guest = await login('白桃', { type: 'join', code })
  await guest.take('session')
  await guest.state()
  const times = ['春日', '夏夜', '秋晨', '冬夜', '初春', '盛夏', '深秋', '寒冬', '拂晓', '黄昏']
  const places = ['山顶', '湖边', '林间', '河畔', '草地', '田野', '海边', '村口', '街角', '庭院']
  const pairs = times.flatMap(time => places.map(place => [time + place + '的蒲公英', time + place + '的向日葵']))
  const request = { type: 'spySave', name: '四季花园', pairs }
  assert.equal(pairs.length, 100)
  assert.ok(Buffer.byteLength(JSON.stringify(request)) > 4096)
  owner.send(request)
  const { saved, catalog } = await owner.take('spyCatalog')
  assert.ok(saved)
  assert.deepEqual(catalog.packs, [{ id: saved, name: request.name, count: 100 }])
  const pack = await readPack(owner, saved)
  assert.ok(pack.revision)
  assert.deepEqual(pack, { id: saved, name: request.name, pairs, revision: pack.revision })
  // A private response broadcast to the table would precede this error.
  guest.send({ type: 'spyRead', packId: saved })
  assert.match((await guest.take('error')).message, /房主/)
  guest.send({ type: 'leave' })
  await guest.take('left')
  await createSpyRoom(guest)
  guest.send({ type: 'spyCatalog' })
  assert.deepEqual((await guest.take('spyCatalog')).catalog.packs, [])
  for (const action of [
    { type: 'spyRead' },
    { type: 'spySettings', theme: '', level: 3, settingsVersion: 0 },
    { type: 'spySave', revision: pack.revision, name: '擅自修改', pairs: [['汽船', '快艇']] },
    { type: 'spyRemove' },
  ]) {
    guest.send({ ...action, packId: saved, uid: owner.uid })
    await guest.take('error')
  }
  assert.deepEqual(await readPack(owner, saved), pack)
})

test('同账号多设备共享卧底词库，禁止改删其他房间在用的包，旧版本不能覆盖新修改', async t => {
  const { login, connect } = await fixture(t)
  const owner = await login('芋圆')
  const first = await createSpyRoom(owner)
  owner.send({ type: 'spySave', name: '早餐铺', pairs: [['豆花', '布丁']] })
  const { saved: packId } = await owner.take('spyCatalog')
  const original = await readPack(owner, packId)
  const other = await connect()
  other.send({ type: 'account', token: owner.credential })
  assert.equal((await other.take('account')).account.uid, owner.uid)
  const second = await createSpyRoom(other)
  assert.notEqual(second.id, first.id)
  assert.notEqual(second.code, first.code)
  assert.deepEqual(await readPack(other, packId), original)
  const update = {
    type: 'spySave', packId, revision: original.revision, name: '甜品铺', pairs: [['奶冻', '布丁'], ['冰沙', '刨冰']],
  }
  const version = await selectPack(owner, packId)
  for (const request of [{ type: 'spyRemove', packId }, update]) {
    other.send(request)
    assert.match((await other.take('error')).message, /使用/)
  }
  await selectPack(owner, '', version)
  assert.deepEqual(await readPack(owner, packId), original)
  const activeVersion = await selectPack(other, packId)
  const member = await login('同桌', { type: 'join', code: second.code })
  await member.take('session')
  await member.state()
  member.send({ type: 'ready', ready: true, settingsVersion: activeVersion })
  await other.state(r => r.players[1]?.ready)
  other.send(update)
  const reply = await other.take('spyCatalog')
  assert.equal(reply.saved, packId)
  assert.equal(reply.active, true)
  const changed = await member.state(r => r.settingsVersion === activeVersion + 1)
  assert.equal(changed.players[1].ready, false)
  assert.equal(changed.spySettings.count, 2)
  assert.ok(!('level' in changed.spySettings))
  assert.ok(!JSON.stringify(changed).includes(update.name))
  const edited = await readPack(owner, packId)
  assert.notEqual(edited.revision, original.revision)
  assert.equal(edited.name, update.name)
  assert.deepEqual(edited.pairs, update.pairs)
  await selectPack(other, '', changed.settingsVersion)
  owner.send({ ...update, name: '旧版本修改' })
  assert.match((await owner.take('error')).message, /版本/)
  assert.deepEqual(await readPack(other, packId), edited)
})

test('同一账号换新房和新座位仍可选用自己的词库与新队友随机开局', async t => {
  const { login, advance } = await fixture(t)
  const host = await login('房主')
  const pairs = [['小提琴', '大提琴'], ['风铃', '铃铛']]
  const seats = new Set()
  const draws = []
  let packId
  for (let i = 0; i < 6; i++) {
    const { code, id } = await createSpyRoom(host)
    seats.add(id)
    if (i === 0) {
      host.send({ type: 'spySave', name: '乐器', pairs })
      packId = (await host.take('spyCatalog')).saved
      assert.ok(packId)
    }
    const settingsVersion = await selectPack(host, packId)
    const players = [host]
    for (const name of ['甲', '乙']) {
      const friend = await login(name, { type: 'join', code })
      await friend.take('session')
      await friend.state()
      friend.send({ type: 'ready', ready: true, settingsVersion })
      players.push(friend)
    }
    await host.state(r => r.players.length === 3 && r.players.every(p => p.ready))
    host.send({ type: 'start', settingsVersion })
    const rooms = await Promise.all(players.map(p => p.state(r => r.game?.phase === 'reveal')))
    const words = new Set(rooms.map(r => r.game.word))
    const draw = pairs.findIndex(([a, b]) => words.has(a) && words.has(b))
    assert.notEqual(draw, -1)
    assert.equal(words.size, 2)
    draws.push(draw)
    host.send({ type: 'leave' })
    await host.take('left')
    advance(1000)
  }
  assert.equal(seats.size, draws.length)
})

test('卧底测试桌从确认、文字线索走到匿名投票和结算，只写入本人的陪练战绩', async t=>{
  const {login,advance,check}=await fixture(t)
  const host=await login('卧底测试员',{type:'create',gameId:'spy',practice:true})
  const {id}=await host.take('session')
  await host.state()
  host.send({type:'lobby'})
  await host.state(r=>!r.game)
  host.send({type:'bots',count:2})
  await host.state(r=>r.players.length===3)
  host.send({type:'start'})
  let g=(await host.state(r=>r.game?.phase==='reveal')).game
  assert.equal(g.practice,true)
  host.act({type:'confirm'})
  g=(await host.state()).game
  const word=g.word
  let voted=false
  for(let n=0;g.phase!=='ended';n++){
    assert.ok(n<26)
    const me=g.players.find(p=>p.id===id)
    assert.equal(g.word,word)
    assert.ok(g.players.every(p=>p.role===null&&!('word' in p)&&!('targetId' in p)))
    assert.ok(!g.spyWord && !g.civilianWord)
    if(g.phase==='speak'&&g.turnId===id){
      host.act({type:'clue',text:'冒充机器人'})
      await host.take('error')
      host.act({type:'done'})
    }else if(g.phase==='vote'&&!me.voted){
      assert.equal(g.clues.filter(c=>!c.tiebreak).length,2)
      assert.ok(g.clues.every(c=>c.id!==id&&c.text.trim()&&!c.text.includes(word)))
      host.act({type:'vote',targetId:g.candidateIds.find(pid=>pid!==id)})
      voted=true
    }else{
      advance(g.spoken?3800:650)
    }
    g=(await host.state()).game
  }
  assert.ok(voted)
  assert.ok(g.clues.every(c=>!c.text.includes(g.spyWord)&&!c.text.includes(g.civilianWord)))
  check(host,result('spy',Number(g.winnerIds.includes(id)),'practice'))
  host.send({type:'start'})
  const next=(await host.state(r=>r.game?.phase==='reveal')).game
  assert.deepEqual(next.clues,[])
  assert.equal(next.spoken,false)
  assert.ok(next.players.every(p=>!p.voted&&!p.confirmed))
})

test('启用账号后仅按本人资料入座，账号与座位凭据隔离，房间外才可改资料', async t => {
  const { connect, login } = await fixture(t)
  const anon = await connect()
  const create = { type: 'create', gameId: 'poker', name: '冒名', avatar: 6 }
  anon.send(create)
  await anon.take('error')
  const host = await login('小桃', create)
  const { code, token, id } = await host.take('session')
  assert.notEqual(token, host.credential)
  const room = await host.state()
  assert.equal(room.players[0].name, '小桃')
  assert.equal(room.players[0].avatar, 2)
  assert.ok(!JSON.stringify(room).includes(host.credential))
  assert.ok(!('uid' in room.players[0]) && !('token' in room.players[0]))
  const update = { type: 'updateProfile', name: '青柠', avatar: 5 }
  host.send(update)
  await host.take('error')

  const other = await login('朋友')
  other.send({ type: 'resume', code, token })
  await other.take('error')
  const back = await connect()
  back.send({ type: 'account', token: host.credential, name: '不应覆盖', avatar: 7 })
  back.send({ type: 'join', code, name: '另一席', avatar: 3 })
  const restored = await back.take('account')
  assert.equal(restored.account.uid, host.uid)
  assert.equal(restored.account.name, '小桃')
  assert.equal(restored.token, undefined)
  assert.match((await back.take('error')).message, /账号/)
  back.send({ type: 'resume', code, token })
  assert.equal((await back.take('session')).id, id)
  assert.equal((await host.take('left')).reason, 'replaced')
  back.send({ type: 'leave' })
  await back.take('left')
  back.send(update)
  const updated = await back.take('account')
  assert.equal(updated.token, undefined)
  assert.equal(updated.account.name, '青柠')
  assert.equal(updated.account.avatar, 5)
  back.send({ type: 'getAccount' })
  const read = await back.take('account')
  assert.equal(read.token, undefined)
  assert.deepEqual(read.account, updated.account)
  back.send({ type: 'updateProfile', name: '白桃' })
  back.send({ type: 'updateProfile', avatar: 7 })
  await back.take('account')
  const after = await back.take('account')
  assert.equal(after.account.name, '白桃')
  assert.equal(after.account.avatar, 7)
  back.send({ type: 'updateProfile', name: '机·伪装', uid: other.uid })
  await back.take('error')
  back.send({ type: 'getAccount', uid: other.uid })
  assert.deepEqual((await back.take('account')).account,after.account)
})

test('恢复码仅用一次，新设备凭独立凭据登录同一账号', async t => {
  const { login, connect } = await fixture(t)
  const owner = await login('蓝莓')
  owner.send({ type: 'issueKey' })
  const { key } = await owner.take('recoveryKey')
  const device = await login('橙子')
  device.send({ type: 'recoverAccount', key })
  const restored = await device.take('account')
  assert.equal(restored.account.uid, owner.uid)
  assert.ok(restored.token && restored.token !== owner.credential)
  const back = await connect()
  back.send({ type: 'recoverAccount', key })
  await back.take('error')
  back.send({ type: 'account', token: key })
  assert.equal((await back.take('error')).reason, 'invalidAccount')
  back.send({ type: 'account', token: restored.token })
  assert.equal((await back.take('account')).account.uid, owner.uid)
})

test('德州按每手净额结算，旁观、结束后重连和中止新局不重复记账', async t => {
  const { start, login, connect, check } = await fixture(t)
  const [host, guest] = await start('poker', 2)
  const observer = await login('观众', { type: 'join', code: host.code })
  await observer.take('session')
  assert.equal((await observer.state()).players.at(-1).playing, false)
  host.act({ type: 'fold' })
  const end = await guest.state(r => r.game?.phase === 'ended')
  assert.deepEqual(end.players.map(p => p.score), [-10, 10, 0])
  check(host, result('poker', -10))
  check(guest, result('poker', 10))
  check(observer)

  host.socket.close()
  await guest.state(r => !r.players[0].online)
  const back = await connect()
  back.send({ type: 'account', token: host.credential, name: '队员0', avatar: 2 })
  back.send({ type: 'resume', code: host.code, token: host.seatToken })
  const { account } = await back.take('account')
  assert.equal(account.recent.length, 1)
  assert.equal((await back.take('session')).id, host.id)
  assert.equal((await back.state()).game.phase, 'ended')
  observer.send({ type: 'leave' })
  await back.state(r => r.players.length === 2)
  back.send({ type: 'start' })
  await back.state(r => r.game?.handNumber === 2)
  await guest.state(r => r.game?.handNumber === 2 && r.game.turnId === guest.id)
  guest.act({ type: 'fold' })
  await back.state(r => r.game?.phase === 'ended')
  back.send({ type: 'start' })
  await back.state(r => r.game?.handNumber === 3)
  back.send({ type: 'lobby' })
  await back.state(r => !r.game)
  back.send({ type: 'switch', gameId: 'uno' })
  await back.state(r => r.gameId === 'uno')
  back.send({ type: 'switch', gameId: 'poker' })
  await back.state(r => r.gameId === 'poker')
  for (const p of [host, guest]) check(p, result('poker', 0, 'friends', 2, 1))
  check(observer)
})

test('小盲临时掉线后由超时弃牌结算，原账号仍记一负，留桌者净赢小盲', async t => {
  const { start, check, advance } = await fixture(t)
  const [host, guest] = await start('poker', 2)
  host.socket.close()
  await guest.state(r => r.players.length === 2 && !r.players[0].online)
  check(host)
  advance(31000)
  await guest.state(r => r.game?.phase === 'ended')
  check(host, result('poker', -10))
  check(guest, result('poker', 10))
  assert.equal(guest.game.players.length, 2)
})

test('未完成的单人陪练解散不记，手动加机器人和纯好友局分开记', async t => {
  const { login, check } = await fixture(t)
  const host = await login('小熊', { type: 'create', gameId: 'poker', practice: true })
  await host.take('session')
  assert.equal((await host.state()).game.phase, 'preflop')
  host.send({ type: 'leave' })
  await host.take('left')
  check(host)
  host.send({ type: 'create', gameId: 'poker' })
  const { code } = await host.take('session')
  host.send({ type: 'bots', count: 1 })
  await host.state(r => r.players.some(p => p.bot))
  host.send({ type: 'start' })
  await host.state(r => r.game)
  host.act({ type: 'fold' })
  await host.state(r => r.game?.phase === 'ended')
  check(host, result('poker', -10, 'practice'))
  host.send({ type: 'lobby' })
  host.send({ type: 'bots', count: 0 })
  await host.state(r => !r.game && r.players.length === 1)
  const friend = await login('小猫', { type: 'join', code })
  await friend.take('session')
  friend.send({ type: 'ready', ready: true })
  await host.state(r => r.players[1]?.ready)
  host.send({ type: 'start' })
  await host.state(r => r.game?.handNumber === 2)
  await friend.state(r => r.game?.handNumber === 2)
  friend.act({ type: 'fold' })
  await host.state(r => r.game?.phase === 'ended')
  check(host, result('poker', -10, 'practice'), result('poker', 10))
  check(friend, result('poker', -10))
})

test('卧底投票超时按已投票结算，提前淘汰的平民也随队获胜', async t => {
  const { start, check, advance } = await fixture(t)
  const players = await start('spy', 4)
  const host = players[0]
  const spy = players.find(p => players.filter(q => q.game.word === p.game.word).length === 1)
  const [out, voter] = players.filter(p => p !== spy)
  const sync = async matches => (await Promise.all(players.map(p => p.state(matches))))[0].game
  for (const p of players) p.act({ type: 'confirm' })
  for (const target of [out, spy]) {
    let game = await sync(r => r.game?.phase === 'speak')
    for (const id of game.candidateIds) {
      assert.equal(game.turnId, id)
      players.find(p => p.id === id).act({ type: 'done' })
      game = await sync(r => r.game.decision > game.decision)
    }
    assert.equal(game.phase, 'vote')
    voter.act({ type: 'vote', targetId: target.id })
    await sync(r => r.game.players.some(p => p.voted))
    advance(31000)
  }
  const end = await host.state(r => r.game?.phase === 'ended')
  assert.equal(end.game.winner, 'civilian')
  assert.equal(end.game.players.find(p => p.id === out.id).alive, false)
  for (const p of players) check(p, result('spy', Number(p !== spy)))
})

test('限时 UNO 按名次累计胜局，剩牌分不直接计入个人战绩', async t => {
  const { start, check, advance } = await fixture(t)
  const players = await start('uno', 3, { mode: 'classic', timed: true, challenge: false })
  const [host] = players
  if (host.game.phase === 'color') {
    const actor = players.find(p => p.id === host.game.turnId)
    actor.act({ type: 'color', color: 'red', seq: host.game.seq })
    await host.state(r => r.game.phase === 'play')
  }
  advance(301000)
  const { game } = await host.state(r => r.game.phase === 'ended')
  assert.equal(game.endReason, 'time')
  const best = Math.min(...game.players.map(p => p.score))
  for (const p of players) {
    const seat = game.players.find(q => q.id === p.id)
    check(p, result('uno', Number(seat.score === best)))
  }
})

test('斗地主春天，地主与两位农民分别记入实际倍数对应的净分', async t => {
  const { start, check } = await fixture(t)
  const players = await start('ddz', 3)
  const landlord = players.find(p => p.id === p.game.turnId)
  let game = landlord.game
  // The first bidder wins uncontested. Playing singles and passing twice
  // per trick forces a spring independently of the shuffled cards.
  while (game.phase !== 'ended') {
    const actor = players.find(p => p.id === game.turnId)
    const action = game.phase === 'bid' ? { type: 'bid', score: 3 }
      : actor === landlord ? { type: 'play', ids: [game.hand[0].id] } : { type: 'pass' }
    actor.act({ ...action, seq: game.seq })
    const states = await Promise.all(players.map(p => p.state(r => r.game.seq > game.seq)))
    game = states[players.indexOf(landlord)].game
  }
  assert.equal(game.spring, '春天')
  for (const p of players) check(p, result('ddz', p === landlord ? 12 : -6))
})

test('重启续局保留手牌、剩余时间和战报，换游戏后仍可回顾，其他账号不能顶替或跨房查阅', async t => {
  const { start, connect, login, check, restart, snapshot, advance } = await fixture(t, { snapshots: true })
  const [host, guest] = await start('poker', 2)
  const { code } = host
  const cards = (g, p) => g.players.find(q => q.id === p.id).cards
  async function resume(p) {
    const client = await connect()
    client.send({ type: 'account', token: p.credential })
    assert.equal((await client.take('account')).account.uid, p.uid)
    client.send({ type: 'resume', code, token: p.seatToken })
    assert.equal((await client.take('session')).id, p.id)
    const room = await client.state()
    return { ...client, room, id: p.id }
  }
  async function report(client) {
    client.send({ type: 'party' })
    return (await client.take('party')).report
  }
  function checkPublic(value) {
    const json = JSON.stringify(value)
    assert.doesNotMatch(json, /"(uid|uids|token|tokenHash|partyData|cards|deck|hand|seats)"\s*:/)
    for (const p of [host, guest]) {
      for (const secret of [p.credential, p.seatToken, p.uid]) assert.ok(!json.includes(JSON.stringify(secret)))
    }
  }

  host.act({ type: 'call' })
  const before = await guest.state(r => r.game.turnId === guest.id)
  guest.act({ type: 'check' })
  const flop = await host.state(r => r.game.phase === 'flop')
  assert.equal(flop.game.turnId, guest.id)
  assert.deepEqual(cards(flop.game, guest), [])
  assert.equal(flop.partyCount, 0)
  const [saved] = snapshot()
  for (const p of saved.players) {
    assert.ok(p.tokenHash)
    assert.ok(!('token' in p) && !('client' in p))
  }
  assert.equal(saved.game.phase, 'flop')
  const outsider = await login('访客')
  outsider.send({ type: 'party' })
  await outsider.take('error')

  await restart(65000)
  const other = await login('新访客')
  other.send({ type:'join',code })
  assert.match((await other.take('error')).message,/恢复中/)
  other.send({ type: 'resume', code, token: host.seatToken })
  assert.equal((await other.take('error')).reason, 'expired')
  const a = await resume(host)
  const b = await resume(guest)
  assert.equal(a.room.game.deadline, flop.game.deadline + 65000)
  assert.equal(b.room.game.deadline, a.room.game.deadline)
  assert.equal(a.room.game.decision, flop.game.decision)
  assert.deepEqual(a.room.game.board, flop.game.board)
  assert.deepEqual(cards(a.room.game, host), cards(flop.game, host))
  assert.deepEqual(cards(b.room.game, guest), cards(before.game, guest))
  assert.deepEqual(cards(a.room.game, guest), [])
  assert.deepEqual(cards(b.room.game, host), [])
  assert.deepEqual((await report(a)).recent, [])
  b.act({ type: 'raise', amount: 60 })
  await a.state(r => r.game.turnId === host.id)
  a.act({ type: 'fold' })
  const ended = await b.state(r => r.game.phase === 'ended')
  assert.equal(ended.partyCount, 1)
  assert.deepEqual(cards(ended.game, host), [])
  assert.deepEqual(ended.players.map(p => p.score), [-20, 20])
  const first = await report(b)
  checkPublic(first)
  assert.equal(first.mvpId, guest.id)
  const { matchId } = first.recent[0]
  assert.notEqual(matchId, saved.match.id)
  other.send({ type: 'create', gameId: 'poker' })
  await other.take('session')
  await other.state()
  other.send({ type: 'recap', matchId, code })
  await other.take('error')

  // The ended marker must retain its reference to the same game across a
  // second restart. Re-broadcasting is not a second account or room result.
  await restart(500)
  const x = await resume(host)
  const y = await resume(guest)
  assert.deepEqual(await report(x), first)
  assert.deepEqual(x.room.players.map(p => p.score), [-20, 20])
  check(host, result('poker', -20))
  check(guest, result('poker', 20))
  x.send({ type: 'lobby' })
  await x.state(r => !r.game)
  x.send({ type: 'switch', gameId: 'uno' })
  const lobby = await x.state(r => r.gameId === 'uno')
  const uno = { mode: 'classic', timed: true, challenge: false }
  x.send({ type: 'settings', uno, settingsVersion: lobby.settingsVersion })
  const updated = await y.state(r => r.uno.timed)
  y.send({ type: 'ready', ready: true, settingsVersion: updated.settingsVersion })
  await x.state(r => r.uno.timed && r.players.every(p => p.ready))
  x.send({ type: 'start' })
  const [state] = await Promise.all([x, y].map(p => p.state(r => r.gameId === 'uno' && r.game)))
  if (state.game.phase === 'color') {
    const actor = state.game.turnId === x.id ? x : y
    actor.act({ type: 'color', color: 'red', seq: state.game.seq })
    await x.state(r => r.game.phase === 'play')
  }
  assert.deepEqual(await report(y), first)
  advance(301000)
  const finished = await x.state(r => r.game?.phase === 'ended')
  assert.equal(finished.partyCount, 2)
  const second = await report(x)
  assert.deepEqual(second.recent.map(r => r.gameId), ['uno', 'poker'])
  assert.deepEqual(second.recent[1], first.recent[0])
  assert.ok(second.players.every(p => p.played === 2 && p.stats.length === 2))
  y.send({ type: 'recap', matchId })
  const { recap } = await y.take('recap')
  checkPublic(recap)
  assert.deepEqual(recap.players.map(p => p.change), [-20, 20])
  assert.equal(recap.events.filter(e => e.text.includes('翻牌')).length, 1)
  assert.equal(recap.events.filter(e => e.text.includes('弃牌')).length, 1)

  await restart(301000)
  const lost = await connect()
  lost.send({ type: 'account', token: host.credential })
  assert.equal((await lost.take('account')).account.recent.length, 2)
  lost.send({ type: 'resume', code, token: host.seatToken })
  assert.equal((await lost.take('error')).reason, 'expired')
  assert.equal(snapshot().length, 0)
})

test('首次写库失败时战报立即可读，解散房间再重启也按原时间自动补记一次', async t => {
  const { start, connect, check, restart, snapshot, failNextRecord } = await fixture(t, { snapshots: true })
  const [host, guest] = await start('poker', 2)
  failNextRecord()
  host.act({ type: 'fold' })
  for (const p of [host, guest]) {
    assert.match((await p.take('error')).message, /补记/)
    const end = await p.state(r => r.game.phase === 'ended')
    assert.equal(end.partyCount, 1)
    assert.deepEqual(end.players.map(q => q.score), [-10, 10])
    check(p)
  }
  guest.send({ type: 'party' })
  const { report } = await guest.take('party')
  assert.equal(report.total, 1)
  assert.equal(report.mvpId, guest.id)
  for (const p of [host, guest]) {
    p.send({ type: 'leave' })
    await p.take('left')
  }
  await restart(2500)
  assert.equal(snapshot().length, 0)
  const back = await connect()
  back.send({ type: 'account', token: host.credential })
  let { account } = await back.take('account')
  // Allow the real 250 ms maintenance timer to replay the durable queue.
  for (let tries = 0; !account.recent.length && tries < 15; tries++) {
    await sleep(100)
    back.send({ type: 'getAccount' })
    account = (await back.take('account')).account
  }
  assert.equal(account.recent.length, 1)
  assert.equal(account.recent[0].at, report.recent[0].at)
  await restart(3000)
  check(host, result('poker', -10))
  check(guest, result('poker', 10))
})

test('结算后仅留写账号前的最后一帧，重启也不能重打已入账的牌局',async t=>{
  const {start,snapshot,check,restart,stopAfterFinalSnapshot,connect}=await fixture(t,{snapshots:true})
  const [a,b]=await start('poker',2)
  assert.equal(snapshot()[0].game.phase,'preflop')
  stopAfterFinalSnapshot()
  a.act({type:'fold'})
  await a.state(r=>r.game.phase==='ended')
  const saved=snapshot()[0]
  assert.equal(saved.game.phase,'ended')
  assert.ok(!saved.scored)
  await restart(10000)
  const back=await connect()
  back.send({type:'account',token:a.credential})
  await back.take('account')
  back.send({type:'resume',code:a.code,token:a.seatToken})
  await back.take('session')
  const room=await back.state()
  assert.equal(room.game.phase,'ended')
  assert.deepEqual(room.players.map(p=>p.score),[-10,10])
  assert.equal(room.partyCount,1)
  back.send({type:'party'})
  const {report}=await back.take('party')
  assert.equal(report.recent[0].at,saved.match.endedAt)
  check(a,result('poker',-10))
  check(b,result('poker',10))
})
