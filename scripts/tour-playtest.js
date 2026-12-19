import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { launchPlaytest, openLobby } from './open-lobby.js'

const { url: base, browser, close } = await launchPlaytest()
const errors=[]
const options={keepGuide:true,waitUntil:'networkidle'}
const key='lobbyTourV1'
const setup=async (width,height)=>{
  const page=await browser.newPage({viewport:{width,height},hasTouch:true,reducedMotion:'reduce'})
  page.setDefaultTimeout(7500)
  page.on('pageerror',error=>errors.push(error.message))
  const btn=name=>page.getByRole('button',{name,exact:true})
  const tap=async name=>{
    await btn(name).tap()
    await page.waitForTimeout(80)
  }
  const shot=label=>page.screenshot({path:'.artifacts/tour-'+label+'.png'})
  const status=()=>page.locator('#tour-info').textContent()
  const step=async index=>{
    await page.waitForFunction(n=>document.querySelector('#tour-info').textContent.includes('第 '+n+' 步'),index)
    assert.equal(await btn('创建房间').count(),0)
    assert.equal(await btn('编辑个人资料').count(),0)
    assert.equal(await btn('上一步').count(),+(index>1))
    const labels=await page.locator('main button').evaluateAll(list=>list.map(el=>el.getAttribute('aria-label')))
    assert.deepEqual(labels,['跳过引导',...(index>1?['上一步']:[]),index===5?'开始玩':'下一步'])
    for (const label of labels) {
      const b=await btn(label).boundingBox()
      const screen=page.viewportSize()
      assert.ok(b.x>=0 && b.y>=0 && b.x+b.width<=screen.width+1 && b.y+b.height<=screen.height+1,label+' 超出屏幕')
    }
  }
  return {page,btn,tap,shot,step,status}
}

try {
  await mkdir('.artifacts',{recursive:true})
  const {page,btn,tap,shot,step,status}=await setup(390,844)
  const events=[]
  page.on('websocket',socket=>socket.on('framesent',({payload})=>{
    const message=JSON.parse(payload)
    if(!['ping','account','getAccount'].includes(message.type)) events.push(message.type)
  }))
  await openLobby(page,base,options)
  await step(1)
  await shot('profile')
  await page.touchscreen.tap(358,32)
  await page.touchscreen.tap(290,640)
  await step(1)
  await tap('下一步')
  await step(2)
  await shot('create')
  await tap('上一步')
  await step(1)
  await tap('下一步')
  await tap('下一步')
  await step(3)
  assert.match(await status(),/6 位房号/)
  await shot('join')
  await page.setViewportSize({width:844,height:390})
  await page.waitForTimeout(120)
  await step(3)
  await tap('下一步')
  await step(4)
  await shot('landscape')
  await page.setViewportSize({width:390,height:844})
  await page.waitForTimeout(100)
  await tap('下一步')
  await step(5)
  await shot('rules')
  await tap('开始玩')
  await btn('创建房间').waitFor()
  assert.equal(await page.evaluate(k=>localStorage.getItem(k),key),'done')
  await page.reload({waitUntil:'networkidle'})
  await btn('加入房间').waitFor()
  assert.equal(await status(),'')
  await tap('编辑个人资料')
  await shot('replay')
  await tap('重看新手引导')
  await step(1)
  await tap('跳过引导')
  await btn('创建房间').waitFor()
  assert.deepEqual(events,[],'引导手势不应发出建房、入房或游戏请求')
  console.log('通过首次访问、遮罩防误触、切换横竖屏、完成记忆、重看与跳过')

  // Remove the read marker to mimic a seat that must be restored before a tour.
  await tap('创建房间')
  await tap('创建谁是卧底房间')
  await btn('邀请好友').waitFor()
  await page.evaluate(k=>localStorage.removeItem(k),key)
  await page.reload({waitUntil:'networkidle'})
  await btn('邀请好友').waitFor()
  assert.equal(await status(),'')
  await tap('房间菜单')
  await tap('退出房间')
  await tap('确认')
  await step(1)
  await tap('跳过引导')
  await page.reload({waitUntil:'networkidle'})
  await btn('创建房间').waitFor()
  assert.equal(await status(),'')
  await page.close()
  const invite=await setup(320,568)
  await openLobby(invite.page,base+'/?room=123456',options)
  await invite.btn('进入房间').waitFor()
  assert.equal(await invite.status(),'')
  await invite.tap('关闭')
  await invite.step(1)
  for(let n=2;n<=5;n++){
    await invite.tap('下一步')
    await invite.step(n)
  }
  await invite.shot('small')
  await invite.tap('开始玩')
  await invite.page.close()
  console.log('通过重连与邀请优先、返回大厅补看引导、320 宽小屏')
  assert.deepEqual(errors,[])
} finally {
  await close()
}
