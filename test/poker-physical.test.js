import assert from 'node:assert/strict'
import test from 'node:test'
import {painter} from '../client/draw.js'
import {poker} from '../client/poker.js'
import {spy} from '../client/spy.js'
import {beginCardFrame,updateMotion} from '../client/card-motion.js'
import {act,create,showCard,view} from '../server/games/poker.js'

const seats=Array.from({length:4},(_,i)=>({id:'p'+i,name:'同桌'+i,avatar:i,alive:true}))
const noop=()=>{}
function screen(paint,id='p0',width=296){
  const texts=[],local={}
  const ctx=new Proxy({measureText:v=>({width:String(v).length*7}),fillText:v=>texts.push(v)},{
    get:(obj,k)=>obj[k]??noop,
  })
  const ui=painter(ctx,{})
  Object.assign(ui,{width,height:width===296?514:790,tween:1,seat:noop})
  let game
  const update=(next,now)=>{
    updateMotion(ui,game,next,now,ui.reducedMotion)
    game=next
  }
  const frame=now=>{
    ui.now=now
    ui.targets=[]
    ui.seats=new Map()
    texts.length=0
    beginCardFrame(ui,now,ui.reducedMotion)
    paint(ui,game,id,noop,local,noop,{}, {players:game.players})
    for(const p of ui.slots.values()){
      assert.ok([p.x,p.y,p.w,p.h].every(Number.isFinite))
      assert.equal(p.code,undefined)
      assert.equal(p.word,undefined)
    }
    return ui.slots
  }
  const tap=label=>ui.targets.find(t=>t.label===label).fn()
  return {ui,local,update,frame,texts,tap}
}

test('德州底牌从牌堆一张张送到原位，再翻开。对手暗牌和观战画面始终保密',()=>{
  const s=create(seats.slice(0,2),{},0)
  s.players[0].cards=['As','Kh']
  const p=screen(poker)
  p.update(view(s,'p0'),0)
  const first=p.frame(0)
  assert.ok(first.get('hole:p0:0').waiting)
  assert.ok(!p.texts.includes('A')&&!p.texts.includes('K'))
  const mid=p.frame(150)
  const moving=mid.get('hole:p0:0')
  assert.equal(moving.up,0)
  assert.ok(moving.y>p.ui.cardOrigin.y&&moving.y<p.ui.handPos.y)
  assert.ok(mid.get('hole:p0:1').waiting)
  const one=p.frame(459)
  assert.equal(one.get('hole:p0:0').up,1)
  assert.equal(one.get('hole:p0:1').up,0)
  assert.ok(p.texts.includes('A')&&!p.texts.includes('K'))
  const both=p.frame(1200)
  assert.ok(p.texts.includes('K'))
  assert.equal(both.get('hole:p1:1').up,0)
  p.tap('盖住手牌')
  p.frame(1210)
  assert.ok(!p.texts.includes('A')&&!p.texts.includes('K'))
  const observer=screen(poker,'visitor')
  observer.update(view(s,'visitor'),0)
  assert.ok([...observer.frame(1200).values()].every(pose=>pose.up===0))
  assert.equal(observer.ui.handPos,null)
})

test('翻牌、亮牌、弃牌从连续帧的实际位置过渡，不给暗牌创建第二份正面',()=>{
  const s=create(seats.slice(0,2),{},0)
  s.deck=['8d','2s','3d','4h'].reverse()
  const p=screen(poker)
  p.update(view(s,'p0'),0)
  p.frame(1200)
  act(s,'p0',{type:'call'},1)
  act(s,'p1',{type:'check'},2)
  p.update(view(s,'p0'),1300)
  const moving=p.frame(1430)
  assert.equal(moving.get('board:0').up,0)
  assert.ok(moving.get('board:2').waiting)
  const first=p.frame(1770)
  assert.equal(first.get('board:0').up,1)
  assert.equal(first.get('board:2').up,0)
  const final=p.frame(2300)
  assert.equal(final.get('board:2').x,p.ui.cardDest.x)
  showCard(s,'p1',1)
  p.update(view(s,'p0'),2400)
  assert.equal(p.frame(2400).get('hole:p1:0').up,0)
  const shown=p.frame(3000)
  assert.equal(shown.get('hole:p1:0').up,1)
  assert.equal(shown.get('hole:p1:1').up,0)
  act(s,'p1',{type:'fold'},3)
  p.update(view(s,'p0'),3100)
  const initial=shown.get('hole:p1:1')
  assert.equal(p.frame(3100).get('hole:p1:1').x,initial.x)
  assert.ok(p.frame(3450).get('hole:p1:1').lift>0)
  const after=p.frame(4020)
  assert.equal(after.has('hole:p1:1'),false)
  assert.equal(after.get('hole:p1:0').up,1)
})

test('全下摊牌依次翻开五张公共牌，减弱动效时直接就位',()=>{
  const s=create(seats.slice(0,2),{},0)
  const p=screen(poker)
  p.update(view(s,'p0'),0)
  p.frame(1200)
  act(s,'p0',{type:'allIn'},2)
  act(s,'p1',{type:'call'},3)
  p.update(view(s,'p0'),1300)
  const early=p.frame(1350)
  assert.equal(early.get('hole:p1:0').up,0)
  assert.ok(early.get('board:4').waiting)
  const middle=p.frame(1750)
  assert.equal(middle.get('board:0').up,1)
  assert.ok(middle.get('board:4').up<1)
  const end=p.frame(2150)
  assert.equal(end.size,9)
  assert.ok([...end.values()].every(pose=>pose.up===1))
  const quiet=screen(poker)
  quiet.ui.reducedMotion=true
  quiet.update(view(s,'p0'),0)
  assert.ok([...quiet.frame(1).values()].every(pose=>pose.up===1))
})

test('卧底先发词卡，点按翻至正面才绘制自己的词，盖词及转场第一帧立即隐藏',()=>{
  const g={phase:'reveal',players:seats,round:1,word:'测试秘密',spyCount:1,winnerIds:[],deadline:60000,candidateIds:[]}
  for(const width of [296,366]){
    const p=screen(spy,'p0',width)
    p.update(g,0)
    const start=p.frame(160)
    assert.equal(start.size,4)
    assert.ok(start.get('spy:private').w<width*.8)
    assert.ok(!p.texts.includes(g.word))
    p.tap('查看我的词语')
    p.frame(230)
    assert.ok(!p.texts.includes(g.word))
    assert.equal(p.ui.animating,true)
    p.frame(620)
    assert.ok(p.texts.includes(g.word))
    assert.equal(p.local.readWord,true)
    p.tap('盖住词语')
    p.frame(621)
    assert.ok(!p.texts.includes(g.word))
    p.tap('查看我的词语')
    p.frame(960)
    assert.ok(p.texts.includes(g.word))
    p.update({...g,phase:'speak',turnId:'p0',candidateIds:seats.map(p=>p.id)},970)
    p.frame(971)
    assert.ok(!p.texts.includes(g.word))
    const spectator=screen(spy,'visitor',width)
    spectator.update(g,0)
    assert.ok(!spectator.frame(1500).has('spy:private'))
    assert.ok(!spectator.ui.targets.some(t=>t.label==='查看我的词语'))
    assert.ok(!spectator.texts.includes(g.word))
  }
})
