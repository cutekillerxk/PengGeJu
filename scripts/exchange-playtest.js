import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
import {setTimeout as wait} from 'node:timers/promises'
import {launchPlaytest,openLobby} from './open-lobby.js'

const {browser,url,close}=await launchPlaytest()
const errors=[],wall=[],events=[]
let pairing,room,report
const button=(page,name)=>page.getByRole('button',{name,exact:true}).last()
const shot=(page,tag)=>page.screenshot({path:'.artifacts/exchange-'+tag+'.png'})
const tap=async(page,name)=>{
  await button(page,name).tap()
  await wait(80)
}
async function until(check){
  for(let i=0;i<180;i++){
    if(errors.length)throw Error(errors.join(' / '))
    if(check())return
    await wait(30)
  }
  throw Error('状态未同步 '+check)
}
async function client(width,height,receive){
  const p=await browser.newPage({viewport:{width,height},hasTouch:true})
  p.setDefaultTimeout(5500)
  p.on('pageerror',e=>errors.push(e.message))
  p.on('websocket',ws=>ws.on('framereceived',({payload})=>{
    const msg=JSON.parse(payload)
    if(msg.type==='error')errors.push(msg.message)
    receive(msg)
  }))
  return p
}
async function phone(name,avatar,host){
  const p=await client(host?390:320,host?844:568,msg=>{
    if(host&&msg.type==='state')room=msg.room
    if(host&&msg.type==='screenStatus')pairing=msg
    if(host&&msg.type==='party')report=msg.report
    if(host&&msg.type==='react')events.push(msg)
  })
  await p.addInitScript(profile=>{
    localStorage.setItem('profile',JSON.stringify(profile))
    localStorage.setItem('motion','full')
    Object.defineProperty(navigator,'clipboard',{value:{writeText:async value=>{window.copied=value}}})
  },{name,avatar})
  await openLobby(p,host?url:url+'/?room='+room.code)
  if(host){
    await tap(p,'创建房间')
    await tap(p,'创建德州扑克房间')
    await until(()=>room?.code)
  }else await tap(p,'进入房间')
  return p
}

try{
  await mkdir('.artifacts',{recursive:true})
  const a=await phone('小满',1,true), b=await phone('阿柚',3,false)
  const tv=await client(1280,720,msg=>wall.push(msg))
  await tap(a,'聚会大屏')
  await tap(a,'生成配对码')
  await until(()=>pairing?.code)
  await tv.goto(new URL('/screen.html',url).href)
  await tv.locator('#digits').fill(pairing.code)
  await tv.locator('button[type="submit"]').click()
  await tv.locator('.seat').first().waitFor()
  await tap(a,'关闭')
  await tap(b,'准备好了')
  await tap(a,'开始游戏')
  await button(a,'亮牌').waitFor()
  const before=structuredClone(room.game)
  const send=async(label,reply,kind)=>{
    await tap(a,label==='全桌干杯'?'快捷互动':'互动 阿柚')
    if(label==='碰杯')await shot(a,'menu')
    await tap(a,label)
    await button(b,reply).waitFor()
    if(label==='碰杯')await shot(b,'offer')
    await tap(b,reply)
    await until(()=>events.some(e=>e.kind===kind&&(kind!=='tomato'||e.counter))&&
      wall.some(e=>e.type==='screenReact'&&e.kind===kind))
    assert.equal(await button(b,reply).count(),0)
    assert.deepEqual(room.game,before)
    await wait(480)
    if(label==='碰杯'){
      await shot(a,'cheers')
      await shot(tv,'wall')
    }
    await wait(1300)
  }
  await send('碰杯','回应碰杯','pairedToast')
  await send('全桌干杯','加入干杯','joinedToast')
  await send('扔番茄','反击番茄','tomato')
  assert.ok(events.some(e=>e.kind==='tomato'&&e.counter))
  assert.ok(wall.every(m=>m.type!=='reactOffer'&&!JSON.stringify(m).includes('ticket')))
  await tap(a,'加注')
  await tap(a,'全下')
  await tap(a,'确认全下')
  await tap(b,/^全下跟注 /)
  await tap(b,'确认全下')
  await until(()=>room.game.phase==='ended')
  await wait(1700)
  assert.ok(room.game.players.some(p=>p.winningMask))
  await shot(a,'showdown')
  await tap(a,'聚会战报')
  await until(()=>report?.total)
  assert.equal(report.social.length,3)
  await shot(a,'report')
  await tap(a,'复制战报')
  const copy=await a.evaluate(()=>window.copied)
  assert.match(copy,/最佳酒友/)
  assert.match(copy,/最佳损友/)
  assert.doesNotMatch(copy,/ticket|targetId|winningMask/)
  const download=a.waitForEvent('download')
  await tap(a,'保存战报')
  await (await download).saveAs('.artifacts/exchange-poster.png')
  assert.deepEqual(errors,[])
  console.log('双端回应、反击、全桌干杯与大屏、摊牌及战报导出通过')
} finally {await close()}
