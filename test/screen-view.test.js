import test from 'node:test'
import assert from 'node:assert/strict'
import { games } from '../server/game-registry.js'
import { screenIds, screenRoom } from '../server/screen-view.js'

const secret = 'PRIVATE_VALUE'

function table(gameId, options = {}) {
  const {engine, min} = games.get(gameId)
  const players = Array.from({length:min}, (_, i) => ({
    id:secret + i, name:'玩家' + i, avatar:i, uid:secret, token:secret,
    order:i+1, ready:true, client:{}, prediction:secret, pokerLoan:secret,
  }))
  const report = {
    total:1, players:[{...players[0],played:1,won:1,honors:[secret],stats:[{gameId,played:1,won:1}]}],
    moments:[{kind:gameId==='spy'?'spy':'finish',gameId,number:1,title:'本局最佳',text:'赢得比赛',matchId:secret,player:players[0]}],
    recent:[{number:1,gameId,title:'胜利',matchId:secret,winners:['玩家0'],events:[secret]}],
  }
  const room = {
    players, gameId, hostId:players[0].id, code:secret, nextIds:[gameId], seats:new Set(players.map(p=>p.id)),
    handNumber:1, serial:1, game:engine.create(players,options,0), secret, spySettings:{packId:secret},
    match:{id:secret}, nextVotes:new Map([[secret,'uno']]), partyData:{}, party:{view:()=>report},
  }
  room.game.message = secret
  const pairing = {ids:screenIds(),recap:false}
  const read = () => {
    const snapshot = screenRoom(room,pairing)
    assert.ok(!JSON.stringify(snapshot).includes(secret))
    assert.ok(room.nextVotes.has(secret))
    if (gameId === 'spy') {
      assert.equal(snapshot.rankingExcludesSpy,true)
      assert.deepEqual(snapshot.ranking,[])
      assert.deepEqual(snapshot.recent[0].winners,[])
      assert.equal(snapshot.highlights[0].player,null)
      assert.equal(snapshot.highlights[0].text,report.recent[0].title)
    } else {
      assert.equal(snapshot.rankingExcludesSpy,false)
      assert.equal(snapshot.highlights[0].player.name,'玩家0')
      assert.equal(snapshot.ranking[0].id,snapshot.hostId)
    }
    assert.ok(snapshot.game.players.every((p,i)=>p.id===snapshot.players[i].id))
    return snapshot.game
  }
  return {g:room.game,engine,read,room,report,pairing}
}

test('斗地主只显示已公布的底牌和打出的牌，已叫分和结算也不下发任何手牌', () => {
  const {g,engine,read} = table('ddz')
  for (const c of g.bottom) c.extra = secret
  assert.deepEqual(read().bottom,[])
  engine.act(g,g.turnId,{type:'bid',score:3,seq:g.seq},1)
  assert.equal(read().bottom.length,3)
  const p = g.players.find(p=>p.id===g.turnId)
  engine.act(g,p.id,{type:'play',ids:[p.hand[0].id],seq:g.seq},2)
  const cards=read().lastAction.cards
  assert.deepEqual(Object.keys(cards[0]),['rank','suit'])
  engine.act(g,g.turnId,{type:'pass',seq:g.seq},3)
  assert.deepEqual(read().lead.cards,cards)
  engine.act(g,g.turnId,{type:'pass',seq:g.seq},4)
  assert.equal(read().lead,null)
  g.phase = 'ended'
  assert.ok(read().players.every(p=>!('hand' in p)))
})

test('德州仅公开主动亮出的单牌、公共牌与筹码，摊牌后仍排除未亮底牌和账本', () => {
  const {g,read} = table('poker')
  const card = g.players[0].cards[0]
  g.players[0].shownCard = card
  for (const p of g.players) p.cards[1] = secret
  g.log = [secret]
  const shown = read()
  assert.equal(shown.players[0].shownCard,card)
  assert.equal(shown.pot,30)
  g.showdown = true
  g.phase = 'ended'
  g.board = ['3s','4s','5s']
  assert.deepEqual(read().board,['3s','4s','5s'])
  assert.ok(read().players.every(p=>!('cards' in p)))
})

test('谁是卧底不公开任何私词、词包、角色、线索和投票目标，包括终局', () => {
  const {g,read} = table('spy',{words:[secret+'甲',secret+'乙']})
  g.clues = [{text:secret}]
  g.players[0].targetId = g.players[1].id
  g.phase = 'vote'
  assert.equal(read().players[0].voted,true)
  g.phase = 'ended'
  g.winner = 'civilian'
  g.winnerIds = [g.players[1].id]
  assert.deepEqual(read().winnerIds,[])
  assert.ok(read().players.every(p=>!('role' in p) && !('targetId' in p)))
})

test('混合聚会只从大屏榜单剔除卧底战绩和连胜，手机保留原战报', () => {
  const {room,report,pairing} = table('spy')
  const p = report.players[0]
  Object.assign(p,{played:3,won:2,streak:2,bestStreak:2})
  p.stats.push({gameId:'poker',played:2,won:1})
  report.moments.push({gameId:'poker',kind:'streak',text:secret,player:p})
  const before = structuredClone(report)
  const tv = screenRoom(room,pairing)
  assert.ok(!JSON.stringify(tv).includes(secret))
  assert.equal(tv.ranking[0].won,1)
  assert.equal(tv.ranking[0].played,2)
  assert.equal(tv.ranking[0].streak,null)
  assert.equal(tv.ranking[0].bestStreak,null)
  assert.deepEqual(report,before)
})

test('拆弹搭档只公开剩余牌数和危险数，不包含刚抽到的牌、共享情报和队友手牌', () => {
  const {g,read} = table('fuse')
  g.lastDraw = {team:1,card:secret,seq:g.seq}
  g.peek = {1:[secret]}
  g.deck[0] = secret
  g.players[0].hand[0] = secret
  const view = read()
  assert.equal(view.deckCount,g.deck.length)
  assert.equal(view.danger,g.deck.filter(c=>c==='alarm').length)
  assert.ok(view.players.every(p=>p.team && !('hand' in p)))
})

test('UNO 大屏公开当前颜色和累计罚摸，不泄露手牌、抽牌编号或质疑结果依据', () => {
  const {g,read} = table('uno')
  g.top.id = secret
  g.players[0].hand[0].value = secret
  g.penalty = {count:6,bluff:secret,previousColor:secret}
  g.drawnId = secret
  const view = read()
  assert.equal(view.drawCount,6)
  assert.deepEqual(Object.keys(view.top),['color','value'])
  assert.ok(view.players.every(p=>!('hand' in p)))
})

test('默契大考验只发送当前题和已揭晓的汇总，即便选择实名模式也不发送个人答案、预测或后续题目', () => {
  const {g,engine,read} = table('sync',{anonymous:false,custom:'本题|左|右\n'+secret+'|上|下'})
  assert.equal(read().question,'本题')
  for (const p of g.players) engine.act(g,p.id,{type:'answer',round:1,index:0},1)
  assert.equal(read().phase,'predict')
  assert.equal(read().result,null)
  for (const p of g.players) engine.act(g,p.id,{type:'predict',round:1,index:0},2)
  assert.deepEqual(read().result,{votes:g.players.length,counts:[g.players.length,0],leading:[0]})
  assert.ok(read().players.every(p=>!('answer' in p) && !('guess' in p)))
})

test('骰子开盅前大屏不见杯中点数，开盅后只关联大屏座号',()=>{
  const {g,engine,read}=table('dice')
  const hidden=()=>assert.ok(read().players.every(p=>!p.dice)&&!('mine' in read()))
  hidden()
  engine.act(g,g.turnId,{type:'bid',round:1,count:3,face:4},1)
  hidden()
  engine.act(g,g.turnId,{type:'challenge',round:1},2)
  const part=read()
  assert.equal(part.phase,'uncup')
  assert.equal(part.players.filter(p=>p.dice).length,1)
  assert.equal(part.players.find(p=>p.dice).id,part.challengerId)
  assert.equal(part.openCount,g.openCount)
  assert.ok(!part.result&&!part.mine)
  for(const p of g.players)if(!p.opened)engine.act(g,p.id,{type:'open',round:1},3)
  const revealed=read()
  assert.deepEqual(revealed.players.map(p=>p.dice),g.players.map(p=>p.dice))
  assert.ok(revealed.players.some(p=>p.id===revealed.result.challengerId))
  engine.tick(g,g.deadline)
  hidden()
})

test('大屏只在揭晓后展示本题答案，候选词、猜错的内容永远留在对应手机上',()=>{
  const {g,engine,read}=table('sketch')
  assert.ok(!read().choices&&!read().word)
  g.choices[1]={word:secret,category:secret,aliases:[]}
  engine.act(g,g.turnId,{type:'choose',round:1,index:0},1)
  const word=g.word
  assert.ok(!read().word&&!read().choices)
  engine.act(g,g.turnId,{type:'ink',round:1,base:0,chunk:'~AAAA'},2)
  const other=g.players.find(p=>p.id!==g.turnId)
  assert.throws(()=>engine.act(g,other.id,{type:'guess',text:secret,round:1},3))
  assert.equal(read().ink,'~AAAA')
  assert.ok(!read().word)
  engine.act(g,other.id,{type:'guess',text:word,round:1},1000)
  assert.equal(read().word,word)
  engine.tick(g,g.deadline)
  assert.ok(!read().word&&!read().ink)
})
