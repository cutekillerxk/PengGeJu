import test from 'node:test'
import assert from 'node:assert/strict'
import {painter} from '../client/draw.js'
import {uno} from '../client/uno.js'
import {create,act,view} from '../server/games/uno.js'
import {updateMotion,beginCardFrame} from '../client/card-motion.js'

const noop=()=>{}
const card=(id,value='4',color='red')=>({id,value,color})
function deal(n=4,length=2){
  const s=create(Array.from({length:n},(_,i)=>({id:'p'+i,name:'玩家'+i,avatar:i%8})),{},0)
  s.players[0].hand=Array.from({length},(_,i)=>card('h'+i))
  Object.assign(s,{direction:1,color:'red',turnId:'p0',phase:'play',top:card('top'),deadline:15000})
  return s
}
function phone(width,height,id='p0'){
  const labels=[],clocks=[],sent=[]
  const ctx=new Proxy({fillText:t=>labels.push(t),measureText:t=>({width:String(t).length*10})},{get:(o,k)=>o[k]??noop})
  const ui=Object.assign(painter(ctx,{}),{width,height,now:0,tween:1,
    actionClock:(x,y,w,h,opts)=>clocks.push({x,y,w,h,label:opts?.label})})
  const local={}
  ui.drag=(label,x,y,w,h,actions)=>ui.drags.push({label,x,y,w,h,...actions})
  function draw(g,active=true,now=100){
    ui.clock={active,seconds:Math.ceil((g.deadline-now)/1000)}
    ui.targets=[]
    ui.drags=[]
    ui.now=now
    clocks.length=labels.length=0
    beginCardFrame(ui,now,false)
    const used=uno(ui,g,id,a=>sent.push(a),local,noop,{refresh:noop}, {players:g.players})
    assert.equal(clocks.length,Number(active))
    if(active){
      const {x,y,w,h}=clocks[0]
      assert.ok(h>=32&&h<=46&&x>=0&&x+w<=width&&y>=0&&y+h<=height)
      assert.ok(used<=height+1,'操作区超出屏幕 '+[width,height,g.phase,used])
      for(const t of ui.targets){
        assert.ok(t.y+t.h<=height,'按钮在屏幕外 '+t.label)
        assert.ok(t.y+t.h<=y||t.y>=y+h,'时钟遮挡 '+t.label)
      }
    }
    return new Map(ui.targets.map(t=>[t.label,t]))
  }
  return {ui,local,labels,clocks,sent,draw}
}

test('UNO 漏报本人和其他玩家均有两秒操作区，盖牌也可操作，观战者无按钮或时钟',()=>{
  const s=deal()
  act(s,'p0',{type:'play',seq:s.seq,cardId:'h0'},10)
  assert.equal(s.phase,'uno')
  assert.equal(s.deadline,2010)
  for(const [id,button,type] of [['p0','补报 UNO','uno'],['p1','抓漏报','catch']]){
    const p=phone(296,514,id)
    p.local.hideUno=true
    const g=view(s,id)
    for(const time of [11,1020,2000]){
      const buttons=p.draw(g,true,time)
      const clock=p.clocks[0]
      assert.ok(buttons.get(button).y>=clock.y+clock.h)
      assert.ok(p.labels.some(line=>line.includes('2 张')))
      assert.ok(!buttons.has('报 UNO'))
    }
    p.draw(g).get(button).fn()
    assert.deepEqual(p.sent,[{type}])
    act(structuredClone(s),id,{...p.sent[0],seq:s.seq},2000)
  }
  const buttons=phone(296,514,'guest').draw(view(s,'guest'),false)
  assert.ok(!buttons.has('补报 UNO')&&!buttons.has('抓漏报'))
})

test('UNO 手机端出牌、摸牌选色、质疑、换手、分页和盖牌时，倒计时均与按钮分开',()=>{
  for(const [w,h] of [[296,426],[296,480],[296,514],[336,570],[351,613],[366,740]])for(const n of [2,10]){
    for(const phase of ['play','drawn','penalty','color']){
      const s=deal(n)
      s.phase=phase
      s.players[0].hand[0]=card('wild','draw4','black')
      if(phase==='drawn')s.drawnId='wild'
      if(phase==='penalty'){
        s.penalty={count:4,stacked:false,sourceId:'p1',previousColor:'green',hadColor:false}
        s.top=card('top','draw4','black')
      }
      const p=phone(w,h)
      const g=view(s,'p0')
      let buttons=p.draw(g)
      if(phase==='penalty'){
        assert.ok(buttons.has('质疑'))
        buttons.get('接 +4').fn()
      }else if(phase==='play')buttons.get('选牌 万能+4 #1').fn()
      buttons=p.draw(g)
      for(const key of ['红色','黄色','蓝色','绿色'])assert.ok(buttons.has(key))
      buttons.get('盖住手牌').fn()
      assert.ok(p.draw(g).has('查看手牌'))
    }
    const s=deal(n,30)
    s.players[0].hand[0]=card('swap','7')
    const p=phone(w,h)
    const g=view(s,'p0')
    const next=p.draw(g).get('下页')
    next.fn()
    p.draw(g).get('上页').fn()
    p.draw(g).get('选牌 红色7 #1').fn()
    assert.ok(p.draw(g).has('换手 玩家1'))
  }
})

test('UNO 开局逐张发牌期间即有倒计时和补报提示，等待他人出牌时隐藏操作区',()=>{
  const s=deal(4,7),g=view(s,'p0')
  const p=phone(296,514)
  updateMotion(p.ui,null,g,1,false)
  for(const now of [2,80,450,900]){
    p.draw(g,true,now)
    assert.ok(p.labels.some(s=>s.includes('2 秒内补报')))
    assert.match(p.clocks[0].label,/可接/)
  }
  const other=phone(296,514,'p1')
  other.draw(view(s,'p1'),false)
})

test('UNO 摸到可出牌时跨页定位一次，减弱动效或盖牌重连也能看清新牌',()=>{
  for(const mode of ['reduced','resume','animated']){
    const s=deal(3,7),p=phone(296,514)
    const old=view(s,'p0')
    s.deck.push(card('drawn','draw4','black'))
    if(mode==='resume')p.local.hideUno=true
    else p.draw(old)
    act(s,'p0',{type:'draw',seq:s.seq},120)
    const g=view(s,'p0')
    assert.equal(g.phase,'drawn')
    p.ui.reducedMotion=mode==='reduced'
    updateMotion(p.ui,old,g,120,mode!=='animated')
    if(mode==='resume'){
      const hidden=p.draw(g,true,150)
      assert.ok(!p.labels.includes('+4'))
      hidden.get('查看手牌').fn()
    }
    const visible=p.draw(g,true,760)
    assert.ok(p.labels.includes('2/2')&&p.labels.includes('+4'),mode)
    assert.ok(visible.has('保留')&&visible.has('蓝色'))
    visible.get('上页').fn()
    p.draw({...g},true,800)
    assert.ok(p.labels.includes('1/2')&&!p.labels.includes('+4'))
  }
})

test('UNO 预报再出牌仍绕过漏报期，关闭时钟后的独立渲染保留原入口',()=>{
  const s=deal(),p=phone(296,514)
  const g=view(s,'p0')
  p.draw(g).get('报 UNO').fn()
  p.draw(g).get('选牌 红色4 #1').fn()
  const buttons=p.draw(g,false)
  assert.ok(buttons.has('已预报'))
  buttons.get('出牌').fn()
  assert.deepEqual(p.sent,[{type:'play',cardId:'h0',uno:true}])
  act(s,'p0',{...p.sent[0],seq:s.seq},1)
  assert.equal(s.phase,'play')
})

test('上拖只移动该张手牌，松手出牌从指尖起飞，撤销和短拖都不提交',()=>{
  const s=deal(4,7),g=view(s,'p0'),p=phone(366,740)
  p.draw(g)
  const key='uno.card.h0',home=p.ui.slots.get(key)
  const {x,y}=home
  const first=p.ui.drags[0]
  first.start(x,y)
  first.move(x+30,y-45)
  p.draw(g,true,120)
  assert.ok(p.ui.slots.get(key).y<y-40)
  assert.equal(p.ui.slots.get('uno.card.h1').y,y)
  first.end(x+30,y-45)
  p.draw(g,true,370)
  assert.equal(p.ui.slots.get(key).y,y)
  const cancel=p.ui.drags[0]
  cancel.start(x,y)
  cancel.move(x,y-175)
  cancel.cancel()
  p.draw(g,true,610)
  assert.equal(p.ui.slots.get(key).y,y)
  assert.deepEqual(p.sent,[])
  const throwCard=p.ui.drags[0]
  throwCard.start(x,y)
  throwCard.move(x+42,y-182)
  p.draw(g,true,725)
  throwCard.end(x+42,y-182)
  p.draw(g,true,744)
  assert.deepEqual(p.sent,[{type:'play',cardId:'h0',uno:false}])
  act(s,'p0',{...p.sent[0],seq:s.seq},751)
  updateMotion(p.ui,g,view(s,'p0'),760,false)
  const handoff=p.ui.motion.oldSlots.get(key)
  assert.ok(handoff.y<=y-182&&handoff.x===x+42)
})

test('上拖遇到报 UNO、万能牌、换手和罚摸选择时仍需确认，盖牌禁用拖动',()=>{
  for(const type of ['call','wild','swap','stack','regular']){
    const s=deal(4,type==='call'?2:4)
    const p=phone(296,514)
    s.mode='party'
    p.ui.reducedMotion=true
    if(type==='wild')s.players[0].hand[0]=card('h0','wild','black')
    if(type==='swap')s.players[0].hand[0]=card('h0','7')
    if(type==='stack'){
      s.players[0].hand[0]=card('h0','draw2')
      s.phase='penalty'
      s.penalty={count:2,stacked:false,sourceId:'p1',previousColor:'red',hadColor:false}
      s.top=card('top','draw2')
    }
    const g=view(s,'p0')
    p.draw(g)
    const zone=p.ui.drags[0]
    assert.ok(zone,type)
    zone.start(35,407)
    zone.move(60,259)
    zone.end(60,259)
    const buttons=p.draw(g)
    if(type==='regular')assert.equal(p.sent.length,1)
    else{
      assert.deepEqual(p.sent,[])
      assert.equal(p.local.uno.picked,'h0')
      if(type==='call')assert.ok(buttons.has('报 UNO'))
      if(type==='wild')assert.ok(buttons.has('红色'))
      if(type==='swap')assert.ok([...buttons.keys()].some(label=>label.startsWith('换手 ')))
    }
    p.local.hideUno=true
    p.draw(g)
    assert.equal(p.ui.drags.length,0)
  }
})
