import {mkdir,writeFile} from 'node:fs/promises'
import {setTimeout as wait} from 'node:timers/promises'
import assert from 'node:assert/strict'
import { launchPlaytest, openLobby } from './open-lobby.js'
const { url: base, page, close } = await launchPlaytest({ page: {viewport:{width:390,height:844},hasTouch:true,deviceScaleFactor:2} })
const errors=[]
const titles={ddz:'斗地主',uno:'UNO',poker:'德州扑克',fuse:'拆弹搭档',spy:'谁是卧底'}
const pick=label=>page.getByRole('button',{name:label,exact:true}).first()
const select=label=>pick(label).click({timeout:4500})
async function until(check,reason,timeout=12000){
  const end=Date.now()+timeout
  while(!check()){
    if(errors.length)throw Error(errors.join(' / '))
    if(Date.now()>end)throw Error(reason)
    await wait(20)
  }
}
const action=name=>page.getByRole('button',{name,exact:true}).last().click({timeout:4200})
page.on('pageerror',e=>errors.push(e.message))
let game,me
page.on('websocket',ws=>ws.on('framereceived',({payload})=>{
  const frame=JSON.parse(payload)
  if(frame.type==='state')game=frame.room.game
  if(frame.type==='session')me=frame.id
  if(frame.type==='error')errors.push(frame.message)
}))
async function start(){
  await page.evaluate(()=>{
    const stream=document.querySelector('canvas').captureStream(30)
    const recorder=new MediaRecorder(stream,{mimeType:'video/webm;codecs=vp8',videoBitsPerSecond:3500000})
    const list=[]
    recorder.ondataavailable=e=>list.push(e.data)
    window.done=new Promise(resolve=>{recorder.onstop=async()=>{
      stream.getTracks().forEach(t=>t.stop())
      const file=await new Blob(list).arrayBuffer()
      const bytes=new Uint8Array(file)
      let value=''
      for(let i=0;i<bytes.length;i+=32768)value+=String.fromCharCode(...bytes.subarray(i,i+32768))
      resolve(btoa(value))
    }})
    window.recorder=recorder
    recorder.start()
  })
}
async function stop(name){
  const result=await page.evaluate(()=>{recorder.stop();return window.done})
  assert.ok(result.length>16000)
  await writeFile('.artifacts/'+name+'.webm',Buffer.from(result,'base64'))
}
async function shot(tag){
  await page.screenshot({path:'.artifacts/'+tag+'.png',scale:'css'})
}
async function play(id){
  me=game=null
  await openLobby(page,base,{waitUntil:'networkidle'})
  await action('单人陪练')
  if(id==='ddz')await action('休闲')
  await wait(220)
  await start()
  await action('陪练'+titles[id])
  await until(()=>!!game,'未开局')
  if(id==='ddz'){
    const hand=page.getByRole('button',{name:/^选牌 /})
    assert.ok((await hand.count())<17,'不应提前出现 17 张牌')
    await wait(770)
    const mid=await hand.count()
    assert.ok(mid>0&&mid<17,'发牌中应只有部分牌落位')
    await shot('motion-ddz-mid')
    await wait(980)
    assert.equal(await hand.count(),17)
    await until(()=>game.turnId===me||game.phase==='play','等待叫分')
    if(game.phase==='bid'){
      await action('3分')
      await wait(370)
      await shot('motion-ddz-bottom')
      await wait(510)
      assert.equal(await hand.count(),20)
      const hint=game.hints.findIndex(h=>h.length>1)
      for(let i=0;i<=Math.max(0,Math.min(hint,3));i++)await action('提示')
      await wait(380)
      await action('出牌')
      await wait(105)
      await shot('motion-ddz-play')
      await wait(750)
    }
    await wait(1020)
  }else if(id==='uno'){
    await wait(630)
    await shot('motion-uno-mid')
    await wait(780)
    await until(()=>game.turnId===me,'等待本人出牌')
    await wait(500)
    if(game.phase==='color')await action('蓝色')
    if(game.canDraw){
      await action('摸 1 张')
    }else if(game.canAccept){
      await action('摸 '+game.drawCount+' 张')
    }else if(game.playableIds.length){
      await select(/^选牌 /)
      await wait(330)
      await select(/^(出牌|红色|换手 .+)$/)
    }
    await wait(148)
    await shot('motion-uno-draw')
    await wait(980)
  }else if(id==='fuse'){
    assert.equal(game.turnId,me)
    await wait(555)
    await shot('motion-deal')
    await wait(690)
    await action('手牌 查看')
    await wait(380)
    await action('使用查看')
    await wait(142)
    await shot('motion-play')
    await wait(920)
    await action('抽一张')
    await wait(210)
    await shot('motion-draw')
    await wait(820)
    if(game.phase==='route'&&game.turnId===me)await action('牌底')
    await wait(1070)
  }else if(id==='poker'){
    await wait(625)
    await shot('motion-poker-mid')
    await wait(680)
    const deadline=Date.now()+12000
    while(!game.board.length&&game.phase!=='ended'&&Date.now()<deadline){
      if(game.turnId===me){
        const call=pick(/^(过牌|跟注 \d+|全下跟注 \d+)$/)
        if(await call.count()){
          await call.click()
          await wait(140)
          if(await pick('确认全下').count())await action('确认全下')
        }
      }
      await wait(50)
    }
    await wait(360)
    await shot('motion-flop')
    await wait(850)
  }else{
    await wait(240)
    await shot('motion-spy-mid')
    await wait(820)
    await action('查看我的词语')
    await wait(800)
    await action('盖住词语')
    await wait(520)
  }
  await stop('motion-'+id)
  assert.deepEqual(errors,[])
  console.log(titles[id]+' 静音实录已生成')
  await action('房间菜单')
  await action('退出房间')
  await action('确认')
  await pick('单人陪练').waitFor()
}
try{
  await mkdir('.artifacts',{recursive:true})
  await page.addInitScript(()=>{
    localStorage.setItem('profile',JSON.stringify({name:'小七',avatar:3}))
    localStorage.setItem('motion','full')
    localStorage.setItem('sound','off')
  })
  const names=process.argv.slice(2).filter(name=>name!=='--check')
  for(const id of names.length?names:Object.keys(titles))await play(id)
}finally{await close()}
