import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { setTimeout as wait } from 'node:timers/promises'
import { launchPlaytest, openLobby } from './open-lobby.js'

const { url: base, browser, close } = await launchPlaytest()
const pages = [], rooms = [], errors = [], reactions = []
const names = ['牛奶', '阿橘', '小山']
const game = (i = 0) => rooms[i].game
const current = () => rooms[0].players.findIndex(p => p.id === game().turnId)
const button = (i, name) => pages[i].getByRole('button', { name, exact: true }).last()

async function until(check, reason) {
  const end = Date.now() + 9000
  while (!check()) {
    if (errors.length) throw Error(errors.join(' / '))
    if (Date.now() > end) throw Error(reason)
    await wait(20)
  }
}
const synced = check => until(() => rooms.length === 3 && rooms.every(check), '三端状态未同步')

// On rematch the canvas overlay can replace a visible button between the
// WebSocket state update and the next frame. Re-resolve it before scrolling.
async function bounds(target) {
  const end = Date.now()+5000
  do {
    await target.waitFor()
    const rect = await target.boundingBox()
    if (rect) return rect
    await wait(25)
  } while (Date.now()<end)
  throw Error('按钮没有稳定的可点击区域 '+target)
}

async function click(i, name) {
  const target = button(i, name)
  const rect = await bounds(target)
  const h = pages[i].viewportSize().height
  if (rect.y < 0 || rect.y + rect.height > h) {
    await pages[i].mouse.wheel(0, rect.y - h / 2)
    await wait(85)
  }
  await target.click()
}

async function shot(i, name) {
  await wait(110)
  await pages[i].screenshot({ path: '.artifacts/ddz-' + name + '.png' })
}

function privateHands() {
  const seen = new Set()
  for (const [i, room] of rooms.entries()) {
    const g = room.game
    if (g.phase === 'ended') {
      for (const [j, p] of g.players.entries()) assert.deepEqual(p.hand, game(j).hand)
    } else assert.ok(g.players.every(p => !('hand' in p)))
    assert.equal(g.hand.length, g.players[i].count)
    if (g.phase === 'bid') assert.deepEqual(g.bottom, [])
    if (current() !== i) assert.deepEqual(g.hints, [])
    for (const { id } of g.hand) {
      assert.ok(!seen.has(id), '同一张牌被发给两个座位')
      seen.add(id)
    }
  }
}

async function move(label) {
  const prev = game()
  await click(current(), label)
  await synced(r => r.game.seq === prev.seq + 1)
  assert.equal(game().lastAction.id, prev.turnId)
  assert.equal(game().lastAction.auto, false)
  privateHands()
}

async function selectPair(i) {
  const g = game(i)
  const page = pages[i]
  await page.setViewportSize({ width: 844, height: 390 })
  await button(i, '提示').waitFor()
  await wait(250)
  await shot(i, 'landscape')

  // The first two hints must select different groups, without submitting either.
  assert.ok(g.hints.length > 1)
  const tops = () => page.getByRole('button', { name: /^选牌 / }).evaluateAll(
    nodes => nodes.map(n => n.getBoundingClientRect().y))
  const original = await tops()
  assert.equal(original.length, 20)
  for (const hint of g.hints.slice(0, 2)) {
    await click(i, '提示')
    await button(i, '出牌').waitFor()
    // Wait for card positions to settle across frames even on a busy host.
    const expected = [...hint].sort()
    const deadline = Date.now() + 2500
    let raised
    do {
      await wait(60)
      const after = await tops()
      raised = g.hand.filter((_, n) => after[n] < original[n] - 5).map(c => c.id).sort()
    } while (Date.now() < deadline && JSON.stringify(raised) !== JSON.stringify(expected))
    assert.deepEqual(raised, expected)
  }
  await click(i, '重选')
  await button(i, '出牌').waitFor({ state: 'detached' })
  assert.equal(game(i).seq, g.seq)

  // With 20 sorted cards and only 15 ranks there is always an adjacent pair.
  const at = g.hand.findIndex((card, index) => g.hand[index + 1]?.rank === card.rank)
  assert.ok(at >= 0)
  const slot = n => bounds(button(i, new RegExp('^选牌 .+ #' + (n + 1) + '$')))
  const first = await slot(at), last = await slot(at + 1)
  const y = first.y + first.height * .4
  await page.mouse.move(first.x + first.width / 2, y)
  await page.mouse.down()
  await page.mouse.move(last.x + last.width / 2, y, { steps: 5 })
  await page.mouse.up()
  await button(i, '出牌').waitFor()
  await shot(i, 'swipe')
  await move('出牌')
  assert.equal(game().lead.type, 'pair')
  assert.deepEqual(game().lead.cards, g.hand.slice(at, at + 2))
}

try {
  await mkdir('.artifacts', { recursive: true })
  for (const [i, name] of names.entries()) {
    const page = await browser.newPage({ viewport: i === 1 ? { width: 360, height: 720 } : { width: 390, height: 844 }, hasTouch: true })
    pages.push(page)
    page.setDefaultTimeout(6500)
    page.on('pageerror', e => errors.push(e.message))
    page.on('websocket', socket => socket.on('framereceived', ({ payload }) => {
      const msg = JSON.parse(payload)
      if (msg.type === 'error') errors.push(msg.message)
      if (msg.type === 'state') rooms[i] = msg.room
      if (msg.type === 'react') reactions[i] = msg
    }))
    await page.addInitScript(profile => localStorage.setItem('profile', JSON.stringify(profile)), { name, avatar: i })
  }
  await openLobby(pages[0], base)
  await click(0, '创建房间')
  await click(0, '创建斗地主房间')
  await until(() => rooms[0]?.gameId === 'ddz', '未建房')
  const code = rooms[0].code
  for (const i of [1, 2]) {
    await openLobby(pages[i], base + '/?room=' + code)
    await click(i, '进入房间')
    await until(() => rooms[i]?.players.length === i + 1, '未入座')
  }
  await Promise.all([1, 2].map(i => click(i, '准备好了')))
  await synced(r => r.players.length === 3 && r.players.every(p => p.ready))
  await click(0, '开始游戏')
  await synced(r => r.game?.phase === 'bid')
  privateHands()
  assert.ok(rooms.every(r => r.game.hand.length === 17))
  await shot(current(), 'bid')
  for (const action of ['不叫', '不叫', '不叫']) await move(action)
  assert.equal(game().redeals, 1)
  await move('1分')
  assert.equal(game().highBid, 1)
  await shot(current(), 'bid-higher')
  await move('2分')
  assert.equal(game().highBid, 2)
  await move('不叫')
  assert.equal(game().phase, 'play')
  assert.equal(game().baseScore, 2)
  assert.equal(game().multiplier, 1)
  const landlord = current()
  assert.equal(game().landlordId, game().turnId)
  assert.ok(game().bottom.every(c => game(landlord).hand.some(x => x.id === c.id)))
  await shot(landlord, 'portrait')
  await click(0, '互动 ' + names[1])
  await click(0, '漂亮！')
  await until(() => reactions.filter(Boolean).length === 3, '互动未送达')
  for (const event of reactions) {
    assert.equal(event.id, game().players[0].id)
    assert.equal(event.targetId, game().players[1].id)
    assert.equal(event.kind, 'nice')
  }
  await wait(450)
  await shot(1, 'reaction')
  const previousHand = game(1).hand
  await pages[1].reload()
  await button(1, '盖住手牌').waitFor()
  assert.deepEqual(game(1).hand, previousHand)
  await click(1, '盖住手牌')
  await button(1, '查看手牌').waitFor()
  assert.equal(await button(1, /^选牌 /).count(), 0)
  await click(1, '查看手牌')
  await button(1, /^选牌 /).waitFor()
  console.log('通过三端开局、无人叫重发、递增叫分、头像互动、手牌隔离、刷新恢复和盖牌')

  await selectPair(landlord)
  await shot(current(), 'follow')
  await move('不出')
  await move('不出')
  assert.equal(current(), landlord)
  assert.equal(game().lead, null)
  console.log('通过横屏滑动选牌、轮换提示、重选、手动出对和两家不出重新领牌')

  let steps = 0
  while (game().phase !== 'ended') {
    assert.ok(++steps < 170, '对局未结束')
    const i = current()
    if (game(i).hints.length) {
      await click(i, '提示')
      await move('出牌')
    } else await move('不出')
  }
  assert.ok(game().winnerIds.length)
  const totals = game().players.map(p => p.delta)
  assert.equal(totals.reduce((a, b) => a + b, 0), 0)
  for (const room of rooms) assert.deepEqual(room.players.map(p => p.score), totals)
  await wait(800)
  await shot(0, 'result')
  await shot(landlord, 'result-landscape')
  const remaining = game().players.findIndex(p => p.hand.length)
  await click(0, '查看余牌 ' + names[remaining])
  await shot(0, 'reveal')
  await click(0, '下一家')
  await click(0, '上一家')
  await click(0, '返回结算')
  await click(0, '本房战绩')
  await shot(0, 'scores')
  await click(0, '关闭')
  await click(0, '再来一局')
  await synced(r => r.game.phase === 'bid' && r.game.handNumber === 2)
  for (const r of rooms) {
    assert.equal(r.code, code)
    assert.deepEqual(r.players.map(p => p.score), totals)
    assert.ok(r.players.every(p => p.played === 1))
    assert.ok(r.game.players.every(p => p.delta === 0))
    assert.ok(r.game.players.every(p => !('hand' in p)))
  }
  await move('3分')
  assert.equal(game().baseScore, 3)
  assert.equal(game().phase, 'play')
  await click(0, '房间菜单')
  await click(0, '回到房间')
  await click(0, '确认')
  await synced(r => !r.game)
  assert.deepEqual(errors, [])
  console.log('通过后续 ' + steps + ' 步、结算、战绩、跨局积分与返回房间')
} catch (error) {
  console.error(errors)
  for (const [i, p] of pages.entries()) {
    console.error(i, rooms[i]?.game?.phase, await p.locator('button').evaluateAll(nodes => nodes.map(n => n.getAttribute('aria-label'))))
    await shot(i, 'failure-' + i)
  }
  throw error
} finally {
  await close()
}
