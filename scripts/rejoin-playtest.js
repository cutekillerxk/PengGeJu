import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { launchPlaytest, markGuideRead } from './open-lobby.js'

// Only run against an isolated local game service with an account database.
const { url: base, browser, close } = await launchPlaytest()
const errors = []
const device = { viewport: { width: 390, height: 844 }, hasTouch: true }

async function until(check, message) {
  const limit = Date.now() + 6000
  while (!check()) {
    if (errors.length) throw new Error(errors.join(' / '))
    if (Date.now() > limit) throw new Error(message)
    await wait(30)
  }
}

async function open(context, { name, avatar, code }) {
  const page = await context.newPage()
  page.setDefaultTimeout(6000)
  const user = { page, sent: [] }
  const button = label => page.getByRole('button', { name: label, exact: true })
  user.tap = label => button(label).tap()
  user.hand = async label => {
    // The hand button covers both cards. Compare actual rendered pixels after
    // the manual flip has settled, independent of the clock and other seats.
    await button(label).waitFor()
    await wait(320)
    const clip = await button(label).boundingBox()
    assert.ok(clip && clip.y >= 0 && clip.y + clip.height <= device.viewport.height)
    return page.screenshot({ clip })
  }
  page.on('pageerror', e => errors.push(e.message))
  page.on('websocket', ws => {
    ws.on('framesent', ({ payload }) => user.sent.push(JSON.parse(payload).type))
    ws.on('framereceived', ({ payload }) => {
      const m = JSON.parse(payload)
      if (m.type === 'error') errors.push(m.message)
      if (m.type === 'account') user.uid = m.account.uid
      if (m.type === 'session') user.session = m
      if (m.type === 'state') user.room = m.room
      if (m.type === 'left') user.room = null
    })
  })
  await markGuideRead(page, base)
  if (name) await page.addInitScript(profile => {
    localStorage.setItem('profile', JSON.stringify(profile))
  }, { name, avatar })
  await page.goto(base + (code ? '/?room=' + code : '/'))
  await until(() => user.uid, '未完成账号登录')
  if (code) {
    assert.equal(await page.evaluate(() => sessionStorage.getItem('seat')), null)
    await user.tap('进入房间')
  } else {
    await user.tap('创建房间')
    await user.tap('创建德州扑克房间')
  }
  await until(() => user.room && user.session, '未收到房间和座位')
  return user
}

try {
  const first = await browser.newContext(device)
  const second = await browser.newContext(device)
  const host = await open(first, { name: '蓝莓', avatar: 2 })
  const code = host.room.code
  const guest = await open(second, { name: '橙子', avatar: 3, code })
  assert.notEqual(host.uid, guest.uid)
  await guest.tap('准备好了')
  await until(() => host.room.players.length === 2 && host.room.players.every(p => p.ready), '等待双方准备')
  await host.tap('开始游戏')
  await until(() => host.room.game && guest.room.game, '未发牌')
  const old = host.room.game.turnId === host.session.id ? host : guest
  const other = old === host ? guest : host
  const id = old.session.id
  const before = old.room.game
  const cards = g => g.players.find(p => p.id === id).cards
  assert.equal(cards(before).length, 2)
  assert.deepEqual(cards(other.room.game), [])
  await old.page.getByRole('button', { name: '亮牌', exact: true }).waitFor()
  const visible = await old.hand('盖住手牌')
  await old.tap('盖住手牌')
  const covered = await old.hand('查看手牌')
  assert.ok(!covered.equals(visible), '盖牌和明牌画面相同')
  await old.tap('查看手牌')
  assert.ok(visible.equals(await old.hand('盖住手牌')), '断开前需要处于翻开状态')

  // Close the tab entirely, retaining only the normal account storage in this
  // browser context. No saved tab token is supplied to the reopened page.
  const context = old.page.context()
  await old.page.close()
  await until(() => other.room.players.some(p => p.id === id && !p.online), '另一台手机未看到离线')
  const back = await open(context, { code })
  assert.ok(back.sent.includes('join') && !back.sent.includes('resume'))
  assert.equal(back.uid, old.uid)
  assert.equal(back.session.id, id)
  assert.equal(back.session.resumed, true)
  assert.ok(back.session.token && back.session.token !== old.session.token)
  assert.equal(back.room.hostId, host.session.id)
  assert.equal(back.room.players.length, 2)
  assert.deepEqual(back.room.game, before)
  await until(() => other.room.players.some(p => p.id === id && p.online), '原座位未恢复在线')
  assert.deepEqual(cards(other.room.game), [])
  assert.ok(covered.equals(await back.hand('查看手牌')), '回桌时应直接显示已盖好的手牌')
  await back.tap('查看手牌')
  assert.ok(visible.equals(await back.hand('盖住手牌')), '翻开的两张牌与断线前不同')
  await back.tap('跟注 ' + before.legal.call)
  await until(() => other.room.game.turnId === other.session.id, '未成功跟注')
  await other.tap('过牌')
  await until(() => back.room.game.phase === 'flop' && other.room.game.phase === 'flop', '双方未同步进入翻牌圈')
  assert.deepEqual(back.room.game.board, other.room.game.board)
  assert.deepEqual(cards(back.room.game), cards(before))
  for (const p of [back, other]) {
    await p.tap('房间菜单')
    await p.tap('退出房间')
    await p.tap('确认')
    await until(() => p.room === null, '未退出测试房间')
  }
  assert.deepEqual(errors, [])
  console.log('通过双端德州关页重开测试，同账号从邀请链接回原座，时限不变，默认盖牌，翻开后可跟注并同步进入翻牌圈。')
} finally {
  await close()
}
