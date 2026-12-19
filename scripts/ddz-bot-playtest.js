import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { mkdir } from 'node:fs/promises'
import { launchPlaytest, openLobby } from './open-lobby.js'

const levels = { easy:'休闲',normal:'标准',hard:'高手' }
const level = process.env.TEST_DDZ_LEVEL || 'hard'
assert.ok(Object.hasOwn(levels,level))
const { url, page, close } = await launchPlaytest({ douzero: true, page: { viewport: { width: 390, height: 844 }, hasTouch: true } })
page.setDefaultTimeout(9000)
const states = [], errors = [], reactions = []
let me, left = false
const button = name => page.getByRole('button', { name, exact: true }).last()
const click = name => button(name).click()

// Consume every broadcast, including consecutive turns played by the two bots.
page.on('pageerror', error => errors.push(error.message))
page.on('websocket', socket => socket.on('framereceived', ({ payload }) => {
  const msg = JSON.parse(payload)
  if (msg.type === 'error') errors.push(msg.message)
  if (msg.type === 'session') me = msg.id
  if (msg.type === 'state') states.push(msg.room)
  if (msg.type === 'react') reactions.push(msg)
  if (msg.type === 'left') left = true
}))

async function until(check, reason) {
  const deadline = Date.now() + 20000
  while (!check()) {
    if (errors.length) throw Error(errors.join(' / '))
    if (Date.now() >= deadline) throw Error(reason)
    await wait(25)
  }
}

function checkPrivacy(room) {
  const g = room.game
  assert.ok([...room.players, ...g.players].every(p => !('cards' in p) && !('hints' in p)))
  assert.ok(room.players.every(p => !('hand' in p)))
  if (g.phase === 'ended') {
    assert.ok(g.players.every(p => p.hand.length === p.count))
    assert.deepEqual(g.players.find(p => p.id === me).hand, g.hand)
  } else assert.ok(g.players.every(p => !('hand' in p)))
  assert.ok(!('deck' in g) && !('options' in g) && !('history' in g), '模型输入不应下发到浏览器')
  const ids = new Set(g.hand.map(c => c.id))
  assert.equal(ids.size, g.hand.length)
  assert.equal(ids.size, g.players.find(p => p.id === me).count)
  if (g.phase === 'bid') assert.deepEqual(g.bottom, [])
  if (g.turnId !== me || g.phase !== 'play') assert.deepEqual(g.hints, [])
  assert.ok(g.hints.every(hint => hint.every(id => ids.has(id))))
  assert.ok(!g.lastAction?.cards.some(c => ids.has(c.id)), '已经打出的牌仍在手中')
}

try {
  await page.addInitScript(() => localStorage.setItem('profile', JSON.stringify({ name: '青柠', avatar: 3 })))
  await openLobby(page, url, { waitUntil: 'networkidle' })
  await click('创建房间')
  await click('创建斗地主房间')
  await click('上桌与观战')
  await click(levels[level])
  await until(()=>states.at(-1)?.botLevel===level,'难度设置未同步')
  await click('关闭')
  await click('添加机器人')
  await click('确认人数')
  await until(()=>states.at(-1)?.players.filter(p=>p.bot).length===2,'机器人未入座')
  await click('开始游戏')

  let previous, chosen, steps = 0, botTurns = 0
  for (;;) {
    await until(() => states.length, '等待下一手超时')
    const room = states.shift()
    const g = room.game
    if (!g) continue
    assert.equal(room.gameId, 'ddz')
    assert.equal(g.botLevel,level)
    if (level!=='easy') assert.equal(room.douzero, true, '未启用 DouZero 模型')
    checkPrivacy(room)
    if (!previous) {
      assert.equal(room.hostId, me)
      assert.equal(room.players.length, 3)
      assert.equal(room.players.filter(p => p.bot).length, 2)
      assert.equal(g.phase, 'bid')
      assert.equal(g.hand.length, 17)
    } else {
      if (g.seq === previous.seq) continue
      assert.equal(g.seq, previous.seq + 1)
      assert.equal(g.lastAction.id, previous.turnId)
      if (previous.phase === 'play' && previous.turnId !== me) botTurns++
      assert.equal(g.modelPlays + g.rulePlays, botTurns)
      if (previous.turnId === me) {
        assert.equal(g.lastAction.auto, false, '真人回合意外超时')
        if (chosen) assert.deepEqual(g.lastAction.cards.map(c => c.id).sort(), [...chosen].sort())
      }
    }
    if (g.phase === 'ended') {
      assert.ok(g.baseScore > 0 && g.winnerIds.length > 0)
      if (level==='easy') assert.equal(g.modelPlays,0)
      // A short mixed-policy deal is allowed to use either source exclusively.
      if (level==='hard') assert.ok(g.modelPlays+g.finishPlays > 0, '高手档未采用任何模型行动或残局修正')
      assert.equal(g.players.reduce((sum, p) => sum + p.delta, 0), 0)
      await button('再来一局').waitFor()
      await mkdir('.artifacts', { recursive:true })
      const suffix=level==='hard'?'':'-'+level
      await page.screenshot({ path: '.artifacts/ddz-model-result'+suffix+'.png' })
      await click('喝彩')
      await until(()=>reactions.at(-1)?.targetId===null,'结算喝彩未送达')
      assert.equal(reactions.at(-1).kind,'nice')
      console.log('通过斗地主陪练，机器人出牌或过牌 ' + botTurns + ' 次，DouZero ' + g.modelPlays + ' 次，规则 ' + g.rulePlays + ' 次，其中收尾修正 ' + g.finishPlays + ' 次，手牌隔离和结算正常')
      break
    }
    assert.ok(++steps <= 170, '本局未能正常结束')
    previous = g
    if (g.turnId !== me) continue
    if (!reactions.length && g.lead && g.lead.id!==me) {
      const target=room.players.find(p=>p.id===g.lead.id)
      await click('赞 '+target.name)
      await until(()=>reactions.length,'出牌点赞未送达')
      assert.deepEqual(reactions[0],{type:'react',id:me,targetId:target.id,kind:'nice'})
    }
    chosen = null
    if (g.phase === 'bid') {
      await click('3分')
    } else if (g.hints.length) {
      // The server sorts legal suggestions by cost. The first tap selects the lowest.
      chosen = g.hints[0]
      await click('提示')
      await click('出牌')
    } else {
      assert.ok(g.canPass)
      await click('不出')
    }
  }
  await click('房间菜单')
  await click('退出房间')
  await click('确认')
  await until(() => left, '未能退出陪练房间')
  assert.deepEqual(errors, [])
} finally {
  await close()
}
