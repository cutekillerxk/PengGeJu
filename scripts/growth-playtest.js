import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { setTimeout as wait } from 'node:timers/promises'
import { launchPlaytest, openLobby } from './open-lobby.js'

// Two synthetic accounts in one disposable server. Do not persist browser
// contexts, login tokens or raw packets beyond the test.
const {url,browser,close}=await launchPlaytest()
const errors=[]
async function until(test,reason){
  const end=Date.now()+12000
  while (!test()) {
    if(errors.length || Date.now()>end) throw Error(errors.join(' / ')||reason)
    await wait(30)
  }
}
async function device(name,index,join) {
  const viewport=index?{width:320,height:568}:{width:390,height:844}
  const page=await browser.newPage({viewport,hasTouch:true,reducedMotion:'reduce'})
  const state={}
  page.setDefaultTimeout(9000)
  page.on('pageerror',()=>errors.push('页面出错'))
  page.on('websocket',ws=>ws.on('framereceived',({payload})=>{
    const msg=JSON.parse(payload)
    if (msg.type==='error') errors.push(msg.message)
    if (msg.type==='account') state.growth=msg.account.growth
    if (msg.type==='state') state.room=msg.room
    if (msg.type==='left') state.room=null
  }))
  await page.addInitScript(profile=>localStorage.setItem('profile',JSON.stringify(profile)),{name,avatar:index+1})
  await openLobby(page,url+(join?'/?room='+join:''))
  await until(()=>state.growth,'未返回成长资料')
  async function tap(label) {
    const button=page.getByRole('button',{name:label,exact:true}).last()
    await button.waitFor()
    for (let attempt=0;attempt<5;attempt++) {
      const rect=await button.boundingBox()
      if (rect&&rect.y>=0&&rect.y+rect.height<=viewport.height) {
        await button.tap()
        await wait(90)
        return
      }
      await page.mouse.move(viewport.width/2,viewport.height/2)
      await page.mouse.wheel(0,rect?rect.y-viewport.height*.55:180)
      await wait(100)
    }
    throw Error('无法点按 '+label)
  }
  async function shot(suffix) {
    await wait(220)
    await page.screenshot({path:'.artifacts/growth-'+suffix+'.png'})
  }
  async function leave(){
    await tap('房间菜单')
    await tap('退出房间')
    await tap('确认')
    await until(()=>!state.room && state.growth.xp>=20,'退出后未取得经验')
  }
  return {page,state,tap,shot,leave}
}

try {
  await mkdir('.artifacts',{recursive:true})
  const host=await device('小橙',0)
  const {tap,state,shot}=host
  assert.equal(state.growth.xp,0)
  await tap('编辑个人资料')
  await tap('成长与装扮')
  await tap('称号')
  await tap('佩戴初来乍到')
  await tap('装扮')
  await tap('头像框春芽')
  await tap('桌面主题海盐')
  await tap('卡背潮汐')
  await until(()=>state.growth.look.theme==='sea','外观未保存')
  assert.equal(state.growth.look.back,'')
  await tap('返回资料')
  await tap('完成')
  await tap('创建房间')
  await tap('创建德州扑克房间')
  await until(()=>state.room,'创建房间失败')
  const guest=await device('海风',1,state.room.code)
  await guest.tap('进入房间')
  await until(()=>guest.state.room?.players.length===2,'朋友没有入座')
  const seat=guest.state.room.players[0]
  assert.deepEqual(seat.flair,{title:'初来乍到',frame:'leaf'})
  for(const secret of ['uid','look','growth','xp','stats','gatherings']) assert.ok(!(secret in seat))
  await guest.tap('准备好了')
  await shot('seats')
  await tap('开始游戏')
  await tap('弃牌')
  await until(()=>state.room.partyCount===1,'第一手未结算')
  await tap('再来一局')
  await guest.tap('弃牌')
  await until(()=>state.room.partyCount===2,'第二手未结算')
  await guest.leave()
  await host.leave()
  const g=state.growth
  assert.equal(g.xp,23)
  assert.equal(g.level,2)
  assert.equal(g.gatherings.length,1)
  assert.equal(g.gatherings[0].played,2)
  assert.equal(g.gatherings[0].won,1)
  await tap('编辑个人资料')
  await tap('成长与装扮')
  await shot('passport')
  await tap('称号')
  await tap('佩戴开局搭子')
  await shot('badges')
  await tap('聚会')
  await shot('history')
  await tap('装扮')
  await tap('头像框日冕')
  await tap('卡背潮汐')
  await tap('胜利特效星屑')
  await until(()=>state.growth.look.fx==='stars','未收到特效更新')
  await shot('wardrobe')
  state.growth=null
  await host.page.reload({waitUntil:'networkidle'})
  await until(()=>state.growth,'重新登录未返回装扮')
  assert.deepEqual(state.growth.look,{frame:'sun',theme:'sea',back:'tide',fx:'stars',title:'starter'})
  await host.shot('home')
  await guest.tap('编辑个人资料')
  await guest.tap('成长与装扮')
  await guest.tap('装扮')
  await guest.shot('narrow')
  await guest.tap('胜利特效星屑')
  await until(()=>guest.state.growth.look.fx==='stars','小屏外观更新失败')
  assert.equal(guest.state.growth.look.title,'')
  assert.deepEqual(errors,[])
  console.log('双端成长通过，称号、头像框、主题、两手经验、同桌聚合、新卡背与胜利特效、重登和小屏操作正常。')
} finally {
  await close()
}
