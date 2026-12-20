import {mkdir} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
import {launchPlaytest, openLobby} from './open-lobby.js'

const {url, browser, close}=await launchPlaytest()
const pages=[], rooms=[], errors=[]
const button=(i,name)=>pages[i].getByRole('button',{name,exact:true}).last()

async function until(check, message){
  const deadline=Date.now()+10000
  while (!check()) {
    if (errors.length) throw Error(errors.join(' / '))
    if (Date.now()>deadline) throw Error(message)
    await wait(30)
  }
}

async function click(i,name){
  const page=pages[i]
  const buttonTarget=button(i,name)
  const deadline=Date.now()+8500
  // The shared game canvas scrolls internally. Accessibility targets cannot
  // be scrolled into view by the browser itself.
  while(Date.now()<deadline) {
    if(errors.length)throw Error(errors.join(' / '))
    const rect=await buttonTarget.boundingBox({timeout:400}).catch(()=>null)
    if (rect) {
      const h=page.viewportSize().height
      if(rect.y>=0&&rect.y+rect.height<=h){
        await buttonTarget.click({timeout:4000})
        return
      }
      await page.mouse.wheel(0,rect.y-h/2)
    }
    await wait(70)
  }
  throw Error('找不到按钮 '+name)
}

async function add(name,viewport){
  const i=pages.length
  const p=await browser.newPage({viewport,hasTouch:true})
  pages.push(p)
  p.on('pageerror',e=>errors.push(e.stack))
  p.on('websocket',socket=>socket.on('framereceived',({payload})=>{
    const msg=JSON.parse(payload)
    if(msg.type==='state')rooms[i]=msg.room
    if(msg.type==='error')errors.push(msg.message)
  }))
  await p.addInitScript(profile=>localStorage.setItem('profile',JSON.stringify(profile)),{name,avatar:i})
  await openLobby(p,url+(i?'/?room='+rooms[0].code:''))
  if(i)await click(i,'进入房间')
  else{
    await click(i,'创建房间')
    await click(i,'创建德州扑克房间')
  }
  await until(()=>rooms.length===pages.length&&rooms.every(r=>r.players.length===pages.length),'等待进房')
}

async function shot(i,name){
  await wait(300)
  await pages[i].screenshot({path:'.artifacts/next-'+name+'.png'})
}

try{
  await mkdir('.artifacts',{recursive:true})
  await add('队长',{width:390,height:844})
  const code=rooms[0].code
  await add('小梨',{width:320,height:568})
  await click(0,'下一局玩什么')
  await click(0,'自由娱乐 ›')
  await shot(0,'modes')
  await click(0,'模式 快速暖场')
  await until(()=>rooms.every(r=>r.next?.mode==='warmup'),'暖场模式未同步')
  await click(0,'快速暖场 ›')
  await click(0,'模式 随机开局')
  await until(()=>rooms.every(r=>r.next?.pick),'两人未能随机抽取游戏')
  const first=rooms[0].next.pick
  await click(0,'再抽一次')
  await until(()=>rooms.every(r=>r.next.pick!==first),'随机模式重复')
  await click(0,'随机开局 ›')
  await click(0,'模式 竞技之夜')
  await until(()=>rooms.every(r=>r.next?.mode==='league'),'竞技模式未同步')
  await click(0,'关闭')
  await click(1,'准备好了')
  await until(()=>rooms[0].players.every(p=>p.ready),'等待准备')
  await click(0,'开始游戏')
  await until(()=>rooms.every(r=>r.game&&!r.next),'局中不能显示下一局投票')
  await add('迟到的朋友',{width:375,height:720})
  assert.equal(rooms[2].players[2].playing,false)
  assert.equal(await button(0,'猜谁会赢').count(),0)
  await click(2,'猜谁会赢')
  await click(2,'小梨')
  await shot(2,'guess')
  await click(2,'确认预测')
  await until(()=>rooms[2].prediction?.pick?.label==='小梨','等待观战预测')
  assert.equal(rooms[0].prediction,undefined)
  await click(0,'弃牌')
  await until(()=>rooms.every(r=>r.next?.leaders[0]?.won===1),'胜局榜未同步')
  assert.equal(rooms[2].prediction.hit,true)
  await shot(2,'result')
  await click(0,'下一局玩什么')
  await click(0,'发起投票')
  await until(()=>rooms.every(r=>r.next.open),'等待投票')
  await click(1,'下一局玩什么')
  await click(1,'投票 谁是卧底')
  await until(()=>rooms[1].next.mine==='spy','等待选票')
  await click(1,'投票 UNO')
  await until(()=>rooms[1].next.mine==='uno','等待改票')
  await click(2,'下一局玩什么')
  await click(2,'投票 UNO')
  await until(()=>rooms.every(r=>r.next.voted===2),'等待观战投票')
  assert.equal(rooms[0].next.mine,null)
  assert.equal(rooms[0].next.choices.find(c=>c.id==='uno').votes,2)
  await shot(0,'host')
  await shot(1,'mobile')
  await click(0,'确认选择 · UNO')
  await until(()=>rooms.every(r=>r.gameId==='uno'&&!r.game&&!r.next.open),'等待直接切换')
  assert.ok(rooms.every(r=>r.code===code&&r.partyCount===1))
  assert.deepEqual(rooms[0].players.map(p=>p.seated),[true,true,false])
  assert.deepEqual(rooms[0].players.map(p=>p.ready),[true,false,false])
  assert.equal(rooms[0].next.mode,'league')
  await click(1,'准备好了')
  await click(2,'我要上桌')
  await click(2,'上桌并准备')
  await click(2,'关闭')
  await until(()=>rooms[0].players.every(p=>p.ready),'上桌失败')
  await click(0,'开始游戏')
  await until(()=>rooms.every(r=>r.game?.players.length===3),'等待三人重新开局')
  // The opening +2 deals two extra cards to the first player immediately.
  const counts=rooms.map(r=>r.game.hand.length).sort((a,b)=>a-b)
  assert.deepEqual(counts,[7,7,rooms[0].game.top.value==='draw2'?9:7])
  assert.deepEqual(errors,[])
  console.log('三端暖场、随机、胜局榜、结算投票、观战改选、待准备与直接切换通过')
}catch(error){
  console.error(rooms.map(r=>[r.gameId,r.game?.phase,r.players.map(p=>p.ready)]),errors.slice(0,3))
  throw error
}finally{await close()}
