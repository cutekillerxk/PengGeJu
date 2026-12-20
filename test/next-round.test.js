import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'node:http'
import { on, once } from 'node:events'
import WebSocket from 'ws'
import { attachRooms } from '../server/rooms.js'

async function table(t, gameId, count, games) {
  const http = createServer()
  const stop = attachRooms(http, { games })
  http.listen(0, '127.0.0.1')
  await once(http, 'listening')
  t.after(() => { stop(); http.close() })
  const players = []
  async function sync() {
    await Promise.all(players.map(async p => { p.room = (await p.read('state')).room }))
    return players[0].room
  }
  async function join(name, resume) {
    const ws = new WebSocket('ws://127.0.0.1:' + http.address().port + '/ws')
    const messages = on(ws, 'message', { signal: AbortSignal.timeout(10000) })
    t.after(() => messages.return())
    await once(ws, 'open')
    async function read(type) {
      const message = JSON.parse((await messages.next()).value[0])
      assert.equal(message.type, type, message.message)
      return message
    }
    const send = args => ws.send(JSON.stringify(args))
    send(resume ? { type: 'resume', code: resume.code, token: resume.token } :
      { name, avatar: 1, ...(players.length ? { type: 'join', code: players[0].code } : { type: 'create', gameId }) })
    const { id, token, code } = await read('session')
    const player = { id, token, code, read, async guess(choice, fields={}, reason){
      const {serial,game}=player.room
      send({type:'predict',serial,decision:game?.decision,choice,...fields})
      if (reason) return assert.match((await read('error')).message, reason)
      player.room=(await read('state')).room
      return player.room
    }, async disconnect(){
      players.splice(players.indexOf(player),1)
      ws.close()
      return sync()
    }, async command(type, fields={}, reason) {
      const { serial, settingsVersion, next } = player.room
      send({type, serial, settingsVersion, poll:next?.poll, ...fields})
      if (reason) return assert.match((await read('error')).message, reason)
      return sync()
    }, async next(action, fields, reason){
      return player.command('next', { action, ...fields }, reason)
    } }
    players.push(player)
    await sync()
    return player
  }
  for (let i=0;i<count;i++) await join('玩家'+i)
  return { players, join }
}

const option=(room,id)=>room.next.choices.find(c=>c.id===id)
const seats=room=>room.players.map(p=>p.seated?'seat':p.queue||'watch')

test('全桌投票包括观战，自选仅自己可见，断线暂不计票，取消与重开隔离旧请求',async t=>{
  const { players:[a,b,c], join }=await table(t,'poker',3,['poker','uno','spy'])
  await c.command('seat',{choice:'watch'})
  await b.next('open',{},/仅房主/)
  await b.next('vote',{gameId:'poker'},/投票期间/)
  const start=await a.next('open')
  assert.equal(start.next.online,3)
  assert.equal(start.next.willing,2)
  assert.deepEqual(start.next.choices.map(c=>c.id),['poker','uno','spy'])
  assert.equal(option(start,'spy').need,1)
  await b.next('vote',{gameId:'ddz'},/投票期间/)
  await b.next('vote',{gameId:'spy'})
  await b.next('vote',{gameId:'spy'})
  assert.equal(a.room.next.voted,1)
  assert.equal(option(a.room,'spy').votes,1)
  await b.next('vote',{gameId:'uno'})
  await c.next('vote',{gameId:'poker'})
  assert.equal(a.room.next.mine,null)
  assert.equal(option(a.room,'spy').votes,0)
  assert.equal(b.room.next.mine,'uno')
  assert.equal(c.room.next.mine,'poker')
  assert.deepEqual(seats(a.room),['seat','seat','watch'])
  assert.equal(JSON.stringify(a.room.next).includes(b.id),false)
  await c.disconnect()
  assert.equal(a.room.next.voted,1)
  const back=await join(null,c)
  assert.equal(back.room.next.mine,'poker')
  assert.equal(back.room.next.voted,2)
  await back.next('choose',{gameId:'uno',start:false},/仅房主/)
  await a.next('cancel')
  await a.next('open')
  assert.equal(a.room.next.voted,0)
  await b.next('vote',{gameId:'uno',poll:start.next.poll},/已更新/)
  await a.next('choose',{gameId:'ddz',start:false},/未开放/)
  await a.next('choose',{gameId:'uno',start:false})
  assert.equal(a.room.gameId,'uno')
  assert.equal(a.room.next.open,false)
  assert.equal(a.room.settingsVersion,1)
  assert.equal(a.room.code,start.code)
  assert.deepEqual(seats(a.room),['seat','seat','watch'])
})

test('结算直接选择新游戏与常规切换均保留排队顺序，主动观战者不上桌',async t=>{
  const {players}=await table(t,'poker',6)
  const [a,b,c,d,e,f]=players
  await f.command('seat',{choice:'watch'})
  for(const p of [b,c,d,e])await p.command('ready',{ready:true})
  const start=await a.next('mode',{mode:'league'})
  assert.equal(start.next.leaders.length,0)
  assert.equal(option(start,'ddz').wait,2)
  assert.equal(option(start,'fuse').need,1)
  assert.equal(option(start,'sync').all,true)
  await a.next('choose',{gameId:'poker',start:true})
  assert.equal(a.room.next,undefined)
  await a.next('open',{poll:start.next.poll},/已更新/)
  while (a.room.game.phase!=='ended') {
    const g=a.room.game
    await players.find(p=>p.id===g.turnId).command('act',{match:g.match,decision:g.decision,action:{type:'fold'}})
  }
  assert.equal(a.room.next.leaders[0].won,1)
  assert.equal(a.room.partyCount,1)
  await a.next('open')
  await d.next('vote',{gameId:'ddz'})
  await a.next('choose',{gameId:'ddz',start:false})
  assert.equal(a.room.next.mode,'league')
  assert.equal(a.room.partyCount,1)
  assert.equal(a.room.game,null)
  assert.deepEqual(seats(a.room),['seat','seat','seat',1,2,'watch'])
  assert.deepEqual(a.room.players.map(p=>p.ready),[true,false,false,false,false,false])
  await d.command('seat',{choice:'watch'})
  await d.command('seat',{choice:'play'})
  assert.deepEqual(seats(a.room),['seat','seat','seat',2,1,'watch'])
  await a.command('switch',{gameId:'spy'})
  assert.deepEqual(seats(a.room),['seat','seat','seat','seat','seat','watch'])
  await a.command('switch',{gameId:'ddz'})
  assert.deepEqual(seats(a.room),['seat','seat','seat',2,1,'watch'])
})

test('随机模式只抽合适的牌桌，跳过投票不重置准备，拒绝过时的直接开局',async t=>{
  const {players:[a,b]}=await table(t,'poker',2,['poker','uno','spy','ddz'])
  await a.next('mode',{mode:'fake'},/模式/)
  await a.next('mode',{mode:'random'})
  await a.next('open',{},/随机开局/)
  const first=a.room.next.pick
  assert.ok(['poker','uno'].includes(first))
  await a.next('shuffle')
  assert.ok(['poker','uno'].includes(a.room.next.pick))
  assert.notEqual(a.room.next.pick,first)
  await a.next('choose',{gameId:first,start:false},/抽取/)
  await a.next('mode',{mode:'warmup'})
  await a.next('mode',{mode:'everyone'})
  await a.next('mode',{mode:'free'})
  await a.next('open')
  await a.next('mode',{mode:'league'},/投票前/)
  await b.command('ready',{ready:true})
  await a.next('choose',{gameId:'poker',start:false},/准备状态/)
  assert.equal(a.room.game,null)
  await a.next('cancel')
  assert.ok(a.room.players.every(p=>p.ready))
  await a.command('start')
  assert.ok(a.room.game)
})

test('单玩法版本不显示或接受跨游戏投票',async t=>{
  const {players:[a]}=await table(t,'spy',2,['spy'])
  assert.equal(a.room.next,undefined)
  await a.next('open',{poll:0},/已更新/)
})

test('观战预测只回应本人，防过期与改选，重连后仍有效，玩家无额外消息或计分',async t=>{
  const {players:[a,b,c,d],join}=await table(t,'poker',4)
  for (const p of [c,d])await p.command('seat',{choice:'watch'})
  await b.command('ready',{ready:true})
  const started=await a.command('start')
  const turn=started.game.turnId
  const winner=turn===a.id?b.id:a.id
  const original=structuredClone(c.room.game)
  assert.deepEqual(c.room.prediction.options.map(p=>p.id),[a.id,b.id])
  assert.ok(c.room.game.players.every(p=>p.cards.length===0))
  assert.equal(a.room.prediction,undefined)
  await a.guess(b.id,{},/观战/)
  await c.guess(b.id,{serial:0},/牌局已更新/)
  await c.guess(b.id,{decision:-1},/牌局已更新/)
  await c.guess(c.id,{},/仍在场/)
  await c.guess(winner)
  assert.deepEqual(c.room.game,original)
  assert.equal(c.room.prediction.pick.id,winner)
  assert.equal(c.room.prediction.hit,undefined)
  await c.guess(turn,{},/一次/)
  await d.guess(turn)
  assert.equal(d.room.prediction.pick.id,turn)
  await c.disconnect()
  const back=await join(null,c)
  assert.equal(back.room.prediction.pick.id,winner)
  await back.guess(turn,{},/一次/)
  await back.command('seat',{choice:'play'})
  const end=await (turn===a.id?a:b).command('act',{match:started.serial,decision:started.game.decision,action:{type:'fold'}})
  assert.equal(end.game.phase,'ended')
  assert.equal(end.prediction,undefined)
  assert.equal(b.room.prediction,undefined)
  assert.equal(back.room.prediction.hit,true)
  assert.equal(d.room.prediction.hit,false)
  assert.ok(end.players.filter(p=>!p.playing).every(p=>p.score===0&&!p.played))
  await d.guess(winner,{},/牌局已更新/)
  await a.command('start')
  assert.equal(back.room.prediction,undefined)
  assert.equal(d.room.prediction.pick,undefined)
  await d.guess(winner,{serial:started.serial},/牌局已更新/)
})

test('身份隐藏和单机玩法无预测入口，不能跨玩法提交',async t=>{
  for(const gameId of ['spy','uno','sync']){
    const {players:[a,b,c,d]}=await table(t,gameId,4)
    await d.command('seat',{choice:'watch'})
    for(const p of [b,c])await p.command('ready',{ready:true})
    await a.command('start')
    assert.equal(d.room.prediction,undefined)
    await d.guess('landlord',{},/观战/)
  }
})
