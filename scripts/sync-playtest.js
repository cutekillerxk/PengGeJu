import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { setTimeout as wait } from 'node:timers/promises'
import { launchPlaytest, openLobby } from './open-lobby.js'

const {browser,url,close}=await launchPlaytest()
const pages=[],rooms=[],errors=[]
const names=['奶糖','阿橘','小山']
const questions=[
  '聚会结束，下一站去哪？|吃烧烤|唱歌|看夜景|回家休息',
  '谁来挑下一首歌？|寿星|房主|最晚来的人|猜拳决定',
  '要是会飞，第一站去哪？|海岛|雪山|老家',
  '周末喜欢早起吗？|会|想再睡会儿',
  '全桌最喜欢什么季节？|春天|夏天|秋天|冬天',
].join('\n')
const every=fn=>Promise.all(pages.map((_,i)=>fn(i)))
async function until(check){
  const until=Date.now()+12000
  while(!check()){
    if(errors.length)throw Error(errors.join(' / '))
    if(Date.now()>until)throw Error('默契大考验状态同步超时')
    await wait(25)
  }
}
const synced=fn=>until(()=>rooms.filter(Boolean).length===pages.length&&rooms.every(fn))
const button=(i,name)=>pages[i].getByRole('button',{name,exact:true}).last()
async function tap(i,name){
  const target=button(i,name),page=pages[i]
  await target.waitFor()
  const box=await target.boundingBox()
  if(box&&(box.y<0||box.y+box.height>page.viewportSize().height)){
    await page.mouse.move(150,240)
    await page.mouse.wheel(0,box.y-176)
    await wait(160)
  }
  await target.tap()
}
async function shot(i,name){
  await wait(480)
  await pages[i].screenshot({path:'.artifacts/sync-'+name+'.png'})
}
const ready=async()=>{
  await Promise.all([tap(1,'准备好了'),tap(2,'准备好了')])
  await synced(r=>r.players.every(p=>p.ready))
  await tap(0,'开始游戏')
  await synced(r=>r.game?.phase==='answer')
}
try{
  await mkdir('.artifacts',{recursive:true})
  for(const [i,name] of names.entries()){
    const page=await browser.newPage({viewport:i===1?{width:320,height:568}:{width:390,height:844},hasTouch:true})
    pages.push(page)
    page.setDefaultTimeout(9000)
    await page.addInitScript(profile=>localStorage.setItem('profile',JSON.stringify(profile)),{name,avatar:[4,7,3][i]})
    page.on('pageerror',e=>errors.push(e.message))
    page.on('websocket',ws=>ws.on('framereceived',({payload})=>{
      const msg=JSON.parse(payload)
      if(msg.type==='error')errors.push(msg.message)
      if(msg.type!=='state')return
      const r=rooms[i]=msg.room,g=r.game
      if(i&&'custom' in r.syncSettings)errors.push('访客看到未发布题库')
      if(!g)return
      if('questions' in g||g.players.some(p=>'guess' in p||'answer' in p&&(g.anonymous||!g.result)))
        errors.push('答题过程中泄露投票、预测或题库')
      if(!['result','ended'].includes(g.phase)&&'result' in g)errors.push('提前泄露票数')
    }))
  }
  await openLobby(pages[0],url)
  await tap(0,'创建房间')
  await tap(0,'创建默契大考验房间')
  await until(()=>rooms[0]?.gameId==='sync')
  await Promise.all([1,2].map(async i=>{
    await openLobby(pages[i],url+'/?room='+rooms[0].code)
    await tap(i,'进入房间')
  }))
  await synced(r=>r.players.length===3)
  assert.equal(await button(1,'题目设置').count(),0)
  await tap(0,'题目设置')
  await tap(0,'编辑题目')
  await pages[0].locator('textarea').fill(questions)
  await pages[0].getByRole('button',{name:'确定',exact:true}).click()
  await shot(0,'settings')
  await tap(0,'应用设置')
  await synced(r=>r.syncSettings.count===5)
  await ready()
  for(let round=1;round<=5;round++){
    await synced(r=>r.game?.phase==='answer'&&r.game.round===round)
    await every(i=>tap(i,i===2?/^选择 B /:/^选择 A /))
    if(round===1){
      await shot(0,'answer')
      await shot(1,'narrow')
    }
    await every(i=>tap(i,'锁定答案'))
    await synced(r=>r.game.phase==='predict')
    await every(i=>tap(i,i===0?/^预测 A /:/^预测 B /))
    await every(i=>tap(i,'锁定预测'))
    await synced(r=>r.game.phase==='result')
    assert.deepEqual(rooms[0].game.result.leading,[0])
    assert.equal(rooms[0].game.players.find(p=>p.name===names[0]).hits,round)
    if(round===1)await shot(0,'result')
    await every(i=>tap(i,round===5?'查看结果':'下一题'))
  }
  await synced(r=>r.game.phase==='ended'&&r.partyCount===1)
  assert.equal(rooms[0].game.agreement,33)
  assert.deepEqual(rooms[0].game.winnerIds,[rooms[0].hostId])
  assert.equal(rooms[0].players.find(p=>p.id===rooms[0].hostId).score,1)
  await shot(0,'scores')
  await tap(0,'回到房间')
  await synced(r=>!r.game)
  await tap(0,'题目设置')
  await tap(0,'谁最有可能')
  await tap(0,'公开答案')
  await tap(0,'应用设置')
  await synced(r=>r.syncSettings.mode==='people'&&!r.syncSettings.anonymous)
  await ready()
  await every(i=>tap(i,/^选择 A /))
  await every(i=>tap(i,'锁定答案'))
  await synced(r=>r.game.phase==='predict')
  await every(i=>tap(i,/^预测 A /))
  await every(i=>tap(i,'锁定预测'))
  await synced(r=>r.game.phase==='result')
  assert.ok(rooms.every(r=>r.game.players.every(p=>p.answer===0)))
  await shot(1,'people')
  assert.deepEqual(errors,[])
  console.log('默契大考验通过。三端自编五题、并发答题和预测、匿名隔离、成绩与默契度、公开选人模式、320 像素手机。')
}finally{await close()}
