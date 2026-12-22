import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'
import {mkdir} from 'node:fs/promises'
import {gameSpecs} from '../server/game-specs.js'
import {launchPlaytest,openLobby} from './open-lobby.js'

// These are two independent browsers against a disposable installation.
// Do not send an invite, share a QR code or use an existing room.
const {browser,url,close}=await launchPlaytest()
const out='.artifacts/lobby-check'
const errors=[],phones=[]
const button=(p,label)=>p.getByRole('button',{name:label,exact:true})
const shot=(p,label)=>p.screenshot({path:out+'/'+label+'.png'})
async function phone(name,code){
  const p=await browser.newPage({hasTouch:true,viewport:{width:320,height:568},reducedMotion:'reduce'})
  p.setDefaultTimeout(4800)
  phones.push(p)
  p.on('pageerror',e=>errors.push(e.message))
  p.on('websocket',ws=>ws.on('framereceived',({payload})=>{
    const m=JSON.parse(payload)
    if(m.type==='error')errors.push(m.message)
    if(m.type==='state')p.room=m.room
    if(m.type==='react')p.last=m
  }))
  await p.addInitScript(profile=>localStorage.setItem('profile',JSON.stringify(profile)),{name,avatar:code?6:1})
  await openLobby(p,code?url+'/?room='+code:url)
  return p
}
async function visible(p,label){
  const b=button(p,label)
  await b.waitFor()
  const {x,y,w,h,hit}=await b.evaluate(el=>{
    const {x,y,width:w,height:h}=el.getBoundingClientRect()
    return {x,y,w,h,hit:document.elementFromPoint(x+w/2,y+h/2)===el}
  })
  assert.ok(hit&&x>=0&&y>=0&&x+w<=321&&y+h<=569&&w>=32&&h>=32,
    label+' 无法在首屏直接点到 '+JSON.stringify({x,y,w,h}))
  return b
}
async function tap(p,label){
  await (await visible(p,label)).tap()
  await wait(75)
}
async function until(test){
  for(let i=0;i<120;i++){
    if(errors.length)throw Error(errors.join(' / '))
    if(test())return
    await wait(45)
  }
  throw Error('未同步 '+test)
}
try{
  await mkdir(out,{recursive:true})
  const a=await phone('山茶')
  await visible(a,'加入房间')
  await visible(a,'单人陪练')
  await shot(a,'home')
  await tap(a,'创建房间')
  for(const game of gameSpecs)await visible(a,'创建'+game.title+'房间')
  await shot(a,'create')
  await tap(a,'创建谁是卧底房间')
  await until(()=>a.room?.code)
  const code=a.room.code,b=await phone('菠萝同学',code)
  await tap(b,'进入房间')
  for(const {id,title,min} of gameSpecs){
    if(id!==gameSpecs[0].id){
      await tap(a,'换游戏')
      await tap(a,'切换到'+title)
    }
    await until(()=>phones.every(p=>p.room?.gameId===id&&p.room.players.length===2))
    for(const p of phones){
      assert.equal(p.room.code,code)
      await visible(p,'互动 菠萝同学')
      await visible(p,'互动 山茶')
      await visible(p,'上桌与观战')
    }
    await visible(a,'聚会模式')
    await visible(a,'邀请好友')
    await visible(b,'准备好了')
    assert.equal(await button(a,'开始游戏').count(),0)
    await tap(b,'准备好了')
    await until(()=>a.room.players.every(p=>p.ready))
    if(min===2)await visible(a,'开始游戏')
    else assert.equal(await button(a,'开始游戏').count(),0)
    await shot(a,id)
  }
  await tap(a,'房间菜单')
  for(const name of ['聚会战报','音效设置','桌面主题','退出房间'])await visible(a,name)
  await shot(a,'menu')
  await tap(a,'关闭')
  await tap(a,'互动 菠萝同学')
  await visible(a,'漂亮！')
  assert.equal(await button(a,'大哭').count(),0)
  await shot(a,'common')
  await tap(a,'更多表情')
  await visible(a,'常用表情')
  await tap(a,'大哭')
  await until(()=>b.last?.kind==='cry')
  assert.equal(b.last.targetId,b.room.players.find(p=>p.name==='菠萝同学').id)
  assert.deepEqual(errors,[])
  console.log('通过 320×568 双端入房、九款换桌准备、首屏头像、菜单及两页定向表情')
}catch(e){
  for(const [i,p] of phones.entries())await shot(p,'failed-'+i).catch(()=>{})
  throw e
}finally{await close()}
