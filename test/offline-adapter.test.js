import test from 'node:test'
import assert from 'node:assert/strict'
import { webcrypto } from 'node:crypto'
import { runInNewContext } from 'node:vm'
import { build } from 'esbuild'
import { examples } from '../server/bots/sketch.js'
import { offlinePlugin } from '../offline/bundle.js'

// Run the actual browser bundle in a sandbox with no DOM, WebSocket, fetch,
// browser storage or Node globals. Only the clock is advanced by the tests.
const bundle = await build({
  entryPoints:['offline/adapter.js'], bundle:true, write:false, metafile:true, minify:true,
  target:'es2018', platform:'browser', format:'iife', globalName:'demo', plugins:[offlinePlugin],
})
const flush = () => new Promise(resolve => setImmediate(resolve))

function page(game) {
  let now = 20_000, closed = 0, opened = 0, room, id
  const timers = new Map(), messages = [], redirects = [], failures = []
  const demo = runInNewContext(bundle.outputFiles[0].text + '\ndemo', {
    URLSearchParams, btoa, crypto:webcrypto, structuredClone, queueMicrotask,
    Date:class extends Date {static now() {return now}},
    location:{search:'?game='+game, replace:path=>redirects.push(path)},
    console:{warn:(...args)=>failures.push(args.join(' ')),error:(...args)=>failures.push(args.join(' '))},
    setInterval(fn,period) {
      timers.set(fn,{period,at:now+period})
      return fn
    },
    clearInterval:fn=>timers.delete(fn),
  })
  const socket = demo.connect({
    open() {
      opened++
      socket.send(JSON.stringify({type:'ping',time:now}))
      socket.send(JSON.stringify({type:'account',name:'桌边游客',avatar:2,token:'ignored'}))
    },
    message(data) {
      assert.equal(typeof data,'string')
      const msg = JSON.parse(data)
      messages.push(msg)
      if (msg.type === 'session') id = msg.id
      if (msg.type === 'state') room = msg.room
    },
    close() {closed++},
  })
  assert.equal(opened,0)
  async function send(request) {
    socket.send(JSON.stringify(request))
    await flush()
    return messages.at(-1)
  }
  async function advance(ms = 250) {
    now += ms
    for (const [fn,timer] of timers) if (timer.at <= now) {
      timer.at = now + timer.period
      fn()
    }
    await flush()
  }
  return {
    messages, redirects, failures, timers, send, advance, close:socket.close,
    get room() {return room}, get id() {return id}, get closed() {return closed},
  }
}

test('静态试玩保留同一套游戏服务和计分逻辑，包里无登录、网络、文件库和外部模型',()=>{
  const files = Object.keys(bundle.metafile.inputs).map(name=>name.replaceAll('\\','/'))
  for (const name of ['rooms','bot-scheduler','room-turns','room-settlement','party','game-registry']) {
    assert.ok(files.includes('server/'+name+'.js'),name)
  }
  for (const name of ['accounts','room-sessions','room-store','spy-library','settlements','viewer',
    'invite','sqlite','bots/douzero','bots/fullhouse','runtime']) {
    assert.ok(!files.includes('server/'+name+'.js'),name)
  }
  assert.ok(!files.some(name=>name.includes('node_modules/')))
  assert.doesNotMatch(bundle.outputFiles[0].text,/wss?:\/\/|fetch\(|process\.env|createHash|localStorage|sessionStorage/)
})

function decide(gameId,g,id) {
  if(gameId==='tianji'){
    const me=g.players.find(p=>p.id===id)
    if(g.phase==='arrange'&&!me.done)return {type:'lock',cards:g.mine}
    if(g.phase==='show'&&me.lanes.length===g.revealed)return {type:'open',lane:g.revealed}
    return
  }
  if(gameId==='sketch'){
    const {round}=g
    if(g.phase==='result')return {type:'result',round}
    if(g.turnId===id)return g.phase==='choose'?{type:'choose',index:1,round}:{type:'finish',round}
    if(g.ink){
      const text=Object.keys(examples).find(k=>examples[k].join('')===g.ink)
      if(text)return {type:'guess',text,round}
    }
    return
  }
  if(gameId==='dice'){
    if(g.turnId===id)return g.bid?{type:'challenge',round:g.round}:{type:'bid',face:2,count:5,round:g.round}
    return
  }
  if(gameId==='sync') {
    if(!g.players.find(p=>p.id===id).done)return {type:g.phase,round:g.round,index:0}
    return
  }
  if (gameId === 'spy') {
    const p = g.players.find(p=>p.id===id)
    if (!p.alive) return
    if (g.phase === 'reveal' && !p.confirmed) return {type:'confirm'}
    if (g.phase === 'speak' && g.turnId === id) return {type:'done'}
    if (g.phase === 'vote' && !p.voted)
      return {type:'vote',targetId:g.candidateIds.find(other=>other!==id)}
    return
  }
  if (g.phase === 'rescue') {
    if (g.rescuerId === id) return {type:g.canRescue?'rescue':'decline'}
    return
  }
  if (g.turnId !== id) return
  if (gameId === 'ddz') {
    if (g.phase === 'bid') return {type:'bid',score:3}
    return g.hints.length ? {type:'play',ids:g.hints[0]} : {type:'pass'}
  }
  if (gameId === 'poker') return {type:g.legal.check?'check':'fold'}
  if (gameId === 'fuse') return g.phase === 'route' ? {type:'route',slot:'front'} : {type:'draw'}
  if (g.canCallUno) return {type:'uno'}
  if (g.phase === 'color') return {type:'color',color:'red'}
  if (g.canAccept) return {type:'accept'}
  if (g.playableIds.length) return {
    type:'play',cardId:g.playableIds[0],color:'red',uno:true,
    targetId:g.players.find(p=>p.id!==id).id,
  }
  return {type:g.canPass?'keep':'draw'}
}

for (const [gameId,size] of Object.entries({spy:5,ddz:3,poker:6,uno:4,fuse:4,sync:6,dice:4,sketch:2,tianji:2})) {
  test(gameId+' 单机开桌、机器人推进、结算、战报、重赛和离开', async t=>{
    const p = page(gameId)
    t.after(p.close)
    await flush()
    assert.deepEqual(p.messages.map(m=>m.type),['pong','account','session','state'])
    assert.equal(p.messages[1].account.name,'桌边游客')
    assert.equal(p.messages[1].account.uid,'guest')
    assert.ok(!p.messages.some(m=>'token' in m))
    assert.equal(p.room.gameId,gameId)
    assert.equal(p.room.hostId,p.id)
    assert.equal(p.room.players.length,size)
    assert.equal(p.room.players.filter(v=>v.bot).length,size-1)
    assert.equal(p.room.fullhouse,false)
    if (gameId === 'ddz') assert.equal(p.room.douzero,false)
    if (gameId === 'spy') assert.equal(p.room.game.practice,true)
    for (let tick=0;p.room.game.phase!=='ended';tick++) {
      assert.ok(tick<4000,'机器人或牌局长时间未结束')
      const g=p.room.game
      // The 8s public reveal ends automatically before the new opener.
      if(gameId!=='dice'||g.bid)assert.ok(!g.expired,'本局不依赖超时自动代打')
      for (const player of g.players.filter(v=>v.id!==p.id)) {
        assert.ok(!player.hand && !player.cards?.length && !player.role)
      }
      const action=decide(gameId,g,p.id)
      if (action) {
        const res=await p.send({type:'act',match:g.match,decision:g.decision,action:{...action,seq:g.seq}})
        assert.equal(res.type,'state',res.message)
      }
      await p.advance()
    }
    assert.deepEqual(p.failures,[])
    assert.equal(p.room.partyCount,1)
    assert.equal(p.room.players.find(v=>v.id===p.id).played,1)
    if (gameId === 'ddz') {
      assert.equal(p.room.game.modelPlays,0)
      assert.ok(p.room.game.rulePlays>0)
    }
    const {report} = await p.send({type:'party'})
    assert.equal(report.practice,1)
    assert.equal(report.players.length,1)
    const {recap} = await p.send({type:'recap',matchId:report.recent[0].matchId})
    assert.equal(recap.gameId,gameId)
    assert.equal(recap.players.length,size)
    const reply = await p.send({type:'start',serial:p.room.serial,settingsVersion:p.room.settingsVersion})
    assert.equal(reply.type,'state',reply.message)
    assert.equal(p.room.game.handNumber,2)
    assert.equal(p.room.partyCount,1)
    assert.equal((await p.send({type:'leave'})).type,'left')
    assert.deepEqual(p.redirects,['../'])
    assert.equal(p.timers.size,0)
    assert.equal(p.closed,0,'导航离开时无需重新连接')
  })
}

test('试玩只开放内置词库，重复登录不会再发牌，无法加入网络房间或生成恢复码',async t=>{
  const p=page('unknown')
  t.after(p.close)
  await flush()
  assert.equal(p.room.gameId,'spy')
  await p.send({type:'account',name:'另一名玩家'})
  assert.equal(p.messages.filter(m=>m.type==='session').length,1)
  for(const type of ['join','resume','recoverAccount','issueKey']) {
    assert.equal((await p.send({type})).type,'error')
  }
  await p.send({type:'lobby'})
  const {catalog}=await p.send({type:'spyCatalog'})
  assert.equal(catalog.themes.length,8)
  assert.deepEqual(catalog.packs,[])
  assert.equal(catalog.words.reduce((sum,row)=>sum+row.count,0),400)
  assert.equal((await p.send({type:'spySave'})).type,'error')
  const {theme,count}=catalog.words[0]
  await p.send({type:'spySettings',theme,packId:'',settingsVersion:p.room.settingsVersion})
  assert.equal(p.room.spySettings.count,count)
  await p.send({type:'start',serial:p.room.serial,settingsVersion:p.room.settingsVersion})
  assert.ok(p.room.game.word)
  assert.deepEqual(p.failures,[])
})

test('每页的房间、计分和计时器彼此独立，主动关闭后不再调用旧页面回调',async t=>{
  const first=page('uno'),second=page('spy')
  t.after(first.close)
  t.after(second.close)
  first.close()
  first.close()
  await flush()
  assert.equal(first.closed,1)
  assert.equal(first.messages.length,0)
  assert.equal(first.timers.size,0)
  assert.equal(second.room.gameId,'spy')
  assert.equal(second.room.partyCount,0)
  await second.advance(15_000)
  assert.equal((await second.send({type:'ping'})).type,'pong')
  second.close()
  assert.equal(second.closed,1)
  assert.equal(second.timers.size,0)
  assert.deepEqual(second.redirects,[])
})
