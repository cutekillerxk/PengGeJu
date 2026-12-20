import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
import {setTimeout as wait} from 'node:timers/promises'
import {launchPlaytest,openLobby} from './open-lobby.js'

const {browser,url,close}=await launchPlaytest()
const errors=[],devices=[]
const button=(p,name)=>p.getByRole('button',{name,exact:true}).last()
const shot=(p,tag)=>p.screenshot({path:'.artifacts/live-'+tag+'.png'})
async function tap(p,name){
  await button(p,name).tap()
  await wait(100)
}
async function until(check){
  for(let i=0;i<210;i++){
    if(errors.length)throw Error(errors.join(' / '))
    if(check())return
    await wait(50)
  }
  throw Error('未同步 '+check)
}
async function device(width,height){
  const p=await browser.newPage({viewport:{width,height},hasTouch:true})
  p.setDefaultTimeout(4500)
  p.log=[]
  p.on('pageerror',e=>errors.push(e.stack))
  p.on('websocket',ws=>ws.on('framereceived',({payload})=>{
    const msg=JSON.parse(payload)
    if(msg.type==='error')errors.push(msg.message)
    if(msg.type==='state')p.room=msg.room
    p.log.push(msg)
  }))
  devices.push(p)
  return p
}
async function phone(name,width,height,host){
  const p=await device(width,height)
  await p.addInitScript(profile=>{
    localStorage.setItem('profile',JSON.stringify(profile))
    localStorage.setItem('motion','full')
  },{name,avatar:devices.length})
  await openLobby(p,host?url:url+'/?room='+devices[0].room.code)
  if(host){
    await tap(p,'创建房间')
    await tap(p,'创建德州扑克房间')
  }else await tap(p,'进入房间')
  await until(()=>p.room?.code)
  return p
}
try{
  await mkdir('.artifacts',{recursive:true})
  const host=await phone('小满',390,844,true),friend=await phone('柚子',320,568)
  const tv=await device(1280,720)
  await tap(host,'聚会大屏')
  await tap(host,'生成配对码')
  const code=()=>host.log.find(m=>m.type==='screenStatus'&&m.code)?.code
  await until(code)
  await tv.goto(new URL('/screen.html',url).href)
  await tv.locator('#digits').fill(code())
  await tv.locator('button[type="submit"]').click()
  await tv.locator('.seat').first().waitFor()
  await tap(host,'关闭')
  await tap(friend,'准备好了')
  await tap(host,'开始游戏')
  await until(()=>host.room.game)
  const before=structuredClone(host.room.game)
  const viewer=await phone('阿朵',375,710)
  assert.ok(viewer.room.canCheer)
  await tap(viewer,'快捷互动')
  await shot(viewer,'audience')
  assert.equal(await button(viewer,'全桌干杯').count(),0)
  await tap(viewer,'加油！')
  await tap(friend,'一起加油')
  await tap(host,'一起加油')
  await until(()=>tv.log.some(m=>m.type==='screenReact'&&m.count===3))
  await tv.locator('#notice.chorus').waitFor()
  assert.match(await tv.locator('#notice').innerText(),/3 人一起/)
  await wait(270)
  await Promise.all([shot(host,'chorus'),shot(tv,'wall')])
  assert.deepEqual(host.room.game,before)
  const start=before.deadline-before.clockMs
  await until(()=>Date.now()>=start+8300)
  await tap(friend,'快捷互动')
  await shot(friend,'remind')
  await tap(friend,'提醒 小满')
  await until(()=>host.log.some(m=>m.type==='nudge'))
  assert.equal(tv.log.concat(viewer.log).some(m=>m.type==='nudge'),false)
  await shot(host,'nudge')
  assert.deepEqual(host.room.game,before)
  await tap(host,'加注')
  await tap(host,'全下')
  await tap(host,'确认全下')
  await until(()=>friend.room.game.decision===before.decision+1)
  await tap(friend,'快捷互动')
  await shot(friend,'spotlight')
  await tap(friend,'震惊 小满')
  await until(()=>host.log.some(m=>m.type==='react'&&m.kind==='shock'&&m.targetId===before.turnId))
  await tap(friend,/^全下跟注 /)
  await tap(friend,'确认全下')
  await until(()=>friend.room.game.phase==='ended')
  await wait(1050)
  await shot(host,'ended')
  assert.deepEqual(errors,[])
  console.log('通过真人快捷回应、三人接力、大屏、观战限制、私下提醒、320px 小屏与不中断出牌')
}catch(e){
  for(const [i,p] of devices.entries())await shot(p,'failure-'+i).catch(()=>{})
  console.error(errors)
  throw e
}finally{await close()}
