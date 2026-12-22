import test from 'node:test'
import assert from 'node:assert/strict'
import {painter} from '../client/draw.js'
import {poker} from '../client/poker.js'
import {ddz} from '../client/ddz.js'
import {uno} from '../client/uno.js'
import {fuse} from '../client/fuse.js'
import * as holdEm from '../server/games/poker.js'
import * as landlord from '../server/games/ddz.js'
import * as colors from '../server/games/uno.js'
import * as bomb from '../server/games/fuse.js'

const noop=()=>{}
const players=n=>Array.from({length:n},(_,i)=>({id:'p'+i,name:'同桌'+i,avatar:i%8,online:true,playing:true}))

function paint(render,g,id,{watch=false,active=true,local={}}={}){
  const labels=[],clocks=[]
  const ctx=new Proxy({
    createLinearGradient:()=>({addColorStop:noop}),fillText:value=>labels.push(String(value)),
    measureText:t=>({width:[...String(t)].length*9})
  },{get:(o,key)=>o[key]??noop})
  const ui=Object.assign(painter(ctx,{}),{width:296,height:514,tween:1,now:100,
    allowReact:!watch,seat:noop,drag:noop,slots:new Map(),clock:{active,seconds:8},
    actionClock:(x,y,w,h,opts)=>clocks.push({x,y,w,h,label:opts?.label})})
  render(ui,g,id,noop,local,noop,{react:noop},{players:g.players})
  const buttons=ui.targets.map(t=>t.label)
  assert.equal(clocks.length,Number(active))
  if(active){
    const c=clocks[0]
    for(const t of ui.targets)assert.ok(t.y+t.h<=c.y||t.y>=c.y+c.h,t.label+' 与倒计时重叠')
  }
  return {labels,clocks,buttons}
}

test('斗地主叫分只保留一处叫分指引，首轮不虚设最高分',()=>{
  const s=landlord.create(players(3),{},0)
  const first=paint(ddz,landlord.view(s,s.turnId),s.turnId)
  assert.ok(first.labels.includes('最高分当地主'))
  assert.ok(!first.labels.includes('等待叫分')&&!first.labels.includes('轮到你叫分'))
  assert.ok(['不叫','1分','2分','3分'].every(k=>first.buttons.includes(k)))
  landlord.act(s,s.turnId,{type:'bid',score:2,seq:s.seq},1)
  const second=paint(ddz,landlord.view(s,s.turnId),s.turnId)
  assert.ok(second.labels.includes('最高 2 分'))
  assert.ok(!second.buttons.includes('2分')&&second.buttons.includes('3分'))
})

test('德州仅操作区提示行动，筹码与计分分开，保留行动记录和全下确认',()=>{
  const s=holdEm.create(players(2),{},0)
  holdEm.act(s,s.turnId,{type:'allIn'},1)
  const id=s.turnId,g=holdEm.view(s,id)
  const local={}
  const card=paint(poker,g,id,{local})
  assert.ok(card.buttons.includes('展开记录'))
  assert.ok(card.buttons.includes('全下跟注 980'))
  assert.ok(!card.labels.some(v=>v.startsWith('轮到你')))
  holdEm.act(s,id,{type:'call'},2)
  const result=paint(poker,holdEm.view(s,id),id,{active:false})
  assert.ok(result.labels.some(v=>v.startsWith('开局 ')))
  assert.ok(!result.labels.some(v=>v.startsWith('本桌 ')||v.startsWith('本手 +')))
})

test('UNO 质疑保留原颜色和两种后果，抓漏报与选色不共享操作',()=>{
  const s=colors.create(players(4),{},0)
  Object.assign(s,{phase:'penalty',turnId:'p0',top:{id:'top',value:'draw4',color:'black'},
    color:'red',penalty:{count:4,stacked:false,sourceId:'p1',previousColor:'green',hadColor:false}})
  const {labels,buttons}=paint(uno,colors.view(s,'p0'),'p0')
  assert.ok(labels.includes('上家还有绿色牌吗？'))
  assert.ok(labels.some(v=>v.includes('上家摸 4 张')))
  assert.ok(labels.some(v=>v.includes('猜错摸 6 张')))
  assert.ok(buttons.includes('质疑')&&buttons.includes('摸 4 张'))
  assert.ok(!buttons.includes('抓漏报')&&!buttons.includes('红色'))
})

test('拆弹搭档用尽技能时仅建议抽牌，等待时去掉假按钮，观战不显示定向互动',()=>{
  const s=bomb.create(players(4),{},0)
  const g={...bomb.view(s,s.turnId),toolsUsed:2}
  const own=paint(fuse,g,s.turnId)
  assert.equal(own.clocks[0].label,'请抽牌')
  assert.ok(own.buttons.includes('抽一张'))
  const id=s.players.find(p=>p.id!==s.turnId).id
  const other=paint(fuse,bomb.view(s,id),id,{active:false})
  assert.ok(!other.labels.includes('点手牌看用法 · 点头像互动'))
  assert.ok(other.buttons.includes('队内信号'))
  for(const [render,engine,n] of [[fuse,bomb,4],[poker,holdEm,6],[uno,colors,4]]){
    const state=engine.view(engine.create(players(n),{},0),'viewer')
    const viewer=paint(render,state,'viewer',{active:false,watch:true})
    assert.ok(!viewer.buttons.some(v=>v.startsWith('互动 ')||v==='队内信号'))
  }
})
