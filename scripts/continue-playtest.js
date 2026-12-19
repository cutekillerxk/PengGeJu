import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { setTimeout as wait } from 'node:timers/promises'
import { launchPlaytest, markGuideRead } from './open-lobby.js'

// Use two isolated browser profiles and the real local server. Reopening a
// tab shares the player's account but not the original tab's seat storage.
const { url: base, browser, close } = await launchPlaytest()
const errors=[]
async function until(fn,what){
  const limit=Date.now()+7200
  while(!fn()){
    if(errors.length)throw Error(errors.join(' / '))
    if(Date.now()>=limit)throw Error(what)
    await wait(25)
  }
}
async function openTab(profile,path='',guide=false){
  const page=await profile.newPage()
  page.setDefaultTimeout(6500)
  const data={joins:0,resumes:0}
  page.on('pageerror',e=>errors.push(e.message))
  page.on('websocket',socket=>{
    socket.on('framesent',({payload})=>{
      const {type}=JSON.parse(payload)
      if(type==='join')data.joins++
      if(type==='resume')data.resumes++
    })
    socket.on('framereceived',({payload})=>{
      const msg=JSON.parse(payload)
      if(msg.type==='error')errors.push(msg.message)
      if(msg.type==='account'){
        data.uid=msg.account.uid
        data.rooms=msg.resumeRooms
      }
      if(msg.type==='session')data.seat=msg
      if(msg.type==='state')data.room=msg.room
      if(msg.type==='left')data.room=null
    })
  })
  if(!guide)await markGuideRead(page,base)
  await page.goto(base+'/'+path,{waitUntil:'networkidle'})
  const button=name=>page.getByRole('button',{name,exact:true}).last()
  async function tap(name){
    const b=button(name)
    await b.waitFor()
    const rect=await b.boundingBox()
    if(rect.y+rect.height>page.viewportSize().height){
      await page.mouse.move(100,100)
      await page.mouse.wheel(0,rect.y-page.viewportSize().height/2)
      await wait(80)
    }
    await b.tap()
  }
  const exit=async()=>{
    await tap('房间菜单')
    await tap('退出房间')
    await tap('确认')
    await until(()=>!data.room,'未退出房间')
  }
  return {page,data,button,tap,exit}
}

try{
  await mkdir('.artifacts',{recursive:true})
  const settings={viewport:{width:390,height:844},hasTouch:true,reducedMotion:'reduce'}
  const profile=await browser.newContext(settings)
  const friend=await browser.newContext(settings)
  for(const [ctx,name] of [[profile,'小桃'],[friend,'栗子']])
    await ctx.addInitScript(name=>localStorage.setItem('profile',JSON.stringify({name,avatar:2})),name)
  const a=await openTab(profile)
  await a.tap('创建房间')
  await a.tap('创建德州扑克房间')
  await a.button('邀请好友').waitFor()
  const {code,id,token}=a.data.seat
  const b=await openTab(friend,'?room='+code)
  await b.tap('进入房间')
  await b.tap('准备好了')
  await a.tap('开始游戏')
  await a.button('盖住手牌').waitFor()
  await until(()=>b.data.room?.game,'好友端未收到本手牌局')
  const hand=data=>data.room.game.players.find(p=>p.id===id).cards
  const cards=hand(a.data)
  assert.equal(cards.length,2)
  assert.equal(hand(b.data).length,0)
  await a.page.evaluate(()=>localStorage.removeItem('lobbyTourV1'))
  await a.page.close()
  await until(()=>b.data.room.players.some(p=>p.id===id&&!p.online),'原标签关闭后未保留离线座位')

  const back=await openTab(profile,'',true)
  assert.equal(back.data.uid,a.data.uid)
  assert.equal(back.data.rooms.length,1)
  const [row]=back.data.rooms
  assert.equal(row.code,code)
  assert.equal(row.playing,true)
  assert.equal(row.handNumber,1)
  assert.equal(row.gameId,'poker')
  assert.deepEqual(Object.keys(row).sort(),['code','expiresAt','gameId','handNumber','playing'])
  assert.equal(back.data.joins+back.data.resumes,0)
  assert.equal(await back.page.evaluate(()=>sessionStorage.getItem('seat')),null)
  assert.equal(await back.button('下一步').count(),0)
  for(const [width,height] of [[320,568],[844,390],[1280,800],[390,844]]){
    await back.page.setViewportSize({width,height})
    await back.page.waitForTimeout(100)
    const entry=back.button('继续游戏')
    await entry.waitFor()
    const rect=await entry.boundingBox()
    assert.ok(rect.x>=0&&rect.y>=0&&rect.x+rect.width<=width&&rect.y+rect.height<=height)
    await back.page.screenshot({path:'.artifacts/continue-'+width+'.png'})
  }
  await back.tap('继续游戏')
  await back.button('查看手牌').waitFor()
  assert.equal(back.data.seat.resumed,true)
  assert.equal(back.data.seat.id,id)
  assert.ok(back.data.seat.token!==token,'座位凭据未轮换')
  assert.equal(back.data.joins,1)
  assert.equal(back.data.resumes,0)
  assert.equal(back.data.room.serial,a.data.room.serial)
  assert.deepEqual(hand(back.data),cards)
  assert.equal(await back.button('盖住手牌').count(),0)
  await until(()=>b.data.room.players.some(p=>p.id===id&&p.online),'好友端未恢复原座位')
  assert.equal(b.data.room.players.length,2)
  assert.equal(hand(b.data).length,0)
  await back.tap('查看手牌')
  await back.button('盖住手牌').waitFor()
  await back.page.reload({waitUntil:'networkidle'})
  await back.button('盖住手牌').waitFor()
  assert.equal(back.data.resumes,1)
  assert.equal(back.data.joins,1)
  assert.deepEqual(hand(back.data),cards)
  assert.equal(await back.button('继续游戏').count(),0)
  await back.exit()
  await back.button('跳过引导').waitFor()
  await back.tap('跳过引导')
  await back.button('创建房间').waitFor()
  assert.equal(await back.button('继续游戏').count(),0)
  await b.exit()
  assert.deepEqual(errors,[])
  console.log('双标签通过。新标签可继续原局，默认盖牌，座位与手牌一致，普通刷新优先恢复，主动退出后不再提示')
}finally{
  await close()
}
