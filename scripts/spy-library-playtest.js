import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { setTimeout as wait } from 'node:timers/promises'
import { launchPlaytest, openLobby } from './open-lobby.js'
import { builtinWords } from '../server/spy-words.js'

const { url: base, browser, close } = await launchPlaytest()
const rooms=[],pages=[],errors=[],catalogs=[]
const packName='团建小剧场'
// 每对都能覆盖十字长词排版，截图不依赖抽词顺序。
const pairs=[
  ['加班到深夜的程序员甲','加班到深夜的程序员乙'],
  ['负责主持整场年会的甲','负责主持整场团建的乙'],
  ['挤满了同事们的茶水间','挤满了同事们的休息室'],
]
const button=(i,label)=>pages[i].getByRole('button',{name:label,exact:true}).last()
const until=async check=>{
  for(let n=0;n<180;n++){
    if(errors.length)throw Error(errors.join(' / '))
    if(check())return
    await wait(50)
  }
  throw Error('等待超时 '+String(check))
}
async function tap(label,i=0){
  const p=pages[i],target=button(i,label)
  await target.waitFor()
  const box=await target.boundingBox()
  if(box.y<0||box.y+box.height>p.viewportSize().height){
    await p.mouse.move(160,270)
    await p.mouse.wheel(0,box.y-198)
    await wait(200)
  }
  await target.tap()
  await wait(110)
}
async function fill(field,data){
  await pages[0].locator('dialog '+field).fill(data)
  await pages[0].locator('dialog [type=submit]').click()
  await wait(110)
}
const shot=async (name,i=0)=>{
  await wait(150)
  await pages[i].screenshot({path:'.artifacts/spy-lib-'+name+'.png'})
}
const room=()=>rooms[0]
try{
  await mkdir('.artifacts',{recursive:true})
  for(const [i,name] of ['可乐','奶糖','橘子'].entries()){
    const p=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,reducedMotion:'reduce'})
    pages.push(p)
    p.setDefaultTimeout(6500)
    p.on('pageerror',e=>errors.push(e.message))
    p.on('websocket',socket=>socket.on('framesent',({payload})=>{
      const msg=JSON.parse(payload)
      if(msg.type==='spySettings'&&'level' in msg)errors.push('提交词库时仍带难度')
    }).on('framereceived',({payload})=>{
      const msg=JSON.parse(payload)
      if(msg.type==='error')errors.push(msg.message)
      if(msg.type==='spyCatalog'){
        if(i)errors.push('非房主收到私有列表')
        catalogs.push(msg)
      }
      if(msg.type==='state'){
        rooms[i]=msg.room
        if('level' in msg.room.spySettings)errors.push('房间词库仍带难度')
        if(i && (payload.includes(packName)||msg.room.spySettings.packId))errors.push('词库信息泄漏')
        const visible=pairs.flat().filter(word=>payload.includes(word))
        if(visible.length&&(!msg.room.game||visible.length>1||visible[0]!==msg.room.game.word))errors.push('出现其他私有词')
      }
    }))
    await p.addInitScript(profile=>localStorage.setItem('profile',JSON.stringify(profile)),{name,avatar:i})
  }
  await openLobby(pages[0],base,{waitUntil:'networkidle'})
  await tap('创建房间')
  await tap('创建谁是卧底房间')
  await until(()=>room()?.spySettings)
  assert.equal(room().spySettings.count,400)
  assert.equal(room().spySettings.theme,'')
  await shot('default')
  await tap('词库设置')
  await button(0,'全部主题').waitFor()
  assert.equal(await pages[0].getByRole('button',{name:/难度|入门|进阶|挑战/}).count(),0)
  const {themes,words}=catalogs.at(-1).catalog
  assert.equal(themes.length,8)
  assert.equal(words.length,themes.length)
  for(const theme of themes){
    assert.equal(await button(0,theme).count(),1)
    assert.deepEqual(words.find(row=>row.theme===theme),{theme,count:builtinWords.filter(w=>w.theme===theme).length})
  }
  await tap('动物世界')
  await shot('filters')
  await tap('应用词库')
  await until(()=>room().spySettings.theme==='动物世界')
  assert.equal(room().spySettings.count,54)
  await Promise.all([1,2].map(async i=>{
    await openLobby(pages[i],base+'/?room='+room().code,{waitUntil:'networkidle'})
    await tap('进入房间',i)
    await tap('准备好了',i)
  }))
  await until(()=>room().players.length===3&&room().players.every(p=>p.ready))
  await until(()=>rooms.length===3&&rooms.every(r=>r?.spySettings.theme==='动物世界'&&r.spySettings.count===54))
  assert.equal(await button(1,'词库设置').count(),0)
  await shot('room')
  await tap('词库设置')
  await tap('我的词库')
  await tap('新建词库')
  await tap('输入词库名')
  await fill('input',packName)
  await tap('输入词对')
  await fill('textarea',pairs.slice(0,2).map(p=>p.join(' / ')).join('\n'))
  await shot('editor')
  await tap('保存词库')
  await until(()=>catalogs.at(-1)?.saved)
  assert.equal(catalogs.at(-1).catalog.packs[0].count,2)
  await tap('应用词库')
  await until(()=>rooms.every(r=>r.spySettings.custom&&!r.players[1].ready))
  await shot('guest',1)
  await pages[0].reload({waitUntil:'networkidle'})
  await tap('词库设置')
  await button(0,'我的词库').waitFor()
  await tap('我的词库')
  assert.equal(catalogs.at(-1).catalog.packs.length,1)
  await tap('编辑词库')
  await tap('输入词对')
  const before=await pages[0].locator('dialog textarea').inputValue()
  assert.ok(pairs.slice(0,2).flat().every(word=>before.includes(word)))
  await fill('textarea',before+'\n'+pairs[2].join('，'))
  await shot('edit')
  await tap('保存词库')
  await until(()=>catalogs.at(-1)?.active && rooms.every(r=>r.spySettings.count===3))
  await shot('packs')
  await tap('关闭')
  for(let hand=1;hand<=3;hand++){
    await Promise.all([tap('准备好了',1),tap('准备好了',2)])
    await tap('开始游戏')
    await until(()=>rooms.every(r=>r.game?.handNumber===hand))
    const words=[...new Set(rooms.map(r=>r.game.word))]
    assert.ok(pairs.some(pair=>words.length===2&&words.every(word=>pair.includes(word))))
    if(hand===1){
      await tap('查看我的词语')
      await shot('long')
      await tap('盖住词语')
    }
    await tap('房间菜单')
    await tap('回到房间')
    await tap('确认')
    await until(()=>rooms.every(r=>!r.game))
  }
  await pages[0].setViewportSize({width:320,height:568})
  await tap('词库设置')
  await tap('内置词库')
  await tap('全部主题')
  await shot('small')
  await tap('应用词库')
  await until(()=>rooms.every(r=>!r.spySettings.custom&&r.spySettings.theme===''&&r.spySettings.count===400))
  await tap('词库设置')
  await tap('我的词库')
  await tap('删除词库 '+packName)
  await tap('确认删除')
  await until(()=>catalogs.at(-1)?.removed)
  assert.equal(catalogs.at(-1).catalog.packs.length,0)
  await tap('关闭')
  await Promise.all(pages.map(async (_,i)=>{
    await tap('房间菜单',i)
    await tap('退出房间',i)
    await tap('确认',i)
  }))
  assert.deepEqual(errors,[])
  console.log('3 个独立账号完成全库随机、主题筛选、批量建库、准备重置、刷新、三次随机发词、小屏切换和清理。')
}catch(error){
  if(pages.length){
    await shot('failure')
    console.error(errors,await pages[0].locator('main button').allTextContents())
  }
  throw error
}finally{
  await close()
}
