import test from 'node:test'
import assert from 'node:assert/strict'
import * as ddz from '../server/games/ddz.js'
import {chooseDdzAction,useDdzModel} from '../server/bots/ddz.js'
import {quickReaction,header} from '../client/social.js'
import {feedback,seatPulse} from '../client/feedback.js'
import {clockFrame,drawClock} from '../client/turn-clock.js'

const players=['明','佳','宁'].map((name,avatar)=>({id:String(avatar),name,playing:true,avatar}))
const noop=()=>{}

test('斗地主按每步独立选择策略，百个等距取样中休闲、标准和高手各用模型 0、35、100 次',()=>{
  for(const [level,count] of [['easy',0],['normal',35],['hard',100]]){
    const steps=Array.from({length:100},(_,i)=>useDdzModel(level,()=>(i+.5)/100))
    assert.equal(steps.filter(Boolean).length,count)
  }
})

test('休闲倾向小单起手，能走完整手牌时不故意拆牌，每一步可由引擎接受',()=>{
  for(const [ranks,length] of [['345678Q',1],['345678',6]]){
    const s=ddz.create(players,{botLevel:'easy'},0)
    const id=s.turnId
    ddz.act(s,id,{type:'bid',seq:s.seq,score:3},1)
    const me=s.players.find(p=>p.id===id)
    me.hand=[...ranks].map((c,id)=>({id,rank:'3456789TJQKA2xy'.indexOf(c)+3}))
    const move=chooseDdzAction(ddz.view(s,id),id,()=>0)
    assert.equal(move.ids.length,length)
    ddz.act(s,id,move,2)
    assert.equal(me.hand.length,ranks.length-length)
  }
})

test('赞只发给刚才有公开操作的同桌玩家，保护投票与私密信息',()=>{
  const game={phase:'play',lead:{id:'1',cards:[{}]}}
  const room={gameId:'ddz',game,players}
  assert.deepEqual(quickReaction(room,'0'),{kind:'nice',target:players[1],label:'赞 佳'})
  assert.equal(quickReaction(room,'1').kind,'cheer')
  for(const [gameId,type] of [['fuse','rescue'],['poker','raise'],['uno','play']]){
    const lastEvent={type,id:'2'}
    assert.equal(quickReaction({gameId,game:{lastEvent},players},'0').target.id,'2')
  }
  assert.deepEqual(quickReaction({...room,gameId:'spy'},'0'),{kind:'cheer',label:'加油'})
  assert.deepEqual(quickReaction({...room,players:players.slice(0,1)},'0'),{kind:'cheer',label:'加油'})
  assert.deepEqual(quickReaction({...room,game:{...game,phase:'ended'}},'0'),{kind:'nice',label:'喝彩'})
  assert.equal(quickReaction({...room,game:{...game,voided:true}},'0'),null)
})

test('牌桌快捷按钮不重叠，连按只发一次，临近超时在操作区加时，出局互动遵循游戏限制',()=>{
  const sent=[],now=Date.now()
  const actions={send:msg=>sent.push(msg),refresh:noop,toast:noop}
  const draw=(width,gameId,changes={},quiet=false)=>{
    const game={phase:'play',players:players.map(p=>({...p,alive:false})),handNumber:1,...changes}
    const s={room:{gameId,players,game},games:[{id:gameId,title:'小游戏'}],session:{id:'0'},quiet}
    const buttons=new Map()
    let edge=0
    const ui={width,now,ctx:new Proxy({},{get:()=>noop}),box:noop,line:noop,text:noop,icon:noop,dot:noop,avatar:noop,
      hit(label,x,y,w,h,tap){
        assert.ok(x>=edge && x+w<=width,label)
        edge=x+w
        buttons.set(label,tap)
      }}
    clockFrame(ui,s)
    header(ui,s,actions,44)
    assert.ok(!buttons.has('加时 15 秒'))
    if(ui.clock?.active){
      edge=0
      ui.ox=ui.oy=ui.safeTop=0
      ui.safeBottom=720
      ui.actionClock(10,530,width-20,40,{dark:true})
      drawClock(ui,s,actions)
    }
    return buttons
  }
  const tap=draw(296,'ddz',{lead:{id:'1',cards:[{}]}}).get('赞 佳')
  tap();tap()
  assert.deepEqual(sent,[{type:'react',kind:'nice',targetId:'1'}])
  const extend=draw(360,'ddz',{turnId:'0',canExtend:true,deadline:now+9000}).get('加时 15 秒')
  extend()
  assert.deepEqual(sent.at(-1),{type:'extend',deadline:now+9000})
  assert.ok(draw(366,'fuse').has('加油'))
  assert.ok(!draw(366,'fuse',{},true).has('加油'))
  assert.ok(!draw(366,'spy',{phase:'vote'}).has('快捷互动'))
})

test('炸弹只反馈一次，重连、过牌不会重播，结算只庆祝胜者，减弱动效可关闭光圈',()=>{
  const before={players,phase:'play',seq:3,turnId:'1'}
  const after={...before,seq:4,turnId:'2',lead:{type:'bomb'},lastAction:{cards:[{}]}}
  assert.equal(feedback(before,after,'0').sound,'boom')
  assert.equal(feedback(null,after,'0').boom,false)
  assert.equal(feedback(after,{...after,seq:5,lastAction:{cards:[]}},'0').boom,false)
  assert.equal(feedback(after,after,'0'),null)
  const result=feedback(after,{...after,phase:'ended',winnerIds:['0','2']},'0')
  assert.equal(result.sound,'won')
  const seats=new Map(players.map((p,i)=>[p.id,{x:i*80+40,y:100,r:12}]))
  const rings=[]
  const ui={tween:.5,seats,feedback:result,ctx:{save:noop,restore:noop},dot:x=>rings.push(x),icon:noop}
  seatPulse({...ui,reducedMotion:true})
  assert.deepEqual(rings,[])
  seatPulse(ui)
  assert.deepEqual(rings,[40,200])
})
