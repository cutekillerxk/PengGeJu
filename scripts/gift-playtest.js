import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { setTimeout as wait } from 'node:timers/promises'
import { PNG } from 'pngjs'
import { launchPlaytest, openLobby } from './open-lobby.js'

const { browser, url, close } = await launchPlaytest()
const errors = []
const gifts = ['送花', '扔番茄', '扔鸡蛋', '碰杯', '击掌', '撒金币']

async function until(check, reason) {
  const end = Date.now() + 6500
  while (!check()) {
    if (errors.length) throw Error(errors.join(' / '))
    if (Date.now() >= end) throw Error(reason)
    await wait(25)
  }
}

async function phone(name, avatar, width, height, code) {
  const page = await browser.newPage({ viewport: { width, height }, hasTouch: true })
  page.setDefaultTimeout(6500)
  const button = label => page.getByRole('button', { name: label, exact: true })
  const p = { name, page, events: [], button, tap: label => button(label).tap() }
  p.bounds = async label => {
    const rect = await button(label).boundingBox()
    assert.ok(rect && rect.x >= -1 && rect.y >= -1 && rect.x + rect.width <= width + 1 &&
      rect.y + rect.height <= height + 1, name + ' 的「' + label + '」超出屏幕')
    return rect
  }
  p.shot = tag => page.screenshot({ scale: 'css', path: tag && '.artifacts/gift-' + tag + '.png' })
  page.on('pageerror', error => errors.push(error.message))
  page.on('websocket', ws => ws.on('framereceived', ({ payload }) => {
    const message = JSON.parse(payload)
    if (message.type === 'error') errors.push(message.message)
    if (message.type === 'session') p.id = message.id
    if (message.type === 'state') p.room = message.room
    if (message.type === 'react') p.events.push(message)
  }))
  if (code) await page.clock.install()
  await page.addInitScript(profile => {
    localStorage.setItem('profile', JSON.stringify(profile))
    localStorage.setItem('motion', 'full')
    localStorage.setItem('sound', 'off')
  }, { name, avatar })
  await openLobby(page, code ? url + '/?room=' + code : url)
  if (code) await p.tap('进入房间')
  else {
    await p.tap('创建房间')
    await p.tap('创建德州扑克房间')
  }
  await until(() => p.id && p.room?.gameId === 'poker', name + ' 未入座')
  return p
}

async function menu(from, to) {
  await from.tap('互动 ' + to.name)
  await from.button('送花').waitFor()
  for (const label of [...gifts, '配合默契', '放马过来']) await from.bounds(label)
}

async function send(from, to, label, kind) {
  const index = to.events.length
  await from.tap(label)
  await until(() => from.events.length > index && to.events.length > index, '双端未同步收到' + label)
  for (const p of [from, to]) {
    assert.deepEqual(p.events[index], { type: 'react', kind, id: from.id, targetId: to.id })
  }
}

// Only compare the middle band of the felt. The countdown and active-seat
// ring keep ticking even when the player opts out of incoming effects.
function changed(before, after, top, bottom) {
  const a = PNG.sync.read(before), b = PNG.sync.read(after)
  assert.equal(a.width, b.width)
  assert.equal(a.height, b.height)
  let n = 0
  for (let i = Math.floor(a.height * top) * a.width * 4; i < Math.floor(a.height * bottom) * a.width * 4; i += 4) {
    if (Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i+1] - b.data[i+1]) +
        Math.abs(a.data[i+2] - b.data[i+2]) > 64) n++
  }
  return n
}

try {
  await mkdir('.artifacts', { recursive: true })
  const host = await phone('小满', 2, 390, 844)
  const guest = await phone('阿柚', 3, 320, 568, host.room.code)
  await guest.tap('准备好了')
  await until(() => host.room.players.length === 2 && host.room.players.every(p => p.ready), '未完成准备')
  await host.tap('开始游戏')
  await until(() => host.room.game && guest.room.game, '未发牌')
  const before = host.room.game
  assert.equal(before.turnId, host.id)
  const call = '跟注 ' + before.legal.call
  await host.button(call).waitFor()
  await host.tap('快捷互动')
  await host.button('配合默契').waitFor()
  assert.equal(await host.button('送花').count(), 0, '群发表情不应允许发送定向道具')
  await host.tap('关闭')
  await menu(guest, host)
  await send(guest, host, '送花', 'flower')
  await host.bounds(call)
  await host.tap(call)
  await until(() => guest.room.game.turnId === guest.id, '收到鲜花后未能正常跟注')

  // Freeze just the receiving browser, never the server. Advance exact frames
  // to capture both flight and impact even on a busy test runner.
  const { clock } = guest.page
  const pause = async () => {
    const time = await guest.page.evaluate(() => Date.now())
    await clock.pauseAt(new Date(time + 250))
    await clock.runFor(50)
  }
  await wait(2100)
  await menu(host, guest)
  await host.shot('menu')
  const action = await guest.bounds('过牌')
  const turn = guest.room.game
  await pause()
  const baseline = await guest.shot()
  await send(host, guest, '扔番茄', 'tomato')
  const sent = Date.now()
  await clock.runFor(275)
  const flight = await guest.shot('flight')
  assert.ok(changed(baseline, flight, .34, .63) > 100, '道具未飞过牌桌')
  // Capture the impact with its sender caption and the recipient's reaction.
  await clock.runFor(565)
  const impact = await guest.shot('hit')
  assert.ok(changed(baseline, impact, .61, .82) > 100, '番茄未在接收端座位命中')
  for (const shot of [flight, impact]) {
    assert.equal(changed(baseline, shot, .90, .99), 0, '互动效果遮住了小屏的操作按钮')
  }
  assert.deepEqual(await guest.bounds('过牌'), action)
  assert.deepEqual(guest.room.game, turn)
  await clock.resume()
  await guest.tap('过牌')
  await until(() => [host, guest].every(p => p.room.game.phase === 'flop'), '小屏命中后未能正常过牌')

  await guest.tap('房间菜单')
  await guest.button('开启音效').waitFor()
  await guest.tap('隐藏互动气泡')
  await guest.button('显示互动气泡').waitFor()
  await guest.tap('关闭')
  assert.deepEqual(await guest.page.evaluate(() => [localStorage.getItem('sound'), localStorage.getItem('quiet')]),
    ['off', 'on'])
  await menu(host, guest)
  await wait(Math.max(1100, sent + 2000 - Date.now()))
  await pause()
  const quiet = await guest.shot()
  await send(host, guest, '扔番茄', 'tomato')
  await clock.runFor(275)
  assert.ok(changed(quiet, await guest.shot(), .34, .63) < 20, '已关闭互动，牌桌仍显示道具')
  await clock.resume()
  await guest.tap('过牌')
  await until(() => host.room.game.turnId === host.id, '静音隐藏互动后无法操作')
  await host.tap('过牌')
  await until(() => [host, guest].every(p => p.room.game.phase === 'turn'), '双方未同步进入转牌圈')
  assert.deepEqual(host.room.game.board, guest.room.game.board)
  assert.deepEqual(errors, [])
  console.log('双人德州互赠道具通过，390 和 320 宽屏幕均可操作，静音隐藏后正常过牌。')
} finally {
  await close()
}
