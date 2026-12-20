import { mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { launchPlaytest, openLobby } from './open-lobby.js'

const {url,browser,close}=await launchPlaytest()
const errors=[],phones=[],views=[]
let pairing,room,connections=0
const phoneSize={viewport:{width:390,height:844},hasTouch:true}
function watch(p){
  p.setDefaultTimeout(5000)
  p.on('pageerror',e=>errors.push(e.message))
  return p
}
async function player(name){
  const page=watch(await browser.newPage(phoneSize))
  const host=!phones.length
  phones.push(page)
  page.on('websocket',ws=>ws.on('framereceived',({payload})=>{
    const data=JSON.parse(payload)
    if(host&&data.type==='screenStatus')pairing=data
    if(host&&data.type==='state')room=data.room
    if(data.type==='error')errors.push(data.message)
  }))
  await page.addInitScript(({name,avatar})=>{
    localStorage.setItem('profile',JSON.stringify({name,avatar}))
    Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.copied=text}}})
  },{name,avatar:host?3:1})
  await openLobby(page,host?url:url+'/?room='+room.code)
  return page
}
const btn=(p,name)=>p.getByRole('button',{name,exact:true}).last()
const click=async(p,name)=>{
  await btn(p,name).click()
  await p.waitForTimeout(130)
}
const shot=(page,name)=>page.screenshot({path:'.artifacts/screen-'+name+'.png'})
const panel=async p=>{await click(p,'房间菜单');await click(p,'聚会大屏')}
const tv=watch(await browser.newPage({viewport:{width:1280,height:720}}))
tv.on('websocket',ws=>{
  connections++
  ws.on('framereceived',({payload})=>{
    const data=JSON.parse(payload)
    if(data.type==='screenState')views.push(data.room)
  })
})
async function pair(code){
  await tv.locator('#digits').fill(code)
  await tv.locator('button[type="submit"]').click()
}
try{
  await mkdir('.artifacts',{recursive:true})
  const a=await player('橘子')
  await click(a,'创建房间')
  await click(a,'创建德州扑克房间')
  const b=await player('小丸子')
  await click(b,'进入房间')
  await click(b,'房间菜单')
  assert.equal(await btn(b,'聚会大屏').count(),0)
  await click(b,'关闭')
  await click(a,'聚会大屏')
  await click(a,'复制大屏网址')
  const link=await a.evaluate(()=>window.copied)
  assert.equal(new URL(link).pathname,'/screen.html')
  assert.equal(new URL(link).search,'')
  await click(a,'生成配对码')
  await btn(a,'刷新配对码').waitFor()
  const first=pairing.code
  await click(a,'刷新配对码')
  assert.notEqual(first,pairing.code)
  await tv.goto(new URL('/screen.html',url).href)
  await shot(tv,'entry')
  await pair(first)
  await tv.getByText(/不正确|已过期/).waitFor()
  await pair(pairing.code)
  await tv.locator('.seat').first().waitFor()
  await btn(a,'断开大屏').waitFor()
  assert.equal(await tv.locator('.seat').count(),2)
  assert.equal(room.players.length,2)
  assert.equal(await tv.evaluate(()=>localStorage.length),0)
  assert.equal(new URL(tv.url()).search,'')
  await shot(a,'controls')
  await shot(tv,'standby')
  await click(a,'关闭')
  await shot(a,'lobby')
  await click(b,'准备好了')
  await click(a,'开始游戏')
  await tv.locator('#clock').waitFor()
  const seconds=await tv.locator('.seconds').textContent()
  await tv.waitForTimeout(1210)
  assert.notEqual(await tv.locator('.seconds').textContent(),seconds)
  await shot(tv,'playing')
  await tv.reload()
  await tv.locator('#clock').waitFor()
  assert.ok(connections>=3)
  assert.ok(views.every(view=>!view.code&&!view.game?.players.some(p=>'cards'in p||'hand'in p)))
  await click(a,'弃牌')
  await tv.getByText('本局结束',{exact:true}).first().waitFor()
  await panel(a)
  await click(a,'播放精彩回顾')
  await tv.locator('.story').waitFor()
  assert.equal(await tv.locator('.story').textContent(),views.at(-1).highlights[0].text)
  await shot(tv,'reel')
  await click(a,'关闭')
  await click(a,'再来一局')
  await tv.locator('#clock').waitFor()
  assert.equal(await tv.locator('.story').count(),0)
  await click(b,'弃牌')
  await click(a,'回到房间')
  await click(a,'换游戏')
  await click(a,'切换到斗地主')
  await tv.getByText('斗地主',{exact:true}).waitFor()
  await panel(a)
  await click(a,'断开大屏')
  await tv.locator('#pair').waitFor()
  assert.equal(await tv.locator('#board').textContent(),'')
  assert.equal(await tv.evaluate(()=>sessionStorage.length),0)
  await click(a,'生成配对码')
  await pair(pairing.code)
  await tv.locator('.seat').first().waitFor()
  await click(tv,'退出大屏')
  await btn(a,'生成配对码').waitFor()
  assert.deepEqual(errors,[])
  console.log('两台手机与独立大屏通过配对、只读、倒计时、重连、回顾、重赛、切换、双向撤销测试')
}catch(error){
  console.error(errors)
  await shot(tv,'failure')
  if(phones[0])await shot(phones[0],'failure-phone')
  throw error
}finally{await close()}
