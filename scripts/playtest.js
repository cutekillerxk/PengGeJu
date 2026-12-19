import { launchPlaytest, openLobby } from './open-lobby.js'
import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'

const { url: base, browser, close } = await launchPlaytest()
const pages=[],states=[],failures=[]
const names=['可乐','奶糖','橘子']
const wait=ms=>new Promise(r=>setTimeout(r,ms))
const find=(i,label)=>pages[i].getByRole('button',{name:label,exact:true})
const click=async(i,label)=>{
  const button=find(i,label).first()
  await button.waitFor({timeout:3000})
  const rect=await button.boundingBox()
  if(rect.y+rect.height>pages[i].viewportSize().height){
    await pages[i].mouse.wheel(0,rect.y+rect.height-560);await wait(100)
  }
  await button.click({timeout:3000})
  await wait(80)
}
async function shot(i,name){
  await wait(80);await pages[i].screenshot({path:'.artifacts/'+name+'.png'})
}
const game=()=>states[0]?.game
const current=()=>states[0].players.findIndex(p=>p.id===game().turnId)
const start=async()=>{
  await Promise.all([click(1,'准备好了'),click(2,'准备好了')])
  await click(0,'开始游戏')
}
try{
  await mkdir('.artifacts',{recursive:true})
  for(let i=0;i<3;i++){
    const p=await browser.newPage({viewport:{width:390,height:844},hasTouch:true})
    pages.push(p)
    p.on('pageerror',e=>failures.push(e.stack))
    p.on('websocket',ws=>ws.on('framereceived',({payload})=>{
      const msg=JSON.parse(payload)
      if(msg.type==='error')failures.push(msg.message)
      if(msg.type==='state')states[i]=msg.room
    }))
    await p.addInitScript(({name,avatar})=>localStorage.setItem('profile',JSON.stringify({name,avatar})),{name:names[i],avatar:i})
  }
  await openLobby(pages[0],base)
  await click(0,'创建房间')
  assert.equal(await find(0,'创建虹光接力房间').count(),0)
  await shot(0,'create')
  await click(0,'创建谁是卧底房间')
  await click(0,'邀请好友')
  await shot(0,'invite')
  await click(0,'关闭')
  const room=states[0].code
  await openLobby(pages[1],base+'/?room='+room)
  await click(1,'进入房间')
  await openLobby(pages[2],base)
  await click(2,'加入房间')
  await click(2,'输入房间号')
  await pages[2].locator('input').fill(room)
  await pages[2].getByText('确定',{exact:true}).click()
  await shot(2,'join')
  await click(2,'进入房间')
  await shot(0,'room')
  await start()
  await shot(0,'spy')
  const id=states[1].players[1].id
  const ownWord=states[1].game.word
  await pages[1].reload()
  await find(1,'查看我的词语').waitFor({timeout:3000})
  assert.equal(states[1].game.word,ownWord)
  assert.equal(states[1].players[1].id,id)
  for(let i=0;i<3;i++){
    assert.ok(states[i].game.players.every(p=>p.role===null))
    await click(i,'查看我的词语')
    await click(i,'记住了，盖好词卡')
  }
  for(let i=0;i<3;i++)await click(current(),'我说完了')
  assert.equal(game().phase,'vote')
  for(let i=0;i<3;i++){
    const name=names[i===0?1:0]
    await click(i,'选择'+name)
    if(i===0)await shot(0,'vote')
    await click(i,'确认投给 '+name)
  }
  assert.equal(game().phase,'ended')
  await shot(0,'ended')
  console.log('通过：扫码链接与手动输入、刷新恢复同一座位、私密发词、发言、投票、结算')
  await click(0,'回到房间')
  await click(0,'换游戏')
  assert.equal(await find(0,'切换到虹光接力').count(),0)
  await click(0,'切换到德州扑克')
  assert.equal(states[0].code,room)
  await start()
  await shot(current(),'poker')
  for(let i=0;i<3;i++)assert.ok(states[i].game.players.every((p,k)=>p.cards.length===(i===k?2:0)))
  await click(current(),'弃牌');await click(current(),'弃牌')
  assert.equal(game().phase,'ended')
  await click(0,'再来一局')
  assert.equal(game().phase,'preflop')
  assert.equal(game().handNumber,2)
  console.log('通过：原房切换德州扑克、手牌隔离、弃牌、结算与重赛')
  assert.deepEqual(failures,[])
} catch(e){
  console.error(failures)
  if(pages[0])await shot(0,'failure')
  throw e
} finally {await close()}
