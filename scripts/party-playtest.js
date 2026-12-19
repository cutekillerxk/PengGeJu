import {mkdir} from 'node:fs/promises'
import { launchPlaytest, openLobby } from './open-lobby.js'
import assert from 'node:assert/strict'

const { url: base, browser, close } = await launchPlaytest()
const pages=[],states=[],errors=[]
const wait=ms=>new Promise(r=>setTimeout(r,ms))
const label=(i,name)=>pages[i].getByRole('button',{name,exact:true}).last()
const click=async(i,name)=>{
  const p=pages[i],button=label(i,name)
  for(let attempt=0;attempt<6;attempt++){
    const r=await button.boundingBox({timeout:350}).catch(()=>null)
    if(r && r.y>0 && r.y+r.height<p.viewportSize().height){
      await button.click({timeout:2000})
      await wait(140)
      return
    }
    await p.mouse.wheel(0,r&&r.y<0?-250:230)
    await wait(90)
  }
  throw Error('找不到 '+name+'，当前有 '+(await pages[i].locator('button[aria-label]').evaluateAll(ns=>ns.map(n=>n.ariaLabel))).join('、'))
}
const shot=async(i,name)=>{await wait(400);await pages[i].screenshot({path:'.artifacts/party-'+name+'.png'})}
async function add(name){
  const i=pages.length
  const p=await browser.newPage({viewport:i===1?{width:320,height:568}:{width:390,height:844},hasTouch:true})
  pages.push(p)
  p.on('pageerror',e=>errors.push(e.stack))
  p.on('websocket',ws=>ws.on('framereceived',({payload})=>{
    const m=JSON.parse(payload)
    if(m.type==='state')states[i]=m.room
    if(m.type==='error')errors.push(m.message)
  }))
  await p.addInitScript(({name,avatar})=>localStorage.setItem('profile',JSON.stringify({name,avatar})),{name,avatar:i})
  await openLobby(p,base+(i?'/?room='+states[0].code:''))
  if(i)await click(i,'进入房间')
}
try{
  await mkdir('.artifacts',{recursive:true})
  await add('可乐')
  await click(0,'创建房间')
  await click(0,'创建德州扑克房间')
  await add('阿木')
  await click(0,'上桌与观战')
  await click(0,'高手')
  assert.equal(states[0].botLevel,'hard')
  await click(0,'开启负方让位')
  await shot(0,'seating')
  await click(0,'关闭')
  await click(1,'准备好了')
  await click(0,'开始游戏')
  await add('布丁')
  assert.equal(states[2].players[2].playing,false)
  assert.ok(states[2].game.players.every(p=>p.cards.length===0))
  await click(0,'弃牌')
  assert.equal(states[0].partyCount,1)
  await click(0,'再来一局')
  assert.equal(states[2].game.players.length,2)
  await click(1,'弃牌')
  await click(0,'聚会战报')
  await shot(0,'report')
  const download=pages[0].waitForEvent('download',{timeout:4000})
  await click(0,'保存战报')
  await (await download).saveAs('.artifacts/party-card.png')
  await click(0,'查看 可乐 的荣誉')
  await shot(0,'honors')
  await click(0,'返回战报')
  await click(0,'对局回顾')
  await click(0,'回顾第 1 局')
  await shot(0,'recap')
  await click(0,'返回战报')
  await click(0,'关闭')
  await click(0,'回到房间')
  await click(0,'上桌与观战')
  await click(0,'邀请上桌')
  assert.equal(states[2].players[2].invited,true)
  await click(2,'查看邀请')
  await click(2,'上桌并准备')
  assert.ok(states[2].players[2].seated)
  await click(2,'关闭')
  await click(0,'关闭')
  await click(0,'换游戏')
  await click(0,'切换到斗地主')
  await click(1,'准备好了')
  await click(2,'准备好了')
  await click(0,'开始游戏')
  assert.equal(states[0].game.players.length,3)
  assert.equal(states[0].partyCount,2)
  assert.deepEqual(errors,[])
  console.log('通过三端真人观战、重赛、邀请、切换、战报、荣誉、回顾与 PNG 下载')
}catch(e){
  console.error(errors)
  for(let i=0;i<pages.length;i++)await shot(i,'failure'+i)
  throw e
}finally{await close()}
