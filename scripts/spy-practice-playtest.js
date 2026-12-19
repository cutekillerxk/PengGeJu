import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { mkdir } from 'node:fs/promises'
import { launchPlaytest, openLobby } from './open-lobby.js'

const { url, page, close } = await launchPlaytest({ page: {viewport:{width:390,height:844},hasTouch:true,reducedMotion:'reduce'} })
page.setDefaultTimeout(6000)
const errors=[]
let room, me, stats, changes=0, seenClue=false, cast=0, roundTrip=false
const button=name=>page.getByRole('button',{name,exact:true}).last()
const until=async check=>{
  const start=Date.now()
  while(!check()){
    if(errors.length)throw Error(errors.join(' / '))
    if(Date.now()-start>12000)throw Error('未收到预期的卧底状态更新')
    await wait(45)
  }
}
async function tap(name) {
  const target=button(name)
  await target.waitFor()
  const box=await target.boundingBox()
  if(box && (box.y<0 || box.y+box.height>page.viewportSize().height)){
    await page.mouse.move(170,280)
    await page.mouse.wheel(0,box.y-190)
    await wait(125)
  }
  await target.tap()
  await wait(100)
}
const shot=async name=>{
  await wait(130)
  await page.screenshot({path:'.artifacts/spy-bot-'+name+'.png'})
}
page.on('pageerror',e=>errors.push(e.message))
page.on('websocket',socket=>socket.on('framereceived',({payload})=>{
  const msg=JSON.parse(payload)
  if(msg.type==='error')errors.push(msg.message)
  if(msg.type==='session')me=msg.id
  if(msg.type==='account')stats=msg.account.stats
  if(msg.type==='left')room=null
  if(msg.type==='state'){
    room=msg.room
    changes++
    const g=room.game
    if(g && g.phase!=='ended'&&(g.spyWord || g.civilianWord || g.players.some(p=>p.role||'word' in p||'targetId' in p))){
      errors.push('公开状态包含私密身份信息')
    }
  }
}))
try{
  await mkdir('.artifacts',{recursive:true})
  await openLobby(page,url,{waitUntil:'networkidle'})
  await tap('单人陪练')
  await shot('entry')
  await tap('陪练谁是卧底')
  await until(()=>room?.game?.phase==='reveal')
  assert.equal(room.game.practice,true)
  assert.equal(room.game.players.filter(p=>p.bot).length,4)
  await tap('查看我的词语')
  await tap('记住了，盖好词卡')
  const start=Date.now()
  while(room.game.phase!=='ended'){
    if(Date.now()-start>160000)throw Error('测试局未能及时结束')
    const before=changes,g=room.game
    const seat=g.players.find(p=>p.id===me)
    if(g.phase==='speak'&&g.turnId===me){
      await tap('我说完了')
    }else if(g.phase==='speak'&&g.spoken&&!seenClue){
      assert.ok(g.clues.some(c=>c.id===g.turnId&&c.text))
      await shot('speech')
      seenClue=true
    }else if(g.phase==='vote'&&seat.alive&&!seat.voted){
      const target=g.players.find(p=>p.alive&&p.id!==me&&g.candidateIds.includes(p.id))
      if(!cast){
        assert.equal(g.clues.length,4)
        await shot('vote')
      }
      await tap('选择'+target.name)
      await tap('确认投给 '+target.name)
      cast++
    }else if(g.round>1&&!roundTrip&&await button('上一页线索').count()){
      await tap('上一页线索')
      await tap('下一页线索')
      roundTrip=true
    }
    await until(()=>changes>before)
  }
  assert.ok(seenClue&&cast>0)
  const end=room.game
  assert.ok(end.winnerIds.length&&end.spyWord&&end.civilianWord)
  assert.ok(end.players.every(p=>p.role))
  assert.ok(end.clues.every(c=>!c.text.includes(end.spyWord)&&!c.text.includes(end.civilianWord)))
  await shot('result')
  await tap('回到房间')
  await until(()=>!room.game)
  await tap('机器人 × 4')
  await tap('凑到 3 人')
  await tap('确认人数')
  await until(()=>room.players.length===3)
  await tap('开始游戏')
  await until(()=>room.game?.handNumber===2)
  assert.equal(room.game.players.length,3)
  assert.equal(room.game.clues.length,0)
  await tap('房间菜单')
  await tap('退出房间')
  await tap('确认')
  await until(()=>!room)
  await tap('编辑个人资料')
  await tap('我的战绩')
  await tap('陪练局')
  await until(()=>stats?.some(r=>r.gameId==='spy'&&r.mode==='practice'&&r.played===1))
  assert.ok(!stats.some(r=>r.gameId==='spy'&&r.mode==='friends'))
  assert.deepEqual(errors,[])
  console.log('卧底陪练通过。5 人桌共 '+end.round+' 轮、'+end.clues.length+' 条机器人线索，投票与结算通过，改为 3 人桌后可重新开局，账号仅计入一局陪练。')
}finally{await close()}
