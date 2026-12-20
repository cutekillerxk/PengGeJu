import assert from 'node:assert/strict'
import test from 'node:test'
import * as color from '../server/games/uno.js'
import * as partners from '../server/games/fuse.js'
import {painter} from '../client/draw.js'
import {actionTime} from '../client/fx-table.js'
import {springEffect,trickEffect} from '../client/fx-ddz.js'
import {colorAction,colorBadge,reverseFlow} from '../client/fx-color.js'
import {alarmScene,drawAlarm} from '../client/fx-fuse.js'
import {updateMotion,beginCardFrame} from '../client/card-motion.js'

const people=Array.from({length:4},(_,i)=>({id:'p'+i,name:'玩家'+i,avatar:i}))
function canvas(old,g,ms=425){
  const clips=[],labels=[],paths=[]
  let depth=0
  const ctx=new Proxy({
    globalAlpha:1,save(){depth++},restore(){depth--},
    rect(...rect){clips.push(rect)},fillText(value){labels.push(value)},
  },{get:(o,k)=>o[k]??((...p)=>{
    if(p.length)assert.ok(p.every(x=>typeof x!=='number'||Number.isFinite(x)),String(k))
    paths.push(k)
  })})
  const ui=Object.assign(painter(ctx,{}),{now:ms+2})
  updateMotion(ui,old,g,2,false)
  beginCardFrame(ui,ui.now,false)
  const balanced=()=>{assert.equal(depth,0);assert.equal(ui.targets.length,0)}
  return {ui,clips,paths,labels,balanced}
}

const before={turnId:'p0',seq:3,decision:2,phase:'play'}
function trick(type){
  return {seq:4,decision:3,lead:{type,id:'p0'},lastAction:{id:'p0',cards:[{}]}}
}

test('动效随公共动作中断，过牌、弱动效、跨局、乱序和过期时不重播',()=>{
  const g=trick('rocket')
  const {ui,paths}=canvas(before,g)
  assert.equal(actionTime(ui,g),425)
  for(const change of [{seq:5},{seq:2},{decision:5},{redeals:1},{match:4},{voided:true}])
    assert.equal(actionTime(ui,{...g,...change}),null)
  trickEffect(ui,{...g,lastAction:{id:'p1'}},160,125,306,210,100)
  ui.reducedMotion=true
  assert.equal(trickEffect(ui,g,160,125,306,210,100),0)
  ui.reducedMotion=false
  beginCardFrame(ui,902,false)
  assert.equal(actionTime(ui,g),null)
  assert.deepEqual(paths,[])
})

test('斗地主五种牌型演出只用牌桌中区，冲击震动不会挪动按钮，低帧率减少绘制',()=>{
  for(const type of ['plane','planeSingle','planePair','rocket','bomb']){
    for(const [w,h] of [[270,52],[320,205],[474,41]]){
      const g=trick(type)
      const {ui,clips,paths,balanced}=canvas(before,g,239)
      trickEffect(ui,g,w/2,101,w,h,Math.min(100,h-11))
      assert.ok(paths.length)
      for(const [x,y,width,height] of clips)
        assert.ok(x>=0&&y>=101&&x+width<=w&&y+height<=101+h)
      balanced()
    }
  }
  const g=trick('bomb')
  const {ui,paths}=canvas(before,g,407)
  assert.notEqual(trickEffect(ui,g,160,101,320,200,100),0)
  const full=paths.length
  ui.lowFx=true
  paths.length=0
  assert.equal(trickEffect(ui,g,160,101,320,200,100),0)
  assert.ok(paths.length<full)
})

test('春天和反春只在结算标题范围开花，末手阶段与普通结算不重叠',()=>{
  for(const spring of ['春天','反春','']){
    const g={...trick('pair'),spring,phase:'ended'}
    const {ui,clips,balanced}=canvas(before,g)
    springEffect(ui,g,5,5,300,70)
    assert.equal(clips.length,0)
    beginCardFrame(ui,707,false)
    springEffect(ui,g,5,5,300,70)
    assert.deepEqual(clips,spring?[[5,5,300,70]]:[])
    balanced()
  }
})

function colorTable(value,hue='red'){
  const s=color.create(people,{},0)
  const card=(id,value,color='red')=>({id,value,color})
  Object.assign(s,{top:card('top','3'),turnId:'p0',direction:1,phase:'play',color:'red',penalty:null,deadline:15000})
  s.players[0].hand=[card('x',value,value==='draw4'?'black':'red'),card('y','5',hue),card('z','3',hue)]
  s.players[1].hand=[card('a','draw2'),card('b','4'),card('c','3')]
  return s
}

test('质疑只依据公开罚摸对象，四位玩家和观战者的结果一致',()=>{
  for(const [hue,label] of [['red','质疑成功'],['blue','质疑失败']]){
    const s=colorTable('draw4',hue)
    color.act(s,'p0',{type:'play',seq:s.seq,cardId:'x',color:'blue'},1)
    const old=structuredClone(s)
    color.act(s,'p1',{type:'challenge',seq:s.seq},2)
    for(const id of ['p0','p1','p2','p3','spectator']){
      const g=color.view(s,id)
      const {ui,labels}=canvas(color.view(old,id),g)
      const action=colorAction(ui,g)
      assert.deepEqual(action,{ms:425,challenge:label})
      colorBadge(ui,g,160,40,action)
      assert.deepEqual(labels,[label])
      ui.reducedMotion=true
      assert.equal(colorAction(ui,g),undefined)
    }
  }
})

test('反向、罚摸叠加与补报有单独反馈，漏报时绝不举牌',()=>{
  for(const value of ['reverse','draw2','3']){
    const s=colorTable(value)
    if(value==='3')s.players[0].hand.pop()
    const before=color.view(s,'visitor')
    color.act(s,'p0',{type:'play',cardId:'x',seq:s.seq},1)
    const now=color.view(s,'visitor')
    const {ui,clips,balanced}=canvas(before,now)
    const action=colorAction(ui,now)
    if(value==='reverse'){
      assert.ok(action.reverse)
      reverseFlow(ui,{x:160,y:160,w:180,h:160,top:80},now.direction,action.ms)
      assert.deepEqual(clips,[[70,80,180,160]])
      balanced()
    }else if(value==='draw2'){
      assert.ok(action.stack)
      color.act(s,'p1',{type:'play',cardId:'a',seq:s.seq},2)
      const g=color.view(s,'visitor')
      const badge=canvas(now,g)
      colorBadge(badge.ui,g,200,50,colorAction(badge.ui,g))
      assert.deepEqual(badge.labels,['累计摸','+4'])
    }else{
      assert.equal(action,undefined)
      color.act(s,'p0',{type:'uno',seq:s.seq},2)
      const g=color.view(s,'visitor')
      assert.equal(colorAction(canvas(now,g).ui,g).one,'p0')
    }
  }
})

test('救援倒计时不暴露搭档是否有拆弹牌，剪断和爆炸只在公开动作后出现',()=>{
  const states=[]
  for(const help of [true,false]){
    const s=partners.create(people,{},0)
    s.players[0].hand=['scan']
    s.players[2].hand=[help?'kit':'skip']
    s.deck.unshift('alarm')
    const before=partners.view(s,'p2')
    partners.act(s,'p0',{seq:s.seq,type:'draw'},1)
    const waiting=partners.view(s,'p2')
    const {ui}=canvas(before,waiting)
    states.push(alarmScene(ui,waiting))
    partners.act(s,'p2',{seq:s.seq,type:help?'rescue':'decline'},2)
    const g=partners.view(s,'p2')
    const next=canvas(waiting,g,help?603:140)
    const scene=alarmScene(next.ui,g)
    assert.equal(scene.kind,help?'safe':'out')
    drawAlarm(next.ui,scene,156,240,106)
    next.balanced()
    assert.ok(next.paths.length)
    if(help){
      assert.ok(scene.cut>0&&scene.cut<1)
      beginCardFrame(next.ui,840,false)
      assert.equal(alarmScene(next.ui,g).cut,1)
    }
    next.ui.reducedMotion=true
    assert.equal(alarmScene(next.ui,g)?.cut,help?1:undefined)
  }
  assert.equal(states[0].kind,'danger')
  assert.deepEqual(states[0],states[1])
})
