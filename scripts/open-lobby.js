import { runtimeEnv, startPlaytestServer } from './playtest-server.js'

const origins = new WeakMap()

export async function launchPlaytest({ page, douzero } = {}) {
  const server = await startPlaytestServer({ check: process.argv.includes('--check'), douzero })
  let browser
  const close = async () => {
    origins.delete(browser)
    try { await browser?.close() } finally { await server.close() }
  }
  try {
    const { chromium } = await import('playwright')
    browser = await chromium.launch({
      channel: process.env.TEST_BROWSER || 'chrome', headless: true,
      args: ['--no-proxy-server'], env: runtimeEnv(),
    })
    origins.set(browser, server.url)
    return { browser, url: server.url, page: page ? await browser.newPage(page) : undefined, close }
  } catch (error) {
    await close()
    throw error
  }
}

// Gameplay tests start as returning players. Set this before the first draw.
export async function markGuideRead(page, url) {
  await page.addInitScript(origin => {
    if (location.origin === origin) localStorage.setItem('lobbyTourV1', 'done')
  }, new URL(url).origin)
}

export async function openLobby(page, url, { keepGuide = false, ...options } = {}) {
  if (new URL(url).origin !== origins.get(page.context().browser())) {
    throw Error('联机测试不能访问本次临时服务以外的地址')
  }
  if (!keepGuide) await markGuideRead(page, url)
  await page.goto(url, options)
}
