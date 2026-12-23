import test from 'node:test'
import assert from 'node:assert/strict'
import {handleReaction} from '../server/reaction-service.js'
import {canWatchCheer} from '../server/live-social.js'
import {canSpectateReact,nudgeTarget,spectatorCooldown} from '../server/reaction-types.js'

function table(gameId='poker',phase='flop'){
  const screen=[],phones=[[],[],[],[]]
  const players=phones.map((events,i)=>({
    id:'p'+i,uid:'u'+i,client:{readyState:1,bufferedAmount:0,send:s=>events.push(JSON.parse(s))}
  }))
  const seats=new Set(['p0','p1','p2'])
  const game={phase,turnId:'p0',deadline:30000,clockMs:30000,turn:1,players:[...seats].map(id=>({id,alive:true}))}
  const room={gameId,game,seats,serial:3,decision:0,players,match:{uids:new Map(players.slice(0,3).map(p=>[p.id,p.uid]))}}
  const screens={react:(_,kind,id,targetId)=>screen.push({kind,id,targetId})}
  const send=(i,request,at=8000)=>handleReaction(room,players[i],{serial:room.serial,...request},at,screens)
  const remind=(i,at,extra)=>send(i,{type:'nudge',targetId:game.turnId,decision:room.decision,...extra},at)
  const react=(i,kind,at,extra)=>send(i,{type:'react',kind,...extra},at)
  return {room,game,players,phones,screen,send,remind,react}
}

test('开盅互催限双方一次，未开、观众、太早、临近截止及旧回合不可发',()=>{
  const {game,remind,phones,screen,room}=table('dice','uncup')
  game.turnId=null
  game.clockMs=7000
  game.deadline=9000
  game.players[0].opened=true
  const urge=(from,to,at=3600)=>remind(from,at,{targetId:'p'+to})
  assert.throws(()=>urge(0,1,3000))
  assert.throws(()=>urge(0,1,8000))
  assert.throws(()=>urge(1,2))
  assert.throws(()=>urge(0,3))
  urge(0,1)
  assert.deepEqual(phones.map(q=>q.length),[1,1,0,0])
  assert.deepEqual(screen,[])
  assert.throws(()=>urge(0,2))
  game.players[2].opened=true
  assert.throws(()=>urge(2,1))
  assert.throws(()=>urge(2,0))
  room.decision++
  assert.throws(()=>remind(0,3900,{targetId:'p1',decision:0}))
  urge(0,1,4200)
})

test('即时回应只透传开关，不接受自定义消息',()=>{
  const {react,phones}=table()
  react(0,'nice',8500,{targetId:'p1',ack:true,praise:'private'})
  react(1,'nice',9000,{targetId:'p0',ack:'private'})
  assert.equal(phones[0][0].ack,true)
  assert.equal(phones[0][1].ack,undefined)
  assert.ok(!JSON.stringify(phones).includes('private'))
})

test('手机和服务器只在公开、轮流操作时允许提醒，观战仅可在安全阶段加油',()=>{
  const turns=[['poker','preflop'],['poker','flop'],['poker','turn'],['poker','river'],
    ['ddz','play'],['uno','play'],['fuse','play'],['dice','bid']]
  const results=[['dice','uncup'],['sketch','result'],['sync','result'],['dice','show']]
  const hidden=[['spy','vote'],['spy','speak'],['spy','reveal'],['sketch','choose'],['sketch','draw'],
    ['sync','predict'],['sync','answer'],['fuse','route'],['fuse','rescue'],['uno','color'],['uno','uno'],
    ['uno','drawn'],['uno','penalty'],['poker','ended'],['new','play']]
  for(const pair of [...turns,...results,...hidden,['ddz','bid']]){
    const {room,game,players,remind,react}=table(...pair)
    const view={gameId:room.gameId,game,players:players.map(({id})=>({id,online:true,playing:room.seats.has(id)}))}
    const nudges=turns.includes(pair)||pair[0]==='ddz',cheers=turns.includes(pair)||results.includes(pair)
    assert.equal(nudgeTarget(view,'p1',8000)?.id,nudges?'p0':undefined,pair.join('/'))
    assert.equal(canSpectateReact(view),cheers,pair.join('/'))
    assert.equal(canWatchCheer(room,players[3]),cheers)
    assert.equal(canWatchCheer(room,players[0]),false)
    if(nudges)remind(1)
    else assert.throws(()=>remind(1),/无法提醒/)
    if(cheers)react(3,'cheer')
    else if(game.phase!=='ended')assert.throws(()=>react(3,'cheer'),/观战/)
  }
})

test('提醒不参与游戏和战报，忽略伪造参数，严格限制等待、剩余时间和发起者',()=>{
  const {room,game,phones,screen,remind}=table()
  const before=structuredClone(game)
  for(const args of [[0],[3],[1,7999],[1,27000],[1,30000],[1,8000,{targetId:'p2'}],[1,8000,{serial:2}],[1,8000,{decision:1}]]){
    assert.throws(()=>remind(...args),/无法提醒|已更新/)
  }
  remind(1,8000,{id:'p3',text:'忽略',count:200})
  assert.throws(()=>remind(2,8000),/已经提醒/)
  const expected={type:'nudge',serial:3,decision:0,id:'p1',targetId:'p0'}
  assert.deepEqual(phones,[[expected],[expected],[],[]])
  assert.deepEqual(screen,[])
  assert.equal(room.socialLedger,undefined)
  assert.deepEqual(game,before)
  assert.equal(room.decision,0)
  room.decision++
  assert.throws(()=>remind(2,17000),/稍等/)
  game.turnId='p2'
  assert.throws(()=>remind(1,17000),/稍等/)
  game.deadline+=15000
  game.clockMs+=15000
  remind(1,28000)
  assert.throws(()=>remind(0,29999,{decision:0}),/已更新/)
})

test('每道只能从开过的真人催未开的真人，不能替人翻牌、重复催促或发给旁观者',()=>{
  const {room,game,players,phones,screen,remind}=table('tianji','show')
  Object.assign(game,{deadline:10000,clockMs:10000,turnId:undefined,revealed:0})
  for(const p of game.players)p.lanes=[]
  const call=(from,to,at=1500)=>remind(from,at,{targetId:'p'+to})
  assert.throws(()=>call(1,0))
  game.players[1].lanes.push({})
  for(const args of [[1,0,1099],[1,0,9000],[1,1],[1,3],[3,0]])assert.throws(()=>call(...args))
  players[0].bot=true
  assert.throws(()=>call(1,0))
  players[0].bot=false
  const before=structuredClone(game)
  call(1,0)
  assert.throws(()=>call(1,2))
  assert.deepEqual(game,before)
  assert.deepEqual(phones.map(q=>q.length),[1,1,0,0])
  assert.deepEqual(screen,[])
  game.players[2].lanes.push({})
  assert.throws(()=>call(2,0))
  game.players[0].lanes.push({})
  game.revealed++
  room.decision++
  game.players[1].lanes.push({})
  call(1,0)
  assert.equal(phones[0][1].decision,1)
})

test('断线、机器人、弃牌和淘汰均不能催促，拆弹连用技能仍视为同一回合',()=>{
  for(const change of [
    t=>{t.players[0].client=null},t=>{t.players[1].client.readyState=2},
    t=>{t.players[0].bot=true},t=>{t.players[1].bot=true},t=>{t.game.players[1].folded=true},
    t=>{t.game.players[1].alive=false},t=>{t.room.seats.delete('p0')},t=>{t.game.voided=true}
  ]){
    const t=table()
    change(t)
    assert.throws(()=>t.remind(1),/无法提醒/)
  }
  const {remind,room,game}=table('fuse','play')
  remind(1)
  room.decision++
  game.deadline+=15000
  game.clockMs+=15000
  assert.throws(()=>remind(2,30000),/已经提醒/)
})

test('观战拒绝暗示、道具、指定目标、过期、离席后以同账号回桌和刷屏',()=>{
  const {room,players,phones,react}=table()
  for(const args of [['laugh'],['flower'],['roundToast'],['cheer',8000,{offer:true}],['nice',8000,{targetId:'p1'}],
    ['nice',8000,{serial:2}],['nice',8000,{serial:undefined}],['clap',30000]]){
    assert.throws(()=>react(3,...args),/观战|更新/)
  }
  players[3].uid=players[0].uid
  assert.equal(canWatchCheer(room,players[3]),false)
  assert.throws(()=>react(3,'clap'),/观战/)
  players[3].uid='u3'
  react(3,'nice',0,{id:'p2',text:'忽略',count:99,chorus:true})
  assert.throws(()=>react(3,'cheer',spectatorCooldown-1),/稍等/)
  react(3,'cheer',spectatorCooldown)
  for(const list of phones)assert.deepEqual(list,['nice','cheer'].map(kind=>({
    type:'react',kind,targetId:null,spectator:true,id:'p3'
  })))
})

test('相同表情和目标在四秒内按真人去重，独立计时，不跨场景、牌局及房间',()=>{
  const {room,players,react,phones}=table()
  const send=(who,at,targetId=null,kind='nice')=>{
    react(who,kind,at,{targetId,count:99,chorus:true,spectator:true})
    return phones[0].at(-1).count
  }
  assert.equal(send(0,0),undefined)
  assert.equal(send(0,1800),undefined)
  assert.equal(send(1,1950),2)
  assert.equal(send(2,3999),3)
  assert.equal(send(0,4000),3)
  assert.equal(send(1,6000,'p2'),undefined)
  assert.equal(send(0,6005,'p2','laugh'),undefined)
  assert.equal(send(0,8000,'p2'),2)
  room.serial++
  assert.equal(send(1,8010,'p2'),undefined)
  room.game.phase='ended'
  assert.equal(send(0,9900,'p2'),undefined)
  players[1].uid=players[0].uid
  assert.equal(send(1,10600,'p2'),undefined)
  assert.equal(room.socialLedger,undefined)
  const other=table()
  other.react(1,'nice',1000)
  assert.equal(other.phones[0][0].chorus,undefined)
  const {react:vote,phones:privatePhones}=table('spy','vote')
  vote(0,'cheer')
  vote(1,'cheer')
  assert.equal(privatePhones[0].at(-1).count,undefined)
})
