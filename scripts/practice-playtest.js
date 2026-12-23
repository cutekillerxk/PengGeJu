import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { setTimeout as wait } from 'node:timers/promises'
import { gameSpecs } from '../server/game-specs.js'
import { launchPlaytest, openLobby } from './open-lobby.js'

const { url, page, close } = await launchPlaytest({ page: { viewport: { width: 390, height: 844 }, hasTouch: true } })
page.setDefaultTimeout(5000)
const errors = []
let room, firstRoom, me
const game = () => room?.game
const button = label => page.getByRole('button', { name: label, exact: true }).last()

// Observe the same per-seat state as the browser. All actions go through the UI.
page.on('pageerror', error => errors.push(error.message))
page.on('websocket', socket => socket.on('framereceived', ({ payload }) => {
  const msg = JSON.parse(payload)
  if (msg.type === 'error') errors.push(msg.message)
  if (msg.type === 'session') me = msg.id
  if (msg.type === 'state') {
    room = msg.room
    firstRoom ??= room
  }
  if (msg.type === 'left') room = firstRoom = me = null
}))

async function until(check, reason, timeout = 10000) {
  const limit = Date.now() + timeout
  while (!check()) {
    if (errors.length) throw new Error(errors.join(' / '))
    if (Date.now() >= limit) throw new Error(reason)
    await wait(35)
  }
}

async function click(label) {
  const target = button(label)
  await target.waitFor()
  const rect = await target.boundingBox()
  if (rect.y < 0 || rect.y + rect.height > page.viewportSize().height) {
    await page.mouse.move(195, 410)
    await page.mouse.wheel(0, rect.y - 220)
    await wait(90)
  }
  await target.click()
  await wait(55)
}

async function shot(name) {
  await wait(100)
  await page.screenshot({ path: '.artifacts/practice-' + name + '.png' })
}

async function begin(gameId, title, size) {
  await click('单人陪练')
  await button('陪练' + title).waitFor()
  assert.equal(await button('陪练谁是卧底').count(), 1)
  assert.equal(await page.getByRole('button',{name:/^陪练/}).count(), gameSpecs.filter(g=>g.practiceSize).length)
  assert.equal(await button('陪练田忌赛马').count(), 1)
  if (gameId === 'ddz') await click('休闲')
  if (gameId === 'poker') await shot('select')
  await click('陪练' + title)
  await until(() => !!firstRoom, title + ' 没有返回房间')
  assert.equal(firstRoom.gameId, gameId)
  assert.equal(firstRoom.botLevel,gameId==='ddz'?'easy':gameId==='poker'?'hard':'normal')
  assert.equal(firstRoom.hostId, me)
  assert.equal(firstRoom.players.length, size)
  assert.equal(firstRoom.players.filter(p => p.bot).length, size - 1)
  assert.ok(firstRoom.players.every(p => p.online && p.ready && p.playing && p.bot === (p.id !== me)))
  assert.ok(firstRoom.game, '首个房间状态应直接进入对局')
  assert.deepEqual(firstRoom.game.players.map(p => p.id), firstRoom.players.map(p => p.id))
}

async function leave() {
  await click('房间菜单')
  await click('退出房间')
  await click('确认')
  await until(() => room === null, '未退出陪练房间')
  await button('单人陪练').waitFor()
}

async function humanOnly() {
  await click('创建房间')
  await click('创建谁是卧底房间')
  await until(() => !!room, '未进入真人房间')
  assert.equal(room.gameId, 'spy')
  assert.equal(room.game, null)
  assert.equal(room.players.length, 1)
  assert.equal(await button('添加机器人').count(), 0)
  assert.equal(await button('开始游戏').count(), 0)
  await shot('spy')
  await leave()
  console.log('通过真人卧底等待区检查，单人不能开局或添加机器人')
}

async function poker() {
  await begin('poker', '德州扑克', 6)
  const initial = firstRoom.game
  const privateCards = g => {
    assert.ok(g.players.every(p => p.cards.length === (p.id === me ? 2 : 0)))
    assert.equal(g.deck, undefined)
  }
  privateCards(initial)
  assert.ok(room.players.some(p => p.id === initial.turnId && p.bot))
  await until(() => game().turnId !== initial.turnId, '德州机器人未主动行动')
  assert.notDeepEqual(game().log, initial.log)
  privateCards(game())
  await leave()
  console.log('通过六人德州陪练，机器人主动行动，只有自己的底牌可见')
}

async function uno() {
  await begin('uno', 'UNO', 4)
  const privateCards = g => {
    assert.ok(g.players.every(p => !p.hand && !p.cards))
    assert.equal(g.deck, undefined)
    assert.equal(g.hand.length, g.players.find(p => p.id === me).count)
    assert.ok(g.playableIds.every(id => g.hand.some(c => c.id === id)))
  }
  privateCards(firstRoom.game)
  // If the opening seat is ours, handle a possible wild, draw, and keep.
  for (let i = 0; i < 3 && game().turnId === me; i++) {
    const { phase, seq } = game()
    const label = { color: '蓝色', play: '摸 1 张', drawn: '保留' }[phase]
    assert.ok(label, '首回合出现意外阶段 ' + phase)
    await click(label)
    await until(() => game().seq !== seq, 'UNO 真人行动未生效')
  }
  const before = game()
  assert.ok(room.players.some(p => p.id === before.turnId && p.bot))
  await until(() => game().seq !== before.seq, 'UNO 机器人未主动行动', 4000)
  privateCards(game())
  await leave()
  console.log('通过四人 UNO 陪练，机器人主动行动，手牌与可出牌信息隔离')
}

try {
  await mkdir('.artifacts', { recursive: true })
  await page.addInitScript(() => localStorage.setItem('profile', JSON.stringify({ name: '可乐', avatar: 3 })))
  await openLobby(page, url, { waitUntil: 'networkidle' })
  await button('单人陪练').waitFor()
  await shot('home')
  await humanOnly()
  await begin('tianji','田忌赛马',2)
  await until(()=>game().players.some(p=>p.bot&&p.done),'陪练未锁定')
  await click('锁定排阵')
  await until(()=>game().phase==='show','没有进入逐道揭晓')
  assert.equal(game().revealed,0)
  await click('开！')
  await until(()=>game().revealed===1,'自己和陪练都应开出前道')
  await leave()
  await poker()
  await uno()
  await begin('fuse', '拆弹搭档', 4)
  assert.equal(game().hand.length,4)
  assert.equal(game().partnerHand.length,4)
  assert.equal(game().players.filter(p=>p.team===game().team).length,2)
  await leave()
  await begin('ddz', '斗地主', 3)
  assert.equal(game().phase, 'bid')
  assert.equal(game().hand.length, 17)
  await leave()
  console.log('通过三人斗地主陪练，首轮叫分与底牌保护')
  assert.deepEqual(errors, [])
} catch (error) {
  console.error(errors, room?.gameId, game()?.phase,
    await page.locator('button').evaluateAll(nodes => nodes.map(n => n.getAttribute('aria-label'))))
  throw error
} finally {
  await close()
}
