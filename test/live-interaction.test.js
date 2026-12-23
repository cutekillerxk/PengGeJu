import test from 'node:test'
import assert from 'node:assert/strict'
import {publicPlay,playPraise,recentPlay,liveChange,receiveNudge,reminderTarget,echoPrompt,rememberEcho,canCheer} from '../client/live-interaction.js'

test('快捷回应绑定公开动作和目标，不解析玩家自定义内容',()=>{
  const play=publicPlay('fuse',{phase:'route',lastEvent:{type:'draw',alarm:true,id:'b',text:'private'}})
  assert.equal(playPraise(play,'b')[1],'有惊无险！')
  assert.equal(playPraise(play,'a'),undefined)
  assert.equal(playPraise(publicPlay('spy',{phase:'vote'}),null),undefined)
})

test('只在本人仍未开盅时接收同一轮的催促',()=>{
  const s=phone()
  s.room.gameId='dice'
  const g=s.room.game
  g.phase='uncup'
  g.players[1].opened=true
  g.turnId=null
  const msg={serial:4,decision:7,targetId:'a',id:'b'}
  assert.equal(receiveNudge(s,msg,now).cups,true)
  g.players[0].opened=true
  assert.equal(receiveNudge(s,msg,now),undefined)
})

const now=60000
const phone=()=>({
  session:{id:'a'},skew:250,
  room:{code:'table',serial:4,gameId:'poker',
    players:['a','b','c','d'].map(id=>({id,name:id,playing:id!=='c',online:true,bot:id==='d'})),
    game:{phase:'preflop',players:[{id:'a'},{id:'b'}],turnId:'b',decision:7,deadline:now+22000,clockMs:30000}}
})

test('快捷回应只取公开信息，匿名答案、底牌、队内信号及投票不能成为目标',()=>{
  const hidden={mine:['secret'],partnerId:'a',word:'secret',votes:{a:'b'},lastEvent:{id:'a',type:'vote'}}
  for(const id of ['spy','sketch','poker','ddz','uno','sync','dice','fuse'])
    assert.equal(publicPlay(id,hidden),undefined)
  assert.deepEqual(publicPlay('sync',{...hidden,phase:'result',result:{votes:4,counts:[0,4]}}),{id:null,label:'全员默契'})
  assert.equal(publicPlay('sync',{phase:'result',result:{votes:1,counts:[1,0]}}),undefined)
  assert.equal(publicPlay('spy',{phase:'vote',lead:{id:'b',cards:[1]}}),undefined)
})

test('开盅、画猜和四种牌桌各自选择公开主角，不携带答题、骰子及事件正文',()=>{
  for(const [gameId,g,label] of [
    ['dice',{phase:'show',result:{winnerId:'b',loserId:'a'}},'开盅胜出'],
    ['dice',{phase:'bid',bid:{id:'b'}},'叫点'],
    ['sketch',{phase:'draw',players:[{id:'a',solved:true,gain:2},{id:'b',solved:true,gain:3}]},'率先猜中'],
    ['sketch',{phase:'result',word:'画词',turnId:'b'},'这幅画'],
    ['ddz',{lead:{type:'rocket',id:'b',cards:[1,2]}},'王炸'],
    ['poker',{lastEvent:{id:'b',type:'call'},players:[{id:'b',allIn:true}]},'全下'],
    ['uno',{lastEvent:{id:'b',type:'challenge'}},'质疑'],
    ['fuse',{lastEvent:{id:'b',type:'rescue',text:'private'}},'救援']
  ]){
    assert.deepEqual(publicPlay(gameId,g),{id:'b',label})
    for(const end of [{phase:'ended'},{voided:true},{expired:true}])
      assert.equal(publicPlay(gameId,{...g,...end}),undefined)
  }
})

test('重连、静音、本人操作、换桌和断线不残留快捷目标，重复快照不延长展示',()=>{
  const s=phone(),prev=structuredClone(s.room)
  const next=s.room
  next.game.lastEvent={type:'raise',id:'b'}
  liveChange(s,prev,next,now,true)
  assert.equal(recentPlay(s,now),undefined)
  liveChange(s,prev,next,now,false)
  assert.equal(recentPlay(s,now).target.id,'b')
  liveChange(s,next,next,now+5000,false)
  assert.equal(recentPlay(s,now+6500),undefined)
  s.quiet=true
  assert.equal(recentPlay(s,now),undefined)
  s.quiet=false
  s.session.id='b'
  assert.equal(recentPlay(s,now),undefined)
  s.session.id='a'
  s.room.players[1].online=false
  assert.equal(recentPlay(s,now),undefined)
  liveChange(s,prev,{...next,serial:6},now,false)
  assert.equal(s.recent,null)
})

test('观战者需服务端授权，不接定向表情、机器人和已过期的接力',()=>{
  const s=phone()
  s.session.id='c'
  assert.equal(canCheer(s),false)
  s.room.canCheer=true
  assert.equal(canCheer(s),true)
  for(const msg of [{id:'a',targetId:'b',kind:'nice'},{id:'d',kind:'cheer'},{id:'b',kind:'laugh'}]){
    rememberEcho(s,msg,now)
    assert.equal(echoPrompt(s,now),undefined)
  }
  rememberEcho(s,{id:'a',targetId:null,kind:'cheer'},now)
  assert.equal(echoPrompt(s,now).label,'一起加油')
  assert.equal(echoPrompt(s,now+3601),undefined)
  s.room.gameId='spy'
  assert.equal(canCheer(s),false)
})

test('轻提醒使用校准的回合时钟，跨回合、其他设备和已隐藏互动时均丢弃',()=>{
  const s=phone()
  const msg={id:'a',targetId:'b',serial:4,decision:7}
  assert.equal(reminderTarget(s,now-251),null)
  assert.equal(reminderTarget(s,now).id,'b')
  assert.equal(receiveNudge(s,msg,now).sent,true)
  assert.equal(reminderTarget(s,now+100),null)
  s.session.id='b'
  assert.equal(receiveNudge(s,msg,now).sent,false)
  assert.equal(receiveNudge(s,msg,now+18750),undefined)
  assert.equal(receiveNudge(s,{...msg,decision:8},now),undefined)
  s.quiet=true
  assert.equal(receiveNudge(s,msg,now),undefined)
  s.quiet=false
  s.session.id='c'
  assert.equal(receiveNudge(s,msg,now),undefined)
})
