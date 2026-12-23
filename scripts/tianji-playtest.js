import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
import {setTimeout as wait} from 'node:timers/promises'
import {launchPlaytest,openLobby} from './open-lobby.js'

const {browser,url,close}=await launchPlaytest()
const errors=[]
const out='.artifacts/tianji'
const button=(p,name)=>p.getByRole('button',{name,exact:true})
const shot=(p,key)=>p.screenshot({path:out+'/'+key+'.png'})
async function tap(p,name){
  await button(p,name).tap()
  await wait(85)
}
async function until(check){
  for(let i=0;i<160;i++){
    if(errors.length)throw Error(errors.join(' / '))
    if(check())return
    await wait(50)
  }
  throw Error('未同步 '+check)
}
async function device(width,height){
  const p=await browser.newPage({hasTouch:true,viewport:{width,height}})
  p.setDefaultTimeout(5500)
  p.on('pageerror',e=>errors.push(e.stack))
  p.on('websocket',ws=>ws.on('framereceived',({payload})=>{
    const m=JSON.parse(payload)
    if(m.type==='error')errors.push(m.message)
    if(m.type==='state')p.room=m.room
    if(m.type==='nudge')p.urged=m
    if(m.type==='screenStatus'&&m.code)p.pair=m.code
  }))
  return p
}
async function phone(name,avatar,code){
  const p=await device(code?320:390,code?568:844)
  await p.addInitScript(profile=>localStorage.setItem('profile',JSON.stringify(profile)),{name,avatar})
  await openLobby(p,code?url+'/?room='+code:url)
  if(code)await tap(p,'进入房间')
  else{
    await tap(p,'创建房间')
    await tap(p,'创建田忌赛马房间')
  }
  await until(()=>p.room?.code)
  return p
}
try{
  await mkdir(out,{recursive:true})
  const a=await phone('小满',2)
  const b=await phone('柚子',5,a.room.code)
  const tv=await device(1280,720)
  await tap(a,'聚会大屏')
  await tap(a,'生成配对码')
  await until(()=>a.pair)
  await tv.goto(new URL('/screen.html',url).href)
  await tv.locator('#digits').fill(a.pair)
  await tv.locator('button[type="submit"]').click()
  await tv.locator('.seat').first().waitFor()
  await tap(a,'关闭')
  await tap(b,'准备好了')
  await tap(a,'开始游戏')
  await tv.locator('.race-start').waitFor()
  await until(()=>a.room.game&&b.room.game)
  const watcher=await phone('小雨',6,a.room.code)
  const hand=[...a.room.game.mine]
  assert.equal(new Set([...hand,...b.room.game.mine]).size,12)
  const spectator=watcher.room.game
  assert.equal(spectator.mine,undefined)
  assert.equal(await button(watcher,'锁定排阵').count(),0)
  await wait(1050)
  await shot(a,'arrange')
  await shot(b,'small')
  await tap(a,'选牌 1')
  await tap(a,'选牌 6')
  ;[hand[5],hand[0]]=[hand[0],hand[5]]
  await until(()=>a.room.game.mine.join()===hand.join())
  await wait(400)
  await button(a,'选牌 2').dragTo(button(a,'选牌 4'))
  ;[hand[3],hand[1]]=[hand[1],hand[3]]
  await until(()=>a.room.game.mine.join()===hand.join())
  assert.deepEqual(watcher.room.game,spectator)
  await tap(a,'盖住手牌')
  assert.equal(await button(a,'选牌 1').count(),0)
  await tap(a,'查看手牌')
  a.room=null
  await a.reload()
  await until(()=>a.room?.game?.mine)
  assert.deepEqual(a.room.game.mine,hand)
  await tap(a,'查看手牌')
  await tap(a,'锁定排阵')
  await until(()=>b.room.game.players.some(p=>p.done))
  assert.ok(b.room.game.players.every(p=>!p.cards&&!p.lanes.length))
  await tap(b,'锁定排阵')
  for(let n=1;n<=3;n++){
    const phones=[a,b,watcher]
    await until(()=>phones.every(p=>p.room.game.phase==='show'&&p.room.game.revealed===n-1))
    assert.equal(await button(watcher,'开！').count(),0)
    await tv.locator('.race-open[data-lane="'+(n-1)+'"]').waitFor()
    await button(b,'开！').waitFor()
    await shot(b,'open-'+n)
    await tap(a,'开！')
    await until(()=>watcher.room.game.players.some(p=>p.lanes.length===n))
    assert.deepEqual(watcher.room.game.players.map(p=>p.lanes.length).sort(),[n-1,n])
    assert.equal(await button(a,'开！').count(),0)
    await tv.locator('.race-pair.pending').first().waitFor()
    if(n===1){
      await button(a,'催一催 柚子').waitFor()
      await shot(a,'urge')
      await tap(a,'催一催 柚子')
      await until(()=>b.urged&&a.urged)
      assert.equal(watcher.urged,undefined)
      await shot(b,'nudged')
    }else{
      await wait(480)
      await shot(b,'other-open-'+n)
    }
    await tap(b,'开！')
    await shot(b,'burst-'+n)
    await until(()=>phones.every(p=>p.room.game.revealed===n))
    for(const p of watcher.room.game.players){
      assert.deepEqual(p.lanes.map(l=>l.cards.length),[1,2,3].slice(0,n))
      assert.equal(p.points,p.lanes.reduce((sum,l,i)=>sum+(l.won?i+1:0),0))
    }
    await tv.locator('.race-open').waitFor()
    await wait(360)
    await shot(b,'stage-'+n)
  }
  await until(()=>[a,b,watcher].every(p=>p.room.game.phase==='ended'))
  await tv.locator('.race-grid').waitFor()
  await shot(tv,'screen')
  await shot(a,'ended')
  await tap(a,'再来一局')
  await until(()=>b.room.game.phase==='arrange')
  assert.equal(b.room.game.revealed,0)
  assert.ok(b.room.game.players.every(p=>!p.done&&!p.lanes.length))
  assert.deepEqual(errors,[])
  console.log('通过田忌赛马双手机换牌、拖动、重连盖牌、第三人观战、逐人开牌、催一催、加权结算、大屏与再开')
}finally{await close()}
