import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { setTimeout as wait } from 'node:timers/promises'
import { launchPlaytest, openLobby } from './open-lobby.js'

const ranks = ['皇家同花顺', '同花顺', '四条', '葫芦', '同花', '顺子', '三条', '两对', '一对', '高牌']
const { url, browser, close } = await launchPlaytest()

async function checkHelp(width, height) {
  const page = await browser.newPage({ viewport: { width, height }, hasTouch: true })
  page.setDefaultTimeout(7000)
  const errors = []
  let room, me
  const button = name => page.getByRole('button', { name, exact: true }).last()
  const shot = name => page.screenshot({ path: '.artifacts/poker-help-' + width + '-' + name + '.png' })
  const labels = () => page.evaluate(() => window.visibleLabels)
  const seconds = async () => Number((await labels()).find(s => /^轮到你 \d+ 秒$/.test(s))?.match(/\d+/)?.[0])

  page.on('pageerror', error => errors.push(error.message))
  page.on('websocket', socket => {
    socket.on('framesent', ({ payload }) => {
      if (JSON.parse(payload).type === 'act') errors.push('查看帮助期间客户端发送了游戏动作')
    })
    socket.on('framereceived', ({ payload }) => {
      const msg = JSON.parse(payload)
      if (msg.type === 'error') errors.push(msg.message)
      if (msg.type === 'session') me = msg.id
      if (msg.type === 'left') room = me = null
      if (msg.type !== 'state') return
      room = msg.room
      const g = room.game
      if (!g || g.phase === 'ended') return
      if (g.deck !== undefined || g.players.some(p => p.cards.length !== (p.id === me ? 2 : 0)))
        errors.push('发牌状态未正确隔离玩家底牌或牌堆')
      if (Boolean(g.legal) !== (g.turnId === me)) errors.push('合法动作应仅发给当前行动者')
    })
  })

  async function until(check, message) {
    const limit = Date.now() + 12000
    while (!await check()) {
      if (errors.length) throw new Error(errors.join(' / '))
      if (Date.now() >= limit) throw new Error(message)
      await wait(45)
    }
  }
  async function scroll(dy) {
    await page.mouse.move(width / 2, height / 2)
    await page.mouse.wheel(0, dy)
    await wait(100)
  }
  async function tap(name) {
    const target = button(name)
    await target.waitFor()
    const r = await target.boundingBox()
    if (r.y < 0 || r.y + r.height > height) await scroll(r.y - height / 3)
    await target.tap()
    await wait(70)
  }
  async function leave() {
    await tap('房间菜单')
    await tap('退出房间')
    await tap('确认')
    await until(() => room === null, '未退出房间')
    await button('单人陪练').waitFor()
  }

  try {
    await page.addInitScript(() => localStorage.setItem('profile', JSON.stringify({ name: '可乐', avatar: 3 })))
    await openLobby(page, url, { waitUntil: 'networkidle' })
    // Only buttons are exposed as DOM elements. Observe the actual canvas text
    // in viewport coordinates, including the table clock underneath the modal.
    await page.evaluate(() => {
      const canvas = document.querySelector('canvas')
      const ctx = canvas.getContext('2d')
      const fill = ctx.fillRect.bind(ctx), text = ctx.fillText.bind(ctx)
      window.visibleLabels = []
      ctx.fillRect = (x, y, w, h) => {
        if (!x && !y && w === innerWidth && h === innerHeight) window.visibleLabels = []
        fill(x, y, w, h)
      }
      ctx.fillText = (label, x, y, ...args) => {
        const p = ctx.getTransform().transformPoint({ x, y })
        if (p.x >= 0 && p.x < canvas.width && p.y >= 0 && p.y < canvas.height)
          window.visibleLabels.push(String(label))
        text(label, x, y, ...args)
      }
    })
    await tap('德州扑克')
    await tap('牌型大小')
    const top = await labels()
    const closeBox = await button('关闭').boundingBox()
    assert.ok(top.includes('皇家同花顺') && top.includes('花色不分高低'))
    await shot('ranks')
    await scroll(2000)
    const bottom = await labels()
    assert.deepEqual(await button('关闭').boundingBox(), closeBox)
    assert.ok(bottom.includes('高牌') && bottom.includes('创建房间'))
    assert.deepEqual([...new Set([...top, ...bottom].filter(s => ranks.includes(s)))], ranks)
    await shot('ranks-bottom')
    await tap('玩法说明')
    const rules = await labels()
    assert.ok(rules.includes('你的手牌') && rules.includes('公共牌') && rules.includes('筹码') && rules.some(s=>s.includes('1000')))
    assert.ok(!rules.includes('皇家同花顺'))
    await shot('rules')
    await scroll(2000)
    assert.ok((await labels()).includes('计时'))
    await shot('rules-bottom')
    await tap('创建房间')
    await until(() => room, '玩法说明底部未能创建房间')
    assert.equal(room.gameId, 'poker')
    assert.equal(room.hostId, me)
    assert.equal(room.game, null)
    await leave()

    await tap('单人陪练')
    await tap('陪练德州扑克')
    await until(() => room?.game, '未进入德州扑克陪练')
    assert.equal(room.gameId, 'poker')
    assert.equal(room.players.filter(p => p.bot).length, 5)
    const myCards = () => room.game.players.find(p => p.id === me).cards
    const cards = myCards()
    await tap('盖住手牌')
    await tap('游戏规则')
    await tap('牌型大小')
    await button('知道了').waitFor()
    // Check the visible clock in the help sheet, not the old duplicate
    // headline on the obscured table underneath it.
    await until(async () => room.game.turnId === me && room.game.legal && (await seconds()) > 0,
      '阅读期间未同步本人的行动权与读秒')
    const deadline = room.game.deadline
    const before = await seconds()
    assert.ok((await labels()).some(text => /^轮到你 \d+ 秒$/.test(text)))
    assert.ok(before > 0 && (await labels()).includes('皇家同花顺'))
    assert.equal(await button('弃牌').count(), 0, '帮助弹窗下不应有可点击的弃牌按钮')
    await shot('practice')
    await until(async () => (await seconds()) < before, '阅读牌型时倒计时未继续')
    await tap('关闭')
    await button('游戏规则').waitFor()
    await button('弃牌').waitFor()
    await button('查看手牌').waitFor()
    assert.equal(room.game.turnId, me)
    assert.equal(room.game.deadline, deadline)
    assert.deepEqual(myCards(), cards)
    assert.ok(!(await labels()).includes('皇家同花顺'))
    const table = await labels()
    const after = Number(table[table.lastIndexOf('秒')-1])
    assert.ok(after > 0 && after < before)
    assert.ok(!table.includes('轮到你行动'), '避免在倒计时上方重复提示行动权')
    await shot('return')
    await leave()
    assert.deepEqual(errors, [])
    console.log(width + '×' + height + ' 通过德州扑克牌型、玩法、建房及陪练检查，底牌和行动隔离，读秒 ' +
      before + 's → ' + after + 's')
  } catch (error) {
    console.error(width, errors, room?.gameId, room?.game?.phase,
      await page.locator('button').evaluateAll(nodes => nodes.map(n => n.getAttribute('aria-label'))))
    throw error
  } finally {
    await page.close()
  }
}

try {
  await mkdir('.artifacts', { recursive: true })
  await checkHelp(320, 568)
  await checkHelp(390, 844)
} finally {
  await close()
}
