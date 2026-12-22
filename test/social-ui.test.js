import test from 'node:test'
import assert from 'node:assert/strict'
import {header,offerReaction,reactions,socialPanel} from '../client/social.js'
import {drawPair} from '../client/gift-art.js'
import {painter} from '../client/draw.js'

const noop=()=>{}
function frame(width=296){
  const strings=[],positions=[],stack=[]
  const ctx=new Proxy({
    globalAlpha:1,
    save(){stack.push(this.globalAlpha)},
    restore(){assert.ok(stack.length>0);this.globalAlpha=stack.pop()},
    translate(x,y){positions.push([x,y])},
    fillText(label){strings.push(label)},
    measureText:s=>({width:s.length*12})
  },{get:(target,key)=>target[key]??noop})
  const ui=Object.assign(painter(ctx,{}),{
    width,targets:[],seats:new Map([['a',{x:52,y:165,r:14}],['b',{x:89,y:412,r:17}]]),
    clockRect:{x:0,y:482,w:width,h:40},safeTop:0,safeBottom:548
  })
  const players=[{id:'a',name:'阿满',avatar:1,playing:true},{id:'b',name:'小七',avatar:3,playing:true}]
  const s={room:{gameId:'poker',game:{phase:'flop',players},players,serial:5},session:{id:'b'},bubbles:[],
    games:[{id:'poker',title:'德州扑克'}],skew:0}
  return {s,ui,strings,positions,stack}
}

test('三种双向动画从各自头像出发，560ms 在牌桌会合，结束后不绘制',()=>{
  const a={x:54,y:90},b={x:140,y:436},center={x:152,y:220}
  for(const kind of ['pairedToast','pairedFive','joinedToast']){
    for(const t of [0,.55,.56,.77,.999,1]){
      const {ui,positions,stack}=frame()
      drawPair(ui.ctx,kind,a,b,center,t,1,false,4)
      assert.equal(stack.length,0)
      assert.equal(ui.ctx.globalAlpha,1)
      if(!t)for(const p of [a,b])assert.ok(positions.some(([x,y])=>x===p.x&&y===p.y))
      if(t>=.56&&t<1)assert.deepEqual(positions[0],[center.x,center.y])
      if(t===1)assert.equal(positions.length,0)
    }
  }
})

test('320 宽手机表情分组，全部表情和道具可达且互不覆盖',()=>{
  for(const arg of ['a',null]){
    const {s,ui}=frame(288)
    s.modal={type:'react',arg}
    const faces=new Set()
    for(const more of [false,true]){
      ui.targets=[]
      const panel=socialPanel(ui,s,{refresh:noop},288)
      panel.draw()
      assert.ok(panel.height<400)
      const labels=arg?['送花','扔番茄','扔鸡蛋','碰杯','击掌','撒金币','敬礼','撒花']:['全桌干杯']
      for(const label of labels)assert.ok(ui.targets.some(b=>b.label===label))
      const toggle=ui.targets.find(t=>t.label===(more?'常用表情':'更多表情'))
      assert.ok(toggle)
      const expressions=ui.targets.filter(t=>t!==toggle&&!labels.includes(t.label))
      assert.equal(expressions.length,8)
      expressions.forEach(t=>faces.add(t.label))
      for(const a of ui.targets){
        assert.ok(a.x>=0&&a.x+a.w<=288&&a.y>=55&&a.y+a.h<panel.height)
        for(const b of ui.targets)if(a!==b)
          assert.ok(a.x>=b.x+b.w||b.x>=a.x+a.w||a.y>=b.y+b.h||b.y>=a.y+a.h)
      }
      toggle.fn()
    }
    assert.equal(faces.size,16)
    for(const label of ['配合默契','坏笑','震惊','大哭','无语'])assert.ok(faces.has(label))
    assert.equal(s.modal.more,false)
  }
})

test('回应按钮独占顶栏快捷位，静默、过期、换局与清空气泡后立即消失',()=>{
  const {ui,s}=frame()
  const now=Date.now()
  s.bubbles=[{id:'a',targetId:'b',kind:'highfive',at:now}]
  const msg={kind:'highfive',id:'a',serial:5,ticket:'offer',expires:now+500}
  const show=()=>{
    ui.targets=[]
    header(ui,s,{},44)
    return ui.targets.some(b=>b.label==='回应击掌')
  }
  assert.ok(!show())
  offerReaction(s,msg,now,noop)
  assert.ok(show())
  const hits=ui.targets.sort((a,b)=>a.x-b.x)
  for(let i=1;i<hits.length;i++)assert.ok(hits[i].x>=hits[i-1].x+hits[i-1].w)
  s.quiet=true
  assert.ok(!show())
  s.quiet=false
  s.room.serial++
  assert.ok(!show())
  s.room.serial--
  s.bubbles[0].offer.until=now
  assert.ok(!show())
  s.bubbles=[]
  assert.ok(!show())
})

test('弱动效用静态文字反馈三人干杯和多人道具，最多保留最新提示，过期不回放',()=>{
  for(const kind of ['joinedToast','tomato']){
    const {ui,s,strings,stack}=frame()
    s.bubbles=['a','c','b'].map(id=>({id,kind,targetId:'a',count:3,at:1}))
    assert.equal(reactions(ui,s,296,548,50,true),false)
    assert.equal(strings.filter(label=>label.includes('3 人一起')).length,1)
    assert.equal(stack.length,0)
    assert.equal(reactions(ui,s,296,548,2100,true),false)
    assert.equal(s.bubbles.length,0)
  }
})
