import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
import {setTimeout as wait} from 'node:timers/promises'
import {launchPlaytest,openLobby} from './open-lobby.js'

const {url,page,close}=await launchPlaytest({page:{viewport:{width:390,height:844},hasTouch:true}})
const errors=[],acts=[]
let theme,room
const button=name=>page.getByRole('button',{name,exact:true}).last()
const click=async name=>{await button(name).click({timeout:4500});await wait(60)}
const shot=name=>page.screenshot({path:'.artifacts/feel-'+name+'.png'})
const size=async name=>{
  const b=button(name)
  await b.waitFor({timeout:4500})
  const {x,y,width,height}=await b.boundingBox()
  return [x+width/2,y+height/2]
}
const drag=async([x,y],dx,dy)=>{
  await page.mouse.move(x,y)
  await page.mouse.down()
  await page.mouse.move(x+dx,y+dy,{steps:7})
  await wait(70)
}
const leave=async()=>{
  await click('房间菜单')
  await click('退出房间')
  await click('确认')
}
async function until(check){
  for(let i=0;i<125;i++){
    if(errors.length)throw Error(errors.join(' / '))
    if(check())return
    await wait(40)
  }
  throw Error('等待状态超时 '+String(check))
}
page.on('pageerror',e=>errors.push(e.message))
page.on('websocket',ws=>{
  ws.on('framereceived',({payload})=>{
    const msg=JSON.parse(payload)
    if(msg.type==='error')errors.push(msg.message)
    if(msg.type==='account')theme=msg.account.growth.look.theme
    if(msg.type==='state')room=msg.room
  })
  ws.on('framesent',({payload})=>{
    const msg=JSON.parse(payload)
    if(msg.type==='act')acts.push(msg)
  })
})

try{
  await mkdir('.artifacts',{recursive:true})
  await page.addInitScript(()=>{
    localStorage.setItem('profile',JSON.stringify({name:'小七',avatar:3}))
    const start=AudioBufferSourceNode.prototype.start
    window.samples=0
    AudioBufferSourceNode.prototype.start=function(...args){window.samples++;return start.apply(this,args)}
  })
  await openLobby(page,url,{waitUntil:'networkidle'})
  await click('单人陪练')
  await click('陪练拆弹搭档')
  await wait(1420)
  await click('房间菜单')
  await click('桌面主题')
  await shot('themes')
  await click('切换至深夜牌局')
  await until(()=>theme==='night')
  await click('房间菜单')
  await click('音效设置')
  await click('音量 60%')
  assert.equal(await page.evaluate(()=>localStorage.getItem('mixVolume')),'0.6')
  await shot('mix')
  const heard=()=>page.evaluate(()=>window.samples)
  const before=await heard()
  for(const label of ['发牌','翻牌','筹码','颁奖'])await click('试听'+label)
  assert.equal(await heard()-before,4)
  await click('开启音乐')
  assert.equal(await page.evaluate(()=>localStorage.getItem('music')),'on')
  await click('关闭音乐')
  assert.equal(await page.evaluate(()=>localStorage.getItem('music')),'off')
  await click('关闭音效')
  assert.equal(await button('试听翻牌').count(),0)
  const silent=await heard()
  await click('关闭')
  const card=await size('手牌 查看')
  await drag(card,26,-38)
  await page.mouse.up()
  await wait(270)
  assert.equal(acts.length,0)
  assert.equal(await button('使用查看').count(),0)
  await drag(card,35,-188)
  await shot('carry')
  await page.mouse.up()
  await until(()=>room.game.toolsUsed===1)
  assert.equal(acts.length,1)
  assert.equal(await heard(),silent)
  await leave()
  theme=null
  await page.reload()
  await until(()=>theme==='night')
  await click('单人陪练')
  await click('陪练德州扑克')
  await wait(1700)
  await click('房间菜单')
  await click('开启音效')
  await click('关闭')
  await click('盖住手牌')
  const held=await size('查看手牌')
  await drag(held,-5,-60)
  await shot('peek')
  await page.mouse.up()
  assert.equal(await button('查看手牌').count(),1)
  assert.equal(acts.length,1,'偷看不能亮牌或下注')
  await click('查看手牌')
  await button('盖住手牌').waitFor({timeout:3000})
  await leave()
  await click('单人陪练')
  await click('陪练斗地主')
  await wait(1900)
  await click('房间菜单')
  await click('桌面主题')
  await click('切换至复古街机')
  await until(()=>theme==='arcade')
  await wait(250)
  await shot('arcade')
  assert.deepEqual(errors,[])
  console.log('通过拖牌、回弹、亮牌隔离、音量、静音、主题切换和持久化')
}catch(error){
  console.error(errors)
  await shot('error')
  throw error
}finally{await close()}
