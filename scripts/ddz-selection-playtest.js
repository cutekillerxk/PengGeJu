import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { build } from 'esbuild'
import { chromium } from 'playwright'
import { WebSocketServer } from 'ws'
import { classify } from '../server/games/ddz-combo.js'
import { create, view, act } from '../server/games/ddz.js'
import { clickTone } from './sound.js'
import { markGuideRead } from './open-lobby.js'
import { requireIsolatedTest } from './playtest-server.js'

requireIsolatedTest()

// Expected outcomes are explicit, independent of the classifier shared by the
// UI and server. T denotes ten, x and X are the two jokers.
const cases = [
  // Description, manual selection, outstanding trick, should the button work?
  ['飞机', '333444', '', true],
  ['飞机带单', '4445559T', '', true],
  ['飞机带一对作两单', '44455588', '', true],
  ['飞机带两对', '77788844KK', '', true],
  ['三连飞机带三对', '6667778883399KK', '', true],
  ['飞机主体不连续', '333555', '', false],
  ['飞机主体含 2', 'AAA222', '', false],
  ['飞机借主体第四张作翅膀', '33334445', '', false],
  ['飞机带双王', '333444xX', '', false],
  ['四带两单', '777789', '', true],
  ['四带一对作两单', '666699', '', true],
  ['四带两对', '77778899', '', true],
  ['四带双王', '7777xX', '', false],
  ['四带一张', '33334', '', false],
  ['四带两个同点对子', '33334444', '', false],
  ['王炸多带一张', 'xX5', '', false],
  ['顺子含 2', 'JQKA2', '', false],
  ['跟更大的三张', '444', '333', true],
  ['跟飞机只比主体', '77788834', '444555KA', true],
  ['跟飞机主体较小', '444555KQ', '77788836', false],
  ['跟飞机张数不一', '888999TTT', '333444', false],
  ['飞机带两对跟牌', 'KKKAAA77QQ', '3334445566', true],
  ['连对不能跟飞机', '778899', '333444', false],
  ['三带单不能跟三带对', '7778', '33344', false],
  ['四带两对跟牌', '77778899', '33334455', true],
  ['四带二不能跟炸弹', '777789', '3333', false],
  ['炸弹压顺子', '3333', '45678', true],
  ['大炸弹压小炸弹', '4444', '3333', true],
  ['小炸弹不能跟大炸弹', '4444', '5555', false],
  ['王炸压炸弹', 'xX', '2222', true],
  ['炸弹不能压王炸', '2222', 'xX', false],
]
const players = ['我', '下家', '上家'].map((name, avatar) => ({
  id: 'seat' + avatar, name, avatar, playing: true, online: true, score: 0,
}))
const me = players[0].id
const room = { code: '123456', hostId: me, gameId: 'ddz', players, settingsVersion: 0 }

function fixture(selected, previous, seq) {
  const game = create(players)
  const deck = [...game.bottom, ...game.players.flatMap(p => p.hand)].sort((a,b) => a.id-b.id)
  const take = ranks => [...ranks].map(rank => {
    const index = deck.findIndex(c => c.rank === '3456789TJQKA2xX'.indexOf(rank) + 3)
    assert.ok(index >= 0, '测试牌面重复用牌 '+selected+' 跟 '+previous)
    return deck.splice(index, 1)[0]
  })
  const trick = take(previous)
  const picks = take(selected)
  // Use a full landlord hand to exercise the two-row portrait layout. Keep
  // multiple legal wing choices so manual selection goes beyond the hint list.
  const extras = selected === '77778899' && !previous ? take('3344') : []
  const hand = [...picks, ...extras, ...deck.splice(0, 20-picks.length-extras.length)]
    .sort((a,b) => b.rank-a.rank || a.id-b.id)
  const [self, next, last] = game.players
  self.hand = hand
  next.hand = deck.splice(0, 17)
  last.hand = deck
  assert.ok(!previous || classify(trick))
  Object.assign(game, {
    seq, phase: 'play', landlordId: me, turnId: me, bottom: hand.slice(-3),
    lead: previous ? { ...classify(trick), cards: trick, id: last.id } : null,
  })
  const indices = hand.flatMap((c,i) => picks.includes(c) ? [i] : [])
  return { game, indices, ids: indices.map(i => hand[i].id) }
}

// Bundle current production sources in memory. No installed service, credentials
// or previous web build are used.
const bundle = await build({
  entryPoints: ['client/web.js'], platform: 'browser', target: 'es2018', bundle: true, write: false,
  define: { ENABLE_FUSE:'false', ENABLE_DDZ:'true', ENABLE_UNO:'false', ENABLE_POKER:'false', ENABLE_SPY:'false', ENABLE_SPY_PRACTICE:'false', WEBP_COVERS:'false' },
})
const files = new Map([
  ['/', ['text/html; charset=utf-8', await readFile('client/index.html')]],
  ['/app.js', ['text/javascript', bundle.outputFiles[0].contents]],
  ['/lan', ['application/json', '{}']],
  ['/assets/click.wav', ['audio/wav', clickTone()]],
  ['/assets/party.png', ['image/png', await readFile('client/assets/party.png')]],
  ['/assets/ddz.png', ['image/png', await readFile('client/assets/ddz.png')]],
])
const server = createServer((req,res) => {
  const file = files.get(req.url)
  if (!file) return res.writeHead(404).end()
  res.writeHead(200, { 'Content-Type': file[0] }).end(file[1])
})
const sockets = new WebSocketServer({ server, path: '/ws' })
const errors = [], actions = []
let browser, socket, renderedSeq
sockets.on('connection', ws => {
  socket = ws
  ws.on('message', data => {
    const msg = JSON.parse(data)
    if (msg.type === 'ping') ws.send(JSON.stringify({ type:'pong', time:msg.time, now:Date.now() }))
    else if (msg.type !== 'account') actions.push(msg)
  })
  ws.send(JSON.stringify({ type:'session', code:room.code, id:me, token:'local' }))
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')

try {
  browser = await chromium.launch({ channel:process.env.TEST_BROWSER || 'chrome', headless:true })
  const page = await browser.newPage({ hasTouch:true, reducedMotion:'reduce' })
  page.setDefaultTimeout(4000)
  page.on('pageerror', e => errors.push(e.message))
  page.on('websocket', ws => ws.on('framereceived', ({payload}) => {
    const msg = JSON.parse(payload)
    if (msg.type === 'state') renderedSeq = msg.room.game?.seq
  }))
  const origin = 'http://127.0.0.1:' + server.address().port
  await markGuideRead(page, origin)
  await page.goto(origin, { waitUntil:'networkidle' })
  const play = page.getByRole('button', { name:'出牌', exact:true })
  const cards = page.getByRole('button', { name:/^选牌 / })
  const paint = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  const publish = game => socket.send(JSON.stringify({type:'state', now:Date.now(), room:{...room,game}}))
  async function display(g, reset = true) {
    if (reset) publish(null) // clear selection only between independent fixtures
    publish(g)
    for (let i=0; renderedSeq!==g.seq && i<100; i++) await page.waitForTimeout(10)
    assert.equal(renderedSeq,g.seq)
    await paint()
  }
  const slotsOf = () => cards.evaluateAll(nodes => nodes.map(n => n.getBoundingClientRect().toJSON()))
  async function raised(slots) {
    const tops = await cards.evaluateAll(nodes => nodes.map(n => n.getBoundingClientRect().y))
    return tops.flatMap((y,i)=>y<slots[i].y-5?[i]:[])
  }
  const layouts = [[390,844],[844,390]]
  let seq = 0
  // Playwright's tap releases immediately. Hold a real Chrome touch contact
  // across the frame where the preceding player passes or beats the old lead.
  const input = await page.context().newCDPSession(page)
  const touch = (type, slot) => input.send('Input.dispatchTouchEvent', {
    type, touchPoints:slot ? [{x:slot.x+slot.width/2, y:slot.y+slot.height*.4}] : [],
  })
  const failures = []
  for (const [width,height] of layouts) {
    await page.setViewportSize({width,height})
    let submitSpot
    for (const pass of [true,false]) {
      const label = width+'×'+height+' 手指按住 99 时上家'+(pass?'不出':'出 KK')
      const {game,indices,ids} = fixture('99','44',++seq)
      const [,next,last] = game.players
      game.lead.id = next.id
      last.hand.push(...next.hand.splice(0,2))
      game.turnId = last.id
      const before = view(game,me)
      await display(before)
      const slots = await slotsOf()
      await touch('touchStart',slots[indices[0]])
      try {
        await touch('touchMove',slots[indices[1]])
        await paint()
        assert.deepEqual(await raised(slots),indices,label+' 更新前的预选')
        assert.equal(await play.count(),0)
        const kings = last.hand.filter(c=>c.rank===13).slice(0,2)
        assert.equal(kings.length,2)
        act(game,last.id,pass ? {type:'pass',seq} : {type:'play',ids:kings.map(c=>c.id),seq})
        const after = view(game,me)
        assert.equal(after.seq,++seq)
        assert.equal(after.turnId,me)
        assert.deepEqual(after.hand,before.hand)
        await display(after,false)
      } finally {
        await touch('touchEnd')
      }
      await paint()
      assert.deepEqual(actions,[],label+' 松手不应提交')
      const picked = await raised(slots)
      if (picked.join()!==indices.join()) {
        failures.push(label+'，松手后应保留 ['+indices+']，实际 ['+picked+']')
        continue
      }
      assert.equal(await play.count(),Number(pass),label+' 按新牌面检查出牌按钮')
      const action = {type:'play',ids,seq}
      if (pass) {
        submitSpot = await play.boundingBox()
        await play.tap()
        await paint()
        assert.deepEqual(actions.splice(0),[{type:'act',action}],label+' 提交新 seq')
        act(game,me,action)
      } else {
        if (submitSpot) {
          const {x,y,width:w,height:h} = submitSpot
          await page.touchscreen.tap(x+w/2,y+h/2)
          await paint()
        }
        assert.deepEqual(actions,[],label+' 99 不能压 KK')
        assert.throws(()=>act(game,me,action))
      }
    }
  }
  await input.detach()
  assert.deepEqual(failures,[],'跨回合滑选失败')
  console.log('横、竖屏跨回合预选通过，保留对子并按新牌面检查能否提交')

  for (const [width,height] of layouts) {
    await page.setViewportSize({width,height})
    const disabledSpot = new Map()
    let manualOnly = 0, accepted = 0
    for (const [name, selected, previous, legal] of cases) {
      const label = width+'×'+height+' '+name+' '+selected+(previous?' 跟 '+previous:'')
      const {game, indices, ids} = fixture(selected,previous,++seq)
      const g = view(game, me)
      const hinted = g.hints.some(h => h.length === ids.length && h.every(id => ids.includes(id)))
      if (legal && !hinted) manualOnly++
      await display(g)
      assert.equal(await cards.count(),20,label)
      const slots = await slotsOf()
      assert.equal(new Set(slots.map(v=>v.y)).size,width<height?2:1,label)
      // Touch the visible portion of each face in reverse order. No DOM clicks,
      // hint button or client-side mutation of the selected cards.
      for (const index of [...indices].reverse()) {
        const {x,y,width:w,height:h} = slots[index]
        await page.touchscreen.tap(x+w/2,y+h*.4)
      }
      await paint()
      assert.deepEqual(await raised(slots),indices,label)
      assert.equal(await play.count(),Number(legal),label+' 出牌按钮可用性')
      assert.equal(actions.length,0,label+' 未确认前不应提交')
      if (legal) {
        disabledSpot.set(!!previous, await play.boundingBox())
        await play.tap()
      } else {
        // A disabled button has no accessibility target. Tap its physical
        // location in the same control layout and verify the wire stays quiet.
        const {x,y,width:w,height:h} = disabledSpot.get(!!previous)
        await page.touchscreen.tap(x+w/2,y+h/2)
      }
      await paint()
      assert.deepEqual(errors,[],label)
      const action = {type:'play',ids,seq}
      if (legal) {
        assert.deepEqual(actions.splice(0),[{type:'act',action}],label+' 客户端提交')
        act(game,me,action)
        assert.deepEqual(game.lead.cards.map(c=>c.id),ids,label+' 服务端收牌')
        accepted++
      } else {
        assert.equal(actions.length,0,label+' 禁用状态仍提交')
        assert.throws(()=>act(game,me,action),label+' 服务端错误接受')
      }
    }
    assert.ok(manualOnly>0,'缺少提示之外的合法选择')
    console.log(width+'×'+height+' 通过 '+cases.length+' 组，合法 '+accepted+'，其中提示之外 '+manualOnly+'，拦截 '+(cases.length-accepted)+' 组')
  }
} finally {
  await browser?.close()
  for (const ws of sockets.clients) ws.terminate()
  sockets.close()
  server.close()
}
