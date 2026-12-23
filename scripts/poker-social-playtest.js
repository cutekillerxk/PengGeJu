import assert from 'node:assert/strict'
import {once} from 'node:events'
import {readFile,mkdir,readdir} from 'node:fs/promises'
import {createServer} from 'node:http'
import {setTimeout as wait} from 'node:timers/promises'
import {chromium} from 'playwright'
import {openAccounts} from '../server/accounts.js'
import {attachRooms} from '../server/rooms.js'
import {markGuideRead} from './open-lobby.js'
import {requireIsolatedTest} from './playtest-server.js'

requireIsolatedTest()

// Only exercise a private loopback server with an in-memory account database.
// The host wins twice, then the short-stacked guest wins enough to repay.
async function serve(){
  const root=new URL(process.argv.includes('--check')?'../.artifacts/check/web/':'../web/',import.meta.url)
  const games=JSON.parse(await readFile(new URL('games.json',root),'utf8'))
  assert.ok(games.includes('poker'),'请先构建包含德州的客户端')
  const files=new Map()
  const assets=await readdir(new URL('assets/',root))
  for(const name of ['index.html','app.js',...assets.map(file=>'assets/'+file)]){
    files.set('/'+name,await readFile(new URL(name,root)))
  }
  const types={html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',png:'image/png',webp:'image/webp',wav:'audio/wav'}
  const server=createServer((req,res)=>{
    const path=req.url.split('?')[0]
    if(path==='/lan')return res.end('{}')
    const file=path==='/'?'/index.html':path
    if(!files.has(file))return res.writeHead(404).end()
    res.setHeader('Content-Type',types[file.split('.').at(-1)]||'application/octet-stream')
    res.end(files.get(file))
  })
  const accounts=openAccounts(':memory:')
  const store={
    load:()=>[],remove(){},flush(){},close(){},
    mark({game,decision,serial}){
      if(!game||decision||game.phase!=='preflop')return
      const winner=Number(serial===3)
      game.players[winner].cards=['Ac','Ah']
      game.players[1-winner].cards=['Kc','Kh']
      game.deck=['4c','2s','3d','7h','5c','8c','6c','9s'].reverse()
    }
  }
  const stop=attachRooms(server,{games:['poker'],accounts,store})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  return {url:'http://127.0.0.1:'+server.address().port,close(){stop();server.close();accounts.close()}}
}

const phones=[],errors=[]
async function until(check,reason){
  const end=Date.now()+5000
  while(!check()){
    if(errors.length)throw Error(errors.join(' / '))
    if(Date.now()>end)throw Error(reason)
    await wait(35)
  }
}
async function phone(name,viewport){
  const page=await browser.newPage({viewport,hasTouch:true})
  const p={page,events:[]}
  const avatar=phones.length
  phones.push(p)
  page.on('pageerror',e=>errors.push(e.message))
  page.on('websocket',ws=>ws.on('framereceived',({payload})=>{
    const msg=JSON.parse(payload)
    if(msg.type==='error')errors.push(msg.message)
    if(msg.type==='session')p.id=msg.id
    if(msg.type==='state')p.room=msg.room
    if(['warning','react'].includes(msg.type))p.events.push(msg)
  }))
  p.button=label=>page.getByRole('button',{name:label,exact:true}).last()
  p.tap=async label=>{
    const button=p.button(label)
    for(let i=0;i<6;i++){
      const r=await button.boundingBox({timeout:650}).catch(()=>null)
      if(r&&r.y>=-1&&r.y+r.height<=viewport.height+1){
        await button.tap({timeout:2000})
        await wait(115)
        return
      }
      await page.mouse.move(viewport.width/2,viewport.height/2)
      await page.mouse.wheel(0,r?r.y-viewport.height/3:230)
      await wait(100)
    }
    throw Error(name+' 找不到 '+label)
  }
  p.shot=async label=>{
    await wait(340)
    await page.screenshot({path:'.artifacts/poker-social-'+label+'.png'})
  }
  await page.addInitScript(profile=>localStorage.setItem('profile',JSON.stringify(profile)),{name,avatar})
  await markGuideRead(page,server.url)
  await page.goto(server.url+(avatar?'/?room='+phones[0].room.code:''))
  if(avatar)await p.tap('进入房间')
  return p
}

const server=await serve()
let browser
try{
  await mkdir('.artifacts',{recursive:true})
  browser=await chromium.launch({channel:process.env.TEST_BROWSER||'chrome',headless:true})
  const host=await phone('可乐',{width:390,height:844})
  await host.tap('创建房间')
  await host.tap('创建德州扑克房间')
  await until(()=>host.room?.gameId==='poker','房主未进入德州')
  assert.equal(host.room.botLevel,'hard')
  await host.tap('盲注 10/20')
  await host.tap('50/100')
  await until(()=>host.room.smallBlind===50,'未调整盲注')
  const friend=await phone('阿木',{width:320,height:568})
  await friend.tap('准备好了')
  await host.tap('开始游戏')
  await until(()=>friend.room?.game?.pot===150,'未按 50/100 开局')
  const first=host.room.game
  await friend.tap('亮牌')
  await friend.tap('亮左牌')
  await friend.shot('show')
  await friend.tap('确认亮牌')
  await until(()=>phones.every(p=>p.events.some(e=>e.type==='warning'&&e.id===friend.id&&e.text==='警告一次')),'未收到亮牌播报')
  const seen=host.room.game.players[1]
  assert.equal(seen.shownCard,'Kc')
  assert.deepEqual(seen.cards,[])
  assert.equal(host.room.game.decision,first.decision)
  assert.equal(host.room.game.deadline,first.deadline)
  await host.shot('warning')
  await host.tap('快捷互动')
  await host.tap('赌怪！')
  await until(()=>friend.events.some(e=>e.type==='react'&&e.kind==='monster'),'好友未收到互动')
  await friend.shot('reaction')

  async function showdown(bettor,caller,label){
    await bettor.tap('加注')
    await bettor.tap('全下')
    await bettor.tap('确认全下')
    await caller.tap(label)
    if(label.startsWith('全下'))await caller.tap('确认全下')
    await until(()=>phones.every(p=>p.room.game.phase==='runout'),'未进入全下开牌')
    if(bettor===host){
      const decision=caller.room.game.decision
      await bettor.tap('摊牌')
      await until(()=>caller.room.game.players[0].cards.length===2,'对方没有看到主动摊开的底牌')
      assert.equal(caller.room.game.decision,decision)
      assert.deepEqual(bettor.room.game.players[1].cards,[])
      await caller.tap('开翻牌！')
      await until(()=>phones.every(p=>p.room.game.board.length===3),'未同时发出三张翻牌')
      await bettor.tap('开转牌！')
      await until(()=>phones.every(p=>p.room.game.board.length===4),'未同时发出转牌')
      const rect=await caller.button('翻开河牌').boundingBox({timeout:700})
      const x=rect.x+rect.width/2,y=rect.y+rect.height/2
      const {mouse}=caller.page
      await mouse.move(x,y)
      await mouse.down()
      await mouse.move(x,y-38,{steps:4})
      assert.equal(caller.room.game.board.length,4)
      await mouse.up()
    }else await caller.tap('一键开完')
    await until(()=>phones.every(p=>p.room.game.phase==='ended'),'全下未结算')
    assert.equal(caller.room.game.lastEvent?.type,bettor===host?'runout':'fastRunout')
    assert.equal(caller.room.game.lastEvent.id,caller.id)
    assert.deepEqual(caller.room.game.board,bettor.room.game.board)
  }
  await showdown(host,friend,'全下跟注 900')
  assert.equal(friend.room.players[1].canRebuy,true)
  await friend.tap('补 1000 上桌')
  await until(()=>host.room.players[1].buyIns===2,'补码未生效')
  assert.equal(host.room.players[1].score,-1000)
  await host.tap('再来一局')
  await showdown(friend,host,'跟注 900')
  assert.equal(friend.room.players[1].canRebuy,false)
  assert.equal(await friend.button('补 1000 上桌').count(),0)
  await friend.tap('借筹码')
  await friend.tap('向 可乐 借筹码')
  await friend.tap('申请借入 100')
  await until(()=>host.room.loans.some(l=>l.status==='pending'),'未收到申请')
  assert.deepEqual(host.room.players.map(p=>p.chips),[3000,0])
  await host.tap('借筹码 · 待确认')
  await host.shot('request')
  await host.tap('同意借出 100')
  await until(()=>friend.room.players[1].borrowed===100,'未收到借入的筹码')
  assert.deepEqual(host.room.players.map(p=>p.chips),[2900,100])
  assert.deepEqual(host.room.players.map(p=>p.score),[2000,-2000])
  for(const p of phones)if(await p.button('关闭').count())await p.tap('关闭')
  await host.tap('再来一局')
  await host.tap('跟注 50')
  await until(()=>friend.room.partyCount===3,'借入后未完成下一手')
  assert.equal(friend.room.players[1].chips,200)
  await friend.tap('借还记录')
  await friend.shot('repay')
  await friend.tap('归还 100')
  await until(()=>phones.every(p=>p.room.loans.length===0),'未还清借款')
  assert.deepEqual(host.room.players.map(p=>p.chips),[2900,100])
  assert.deepEqual(host.room.players.map(p=>p.score),[1900,-1900])
  assert.deepEqual(errors,[])
  console.log('通过德州双端 3 手实测，盲注调整、公开单张、警告、快捷互动、摊牌、逐街开牌、上滑河牌、一键开完、限次补码和借还均正常')
}catch(error){
  for(const p of phones){
    console.error(errors,await p.page.locator('button').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('aria-label'))))
    await p.shot('failure-'+phones.indexOf(p))
  }
  throw error
}finally{
  await browser?.close()
  server.close()
}
