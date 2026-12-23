import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdir, readdir, readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname } from 'node:path'
import { chromium } from 'playwright'
import { runtimeEnv } from './playtest-server.js'

const prefix = '/PengGeJu/'
const root = new URL('../dist/pages/', import.meta.url)
const shots = '.artifacts/pages'
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.webp': 'image/webp', '.wav': 'audio/wav', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
}
const games = [
  ['ddz', /^选牌 .+ #17$/], ['spy', /^查看我的词语$/], ['poker', /^亮牌$/],
  ['uno', /^盖住手牌$/], ['fuse', /^手牌 /], ['sync', /^选择 A /],
  ['dice', /看骰|骰盅|摇骰/], ['sketch', /^输入答案$/], ['tianji', /^锁定排阵$/],
]

// Host only the built files. In particular there is no fallback for /, /lan,
// /ws, or a path that drops the repository prefix.
const files = new Map()
async function collect(path = '') {
  for (const entry of await readdir(new URL(path, root), { withFileTypes: true })) {
    const key = path + entry.name
    if (entry.isDirectory()) await collect(key + '/')
    else if (entry.isFile()) files.set(prefix + key, await readFile(new URL(key, root)))
  }
}
await collect()
await mkdir(shots, { recursive: true })
const issues = []
const server = createServer((req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost')
  const key = pathname.endsWith('/') ? pathname + 'index.html' : pathname
  const file = files.get(key)
  if (!file || !['GET', 'HEAD'].includes(req.method)) {
    issues.push('未找到本地静态资源 ' + pathname)
    return res.writeHead(404).end()
  }
  res.writeHead(200, {
    'Content-Type': types[extname(key)] || 'application/octet-stream',
    'Content-Length': file.length, 'Cache-Control': 'no-store',
  })
  res.end(file)
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const base = 'http://localhost:' + server.address().port + prefix

async function inspect(page, name) {
  const result = await page.evaluate(async () => ({
    width: innerWidth,
    content: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth),
    brokenImages: Array.from(document.images).filter(img => !img.naturalWidth).length,
    storage: [localStorage.length, sessionStorage.length, (await indexedDB.databases()).length, (await caches.keys()).length],
  }))
  assert.equal(result.width, page.viewportSize().width, name + ' 页面宽度与视口不符')
  assert.ok(result.content <= result.width + 1, name + ' 出现横向溢出 ' + result.content + '/' + result.width)
  assert.equal(result.brokenImages, 0, name + ' 有图片没有加载')
  assert.deepEqual(result.storage, [0, 0, 0, 0], name + ' 使用了本地存储')
  assert.equal((await page.context().cookies()).length, 0, name + ' 写入了 Cookie')
  assert.deepEqual(issues, [], name + ' 运行异常 ' + issues.join(' / '))
}

async function exercise(browser, device, width, height) {
  const mobile = device === 'mobile'
  const context = await browser.newContext({
    viewport: { width, height }, hasTouch: mobile, isMobile: mobile, serviceWorkers: 'block',
  })
  await context.route('**/*', route => {
    const url = route.request().url()
    if (url.startsWith(base)) return route.continue()
    issues.push('发出了静态站点以外的请求')
    return route.abort('blockedbyclient')
  })
  await context.routeWebSocket(/.*/, ws => {
    issues.push('尝试连接 WebSocket')
    return ws.close()
  })
  context.on('response', r => { if (r.status() >= 400) issues.push('HTTP ' + r.status()) })
  context.on('requestfailed', r => issues.push('资源请求失败 ' + r.failure()?.errorText))
  context.on('weberror', e => issues.push(e.error().message))
  context.on('console', msg => { if (msg.type() === 'error') issues.push(msg.text()) })
  // Detect storage reads and temporary writes too, even if cleared on exit.
  await context.addInitScript(() => {
    for (const key of ['getItem', 'setItem', 'removeItem', 'clear']) {
      const original = Storage.prototype[key]
      Storage.prototype[key] = function (...args) {
        console.error('单机网页访问了浏览器存储 ' + key)
        return original.apply(this, args)
      }
    }
  })
  const page = await context.newPage()
  page.setDefaultTimeout(7000)
  const press = locator => mobile ? locator.tap() : locator.click()
  const button = name => page.getByRole('button', { name, exact: true })
  const screenshot = (name, fullPage = false) => page.screenshot({
    path: shots + '/' + device + '-' + name + '.png', fullPage, scale: 'css',
  })
  try {
    await page.goto(base, { waitUntil: 'networkidle' })
    await inspect(page, device + ' 首页')
    await screenshot('lobby', true)
    await press(page.getByRole('link',{name:'大屏演示'}))
    await page.waitForURL(base+'screen/')
    const scenes=page.getByRole('combobox')
    const stages={recap:'.story',scores:'.score-row',awards:'.award-title'}
    for(const scene of [...games.map(([id])=>id),...Object.keys(stages)]){
      await scenes.selectOption(scene)
      await page.locator(stages[scene]||'.subject').first().waitFor()
      await inspect(page,device+' 大屏 '+scene)
      await page.waitForTimeout(scene==='scores'?1600:680)
      await screenshot('screen-'+scene)
      if(scene==='poker'){
        await press(button('送花'))
        await page.locator('#fx').waitFor({state:'visible'})
        assert.match(await page.locator('#notice').textContent(),/送花/)
        await page.waitForTimeout(370)
        await screenshot('screen-gift')
        await press(button('减弱动效'))
        await press(button('送花'))
        assert.match(await page.locator('#notice').textContent(),/送花/)
        assert.equal(await page.locator('#fx').isHidden(),true)
        await press(button('喝彩'))
        assert.match(await page.locator('#notice').textContent(),/3 人一起/)
        assert.equal(await page.locator('#fx').isHidden(),true)
        await press(button('开启动效'))
      }else if(scene==='scores'){
        assert.deepEqual(await page.locator('.place').allTextContents(),['1','2','3','3','5','6'])
        await press(button('下一幕'))
        assert.deepEqual(await page.locator('.place').allTextContents(),['7','8'])
      }else if(scene==='awards'){
        assert.equal(await page.locator('.award-title').textContent(),'全场 MVP')
        await press(button('下一幕'))
        assert.equal(await page.locator('.award-name').count(),2)
        await press(button('下一幕'))
        await press(button('下一幕'))
        assert.equal(await page.locator('.award-name').count(),3)
        await page.waitForTimeout(850)
        await screenshot('screen-tied')
      }
    }
    await press(page.getByRole('link',{name:'返回'}))
    await page.waitForURL(base)
    const random = await page.getByRole('link', { name: /随机开一局/ }).evaluate(a => a.href)
    assert.ok(games.some(([id]) => random === base + 'play/?game=' + id), '随机入口没有指向本地游戏')
    await press(button('送花'))
    // Keep the production CSP intact. waitForFunction can evaluate a string
    // in the page's main world, which Chromium correctly rejects here.
    const visible = await page.evaluate(async () => {
      const fx = document.querySelector('canvas.fx')
      const until = performance.now() + 1800
      do {
        if (fx?.width && fx.getContext('2d').getImageData(0, 0, fx.width, fx.height).data.some(v => v)) return true
        await new Promise(requestAnimationFrame)
      } while (performance.now() < until)
      return false
    })
    assert.ok(visible, '送花后画布始终为空')
    for (const [id, control] of games) {
      const path = 'play/?game=' + id
      const link = page.locator('a[href="' + path + '"]')
      await press(link.first())
      await page.waitForURL(base + path)
      const menu = button(/^(单机菜单|房间菜单|游戏菜单)$/)
      await menu.waitFor()
      if (await button('开始游戏').count()) await press(button('开始游戏'))
      await button(control).first().waitFor()
      // Let the opening deal finish before recording the table.
      await page.waitForTimeout(1500)
      await inspect(page, device + ' ' + id)
      if(id==='tianji'){
        await press(button('锁定排阵'))
        for(let i=0;i<3;i++){
          const open=button('开！')
          await open.waitFor()
          if(i===0)await screenshot('tianji-open')
          await press(open)
          await open.waitFor({state:'hidden'})
        }
        await button('再来一局').waitFor()
        await inspect(page,device+' 田忌赛马手动开牌和结算')
      }
      if (id === 'uno') assert.equal(await button(/^互动 机·/).count(), 3, 'UNO 应有三位机器人对手')
      assert.equal(await button(/^(邀请好友|创建房间|账号管理)$/).count(), 0, '单机版不应出现联网操作')
      await screenshot(id)
      if(id==='poker'){
        await press(button('快捷互动'))
        await press(button('全桌干杯'))
        await page.waitForTimeout(1600)
        await screenshot('toast')
        await inspect(page,device+' 全桌干杯')
      }
      await press(menu)
      await button('对局设置').waitFor()
      if (id === 'ddz') {
        await screenshot('menu')
        await press(button('桌面主题'))
        await press(button('切换至复古街机'))
        await menu.waitFor()
        await screenshot('arcade')
        await press(menu)
        await press(button('音效设置'))
        await press(button('音量 50%'))
        await press(button('试听发牌'))
        await press(button('开启音乐'))
        await press(button('关闭音乐'))
        await press(button('关闭'))
        await press(menu)
      }
      await press(button('返回游戏厅'))
      await button('确认').waitFor()
      await inspect(page, device + ' ' + id + ' 退出确认')
      await press(button('确认'))
      await page.waitForURL(base, { waitUntil: 'networkidle' })
      await link.first().waitFor()
      await inspect(page, device + ' ' + id + ' 返回首页')
    }
    if (mobile) {
      await page.setViewportSize({ width: 320, height: 568 })
      await inspect(page, '320 像素宽首页')
      await screenshot('narrow', true)
    }
  } catch (error) {
    await screenshot('failure').catch(() => {})
    if (issues.length) console.error(issues)
    throw error
  } finally {
    await context.close()
  }
}

let browser
try {
  browser = await chromium.launch({
    channel: process.env.TEST_BROWSER || 'chrome', headless: true, env: runtimeEnv(),
    args: ['--no-proxy-server', '--disable-background-networking',
      '--host-resolver-rules=MAP localhost 127.0.0.1, MAP * ~NOTFOUND'],
  })
  await exercise(browser, 'desktop', 1440, 900)
  await exercise(browser, 'mobile', 390, 844)
  assert.deepEqual(issues, [])
  console.log('通过桌面、手机的大屏积分、颁奖、送花与弱动效检查，以及十八次单机开局和返回。无横向溢出、联网、存储或运行错误。截图位于 ' + shots)
} finally {
  try { await browser?.close() } finally { server.close() }
}
