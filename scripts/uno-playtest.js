import { launchPlaytest, openLobby } from './open-lobby.js'
import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'

const { url: base, browser, close } = await launchPlaytest()
const pages=[],rooms=[],errors=[],names=['可乐','奶糖','橘子']
const wait=ms=>new Promise(r=>setTimeout(r,ms))
const find=(i,label)=>pages[i].getByRole('button',{name:label,exact:true}).last()
async function click(i,label){
  const button=find(i,label)
  await button.waitFor({timeout:3000})
  const rect=await button.boundingBox()
  if(rect.y<0||rect.y+rect.height>pages[i].viewportSize().height){
    await pages[i].mouse.wheel(0,rect.y-200)
    await wait(60)
  }
  await button.click({timeout:2500})
  await wait(45)
}
async function synced(check){
  for(let i=0;i<100;i++){
    if(errors.length)throw new Error(errors.join(' / '))
    if(rooms.length===3&&rooms.every(check))return
    await wait(30)
  }
  throw new Error('状态未同步 '+rooms.map(r=>r.game?.phase+' '+r.game?.seq))
}
async function shot(i,name){
  await wait(90)
  await pages[i].screenshot({path:'.artifacts/uno-'+name+'.png'})
}
const game=()=>rooms[0].game
const current=()=>rooms[0].players.findIndex(p=>p.id===game().turnId)
const ready=()=>Promise.all([click(1,'准备好了'),click(2,'准备好了')])
function privateHands(){
  const ids=new Set()
  for(const [i,{game:g}] of rooms.entries()){
    assert.ok(g.players.every(p=>!('hand' in p)))
    assert.equal(g.hand.length,g.players.find(p=>p.name===names[i]).count)
    for(const card of g.hand){
      assert.ok(!ids.has(card.id))
      ids.add(card.id)
    }
    assert.ok(g.playableIds.every(id=>g.hand.some(c=>c.id===id)))
  }
}
try{
  await mkdir('.artifacts',{recursive:true})
  for(const [i,name] of names.entries()){
    const p=await browser.newPage({viewport:i===1?{width:360,height:720}:{width:390,height:844},hasTouch:true})
    pages.push(p)
    p.on('pageerror',err=>errors.push(err.stack))
    p.on('websocket',ws=>ws.on('framereceived',({payload})=>{
      const msg=JSON.parse(payload)
      if(msg.type==='error')errors.push(msg.message)
      if(msg.type==='state')rooms[i]=msg.room
    }))
    await p.addInitScript(profile=>localStorage.setItem('profile',JSON.stringify(profile)),{name,avatar:i})
  }
  await openLobby(pages[0],base)
  await click(0,'创建房间')
  await click(0,'创建UNO房间')
  // The first room snapshot is asynchronous, even after the tap completes.
  for(let i=0;i<100&&!rooms[0]?.code&&!errors.length;i++)await wait(30)
  assert.match(rooms[0]?.code||'',/^\d{6}$/,errors.join(' / ')||'创建后未收到 UNO 房号')
  const code=rooms[0].code
  for(const i of [1,2]){
    await openLobby(pages[i],base+'/?room='+code)
    await click(i,'进入房间')
  }
  await synced(r=>r.players.length===3)
  assert.equal(await find(1,'修改房规').count(),0)
  await shot(0,'room')
  await ready()
  await click(0,'修改房规')
  await shot(0,'settings')
  for(const label of ['经典局','关闭','5 分钟','保存房规'])await click(0,label)
  await synced(r=>r.uno.mode==='classic'&&!r.uno.challenge&&r.uno.timed)
  assert.ok(rooms[0].players.slice(1).every(p=>!p.ready))
  await click(1,'查看规则')
  assert.equal(await find(1,'+4 质疑').count(),0)
  await click(1,'牌效')
  await click(1,'知道了')
  // Holding an old ready button must not acknowledge new rules on release.
  const readyBox=await find(1,'准备好了').boundingBox()
  await pages[1].mouse.move(readyBox.x+20,readyBox.y+20)
  await pages[1].mouse.down()
  for(const label of ['修改房规','好友欢乐局','开启','不限时','保存房规'])await click(0,label)
  await synced(r=>r.uno.mode==='party'&&r.uno.challenge&&!r.uno.timed)
  await pages[1].mouse.up()
  await click(2,'查看规则')
  await click(2,'+4 质疑')
  await wait(2100) // Let the rule-change notice clear before saving the guide screenshot.
  await shot(2,'help')
  await click(2,'知道了')
  assert.equal(rooms[0].players[1].ready,false)
  await ready()
  await click(0,'开始游戏')
  await synced(r=>r.game?.mode==='party')
  privateHands()
  await click(0,'盖住手牌')
  assert.equal(await find(0,/^选牌/).count(),0)
  await click(0,'查看手牌')
  const mine=rooms[1].game.hand
  await pages[1].reload()
  await find(1,'游戏规则').waitFor({timeout:4000})
  assert.deepEqual(rooms[1].game.hand,mine)
  await click(1,'游戏规则')
  await click(1,'结算')
  await click(1,'知道了')
  console.log('通过：三人入座、房规同步与重新准备、按房规展示帮助、手牌隔离与刷新恢复')
  const seen=new Set()
  let actions=0
  while(game().phase!=='ended'){
    assert.ok(++actions<800,'对局未结束')
    privateHands()
    const i=current(),g=rooms[i].game
    if(!seen.has(g.phase)){
      await shot(i,g.phase==='play'?'table':g.phase)
      seen.add(g.phase)
    }
    if(g.phase==='uno')await click(i,'补报 UNO')
    else if(g.phase==='color')await click(i,'蓝色')
    else if(g.canChallenge)await click(i,'质疑')
    else if(g.canAccept&&!g.playableIds.length)await click(i,'摸 '+g.drawCount+' 张')
    else if(g.canDraw&&!g.playableIds.length)await click(i,'摸 1 张')
    else{
      if(g.phase!=='drawn')await click(i,/^选牌 .* #1$/)
      if(await find(i,'报 UNO').count())await click(i,'报 UNO')
      await click(i,/^(出牌|红色|换手 .+)$/)
    }
    await synced(r=>r.game.seq!==g.seq&&r.game.seq===game().seq)
  }
  assert.ok(game().winnerIds.length)
  await shot(0,'result')
  await click(0,'再来一局')
  await synced(r=>r.game?.phase!=='ended'&&r.game?.mode==='party')
  await click(0,'游戏规则')
  await click(0,'牌效')
  await click(0,'知道了')
  assert.deepEqual(errors,[])
  console.log('通过：完成 '+actions+' 次操作，经历 '+[...seen].join('、')+'，结算与再来一局正常')
}catch(e){
  console.error(errors)
  for(const [i,p] of pages.entries()){
    console.error(i,rooms[i]?.game?.phase,await p.locator('button').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('aria-label'))))
    await shot(i,'failure-'+i)
  }
  throw e
}finally{await close()}
