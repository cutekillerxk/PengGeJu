import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
import { launchPlaytest } from './open-lobby.js'

// Serve the local mini-game bundle in an isolated browser page. Only the
// platform APIs are emulated. Touches, drawing, images and sockets are real.
const { url, browser, close } = await launchPlaytest()
const base = new URL(url)
const bundle = process.argv.includes('--check') ? '.artifacts/check/wechat/' : 'wechat/'
const socket = new URL('/ws', base)
socket.protocol = 'ws:'
const errors = []

function installWechat({ name, room, socketUrl }) {
  const events = {}
  const mock = window.mock = { events, labels: [], images: [], sessions: [] }
  const canvas = document.querySelector('canvas')
  const ctx = canvas.getContext('2d')
  const fill = ctx.fillRect.bind(ctx)
  const text = ctx.fillText.bind(ctx)
  const image = ctx.drawImage.bind(ctx)
  // Collect drawn label locations for taps without access to game internals.
  ctx.fillRect = (x, y, w, h) => {
    if (!x && !y && w === innerWidth && h === innerHeight) {
      mock.labels = []
      mock.images = []
    }
    fill(x, y, w, h)
  }
  ctx.fillText = (label, x, y, ...rest) => {
    const point = ctx.getTransform().transformPoint({ x, y })
    mock.labels.push({ label, x: point.x / devicePixelRatio, y: point.y / devicePixelRatio })
    text(label, x, y, ...rest)
  }
  ctx.drawImage = (img, ...args) => {
    mock.images.push(img.src.split('/').pop())
    image(img, ...args)
  }

  localStorage.setItem('pg:profile', JSON.stringify({ name, avatar: 0 }))
  window.wx = {
    createCanvas: () => canvas,
    createImage: () => new Image(),
    createInnerAudioContext: () => {
      const audio = new Audio()
      const play = audio.play.bind(audio)
      // wx.play() returns void. HTMLAudio rejects if a fast second tap stops it.
      audio.play = () => { play().catch(error => { if (error.name !== 'AbortError') throw error }) }
      audio.stop = () => { audio.pause(); audio.currentTime = 0 }
      return audio
    },
    getWindowInfo: () => ({
      windowWidth: innerWidth, windowHeight: innerHeight, pixelRatio: devicePixelRatio,
      safeArea: { top: 44, bottom: innerHeight - 34 },
    }),
    getMenuButtonBoundingClientRect: () => ({ bottom: 80 }),
    getLaunchOptionsSync: () => ({ query: { room } }),
    getStorageSync: key => localStorage.getItem(key),
    setStorageSync: (key, value) => localStorage.setItem(key, value),
    showShareMenu: options => { mock.menu = options.menus },
    showKeyboard: options => { mock.keyboard = options },
    shareAppMessage: payload => { mock.shared = payload },
    connectSocket({ url }) {
      if (url !== 'ws://127.0.0.1:8788/ws') throw new Error('仅测试本地构建')
      // Validate the actual development bundle before redirecting only the
      // mock transport to the isolated server chosen by the test runner.
      const socket = mock.socket = new WebSocket(socketUrl)
      socket.addEventListener('message', ({ data }) => {
        const msg = JSON.parse(data)
        if (msg.type === 'session') mock.sessions.push({ id: msg.id, code: msg.code })
        if (msg.type === 'state') {
          mock.room = msg.room
          mock.synced = mock.sessions.length
        }
        if (msg.type === 'pong') mock.online = true
        if (msg.type === 'left') mock.room = null
        if (msg.type === 'error') throw new Error(msg.message)
      })
      return {
        onOpen: fn => socket.addEventListener('open', fn),
        onClose: fn => socket.addEventListener('close', fn),
        onError: fn => socket.addEventListener('error', fn),
        onMessage: fn => socket.addEventListener('message', fn),
        send: ({ data }) => socket.send(data),
        close: () => socket.close(),
      }
    },
  }
  for (const key of ['ShareAppMessage', 'Hide', 'Show', 'WindowResize', 'TouchStart', 'TouchMove', 'TouchEnd', 'TouchCancel', 'KeyboardInput', 'KeyboardConfirm', 'KeyboardComplete']) {
    wx['on' + key] = fn => { events[key] = fn }
  }
  for (const key of ['TouchStart', 'TouchMove', 'TouchEnd', 'TouchCancel']) {
    canvas.addEventListener(key.toLowerCase(), e => {
      events[key]({ changedTouches: [...e.changedTouches], touches: [...e.touches] })
    })
  }
}

async function launch(name, room = '') {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true,
  })
  page.setDefaultTimeout(5000)
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(new URL('/health', base).href)
  await page.route(base.origin + '/wx/assets/**', route => {
    const file = new URL(route.request().url()).pathname.slice('/wx/'.length)
    if (/^assets\/[a-z]+\.(png|wav)$/.test(file)) return route.fulfill({ path: bundle + file })
    return route.abort()
  })
  await page.setContent('<base href="/wx/"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0}canvas{display:block;width:100vw;height:100vh;touch-action:none}</style><canvas></canvas>')
  await page.evaluate(installWechat, { name, room, socketUrl: socket.href })
  await page.addScriptTag({ path: bundle + 'game.js' })
  await page.waitForFunction(() => mock.online && mock.images.includes('party.png'))
  return page
}

async function tap(page, label, minCount = 1, scrolls = 0) {
  const point = await page.waitForFunction(({ label, minCount }) => {
    const hits = mock.labels.filter(hit => hit.label === label)
    return hits.length >= minCount && hits.at(-1)
  }, { label, minCount })
  const { x, y } = await point.jsonValue()
  if (y > 785 && scrolls < 4) {
    // The rules dialog can be taller than the usable screen.
    await page.evaluate(() => {
      for (const [type, clientY] of [['TouchStart', 690], ['TouchMove', 290], ['TouchEnd', 290]]) {
        const finger = { identifier: 0, clientX: 190, clientY }
        mock.events[type]({ changedTouches: [finger], touches: type === 'TouchEnd' ? [] : [finger] })
      }
      return new Promise(resolve => requestAnimationFrame(resolve))
    })
    return tap(page, label, minCount, scrolls + 1)
  }
  assert.ok(y > 80 && y < 810, '点击位置应避开胶囊和底部安全区')
  await page.touchscreen.tap(x, y)
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)))
}

async function leave(page) {
  await page.touchscreen.tap(31, 115)
  await tap(page, '退出房间')
  await tap(page, '确认')
  await page.waitForFunction(() => mock.room === null)
}

async function testSpyLibrary(host, guest) {
  await tap(host, '词库设置')
  await host.waitForFunction(() => mock.labels.some(t => t.label === '全部主题'))
  const labels = await host.evaluate(() => mock.labels.map(t => t.label))
  assert.doesNotMatch(labels.join(' '), /难度|入门|进阶|挑战/)
  assert.ok(labels.includes('可用 400 对'))
  for (const [theme, count] of [['动物世界', 54], ['', 400]]) {
    await tap(host, theme || '全部主题')
    await host.waitForFunction(n => mock.labels.some(t => t.label === '可用 ' + n + ' 对'), count)
    await tap(host, '应用词库')
    await guest.waitForFunction(({ theme, count }) => mock.room.spySettings.theme === theme &&
      mock.room.spySettings.count === count, { theme, count })
    assert.equal(await guest.evaluate(() => 'level' in mock.room.spySettings), false)
    await tap(host, '词库设置')
  }
  await tap(host, '我的词库')
  await tap(host, '新建词库')
  const input = async (label, value, multiline) => {
    await tap(host, label)
    assert.equal(await host.evaluate(() => mock.keyboard?.multiple), multiline)
    await host.evaluate(value => {
      mock.events.KeyboardInput({value})
      mock.events.KeyboardComplete({value})
      mock.keyboard=null
    }, value)
  }
  await input('输入词库名', '周末轰趴', false)
  await input('点此输入或粘贴词对', '仙人掌，芦荟\n梧桐 / 银杏', true)
  await tap(host, '保存词库')
  await tap(host, '应用词库')
  await guest.waitForFunction(() => mock.room.spySettings.custom && mock.room.spySettings.count === 2)
  assert.doesNotMatch(await guest.evaluate(() => JSON.stringify(mock.room)), /周末轰趴|仙人掌|梧桐/)
  console.log('通过微信模拟测试，动物世界 54 对、全部主题 400 对、软键盘多行录入、应用私有词库及房客隔离正常')
}

async function testUno(host, guest, code) {
  await tap(host, '换游戏')
  await tap(host, 'UNO')
  await guest.waitForFunction(() => mock.room.gameId === 'uno')
  assert.equal(await guest.evaluate(() => mock.room.code), code)
  assert.deepEqual(await guest.evaluate(() => mock.room.uno), { mode: 'party', challenge: true, timed: false })
  await tap(host,'添加机器人')
  await tap(host,'＋')
  await tap(host,'确认人数')
  await guest.waitForFunction(()=>mock.room.players.filter(p=>p.bot&&p.ready).length===3)
  await tap(host,'机器人 × 3')
  await tap(host,'清空')
  await tap(host,'确认人数')
  await Promise.all([host, guest].map(page => page.waitForFunction(() => mock.room.players.length === 2)))
  console.log('通过微信模拟测试，UNO 房主增减机器人与真人端同步正常')
  const before = await host.evaluate(() => mock.room.settingsVersion)
  await tap(host, '修改房规')
  await tap(host, '经典局')
  await tap(host, '关闭')
  await tap(host, '5 分钟')
  await tap(host, '保存房规')
  const rules = { mode: 'classic', challenge: false, timed: true }
  for (const page of [host, guest]) {
    await page.waitForFunction(previous => mock.room.settingsVersion > previous, before)
    assert.deepEqual(await page.evaluate(() => mock.room.uno), rules)
  }
  await tap(guest, '查看规则')
  await tap(guest, '知道了')
  await tap(guest, '准备好了')
  await host.waitForFunction(() => mock.room.players.every(p => p.ready))
  await host.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)))
  await tap(host, '开始游戏')
  const [first, second] = await Promise.all([host, guest].map(async page => {
    await page.waitForFunction(() => mock.room.game &&
      mock.labels.some(t => ['摸牌堆','下拉摸牌','滑动选色'].includes(t.label)))
    const game = await page.evaluate(() => mock.room.game)
    const { mode, challenge, timed } = game
    assert.deepEqual({ mode, challenge, timed }, rules)
    // The first draw-two card can give one player two additional cards.
    assert.ok([7, 9].includes(game.hand.length))
    assert.equal(game.players.length, 2)
    assert.ok(game.players.every(p => !p.hand && !p.cards))
    assert.equal(game.deck, undefined)
    return game
  }))
  assert.equal(first.seq, second.seq)
  const ids = [...first.hand, ...second.hand].map(card => card.id)
  assert.equal(new Set(ids).size, ids.length)
  const guestSeat = await guest.evaluate(() => mock.sessions[0])
  const activePage = first.turnId === guestSeat.id ? guest : host
  await activePage.screenshot({ path: '.artifacts/wx-uno.png', scale: 'css' })

  await guest.evaluate(() => {
    mock.events.Hide()
    mock.socket.close()
  })
  await host.waitForFunction(() => !mock.room.players[1].online)
  await guest.evaluate(() => mock.events.Show({ query: {} }))
  await guest.waitForFunction(() => mock.synced === 2)
  await host.waitForFunction(() => mock.room.players[1].online)
  assert.deepEqual(await guest.evaluate(() => mock.sessions[1]), guestSeat)
  const restored = await guest.evaluate(() => mock.room.game)
  assert.deepEqual(restored.hand, second.hand)
  assert.equal(restored.deadline, second.deadline)
  assert.equal(restored.seq, second.seq)
  await tap(guest, '查看手牌')
  await guest.waitForFunction(() => mock.labels.some(t => t.label === '盖住手牌'))
  console.log('通过微信模拟测试，原房切换 UNO、同步房规、查看说明、准备开局、私密发牌和断线恢复正常')
}

try {
  await mkdir('.artifacts',{recursive:true})
  const host = await launch('房主小橘')
  await tap(host,'下一步')
  await tap(host,'上一步')
  for(let n=0;n<4;n++)await tap(host,'下一步')
  await tap(host,'开始玩')
  await host.waitForFunction(()=>localStorage.getItem('pg:lobbyTourV1')==='done'&&!mock.labels.some(t=>t.label==='跳过'))
  console.log('通过微信模拟测试，首访高亮引导可前进、返回并完成')
  await host.waitForFunction(() => mock.images.includes('spy.png') && mock.images.includes('poker.png'))
  assert.equal(await host.evaluate(() => mock.images.includes('flux.png')),false)
  await host.screenshot({ path: '.artifacts/wx.png', scale: 'css' })
  await tap(host, '创建房间')
  await tap(host, '谁是卧底', 2) // Home card plus game choice in the dialog.
  await host.waitForFunction(() => mock.room?.gameId === 'spy')
  const seat = await host.evaluate(() => mock.sessions[0])
  assert.match(seat.code, /^\d{6}$/)
  await tap(host, '邀请好友')
  await tap(host, '分享给微信好友')
  const { menu, shared, system } = await host.evaluate(() => ({
    menu: mock.menu, shared: mock.shared, system: mock.events.ShareAppMessage(),
  }))
  assert.ok(menu.includes('shareAppMessage'))
  assert.deepEqual(shared, system)
  assert.deepEqual(shared, {
    title: '来碰个局！一起玩谁是卧底，房号 ' + seat.code,
    query: 'room=' + seat.code, imageUrl: 'assets/party.png',
  })
  await host.touchscreen.tap(10, 130)
  const guest = await launch('伙伴小蓝', new URLSearchParams(shared.query).get('room'))
  assert.equal(await guest.evaluate(()=>mock.labels.some(t=>t.label==='跳过')),false)
  await tap(guest, '进入房间')
  await host.waitForFunction(() => mock.room.players.length === 2)
  await guest.waitForFunction(() => mock.labels.some(t => t.label === '准备好了'))
  assert.equal(await guest.evaluate(() => mock.room.code), seat.code)
  console.log('通过微信模拟测试，画布、触摸创建房间、分享卡与带房号加入正常')

  await host.evaluate(() => {
    mock.events.Hide()
    mock.socket.close()
  })
  await guest.waitForFunction(() => !mock.room.players[0].online)
  await host.evaluate(() => mock.events.Show({ query: {} }))
  await host.waitForFunction(() => mock.sessions.length === 2 && mock.labels.some(t => t.label === '等待开局'))
  await guest.waitForFunction(() => mock.room.players[0].online)
  assert.deepEqual(await host.evaluate(() => mock.sessions[1]), seat)
  assert.equal(await guest.evaluate(() => mock.room.hostId), seat.id)
  assert.equal(await host.evaluate(() => mock.labels.some(t => /机器人|陪练/.test(t.label))),false)
  await testSpyLibrary(host,guest)
  await testUno(host, guest, seat.code)
  await leave(guest)
  await leave(host)
  for(const [id,title,size] of [['spy','谁是卧底',5],['uno','UNO',4],['poker','德州扑克',6],['ddz','斗地主',3],['fuse','拆弹搭档',4]]){
    await tap(host,'单人陪练')
    await host.waitForFunction(()=>mock.labels.filter(t=>t.label==='单人陪练').length>=2)
    const titles=await host.evaluate(()=>mock.labels.map(t=>t.label))
    assert.equal(titles.filter(label=>label==='谁是卧底').length,2)
    await tap(host,title,2)
    await host.waitForFunction(id=>mock.room?.gameId===id&&mock.room.game,id)
    const practice=await host.evaluate(()=>mock.room)
    assert.equal(practice.players.length,size)
    assert.equal(practice.players.filter(p=>p.bot&&p.playing).length,size-1)
    await host.evaluate(()=>new Promise(resolve=>requestAnimationFrame(resolve)))
    await leave(host)
  }
  console.log('通过微信模拟测试，卧底测试桌与四款牌局均可直接陪练并退出')
  assert.deepEqual(errors, [])
  console.log('通过微信模拟测试，切后台并断开连接后恢复原座位、保留房主权限并退出房间')
} catch (error) {
  if (errors.length) console.error(errors)
  throw error
} finally {
  await close()
}
