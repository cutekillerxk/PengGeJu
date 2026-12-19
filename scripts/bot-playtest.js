import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { setTimeout as wait } from 'node:timers/promises'
import { launchPlaytest, openLobby } from './open-lobby.js'

let room, me, code
const errors = []
const button = label => page.getByRole('button', { name: label, exact: true }).last()
const game = () => room?.game
async function until(condition, reason) {
  const timeout = Date.now() + 10000
  while (!condition()) {
    if (errors.length) throw new Error(errors.join(' / '))
    if (Date.now() >= timeout) throw new Error(reason + '，当前阶段 ' + (game()?.phase ?? '大厅'))
    await wait(35)
  }
}

async function click(label) {
  const target = button(label)
  await target.waitFor()
  const rect = await target.boundingBox()
  if (rect.y < 0 || rect.y + rect.height > page.viewportSize().height) {
    await page.mouse.move(190, 400)
    await page.mouse.wheel(0, rect.y - 220)
    await wait(90)
  }
  await target.click()
  await wait(60)
}

async function shot(name) {
  await wait(100)
  await page.screenshot({ path: '.artifacts/bot-' + name + '.png' })
}

async function begin(id, title, count) {
  if (!room) {
    await click('创建房间')
    await click('创建' + title + '房间')
  } else {
    await click('回到房间')
    await until(() => !game(), '未回到房间')
    await click('换游戏')
    await click('切换到' + title)
  }
  await until(() => room?.gameId === id, '未进入' + title)
  assert.equal(room.code, code)
  assert.equal(room.hostId, me)
  // Losing a full poker stack leaves the host watching, even after switching
  // games. Rejoin the table before choosing a preset that counts human seats.
  if (!room.players.find(p => p.id === me).seated) {
    await click('观战中 · 上桌')
    await click('上桌并准备')
    await until(() => room.players.find(p => p.id === me).seated, '房主未能重新上桌')
    await click('关闭')
  }
  await click(/^(添加机器人|机器人 × \d+)$/)
  await click('凑到 ' + count + ' 人')
  if (id === 'uno') await shot('panel')
  if (id === 'poker') await shot('model')
  await click('确认人数')
  await until(() => room.players.length === count, '机器人数未更新')
  assert.equal(room.players.filter(p => p.bot).length, count - 1)
  assert.ok(room.players.every(p => p.ready && p.online))
  if (id === 'uno') await shot('room')
  await click('开始游戏')
  await until(() => !!game(), '开局失败')
  assert.equal(game().players.length, count)
}

async function verifyHumanOnlySwitch() {
  await click('回到房间')
  await until(() => !game(), '未回到房间')
  assert.ok(room.players.some(p => p.bot))
  await click('换游戏')
  await click('切换到谁是卧底')
  await until(() => room?.gameId === 'spy', '未切换到真人卧底')
  assert.equal(room.code, code)
  assert.deepEqual(room.players.map(p => p.id), [me])
  assert.equal(room.hostId, me)
  assert.equal(await button(/机器人/).count(), 0)
  assert.equal(await button('开始游戏').count(), 0)
  console.log('通过真人卧底切换检查，保留房号和真人，清空全部机器人')
}

async function pokerRound() {
  await begin('poker', '德州扑克', 6)
  let captured = false
  await shot('poker')
  while (game().phase !== 'ended') {
    const g = game()
    assert.ok(g.players.every(p => p.cards.length === (p.id === me ? 2 : 0)))
    if (g.turnId === me) {
      if (!captured && g.board.length >= 3) {
        await shot('poker')
        captured = true
      }
      await click(/^(过牌|跟注 \d+|全下跟注 \d+)$/)
      if (g.legal.call === g.players.find(p=>p.id===me).stack) {
        assert.equal(game(),g,'全下跟注需先确认')
        await click('确认全下')
      }
    }
    await until(() => game() !== g, '德州未推进')
  }
  assert.ok(game().winners.length)
  assert.equal(game().players.reduce((sum, p) => sum + p.stack, 0), 6000)
  console.log('通过六人德州，5 位机器人完成行动，手牌隔离，结算总分守恒')
}

async function unoRound() {
  await begin('uno', 'UNO', 4)
  let moves = 0, captured = false
  await shot('uno')
  while (game().phase !== 'ended') {
    assert.ok(++moves < 800, 'UNO 对局未结束')
    const g = game()
    assert.ok(g.players.every(p => !p.hand))
    assert.equal(g.hand.length, g.players.find(p => p.id === me).count)
    if (g.canCatch) await click('抓漏报')
    else if (g.turnId === me) {
      if (!captured && g.phase === 'play') {
        await shot('uno')
        captured = true
      }
      if (g.canCallUno) await click('补报 UNO')
      else if (g.phase === 'color') await click('蓝色')
      else if (g.canChallenge) await click('质疑')
      else if (g.canAccept && !g.playableIds.length) await click('摸 ' + g.drawCount + ' 张')
      else if (g.canDraw && !g.playableIds.length) await click('摸 1 张')
      else {
        if (g.phase !== 'drawn') await click(/^选牌 .* #1$/)
        if (await button('报 UNO').count()) await click('报 UNO')
        await click(/^(出牌|红色|换手 .+)$/)
      }
    }
    await until(() => game().seq !== g.seq, 'UNO 未推进')
  }
  assert.ok(game().winnerIds.length)
  console.log('通过四人 UNO，完成 ' + moves + ' 步操作和结算，保留原房号')
}

const { url, page, close } = await launchPlaytest({ page: { viewport: { width: 390, height: 844 }, hasTouch: true } })
try {
  await mkdir('.artifacts', { recursive: true })
  page.setDefaultTimeout(3500)
  page.setDefaultNavigationTimeout(15000)
  page.on('pageerror', e => errors.push(e.message))
  page.on('websocket', socket => socket.on('framereceived', ({ payload }) => {
    const msg = JSON.parse(payload)
    if (msg.type === 'error') errors.push(msg.message)
    if (msg.type === 'session') {
      me = msg.id
      code ??= msg.code
    }
    if (msg.type === 'state') room = msg.room
    if (msg.type === 'left') room = null
  }))
  await page.addInitScript(() => localStorage.setItem('profile', JSON.stringify({ name: '奶糖', avatar: 3 })))
  await openLobby(page, url)
  await pokerRound()
  await unoRound()
  await verifyHumanOnlySwitch()
  await click('房间菜单')
  await click('退出房间')
  await click('确认')
  await until(() => !room, '退出房间失败')
  assert.deepEqual(errors, [])
} catch (error) {
  console.error(errors, room?.gameId, game()?.phase,
    await page?.locator('button').evaluateAll(nodes => nodes.map(n => n.getAttribute('aria-label'))))
  throw error
} finally {
  await close()
}
