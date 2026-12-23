import assert from 'node:assert/strict'
import test from 'node:test'
import { buildSync } from 'esbuild'
import { sounds } from '../client/sound.js'
import { reactionGroups } from '../client/social.js'
import { feedback, owesAction } from '../client/feedback.js'
import * as spy from '../server/games/spy.js'
import * as poker from '../server/games/poker.js'
import * as ddz from '../server/games/ddz.js'
import * as uno from '../server/games/uno.js'
import * as fuse from '../server/games/fuse.js'

const noop=()=>{}
const app=buildSync({
  entryPoints:['client/app.js'],write:false,bundle:true,format:'cjs',platform:'browser',
  define:{ENABLE_FUSE:'true',ENABLE_DDZ:'true',ENABLE_POKER:'true',ENABLE_SPY:'true',ENABLE_SPY_PRACTICE:'true',ENABLE_UNO:'true'},
}).outputFiles[0].text
const engines={spy,poker,ddz,uno,fuse}
const seats=Array.from({length:3},(_,i)=>({
  id:'p'+i,name:'朋友'+i,avatar:i,playing:true,online:true,seated:true,ready:true,invited:false,
}))

// Use the real renderer, session and state handlers without a server, timers,
// local assets or asynchronous frames. Each fixture controls its own frames.
function phone(gameId,wx=false,reducedMotion=false,storage=new Map(),launch={}){
  const sent=[],texts=[],audio=[],vibrations=[],timers=new Map()
  let frame,events,buttons
  const module={}
  let clock=Date.now(),serial=0
  const schedule=(fn,ms=0,interval=0)=>{
    timers.set(++serial,{fn,at:clock+ms,interval})
    return serial
  }
  const init=new Function('module','requestAnimationFrame','setInterval','setTimeout','clearTimeout','Date',app)
  init(module,fn=>{frame=fn;return 1},(fn,ms)=>schedule(fn,ms,ms),schedule,key=>timers.delete(key),
    class extends Date{static now(){return clock}})
  const ctx=new Proxy({
    createLinearGradient:()=>({addColorStop:noop}),createRadialGradient:()=>({addColorStop:noop}),
    fillText:v=>texts.push(v),measureText:v=>({width:[...String(v)].length*12}),
  },{get:(obj,key)=>obj[key]||noop})
  const controller=module.exports.run({
    wechat:wx,canvas:{style:{},getContext:()=>ctx},reducedMotion,
    storage:{get:key=>storage.get(key),set:(key,v)=>storage.set(key,v)},
    initialCode:launch.code,session:launch.session||{get:noop,set:noop},
    metrics:()=>({width:390,height:844,dpr:2,top:wx?84:0,bottom:wx?34:0}),
    actions:targets=>{buttons=new Map(targets.map(t=>[t.label,t]))},
    connect:callbacks=>{events=callbacks;return {send:value=>sent.push(JSON.parse(value)),close:noop}},
    image:noop,sound:kind=>audio.push(kind),vibrate:pattern=>vibrations.push(pattern),
    qr:()=>({getModuleCount:()=>21,isDark:()=>false}),
  })
  const engine=engines[gameId]
  const players=gameId==='fuse'?[...seats,{...seats[0],id:'p3',name:'朋友3',avatar:3}]:seats
  const state=engine.create(players,{},clock)
  const id=state.turnId||seats[0].id
  const room={code:'123456',hostId:id,players,gameId,settingsVersion:3,serial:1,uno:{mode:'party',challenge:true,timed:false}}
  room.game={...engine.view(state,id),handNumber:1,match:1,decision:0,canExtend:true}
  const paint=()=>{
    texts.length=0
    assert.ok(frame)
    const fn=frame;frame=null;fn()
  }
  const receive=msg=>events.message(JSON.stringify(msg))
  const update=()=>{receive({type:'state',room});paint()}
  const tap=label=>{
    const target=buttons.get(label)
    assert.ok(target,'找不到 '+label+'，已有 '+[...buttons.keys()].join('、'))
    controller.activate(target)
    paint()
  }
  const session=()=>receive({type:'session',id,code:room.code,token:'mock-seat'})
  events.open()
  if(launch.lobby)paint()
  else{session();update()}
  // Run every scheduled heartbeat and countdown boundary. Frames can be
  // coalesced, just as on a phone that was busy painting or in the background.
  const advance=ms=>{
    const end=clock+ms
    while(timers.size){
      const [key,timer]=[...timers].sort((a,b)=>a[1].at-b[1].at)[0]
      if(timer.at>end)break
      clock=timer.at
      if(timer.interval)timer.at+=timer.interval
      else timers.delete(key)
      timer.fn()
    }
    clock=end
    if(frame)paint()
  }
  return {room,state,sent,storage,texts,tap,update,audio,vibrations,controller,receive,paint,advance,
    clearCues:()=>{audio.length=vibrations.length=0},now:()=>clock,
    disconnect:()=>events.close(),reopen:()=>events.open(),session,
    has:label=>buttons.has(label),labels:()=>[...buttons.keys()]}
}

test('展示二维码或微信分享页时不绘制词卡，换阶段不收起邀请，返回仍盖词',()=>{
  for(const wx of [false,true]){
    const p=phone('spy',wx)
    const g=p.room.game
    p.advance(1300)
    p.tap('查看我的词语')
    p.advance(500)
    assert.ok(p.texts.includes(g.word))
    p.tap('房间菜单')
    p.tap('邀请好友')
    assert.ok(!p.texts.includes(g.word))
    g.phase='speak';g.turnId='p0'
    p.update()
    assert.ok(p.has(wx?'分享给微信好友':'复制邀请链接'))
    assert.ok(!p.texts.includes(g.word))
    p.tap('关闭')
    assert.ok(p.has('查看我的词语'))
  }
})

test('三种牌桌分享期间不绘制玩家和底牌，关闭后及后台收到新一局均要手动翻开',()=>{
  for(const game of ['uno','poker','ddz']){
    const p=phone(game)
    p.tap('房间菜单')
    p.tap('邀请好友')
    assert.ok(!p.texts.some(t=>t.includes('朋友0')))
    assert.ok(!p.has('盖住手牌'))
    p.tap('关闭')
    p.tap('查看手牌')
    assert.ok(p.has('盖住手牌'))
    p.controller.hide()
    const g=p.room.game
    p.room.game=null
    p.receive({type:'state',room:p.room})
    p.room.game={...g,handNumber:2,match:2}
    p.receive({type:'state',room:p.room})
    p.controller.show()
    p.paint()
    assert.ok(p.has('查看手牌'))
  }
})

const revealHand=id=>id==='fuse'?'查看我的手牌':'查看手牌'

const resumeAccount={type:'account',account:{uid:'A',name:'小团子',avatar:2}}
function lobby(options={}){
  const store=new Map()
  if(!options.guide)store.set('lobbyTourV1','done')
  const p=phone('poker',options.wx,false,store,{lobby:true,...options})
  const saved={code:p.room.code,gameId:'poker',handNumber:1,playing:true,expiresAt:p.now()+180000}
  const sync=resumeRooms=>{p.receive({...resumeAccount,resumeRooms});p.paint()}
  return {p,saved,sync}
}

test('账号回桌优先于自动引导，可手动重看，恢复后不露牌也不重复加入',()=>{
  for(const wx of [false,true]){
    const session=new Map()
    const {p,saved,sync}=lobby({guide:true,wx,session})
    assert.ok(p.has('下一步'))
    sync([saved])
    assert.ok(!p.has('下一步')&&p.has('继续游戏'))
    p.tap('编辑个人资料')
    p.tap('重看新手引导')
    assert.ok(p.has('下一步')&&!p.has('继续游戏'))
    p.tap('跳过引导')
    p.tap('继续游戏')
    assert.ok(!p.has('继续游戏'))
    assert.deepEqual(p.sent.filter(m=>m.type==='join'),[{type:'join',code:saved.code,resumeOnly:true}])
    assert.equal(session.get('seat'),undefined)
    p.clearCues()
    p.receive({type:'session',id:p.room.hostId,code:saved.code,resumed:true,token:'new-seat'})
    p.update()
    assert.ok(p.has('查看手牌')&&!p.has('盖住手牌'))
    assert.equal(JSON.parse(session.get('seat')).token,'new-seat')
    assert.deepEqual(p.audio,[])
    p.receive({type:'left'})
    p.paint()
    assert.ok(!p.has('继续游戏'))
    assert.equal(p.sent.at(-1).type,'getAccount')
  }
})

test('显示最近三间可恢复房，按服务器时钟过期，过期或换账号不保留旧房',()=>{
  const {p,saved,sync}=lobby()
  const original=p.labels()
  sync()
  assert.deepEqual(p.labels(),original)
  p.receive({type:'pong',time:p.now(),now:p.now()+2000})
  sync([{...saved,gameId:'disabled'},{...saved,code:'abc'},{...saved,expiresAt:p.now()+100},
    {...saved,expiresAt:p.now()+3000},saved,
    {...saved,code:'234567',playing:false},{...saved,code:'345678',handNumber:0,playing:false},
    {...saved,code:'456789'}])
  assert.ok(p.has('继续游戏 123456')&&p.has('继续观战 234567')&&p.has('回到房间 345678'))
  assert.ok(!p.has('继续游戏 456789'))
  p.advance(1200)
  assert.ok(!p.has('继续游戏 123456'))
  p.tap('回到房间 345678')
  assert.equal(p.sent.at(-1).code,'345678')
  p.receive({type:'error',reason:'expired',message:'座位已失效'})
  p.paint()
  assert.ok(p.has('继续观战')&&!p.has('回到房间 345678'))
  p.receive({type:'account',account:{...resumeAccount.account,uid:'B'},resumeRooms:[]})
  p.paint()
  assert.deepEqual(p.labels(),original)
})

test('邀请链接和原座位自动重连都优先于账号的继续游戏列表',()=>{
  const session=new Map([['seat',JSON.stringify({code:'123456',id:'p0',token:'seat-token'})]])
  const guest=lobby({session,code:'987654'})
  guest.sync([guest.saved])
  assert.ok(guest.p.has('进入房间')&&!guest.p.has('继续游戏'))
  assert.ok(!guest.p.sent.some(m=>m.type==='resume'))
  guest.p.tap('进入房间')
  assert.equal(guest.p.sent.at(-1).code,'987654')
  const back=lobby({session})
  back.sync([back.saved])
  assert.ok(!back.p.has('继续游戏'))
  assert.deepEqual(back.p.sent.at(-1),{type:'resume',code:'123456',token:'seat-token'})
  back.p.session()
  back.p.update()
  assert.ok(back.p.has('盖住手牌'))
})

test('同房重连保留邀请页，错过发牌或换手也不会提前露出手牌',()=>{
  for(const game of ['ddz','poker','uno','fuse'])for(const wx of [false,true]){
    const p=phone(game,wx)
    const g=p.room.game
    p.room.game=null
    p.update()
    p.tap('邀请好友')
    p.clearCues()
    p.disconnect()
    p.advance(560)
    p.reopen()
    p.session()
    const checkInvite=()=>{
      assert.ok(p.has(wx?'分享给微信好友':'复制邀请链接'))
      assert.ok(!p.has('盖住手牌')&&!p.has(revealHand(game)))
      assert.ok(!p.texts.some(t=>String(t).includes('朋友0')))
    }
    p.paint()
    checkInvite()
    for(const match of [1,2]){
      p.room.serial=match
      p.room.game={...g,match,handNumber:match}
      p.update()
      checkInvite()
    }
    assert.deepEqual(p.audio,[])
    assert.deepEqual(p.vibrations,[])
    p.tap('关闭')
    assert.ok(!p.has('盖住手牌'))
    p.tap(revealHand(game))
    assert.ok(p.has('盖住手牌'))
  }
})

test('恢复快照到达前关闭二维码也会盖住断线期间新发的牌',()=>{
  const p=phone('poker')
  const g=p.room.game
  p.room.game=null
  p.update()
  p.tap('邀请好友')
  p.disconnect()
  p.tap('关闭')
  p.advance(560)
  p.reopen()
  p.session()
  p.room.game=g
  p.update()
  assert.ok(p.has('查看手牌')&&!p.has('盖住手牌'))
})

test('账号找回座位后默认盖牌，不重播开局、过期提醒或词语，后续使用新座位凭据',()=>{
  for(const game of Object.keys(engines))for(const decision of [0,3]){
    const p=phone(game)
    const {code,hostId:id}=p.room
    p.receive({type:'left'})
    p.paint()
    p.clearCues()
    p.receive({type:'session',id,code,token:'rotated',resumed:true})
    Object.assign(p.room.game,{decision,expired:decision>0,deadline:p.now()+2400})
    p.update()
    assert.deepEqual(p.audio,[])
    assert.deepEqual(p.vibrations,[])
    assert.ok(!p.texts.includes('发牌中'))
    if(game==='spy'){
      assert.ok(p.has('查看我的词语')&&!p.texts.includes(p.room.game.word))
    }else{
      assert.ok(!p.has('盖住手牌'))
      p.tap(revealHand(game))
      assert.ok(p.has('盖住手牌'))
      assert.ok(!p.texts.includes('发牌中'))
    }
    p.disconnect()
    p.advance(560)
    p.reopen()
    assert.deepEqual(p.sent.at(-1),{type:'resume',code,token:'rotated'})
  }
})

test('德州加时保留自选金额，发送时采用当前牌局标记，错误后可重试',()=>{
  const p=phone('poker')
  const g=p.room.game
  g.deadline=p.now()+8500
  p.update()
  p.tap('加注')
  p.tap('半池')
  p.tap('+10')
  const total=p.texts.find(t=>t.startsWith('本轮总额 '))
  assert.ok(total)
  p.tap('加时 15 秒')
  assert.deepEqual(p.sent.at(-1),{type:'extend',deadline:g.deadline})
  g.deadline+=15000;g.canExtend=false
  p.update()
  assert.ok(p.texts.includes(total))
  p.tap('确认加注')
  const act=p.sent.at(-1)
  assert.deepEqual(act,{type:'act',match:1,decision:0,action:{type:'raise',amount:Number(total.split(' ')[1]),runout:true}})
  p.receive({type:'error',message:'请重试'});p.paint()
  p.tap('弃牌')
  assert.equal(p.sent.at(-1).action.type,'fold')
})

test('静音和减弱动效开关各自保存，重投与首轮用同一按钮确认，作废局不庆祝',()=>{
  const p=phone('spy')
  p.tap('房间菜单')
  p.tap('减弱动效')
  p.tap('关闭音效')
  p.tap('关闭')
  assert.equal(p.storage.get('motion'),'reduced')
  assert.equal(p.storage.get('sound'),'off')
  const before=p.audio.length
  p.room.game.phase='vote'
  p.update()
  p.tap('选择朋友1')
  p.room.game.retry=true
  p.update()
  assert.ok(!p.has('确认投给 朋友1'))
  p.tap('选择朋友2')
  p.tap('确认投给 朋友2')
  assert.equal(p.sent.at(-1).action.targetId,'p2')
  assert.equal(p.audio.length,before)
  const g=p.room.game
  assert.equal(feedback(g,{...g,phase:'ended',voided:true},'p0'),null)
})

function countdown(p,ms=6080){
  p.room.game.deadline=p.now()+ms
  p.update()
  p.clearCues()
}

test('手机端音效、振动各自保存，重新打开游戏后仍能单独提醒',()=>{
  const p=phone('poker',true)
  p.tap('房间菜单')
  p.tap('关闭音效')
  p.tap('关闭')
  assert.equal(p.storage.get('sound'),'off')
  countdown(p)
  p.advance(3200)
  assert.deepEqual(p.audio,[])
  assert.deepEqual(p.vibrations,[40])

  const q=phone('poker',true,false,p.storage)
  q.tap('房间菜单')
  assert.ok(q.has('开启音效')&&q.has('关闭振动'))
  q.tap('关闭振动')
  q.tap('开启音效')
  q.tap('关闭')
  assert.equal(q.storage.get('sound'),'on')
  assert.equal(q.storage.get('vibration'),'off')
  const r=phone('poker',true,false,q.storage)
  countdown(r)
  r.advance(3200)
  assert.deepEqual(r.audio,['urgent','tick'])
  assert.deepEqual(r.vibrations,[])
  r.tap('房间菜单')
  r.tap('开启振动')
  assert.equal(r.storage.get('vibration'),'on')
  assert.deepEqual(r.vibrations,[24])
})

test('从五秒到三秒只提醒一次，重复状态与时钟回拨不重播，零秒不擅自提交',()=>{
  for(const reduced of [false,true]){
    const p=phone('poker',false,reduced)
    countdown(p)
    p.advance(1120)
    assert.deepEqual(p.audio,['urgent'])
    assert.deepEqual(p.vibrations,[])
    p.advance(2000)
    assert.deepEqual(p.audio,['urgent','tick'])
    assert.deepEqual(p.vibrations,[40])
    p.update()
    p.update()
    p.receive({type:'pong',time:p.now(),now:p.now()-400})
    p.advance(720)
    assert.deepEqual(p.audio,['urgent','tick'])
    assert.deepEqual(p.vibrations,[40])
    p.advance(3000)
    assert.deepEqual(p.audio,['urgent','tick','tick','tick'])
    assert.deepEqual(p.vibrations,[40])
    assert.ok(!p.sent.some(m=>m.type==='act'))
  }
})

test('切后台或展示邀请时跳过旧提示，返回只提醒后续新秒数',()=>{
  for(const background of [true,false]){
    const p=phone('poker')
    countdown(p)
    if(background)p.controller.hide()
    else{p.tap('房间菜单');p.tap('邀请好友');p.clearCues()}
    p.advance(3280)
    assert.deepEqual(p.audio,[])
    assert.deepEqual(p.vibrations,[])
    if(background){p.controller.show();p.paint()}
    else{p.tap('关闭');p.clearCues()}
    p.advance(320)
    p.update()
    assert.deepEqual(p.audio,[])
    assert.deepEqual(p.vibrations,[])
    p.advance(800)
    assert.deepEqual(p.audio,['tick'])
    assert.deepEqual(p.vibrations,[])
  }
})

test('重连等待快照时不播倒计时，跨越旧回合的恢复不重放超时提示',()=>{
  const p=phone('poker')
  countdown(p)
  p.disconnect()
  p.advance(560)
  p.reopen()
  assert.deepEqual(p.sent.at(-1),{type:'resume',code:p.room.code,token:'mock-seat'})
  p.advance(5600)
  assert.deepEqual(p.audio,[])
  assert.deepEqual(p.vibrations,[])
  p.session()
  const g=p.room.game
  Object.assign(g,{decision:1,expired:true,deadline:p.now()+6080})
  p.update()
  assert.ok(!p.texts.includes('已自动弃牌'))
  assert.deepEqual(p.audio,[])
  assert.deepEqual(p.vibrations,[])
  p.advance(3200)
  assert.deepEqual(p.audio,['urgent','tick'])
  assert.deepEqual(p.vibrations,[40])
})

test('UNO 补报本人收到急促提醒，能抓漏报的对手仅收到一次轻音',()=>{
  for(const optional of [false,true]){
    const p=phone('uno')
    const g=p.room.game
    const owner=optional?g.players.find(q=>q.id!==p.room.hostId).id:p.room.hostId
    Object.assign(g,{turnId:owner,phase:'uno',decision:1,seq:g.seq+1,canExtend:false,
      deadline:p.now()+2000,canCallUno:!optional,canCatch:optional})
    p.clearCues()
    p.update()
    assert.ok(p.has(optional?'抓漏报':'补报 UNO'))
    assert.deepEqual(p.audio,[optional?'flip':'urgent'])
    assert.deepEqual(p.vibrations,optional?[]:[42])
    p.update()
    p.advance(1120)
    assert.deepEqual(p.audio,optional?['flip']:['urgent','tick'])
    assert.deepEqual(p.vibrations,optional?[]:[42])
  }
})

test('搭档救援只在本人有拆弹牌时触发双振动，重复快照不重复提醒',()=>{
  for(const equipped of [false,true]){
    const p=phone('fuse',true)
    const game=fuse.create(p.room.players,{handNumber:3},p.now())
    game.players[2].hand=[]
    if(!equipped)game.players[0].hand=[]
    const bomb=game.deck.indexOf('alarm')
    ;[game.deck[0],game.deck[bomb]]=[game.deck[bomb],game.deck[0]]
    fuse.act(game,'p2',{type:'draw',seq:0},p.now())
    p.room.game={...fuse.view(game,'p0'),match:1,handNumber:1,decision:1}
    assert.equal(p.room.game.canRescue,equipped)
    p.clearCues()
    p.update()
    p.update()
    assert.deepEqual(p.audio,[equipped?'rescue':'boom'])
    assert.deepEqual(p.vibrations,equipped?[[36,85,36]]:[])
    p.advance(3200)
    assert.deepEqual(p.vibrations,equipped?[[36,85,36],40]:[])
  }
})

test('德州服务器确认超时后仅播放一次弃牌提示，复投同一帧不延长提示',()=>{
  const p=phone('poker')
  countdown(p,1520)
  p.state.deadline=p.room.game.deadline
  p.advance(1600)
  assert.ok(!p.texts.includes('已自动弃牌'))
  p.clearCues()
  assert.ok(poker.tick(p.state,p.now()))
  p.room.game={...poker.view(p.state,p.room.hostId),match:1,decision:1,expired:true}
  p.update()
  assert.ok(p.texts.includes('已自动弃牌'))
  p.advance(960)
  p.update()
  assert.deepEqual(p.audio,['expiry'])
  assert.deepEqual(p.vibrations,[])
  p.advance(720)
  assert.ok(!p.texts.includes('已自动弃牌'))
})

test('斗地主加时不重放轮到自己，新的五秒和三秒各能再提醒一次',()=>{
  const p=phone('ddz')
  countdown(p)
  p.advance(3200)
  p.tap('加时 15 秒')
  const g=p.room.game
  assert.deepEqual(p.sent.at(-1),{type:'extend',deadline:g.deadline})
  g.deadline+=15000
  g.canExtend=false
  p.clearCues()
  p.update()
  assert.deepEqual(p.audio,[])
  assert.deepEqual(p.vibrations,[])
  p.advance(14720)
  assert.deepEqual(p.audio,['urgent'])
  p.advance(320)
  assert.deepEqual(p.audio,['urgent','tick'])
  assert.deepEqual(p.vibrations,[40])
})

test('卧底投票提交后不再提醒，进入同票重投才重新通知本人',()=>{
  const p=phone('spy')
  const g=p.room.game
  Object.assign(g,{phase:'vote',turnId:null,canExtend:false,decision:1})
  const me=g.players.find(q=>q.id===p.room.hostId)
  me.voted=false
  countdown(p)
  p.advance(1120)
  assert.deepEqual(p.audio,['urgent'])
  me.voted=true
  p.update()
  p.clearCues()
  p.advance(3200)
  assert.deepEqual(p.audio,[])
  assert.deepEqual(p.vibrations,[])
  me.voted=false
  Object.assign(g,{retry:true,decision:2,deadline:p.now()+20000})
  p.update()
  p.update()
  assert.deepEqual(p.vibrations,[24])
})

test('投票仅播报提交者，不传目标；同局加时不重复播报；两端合成音缓存及降级可用',()=>{
  const vote={phase:'vote',turnId:null,players:[{id:'p0',alive:true,voted:false}]}
  const after={...vote,players:[{id:'p0',alive:true,voted:true}]}
  assert.equal(owesAction(vote,'p0'),true)
  assert.equal(owesAction(after,'p0'),false)
  assert.deepEqual(feedback(vote,after,'p0'),{actor:'p0',ready:true,sound:'ready'})
  assert.equal(feedback(after,{...after,deadline:5000},'p0'),null)
  let creates=0,starts=0,fallback=0
  const play=sounds(()=>({
    createBuffer(_,n){creates++;const pcm=new Float32Array(n);return {getChannelData:()=>pcm}},
    createBufferSource(){return {connect:noop,start(){starts++}}},
  }),()=>fallback++)
  play('turn');play('turn');play('flip')
  assert.deepEqual([creates,starts,fallback],[2,3,0])
  sounds(()=>undefined,()=>fallback++)('turn')
  assert.equal(fallback,1)
})

test('多人表情按接收者和种类合并，保留不同的互动，重复发送不重复算人',()=>{
  const send=(id,kind,targetId)=>({id,kind,targetId})
  const g=reactionGroups([send('A','clap','C'),send('B','clap','D'),send('B','nice','C'),send('B','clap','C'),send('A','clap','C')])
  assert.equal(g.length,3)
  assert.deepEqual(g[0].senders,['A','B'])
  assert.equal(g[1].kind,'nice')
  assert.equal(g[2].targetId,'D')
})
