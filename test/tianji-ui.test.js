import test from 'node:test'
import assert from 'node:assert/strict'
import {create,view,act,tick} from '../server/games/tianji.js'
import {painter} from '../client/draw.js'
import {tianji,finalLaneHint,finishTitle} from '../client/tianji.js'
import {turnClock} from '../client/turn-clock.js'
import {receiveNudge} from '../client/live-interaction.js'
import {feedback} from '../client/feedback.js'

test('后道提示只用已得分，平局、追平、后道逆转与三道全胜分开判定',()=>{
  const seat=(id,points,a,b,c)=>({id,name:id,points,lanes:[a,b,c].map(won=>({won}))})
  const a=seat('a',3,1,1,0),b=seat('b',0,0,0,0)
  const g={players:[a,b],laneValues:[1,2,3]}
  assert.match(finalLaneHint(g,b),/追平/)
  assert.match(finalLaneHint(g,a),/守住/)
  b.points=3;b.lanes[2].won=true
  assert.equal(finishTitle(g,[],'b'),'后道追平')
  a.points=2;a.lanes[0].won=false
  assert.match(finishTitle(g,[b],'b'),/逆转/)
  a.points=6;a.lanes.forEach(l=>l.won=true)
  assert.match(finishTitle(g,[a],'a'),/三道全胜/)
  assert.equal(finishTitle({players:[seat('a',0),seat('b',0)],laneValues:[1,2,3]},[],'a'),'平局')
})

const noop=()=>{}
const hand=['Ah','Td','Js','3d','4d','5d']
function start(n=8){
  const players=Array.from({length:n},(_,avatar)=>({id:'p'+avatar,name:'玩家'+avatar,avatar}))
  const game=create(players,{},0)
  game.players[0].cards=[...hand]
  return game
}

function render(game,local={},options={}){
  const {me='p0',width=296,height=514,reducedMotion=true,match=1}=options
  const labels=[],actions=[],reacted=[],gestures=new Map()
  const ctx=new Proxy({
    fillText:s=>labels.push(s),measureText:s=>({width:s.length*9})
  },{get:(obj,key)=>obj[key]??noop})
  const ui=Object.assign(painter(ctx,{}),{
    width,height,now:1,reducedMotion,allowReact:true,
    drag:(label,x,y,w,h,handlers)=>gestures.set(label,handlers),
    actionClock:(x,y,w,h)=>{ui.clockRect={x,y,w,h}}
  })
  const g={...view(game,me),match}
  const used=tianji(ui,g,me,a=>actions.push(a),local,noop,{react:id=>reacted.push(id)})
  const buttons=new Map(ui.targets.map(t=>[t.label,t]))
  const tap=label=>buttons.get(label).fn()
  const pos=i=>{
    const {x,y,w,h}=buttons.get('选牌 '+i)
    return [x+w/2,y+h/2]
  }
  return {used,buttons,tap,pos,gestures,labels,actions,reacted,clock:ui.clockRect,animating:ui.animating}
}

test('田忌赛马 · 预览跟随排阵，连续交换后旧回包不能覆盖最新草稿，锁定发送最终六张',()=>{
  const game=start(),local={}
  const first=render(game,local)
  assert.ok(first.labels.includes('10.5 点')&&first.labels.includes('同花顺'))
  first.tap('选牌 1')
  first.tap('选牌 2')
  const second=render(game,local)
  assert.ok(second.labels.includes('1.5 点'))
  second.tap('选牌 3')
  second.tap('选牌 6')
  act(game,'p0',first.actions[0],1)
  const third=render(game,local)
  assert.ok(third.labels.includes('6 点'))
  third.tap('锁定排阵')
  third.tap('锁定排阵')
  assert.deepEqual(third.actions,[{type:'lock',cards:['Td','Ah','5d','3d','4d','Js']}])
  act(game,'p0',second.actions[0],2)
  act(game,'p0',third.actions[0],3)
  const locked=render(game,local)
  assert.equal(locked.gestures.size,0)
  assert.equal(locked.clock,undefined)
  assert.ok(locked.labels.includes('等待其他玩家锁定'))
  const next=render(start(),local,{match:2})
  assert.ok(next.buttons.has('锁定排阵')&&next.labels.includes('10.5 点'))
})

test('田忌赛马 · 连续交换再复原，发牌顺序与新草稿相同时也不回滚',()=>{
  const game=start(2),local={}
  const first=render(game,local)
  for(let n=0;n<2;n++){
    first.tap('选牌 1')
    first.tap('选牌 2')
    render(game,local)
  }
  act(game,'p0',first.actions[0],1)
  const latest=render(game,local)
  latest.tap('锁定排阵')
  assert.deepEqual(latest.actions[0].cards,hand)
  assert.ok(render(game,{}).labels.includes('1.5 点'))
})

test('田忌赛马 · 拖动跨道交换，取消和丢到空白不发动作，超时保留草稿等待本人开牌',()=>{
  const game=start(2),local={}
  const {gestures,pos,actions}=render(game,local)
  const card=gestures.get('选牌 1')
  card.start(...pos(1))
  card.move(...pos(5))
  card.cancel()
  card.start(...pos(1))
  card.move(5,5)
  card.end(5,5)
  assert.deepEqual(actions,[])
  card.start(...pos(1))
  card.move(...pos(5))
  card.end(...pos(5))
  assert.deepEqual(actions,[{type:'arrange',cards:['4d','Td','Js','3d','Ah','5d']}])
  act(game,'p0',actions[0],1)
  tick(game,game.deadline)
  assert.equal(game.phase,'show')
  assert.equal(game.players[0].lanes.length,0)
  assert.deepEqual(view(game,'p0').mine,actions[0].cards)
  assert.equal(card.continues({...view(game,'p0'),match:1}),false)
  act(game,'p0',{type:'open',lane:0},game.deadline-1)
  assert.deepEqual(game.players[0].lanes[0].cards,['4d'])
})

test('田忌赛马 · 三道分值清晰，拖动时实时预览两道新牌型，取消不改手牌',()=>{
  const game=start(2),local={}
  const frame=render(game,local)
  for(const score of ['1 分','2 分','3 分'])assert.ok(frame.labels.includes(score))
  const drag=frame.gestures.get('选牌 3')
  drag.start(...frame.pos(3))
  const [x,y]=frame.pos(6)
  drag.move(x,y)
  const preview=render(game,local)
  assert.ok(preview.labels.includes('爆牌')&&preview.labels.includes('散牌'))
  assert.ok(preview.labels.includes('预览中，松手交换'))
  assert.deepEqual(frame.actions,[])
  drag.cancel()
  const restored=render(game,local)
  assert.ok(restored.labels.includes('10.5 点')&&restored.labels.includes('同花顺'))
  restored.tap('锁定排阵')
  assert.deepEqual(restored.actions,[{type:'lock',cards:hand}])
})

test('田忌赛马 · 指尖轻微偏移仍算点选，拖到边缘吸附最近的牌，触点互不重叠',()=>{
  const game=start(),local={}
  const {gestures,actions,buttons,pos}=render(game,local)
  const targets=[...buttons.values()].filter(b=>b.label.startsWith('选牌 '))
  for(const a of targets)for(const b of targets){
    if(a!==b)assert.ok(a.x+a.w<=b.x||b.x+b.w<=a.x||a.y+a.h<=b.y||b.y+b.h<=a.y)
  }
  const [x,y]=pos(1),drag=gestures.get('选牌 1')
  drag.start(x,y)
  drag.move(x+3,y+3)
  drag.end(x+3,y+3)
  assert.ok(render(game,local).labels.includes('再点一张交换，点原牌取消'))
  const last=buttons.get('选牌 6')
  const right=last.x+last.w+3,bottom=last.y+last.h-4
  drag.start(x,y)
  drag.move(right,bottom)
  drag.end(right,bottom)
  assert.deepEqual(actions,[{type:'arrange',cards:['5d','Td','Js','3d','4d','Ah']}])
})

test('田忌赛马 · 盖牌立即隐藏牌面、预览和排阵操作，观战端不能翻看私牌',()=>{
  const game=start(2),local={}
  const initial=render(game,local)
  initial.tap('选牌 6')
  initial.tap('盖住手牌')
  const hidden=render(game,local)
  const guest=render(game,local,{me:'watch'})
  assert.ok(guest.used+52<=514,'观战时为上桌与预测控件留出首屏空间')
  for(const frame of [hidden,guest]){
    assert.ok(!frame.labels.some(t=>['A','10','J','10.5 点','同花顺'].includes(t)))
    assert.ok(!frame.buttons.has('锁定排阵'))
    assert.equal(frame.gestures.size,0)
  }
  assert.ok(!guest.buttons.has('查看手牌'))
  hidden.tap('查看手牌')
  assert.ok(render(game,local).labels.includes('同花顺'))
})

test('田忌赛马 · 八人手机首屏保留六个换牌触点、头像互动与操作区倒计时',()=>{
  for(const [width,height] of [[296,460],[296,514],[366,790],[520,880]]){
    const {used,buttons,gestures,tap,reacted,clock,animating}=render(start(),{},{width,height})
    assert.ok(used<=height)
    assert.equal(gestures.size,6)
    assert.ok(clock.y+clock.h<=buttons.get('锁定排阵').y)
    for(const [label,{x,y,w,h}] of buttons){
      assert.ok(x>=0&&y>=0&&x+w<=width&&y+h<=height&&w>=32&&h>=32,label)
    }
    tap('互动 玩家7')
    assert.deepEqual(reacted,['p7'])
    assert.ok(!animating)
  }
  assert.ok(render(start(),{},{reducedMotion:false}).animating)
})

test('倒计时和催牌只属于还没开牌的座位，静音或过期不打扰',()=>{
  const game=start(2)
  tick(game,game.deadline)
  const now=game.deadline-6000
  const before=view(game,'p0')
  act(game,'p0',{type:'open',lane:0},now)
  const g={...view(game,'p1'),decision:6}
  assert.equal(turnClock('tianji',g,'p0',now).active,false)
  assert.equal(turnClock('tianji',g,'p1',now).seconds,6)
  assert.equal(turnClock('tianji',g,'p1',now).active,true)
  assert.equal(turnClock('tianji',g,'p1',now).duration,10000)
  assert.equal(turnClock('tianji',g,'guest',now).active,false)
  assert.equal(feedback(before,g,'p1').sound,'flip')
  assert.equal(feedback(g,g,'p1'),null)
  const state={room:{gameId:'tianji',game:g,serial:1,players:g.players.map(p=>({...p,playing:true}))},session:{id:'p1'}}
  const msg={serial:1,decision:6,id:'p0',targetId:'p1'}
  assert.equal(receiveNudge({...state,quiet:true},msg,now),undefined)
  assert.equal(receiveNudge(state,{...msg,decision:5},now),undefined)
  assert.equal(receiveNudge(state,msg,now).race,true)
  assert.equal(receiveNudge(state,msg,game.deadline),undefined)
  act(game,'p1',{type:'open',lane:0},now+2000)
  state.room.game={...view(game,'p1'),decision:7}
  assert.equal(receiveNudge(state,msg,now+2100),undefined)
})

test('田忌赛马 · 每道只能开自己的一手，当前出手区不滚动，旁观者只看到已开的牌',()=>{
  for(const count of [2,3,4,5,6,7,8]){
    const game=start(count),local={}
    game.players[1].cards=['2s','Kh','Qd','7h','7d','7c']
    tick(game,game.deadline)
    for(let index=0;index<3;index++){
      assert.equal(game.phase,'show')
      for(const [width,height] of [[296,460],[296,514],[366,790],[520,880]]){
        const {used,clock,buttons}=render(game,local,{width,height})
        const open=buttons.get('开！')
        assert.ok(open.h>=56&&open.w>width*.86)
        assert.ok(used<=height&&clock.y+clock.h<=open.y&&open.y+open.h<=height)
        assert.ok(!render(game,{},{me:'watch'}).buttons.has('开！'))
      }
      const before=render(game,local)
      before.tap('开！')
      before.tap('开！')
      assert.deepEqual(before.actions,[{type:'open',lane:index}])
      act(game,'p0',before.actions[0],game.deadline-5000)
      assert.ok(!render(game,local).buttons.has('开！'))
      assert.ok(render(game,{},{reducedMotion:false}).animating)
      const {labels,gestures,animating}=render(game,{},{me:'watch',height:790})
      assert.equal(gestures.size,0)
      assert.ok(!animating)
      if(count===2){
        assert.ok(labels.includes(['A','10.5 点','同花顺'][index]))
        assert.ok(!labels.includes('豹子'))
      }
      tick(game,game.deadline)
      assert.equal(game.phase,'scored')
      assert.ok(!render(game,local).buttons.has('开！'))
      tick(game,game.deadline)
    }
    const end=render(game,local)
    assert.ok(end.labels.includes('已完赛'))
    assert.ok(end.labels.includes('豹子')&&end.labels.includes('同花顺'))
    assert.equal(game.phase,'ended')
  }
})
