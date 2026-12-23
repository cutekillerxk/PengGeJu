import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
import {setTimeout as wait} from 'node:timers/promises'
import {launchPlaytest,openLobby} from './open-lobby.js'

const {browser,url,close}=await launchPlaytest()
const pages=[],rooms=[],ids=[],errors=[]
const names=['浮云','奶糖','橘猫']
const button=(i,name)=>pages[i].getByRole('button',{name,exact:true}).last()
async function synced(check){
  const end=Date.now()+13000
  while(rooms.filter(Boolean).length!==pages.length||!rooms.every(check)){
    if(errors.length)throw Error(errors.join(' / '))
    if(Date.now()>end)throw Error('吹牛骰子状态同步超时')
    await wait(32)
  }
}
async function tap(i,name){
  const page=pages[i],node=button(i,name)
  await node.waitFor()
  const box=await node.boundingBox()
  if(box.y<0||box.y+box.height>page.viewportSize().height){
    await page.mouse.move(130,175)
    await page.mouse.wheel(0,box.y-200)
    await wait(120)
  }
  await node.tap()
}
async function shot(i,name){
  await wait(470)
  await pages[i].screenshot({path:'.artifacts/dice-'+name+'.png'})
}
async function addPhone(i){
  const page=await browser.newPage({
    viewport:i===1?{width:320,height:568}:{width:390,height:844},hasTouch:true
  })
  pages.push(page)
  page.setDefaultTimeout(8000)
  await page.addInitScript(profile=>{
    localStorage.setItem('profile',JSON.stringify(profile))
    const ctx=CanvasRenderingContext2D.prototype
    const fill=ctx.fillText
    ctx.fillText=function(label,...rest){
      if(label==='松手盖回'||label==='按住看骰')window.diceCovered=label==='按住看骰'
      return fill.call(this,label,...rest)
    }
  },{name:names[i],avatar:[2,5,7][i]})
  page.on('pageerror',e=>errors.push(e.message))
  page.on('websocket',socket=>socket.on('framereceived',({payload})=>{
    const message=JSON.parse(payload)
    if(message.type==='error')errors.push(message.message)
    if(message.type==='session')ids[i]=message.id
    if(message.type!=='state')return
    const room=rooms[i]=message.room,g=room.game
    if(!g)return
    if(g.phase==='bid'){
      if(g.players.some(p=>'dice' in p)||g.result)errors.push('开盅前泄露骰点或结果')
      if(i===2?'mine' in g:g.mine?.length!==5)errors.push('私骰下发对象错误')
    }else if(g.phase==='uncup'){
      if('mine' in g||g.result||g.players.some(p=>!!p.dice!==p.opened))errors.push('逐盅公开范围不正确')
    }else if('mine' in g||g.players.some(p=>p.dice?.length!==5))errors.push('开盅缺失全桌骰点')
  }))
  await openLobby(page,i?url+'/?room='+rooms[0].code:url)
  if(i)await tap(i,'进入房间')
}

try{
  await mkdir('.artifacts',{recursive:true})
  await addPhone(0)
  await tap(0,'创建房间')
  await tap(0,'创建吹牛骰子房间')
  await synced(r=>r.gameId==='dice')
  await addPhone(1)
  await synced(r=>r.players.length===2)
  await tap(1,'准备好了')
  await synced(r=>r.players.every(p=>p.ready))
  await tap(0,'开始游戏')
  await synced(r=>r.game?.phase==='bid')
  await addPhone(2)
  await synced(r=>r.game?.phase==='bid'&&r.players.length===3)
  assert.ok(!rooms[2].game.mine)
  assert.equal(await button(2,'按住看骰').count(),0)
  const points=new Map(ids.map(id=>[id,0]))
  for(let round=1;round<=3;round++){
    await synced(r=>r.game.round===round&&r.game.phase==='bid')
    const caller=ids.indexOf(rooms[0].game.turnId)
    const responder=1-caller
    const cups=rooms.slice(0,2).map(r=>[...r.game.mine])
    if(round===1){
      const page=pages[caller]
      const cup=await button(caller,'摇骰盅').boundingBox()
      await page.mouse.move(cup.x+cup.width/2,cup.y+cup.height/2)
      await page.mouse.down()
      await page.mouse.move(cup.x+cup.width*.85,cup.y+cup.height/2,{steps:5})
      await page.mouse.up()
      await page.waitForFunction(()=>window.diceCovered)
      const peek=await button(caller,'按住看骰').boundingBox()
      await page.mouse.move(peek.x+peek.width/2,peek.y+peek.height/2)
      await page.mouse.down()
      await page.waitForFunction(()=>window.diceCovered===false)
      await shot(caller,'peek')
      await page.mouse.up()
      await page.waitForFunction(()=>window.diceCovered)
      await tap(caller,'增加颗数')
      await tap(caller,'减少颗数')
      await shot(1,'narrow')
    }
    await tap(caller,'选择 5 点')
    await tap(caller,'叫 3 颗 5 点')
    await synced(r=>r.game.bid?.face===5&&r.game.turnId===ids[responder])
    // Lower face at equal quantity must bump the count before confirmation.
    await tap(responder,'选择 1 点')
    await tap(responder,'叫 4 颗 1 点')
    await synced(r=>r.game.bid?.count===4&&!r.game.wild)
    if(round===1)await shot(0,'bid')
    await tap(caller,'开盅')
    await synced(r=>r.game.phase==='uncup')
    for(const {game} of rooms){
      assert.equal(game.openCount,cups[caller].filter(v=>v===1).length)
      assert.equal(game.players.filter(p=>p.opened).length,1)
      assert.deepEqual(game.players.find(p=>p.opened).dice,cups[caller])
    }
    for(const i of [caller,2])assert.equal(await button(i,'开！').count(),0)
    if(round===1){
      await shot(responder,'uncup')
      await tap(caller,'催一催 '+names[responder])
      await shot(responder,'nudge')
      const area=await button(responder,'上滑开盅').boundingBox()
      const mouse=pages[responder].mouse
      await mouse.move(area.x+area.width/2,area.y+area.height/2)
      await mouse.down()
      await mouse.move(area.x+area.width/2,area.y+area.height/2-32,{steps:4})
      await mouse.up()
    }else await tap(responder,'开！')
    await synced(r=>r.game.phase===(round===3?'ended':'show'))
    const result=rooms[0].game.result
    const actual=cups.flat().filter(v=>v===1).length
    assert.equal(result.actual,actual)
    assert.equal(result.winnerId,ids[actual>=4?responder:caller])
    points.set(result.winnerId,points.get(result.winnerId)+1)
    points.set(result.loserId,points.get(result.loserId)-1)
    for(const {game} of rooms){
      assert.ok(!game.expired,'应亲手开盅，不能等到超时代开')
      assert.deepEqual(game.result,result)
      for(const p of game.players){
        assert.deepEqual(p.dice,cups[ids.indexOf(p.id)])
        assert.equal(p.points,points.get(p.id))
      }
    }
    if(round===1)await shot(1,'show')
  }
  await synced(r=>r.partyCount===1)
  const best=Math.max(...points.values())
  const winner=ids.find(id=>points.get(id)===best)
  assert.deepEqual(rooms[0].game.winnerIds,[winner])
  assert.equal(rooms[0].players.find(p=>p.id===winner).score,1)
  await shot(0,'scores')
  assert.deepEqual(errors,[])
  console.log('吹牛骰子通过。两手机和一观战端，拖盅与按住看骰、自动加叫、私骰隔离、催一催、上滑与点按开盅、积分与战报。')
}finally{await close()}
