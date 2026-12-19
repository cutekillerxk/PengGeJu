import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { setTimeout as wait } from 'node:timers/promises'
import { launchPlaytest, openLobby } from './open-lobby.js'

const { url, browser, close } = await launchPlaytest()
const origin = new URL(url).origin
const errors = []

async function until(check, message) {
  const limit = Date.now() + 10000
  while (!check()) {
    if (errors.length) throw new Error(errors.join(' / '))
    if (Date.now() >= limit) throw new Error(message)
    await wait(40)
  }
}

async function device(width, height) {
  const page = await browser.newPage({ viewport: { width, height }, hasTouch: true, reducedMotion: 'reduce' })
  page.setDefaultTimeout(7000)
  const state = { rejected: 0, restored: 0, snapshots: 0 }
  const button = name => page.getByRole('button', { name, exact: true }).last()
  page.on('pageerror', () => errors.push('页面执行出错'))
  // Keep only public profile, score and room fields. Never log wire messages,
  // form contents or device credentials, including on an assertion failure.
  page.on('websocket', socket => socket.on('framereceived', ({ payload }) => {
    const msg = JSON.parse(payload)
    if (msg.type === 'error') {
      if (state.replay && msg.message.includes('恢复码')) state.rejected++
      else errors.push('服务器拒绝了请求')
    }
    if (msg.type === 'account') {
      const { uid, name, avatar, stats, recent } = msg.account
      state.account = { uid, name, avatar, stats, recent }
      state.snapshots++
      if (msg.restored) state.restored++
    }
    if (msg.type === 'state') {
      const { game, code, players } = msg.room
      state.room = { code, phase: game?.phase, seats: players.map(({ name, avatar, score }) => ({ name, avatar, score })) }
    }
    if (msg.type === 'left') state.room = null
  }))
  // A private, one-use clipboard per page keeps the test off the OS clipboard.
  await page.addInitScript(expected => {
    if (location.origin !== expected) return
    let pending
    Object.defineProperty(navigator, 'clipboard', { value: {
      async writeText(value) { pending = value }
    } })
    window.takeCopy = () => {
      const value = pending
      pending = undefined
      return value
    }
  }, origin)
  await openLobby(page, url, { waitUntil: 'networkidle' })
  await until(() => state.account, '未收到初始账号')
  assert.ok(state.account.uid)

  async function scroll(dy) {
    await page.mouse.move(width / 2, height / 2)
    await page.mouse.wheel(0, dy)
    await wait(100)
  }
  async function tap(label) {
    const target = button(label)
    await target.waitFor()
    const rect = await target.boundingBox()
    if (rect.y < 0 || rect.y + rect.height > height) await scroll(rect.y - height / 3)
    await target.tap()
    await wait(80)
  }
  async function enter(label, value) {
    await tap(label)
    const field = page.locator('dialog[open] input')
    await field.waitFor()
    assert.equal(new URL(page.url()).origin, origin)
    if (label === '输入恢复码') assert.equal(await field.getAttribute('type'), 'password')
    // Playwright fill() call logs can include the value on failure.
    await field.evaluate((input, text) => {
      input.value = text
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }, value)
    await page.locator('dialog button[type=submit]').tap()
    await field.waitFor({ state: 'hidden' })
    if (label === '输入恢复码') {
      const empty = await page.locator('dialog input').evaluate(el => new Promise(resolve => {
        if (!el.value) return resolve(true)
        el.closest('dialog').addEventListener('close', () => resolve(!el.value), {once:true})
        setTimeout(() => resolve(!el.value), 1000)
      }))
      assert.ok(empty, '关闭输入框后应清除恢复码')
    }
  }
  async function reload() {
    state.account = null
    await page.reload({ waitUntil: 'networkidle' })
    await until(() => state.account, '刷新后没有重新取得账号')
    await button('编辑个人资料').waitFor()
  }
  async function edit(name, avatarNumber, rapid = false) {
    const { uid } = state.account
    await tap('编辑个人资料')
    if (rapid) {
      // Make the avatar tap arrive before the nickname acknowledgement. A
      // stale full-profile write used to undo the name change on slow links.
      await page.evaluate(() => {
        const send = WebSocket.prototype.send
        WebSocket.prototype.send = function (data) {
          if (JSON.parse(data).type !== 'updateProfile') return send.call(this, data)
          setTimeout(() => send.call(this, data), 500)
        }
      })
    }
    const before = state.snapshots
    await enter('修改昵称', name)
    if (!rapid) await until(() => state.account.name === name, '昵称没有同步')
    await tap('头像' + avatarNumber)
    await tap('完成')
    const avatar = avatarNumber - 1
    await until(() => state.snapshots >= before + 2 && state.account.name === name &&
      state.account.avatar === avatar, '昵称、头像没有同步')
    await reload()
    const expected = { uid, name, avatar, stats: [], recent: [] }
    assert.deepEqual(state.account, expected)
    return expected
  }
  async function leave() {
    await tap('房间菜单')
    await tap('退出房间')
    await tap('确认')
    await until(() => state.room === null, '未返回大厅')
    await button('编辑个人资料').waitFor()
  }
  async function records(profile, change) {
    await reload()
    const shot = name => page.screenshot({ path: '.artifacts/account-' + width + '-' + name + '.png' })
    await tap('编辑个人资料')
    await button('重看新手引导').waitFor()
    await button('账号管理').waitFor()
    await shot('profile')
    await tap('我的战绩')
    await button('真人局').waitFor()
    const { uid, name, avatar, stats, recent } = state.account
    assert.deepEqual([uid, name, avatar], [profile.uid, profile.name, profile.avatar])
    assert.deepEqual(stats, [{ gameId: 'poker', mode: 'friends', played: 1, won: Number(change > 0), score: change }])
    assert.equal(recent.length, 1)
    assert.deepEqual([recent[0].mode, recent[0].gameId, recent[0].change, recent[0].won],
      ['friends', 'poker', change, change > 0])
    assert.ok(recent[0].at > 0)
    await shot('friends')
    if (width === 320) {
      await scroll(1800)
      await shot('friends-bottom')
    }
    await tap('陪练局')
    await shot('practice')
    await tap('真人局')
    await tap('返回资料')
    await tap('完成')
    return state.account
  }
  async function recover(value, replay) {
    await tap('编辑个人资料')
    await tap('账号管理')
    await tap('恢复账号')
    state.replay = replay
    await enter('输入恢复码', value)
    if (replay) await until(() => state.rejected === 1, '已消费的恢复码未被拒绝')
    else {
      await until(() => state.restored === 1, '没有收到恢复成功的账号')
      await button('修改昵称').waitFor()
    }
    state.replay = false
  }
  return { state, page, tap, enter, reload, edit, leave, records, recover }
}

try {
  await mkdir('.artifacts', { recursive: true })
  const a = await device(390, 844)
  const b = await device(320, 568)
  const first = await a.edit('雨天也想打牌的可乐', 3, true)
  const second = await b.edit('草莓奶糖', 5)
  assert.notEqual(first.uid, second.uid)
  console.log('两台设备独立改名、选头像并刷新后资料正确')

  // A heads-up fold before the flop settles exactly one small blind.
  await a.tap('创建房间')
  await a.tap('创建德州扑克房间')
  await until(() => a.state.room, '未创建德州扑克房间')
  await b.tap('加入房间')
  await b.enter('输入房间号', a.state.room.code)
  await b.tap('进入房间')
  await b.tap('准备好了')
  await a.tap('开始游戏')
  await a.tap('弃牌')
  await until(() => [a, b].every(d => d.state.room?.phase === 'ended'), '双人对局没有结算')
  for (const d of [a, b]) assert.deepEqual(d.state.room.seats, [
    { name: first.name, avatar: first.avatar, score: -10 },
    { name: second.name, avatar: second.avatar, score: 10 },
  ])
  await b.leave()
  await a.leave()
  const source = await a.records(first, -10)
  const other = await b.records(second, 10)
  console.log('双人真实对局、累计分、最近对局及真人局与陪练局分栏通过')

  // Restore onto an empty device, then retry the consumed code on the other
  // player's distinct account. No screenshots are taken beyond this point.
  const fresh = await device(360, 740)
  assert.ok(![source.uid, other.uid].includes(fresh.state.account.uid))
  await a.tap('编辑个人资料')
  await a.tap('账号管理')
  await a.tap('生成恢复码')
  await a.tap('确认生成')
  await a.tap('复制恢复码')
  let code = await a.page.evaluate(() => window.takeCopy())
  assert.ok(typeof code === 'string' && code.length > 0, '未复制恢复码')
  await a.tap('我已保存')
  await a.reload()
  assert.deepEqual(a.state.account, source)
  await fresh.recover(code, false)
  assert.deepEqual(fresh.state.account, source)
  await fresh.reload()
  assert.deepEqual(fresh.state.account, source)
  await b.recover(code, true)
  code = undefined
  assert.equal(b.state.restored, 0)
  assert.deepEqual(b.state.account, other)
  await b.reload()
  assert.deepEqual(b.state.account, other)
  await a.reload()
  assert.deepEqual(a.state.account, source)
  assert.deepEqual(errors, [])
  console.log('新设备恢复资料与战绩，原设备可继续登录，已用恢复码无法切换另一账号')
} finally {
  await close()
}
