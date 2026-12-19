import { launchPlaytest, openLobby } from './open-lobby.js'
import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
import {setTimeout as sleep} from 'node:timers/promises'

const { url: base, browser, close } = await launchPlaytest()
const pages=[],states=[],ids=[],errors=[],signals=[]
const names={scan:'查看',shuffle:'洗牌',bottom:'抽底',skip:'跳过',reverse:'反转',double:'连抽',gift:'赠送',kit:'拆弹'}
const label=(i,name)=>pages[i].getByRole('button',{name,exact:true}).last()
const game=i=>states[i].game
const actor=g=>ids.indexOf(g.phase==='rescue'?g.rescuerId:g.turnId)
const partner=i=>ids.indexOf(game(i).partnerId)
async function until(f,timeout=5500){
  const end=Date.now()+timeout
  while(!f()){
    if(errors.length)throw Error(errors.join(' / '))
    if(Date.now()>end)throw Error('等待状态超时 '+f)
    await sleep(25)
  }
}

async function click(i,name,visible=false){
  const p=pages[i],button=label(i,name)
  for(let tries=0;tries<5;tries++){
    const r=await button.boundingBox({timeout:1100}).catch(()=>null)
    if(r&&r.y>=-1&&r.y+r.height<=p.viewportSize().height+1){
      await button.click({timeout:1800})
      await sleep(45)
      return
    }
    if(visible&&r)throw Error(name+' 不在首屏 '+JSON.stringify(r))
    await p.mouse.move(140,180)
    await p.mouse.wheel(0,r&&r.y<0?-260:255)
    await sleep(90)
  }
  const buttons=await p.locator('main button').evaluateAll(nodes=>nodes.map(n=>n.ariaLabel))
  throw Error('无法点击 '+name+' '+buttons)
}
const press=(i,name)=>click(i,name,true)
async function shot(i,name){
  await sleep(410)
  await pages[i].screenshot({path:'.artifacts/fuse-'+name+'.png'})
}
async function add(name){
  const i=pages.length
  const p=await browser.newPage({viewport:i===1?{width:320,height:568}:{width:390,height:844},hasTouch:true})
  pages.push(p)
  signals.push([])
  p.setDefaultTimeout(6000)
  p.on('pageerror',e=>errors.push(e.stack))
  p.on('websocket',ws=>ws.on('framereceived',({payload})=>{
    const m=JSON.parse(payload)
    if(m.type==='state')states[i]=m.room
    if(m.type==='session')ids[i]=m.id
    if(m.type==='teamSignal')signals[i].push(m)
    if(m.type==='error')errors.push(m.message)
  }))
  await p.addInitScript(({name,avatar})=>localStorage.setItem('profile',JSON.stringify({name,avatar})),{name,avatar:i})
  await openLobby(p,base+(i?'/?room='+states[0].code:''))
  if(i)await click(i,'进入房间')
}
function privateViews(){
  for(const [i,r] of states.entries()){
    const g=r.game,mate=partner(i)
    assert.notEqual(mate,i)
    assert.equal(partner(mate),i)
    assert.equal(g.team,game(mate).team)
    assert.equal(g.seq,game(0).seq)
    assert.ok(Number.isInteger(g.deckCount)&&g.deckCount>=g.danger)
    assert.ok(!('deck' in g)&&!('piles' in g))
    assert.ok(g.players.every(p=>!('hand' in p)&&!('peek' in p)))
    assert.equal(g.players.find(p=>p.id===ids[i]).count,g.hand.length)
    assert.deepEqual(g.partnerHand,game(mate).hand)
    assert.deepEqual(g.peek,game(mate).peek)
    assert.equal(g.drawn,game(mate).drawn)
    if(g.drawn)assert.ok(g.lastEvent.id===ids[i]||g.lastEvent.id===g.partnerId)
  }
}
async function hideCheck(i){
  await label(i,'查看我的手牌').waitFor()
  assert.equal(await pages[i].getByRole('button',{name:/^手牌 /}).count(),0)
  assert.equal(await label(i,'队内信号').count(),0)
  assert.equal(await label(i,'抽牌堆').count(),0)
  await press(i,'查看我的手牌')
}
async function advance(seq){
  await until(()=>states.every(r=>r.game.seq>seq))
  assert.equal(game(0).seq,seq+1)
  privateViews()
}
try{
  await mkdir('.artifacts',{recursive:true})
  await add('阿桃')
  await shot(0,'home')
  await click(0,'创建房间')
  await click(0,'创建拆弹搭档房间')
  await until(()=>states[0]?.code)
  for(const name of ['小朗','小余','奶糖'])await add(name)
  await until(()=>states.length===4&&states.every(r=>r.players.length===4))
  await click(0,'搭档分组')
  await shot(0,'teams')
  await click(0,'关闭')
  for(let i=1;i<4;i++)await click(i,'准备好了')
  await click(0,'开始游戏')
  await until(()=>states.every(r=>r.game?.phase==='play'))
  privateViews()
  const first=actor(game(0)),mate=partner(first)
  assert.ok(states.every(r=>r.game.hand.length===4&&r.game.hand.includes('kit')&&r.game.hand.includes('scan')))
  await shot(0,'desk')
  await shot(1,'small')
  const firstSeq=game(first).seq
  await press(first,'手牌 查看')
  await press(first,'使用查看')
  await advance(firstSeq)
  for(const [i,r] of states.entries()){
    assert.equal(r.game.peek.length,i===first||i===mate?3:0)
  }
  await shot(mate,'shared')
  await press(first,'队内信号')
  await click(first,'可以抽')
  await until(()=>signals[first].length&&signals[mate].length)
  await shot(mate,'signal')
  const hand=game(first).hand
  await press(first,'盖住手牌')
  await hideCheck(first)
  await click(first,'房间菜单')
  await click(first,'邀请好友')
  await shot(first,'invite')
  await click(first,'关闭')
  await hideCheck(first)
  await pages[first].reload()
  await pages[first].getByRole('button',{name:/^(查看我的手牌|盖住手牌)$/}).last().waitFor()
  if(await label(first,'查看我的手牌').count())await hideCheck(first)
  assert.deepEqual(game(first).hand,hand)
  privateViews()
  let steps=0,saves=0,rescues=0
  const used=new Set(['scan'])
  while(game(0).phase!=='ended'){
    const i=actor(game(0)),g=game(i)
    assert.ok(++steps<160)
    if(g.phase==='rescue'){
      if(!rescues++)await shot(i,'rescue')
      await press(i,g.canRescue?'拆弹救搭档':'放弃救援')
    }else if(g.phase==='route'){
      if(!saves++)await shot(i,'route')
      await press(i,'牌顶')
    }else{
      const k=g.hand.find(card=>!used.has(card)&&card!=='kit'&&g.toolsUsed<2
        &&(card!=='gift'||g.hand.length>=2&&g.players.find(p=>p.id===g.partnerId).alive)
        &&(card!=='double'||g.remaining===1))
      if(k){
        await press(i,'手牌 '+names[k])
        if(k==='gift'){
          const other=g.hand.find(v=>v!==k)||k
          await press(i,'手牌 '+names[other])
          await press(i,'赠送'+names[other])
        }else await press(i,'使用'+names[k])
        used.add(k)
      }else await press(i,g.remaining>1?'抽第 1 张':'抽一张')
    }
    await advance(g.seq)
  }
  for(const [i,messages] of signals.entries()){
    assert.equal(messages.length,i===first||i===mate?1:0,'信号只发送给同队两人')
    if(messages.length)assert.equal(messages[0].kind,'safe')
  }
  await shot(0,'end')
  assert.equal(game(0).winnerIds.length,2)
  assert.equal(states[0].partyCount,1)
  assert.equal(states[0].players.reduce((n,p)=>p.score+n,0),2)
  await click(0,'聚会战报')
  await click(0,'对局回顾')
  await click(0,'回顾第 1 局')
  await shot(0,'recap')
  await click(0,'返回战报')
  await click(0,'关闭')
  await click(0,'再来一局')
  await until(()=>states.every(r=>r.game?.handNumber===2))
  assert.ok(states.every(r=>r.game.hand.length===4&&!r.game.peek.length))
  privateViews()
  assert.deepEqual(errors,[])
  console.log('拆弹搭档四端操作、队内共享、重连、结算、回顾与重赛通过',{steps,saves,rescues,used:[...used]})
}catch(e){
  console.error(errors)
  for(let i=0;i<pages.length;i++)await shot(i,'fail'+i)
  throw e
}finally{await close()}
