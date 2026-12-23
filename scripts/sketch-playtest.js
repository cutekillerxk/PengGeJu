import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
import {setTimeout as wait} from 'node:timers/promises'
import {launchPlaytest,openLobby} from './open-lobby.js'
import {appendInk} from '../client/live-ink.js'

const {browser,url,close}=await launchPlaytest()
const rooms=[],pages=[],errors=[],deltas=[]
let pairing,rejections=0
const btn=(i,name)=>pages[i].getByRole('button',{name,exact:true}).last()
const game=i=>rooms[i]?.game
const both=fn=>Promise.all([0,1].map(fn))
const shared=check=>until(()=>[0,1,2].every(i=>game(i)&&check(game(i))))
async function until(check){
  const end=Date.now()+9500
  while(!check()){
    if(errors.length)throw Error(errors.join(' / '))
    if(Date.now()>end)throw Error('你画我猜跨端同步超时')
    await wait(25)
  }
}
async function tap(i,name){
  const t=btn(i,name)
  await t.waitFor()
  const rect=await t.boundingBox(),p=pages[i]
  if(rect&&(rect.y<0||rect.y+rect.height>p.viewportSize().height)){
    await p.mouse.move(155,205)
    await p.mouse.wheel(0,rect.y-170)
    await wait(150)
  }
  await t.tap()
}
async function shot(i,name){
  await wait(180)
  await pages[i].screenshot({path:'.artifacts/sketch-'+name+'.png'})
}
async function guess(i,text){
  await tap(i,'输入答案')
  await pages[i].locator('dialog input').fill(text)
  await btn(i,'确定').click()
}
async function sheet(i){
  await btn(i,'画板').waitFor()
  const {x,y,width,height}=await btn(i,'画板').boundingBox()
  return (a,b)=>[x+a*width,y+b*height]
}
async function paint(i,path){
  const pos=await sheet(i),m=pages[i].mouse
  const start=game(i).rev
  await m.move(...pos(...path[0]))
  await m.down()
  for(const p of path.slice(1))await m.move(...pos(...p))
  await m.up()
  await shared(g=>g.rev>start)
}
try{
  await mkdir('.artifacts',{recursive:true})
  for(let i=0;i<3;i++){
    const p=await browser.newPage({viewport:[
      {width:390,height:844},{width:320,height:568},{width:1280,height:720}
    ][i],hasTouch:i!==2})
    pages.push(p)
    p.setDefaultTimeout(9000)
    if(i<2)await p.addInitScript(profile=>localStorage.setItem('profile',JSON.stringify(profile)),
      {name:i?'小白':'橘子',avatar:i?0:7})
    p.on('pageerror',e=>errors.push(e.message))
    p.on('websocket',ws=>ws.on('framereceived',({payload})=>{
      const msg=JSON.parse(payload)
      if(msg.type==='screenStatus')pairing=msg
      if(msg.type==='error'){
        if(i===1&&msg.message.startsWith('还没猜中'))rejections++
        else errors.push(msg.message)
      }
      if(msg.type==='sketchInk'){
        if(!appendInk(rooms[i],msg))errors.push('画板增量版本不连续')
        if(i===2)deltas.push(msg.chunk)
      }
      if(msg.type!=='state'&&msg.type!=='screenState')return
      const g=(rooms[i]=msg.room).game
      if(!g)return
      if(['choose','draw'].includes(g.phase)&&(i===2||g.round!==i+1)&&('word'in g||'choices'in g))
        errors.push('画手选项或答案提前曝光')
      if('used'in g||payload.includes('错误示例'))errors.push('泄露词库或私人猜测')
    }))
  }
  await openLobby(pages[0],url)
  await tap(0,'创建房间')
  await tap(0,'创建你画我猜房间')
  await until(()=>rooms[0]?.gameId==='sketch')
  await openLobby(pages[1],url+'/?room='+rooms[0].code)
  await tap(1,'进入房间')
  await tap(0,'聚会大屏')
  await tap(0,'生成配对码')
  await until(()=>pairing?.code)
  const tv=pages[2]
  await tv.goto(new URL('/screen.html',url).href)
  await tv.locator('#digits').fill(pairing.code)
  await tv.locator('button[type="submit"]').click()
  await btn(0,'断开大屏').waitFor()
  await tap(0,'关闭')
  await tap(1,'准备好了')
  await until(()=>rooms[0].players.every(p=>p.ready))
  await tap(0,'开始游戏')
  await shared(g=>g.phase==='choose')
  await shot(0,'choose')
  await tap(0,/^画词 /)
  await shared(g=>g.phase==='draw')
  await tap(0,'隐藏画词')
  await btn(0,'点开看词').waitFor()
  await tap(0,'点开看词')
  const point=await sheet(0)
  for(let i=0;i<42;i++)await pages[0].mouse.click(...point(.1+.02*i,.23))
  await shared(g=>g.ink.split('~').length===43)
  assert.ok(deltas.length<42,'快速点画应合并为批次')
  await tap(0,'撤销')
  await shared(g=>g.ink.split('~').length===42)
  await tap(0,'清空')
  await tap(0,'确定清空')
  await shared(g=>g.ink==='')
  const circle=(x,y,r,a=0,b=2)=>Array.from({length:42},(_,i)=>{
    const t=Math.PI*(a+(b-a)*i/41)
    return [x+r*Math.cos(t)*.75,y+r*Math.sin(t)]
  })
  await tap(0,'橙色画笔')
  await paint(0,circle(.5,.5,.39))
  await tap(0,'黑色画笔')
  await paint(0,[[.397,.37],[.397,.43]])
  await paint(0,[[.603,.37],[.603,.43]])
  await tap(0,'红色画笔')
  await paint(0,circle(.5,.55,.16,.07,.93))
  await shared(g=>g.ink.split('~').length===5)
  const drawingDeadline=game(0).deadline
  await tap(0,'换个思路')
  await shared(g=>g.hint?.index===0)
  assert.equal(game(0).deadline,drawingDeadline)
  await tv.getByText(/换个思路/).last().waitFor()
  await shot(0,'paint')
  await shot(1,'guess')
  await shot(2,'screen')
  assert.equal(game(2).ink,game(1).ink)
  assert.equal(game(2).ink,game(0).ink)
  assert.ok(await tv.locator('#public-sheet').evaluate(c=>{
    const data=c.getContext('2d').getImageData(0,0,c.width,c.height).data
    return data.some((v,i)=>i%4===0&&v>230&&data[i+1]<180)
  }))
  const word=game(0).word
  rooms[1]=null
  await pages[1].reload()
  await shared(g=>g.ink===game(0).ink)
  await guess(1,'错误示例')
  await until(()=>rejections===1)
  await wait(850)
  await guess(1,word)
  await shared(g=>g.phase==='result'&&g.word===word)
  const resultDeadline=game(0).deadline
  await tap(1,'神来之笔')
  await until(()=>game(0)?.badges?.[0]===1&&game(1)?.myBadge===0&&game(2)?.badgeCount===1)
  assert.equal(game(0).deadline,resultDeadline)
  assert.ok(!game(2).badges&&!('myBadge' in game(2)))
  assert.equal(game(2).players[1].order,1)
  await shot(1,'reveal')
  await both(i=>tap(i,'下一题'))
  await shared(g=>g.phase==='choose'&&g.round===2)
  await tap(1,/^画词 /)
  await shared(g=>g.phase==='draw')
  await paint(1,[[.15,.2],[.6,.8],[.9,.1]])
  await shot(1,'narrow')
  await tap(0,'放弃本题')
  await tap(0,'确定放弃')
  await shared(g=>g.phase==='result')
  await both(i=>tap(i,'查看结果'))
  await shared(g=>g.phase==='ended')
  assert.deepEqual(game(0).players.map(p=>p.score),[1,3])
  assert.equal(rooms[0].players[1].score,1)
  assert.equal(game(0).featured.round,1)
  assert.ok(!game(2).featured)
  await tap(0,'查看人气作品')
  await btn(0,'收起人气作品').waitFor()
  await shot(0,'scores')
  const solo=await browser.newPage({viewport:{width:390,height:844},hasTouch:true})
  pages.push(solo)
  solo.setDefaultTimeout(9000)
  solo.on('pageerror',e=>errors.push(e.message))
  solo.on('websocket',ws=>ws.on('framereceived',({payload})=>{
    const msg=JSON.parse(payload)
    if(msg.type==='error')errors.push(msg.message)
    if(msg.type==='sketchInk')appendInk(rooms[3],msg)
    if(msg.type!=='state')return
    const g=(rooms[3]=msg.room).game
    if(g?.round===1&&['choose','draw'].includes(g.phase)&&('word'in g||'choices'in g))
      errors.push('示范演示提前泄露答案')
  }))
  await openLobby(solo,url)
  await tap(3,'单人陪练')
  await tap(3,'陪练你画我猜')
  await until(()=>game(3)?.solo&&game(3).rev>=2)
  await btn(3,'输入答案').waitFor()
  await tap(3,'放弃本题')
  await tap(3,'确定放弃')
  await tap(3,'下一题')
  await tap(3,/^画词 /)
  const where=await sheet(3)
  await solo.mouse.click(...where(.5,.5))
  await until(()=>game(3)?.phase==='draw'&&game(3).rev===1)
  await tap(3,'完成作品')
  await tap(3,'查看结果')
  await until(()=>game(3)?.phase==='ended')
  assert.ok(game(3).voided)
  assert.deepEqual(errors,[])
  console.log('你画我猜通过。双手机与大屏增量同步、密词隔离、快速点画、连续画线、撤销清空、重连、错误及正确猜词、主动放弃、结算、单人示范与自由作画。')
}finally{await close()}
