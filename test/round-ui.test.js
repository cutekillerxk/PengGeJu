import test from 'node:test'
import assert from 'node:assert/strict'
import {buildSync} from 'esbuild'
import {gameSpecs} from '../server/game-specs.js'

const code=buildSync({
  stdin:{contents:`
    export {painter} from './client/draw.js'
    export {games} from './client/catalog.js'
    export {table} from './client/table.js'
  `,resolveDir:process.cwd()},
  platform:'browser',bundle:true,write:false,format:'cjs',
  define:Object.fromEntries([...gameSpecs.map(g=>g.id.toUpperCase()),'SPY_PRACTICE','PRACTICE'].map(k=>['ENABLE_'+k,'true']))
}).outputFiles[0].text
const mod={}
new Function('module',code)(mod)
const {games,table,painter}=mod.exports
const noop=()=>{}

// Fill the entire space allocated to the game to test the worst case for
// shared controls independently of how much a particular scoreboard uses.
for(const game of games)game.render=(ui,g)=>{
  const height=Math.max(ui.height,g.players.length*55)
  ui.hit('查看明细',0,0,ui.width,height,noop)
  return height
}

function phone(id='spy',width=296,height=568,full=false){
  const texts=[],sent=[],opened=[],cheers=[]
  const ui=painter(new Proxy({
    fillText:t=>texts.push(t),
    measureText(t){
      const size=parseFloat(/([0-9.]+)px/.exec(this.font)[1])
      return {width:[...t].reduce((w,c)=>w+size*(c.codePointAt(0)<128?.55:1),0)}
    }
  },{get:(t,k)=>t[k]??noop}),{})
  const spec=games.find(g=>g.id===id)
  const players=Array.from({length:full?spec.max:spec.min},(_,i)=>({
    id:'p'+i,name:i===1?'甜橙':'朋友'+i,avatar:i,online:true,ready:true,playing:true,seated:true,played:3,
    score:i?2:15325789,change:i?1:-123456
  }))
  const game={phase:'ended',players:players.map(p=>({...p})),winnerIds:['p1']}
  const room={code:'000000',gameId:id,hostId:'p0',players,game,serial:6,settingsVersion:2}
  const s={room,session:{id:'p0'},local:{},games}
  const a={send:m=>sent.push(m),open:t=>opened.push(t),cheer:t=>cheers.push(t)}
  const draw=()=>{
    texts.length=0
    Object.assign(ui,{width,height,targets:[],seat:noop})
    table(ui,s,a)
    return ui.targets.map(t=>t.label)
  }
  const target=name=>ui.targets.find(t=>t.label===name)
  const tap=name=>target(name).fn()
  return {s,room,game,players,texts,cheers,sent,opened,draw,tap,target}
}

test('八款游戏结算给出本人净分及累计，窄屏和横屏给再来一局留出空间',()=>{
  for(const spec of [...games,{id:'ddz',wide:true}]){
    const h=spec.wide?320:568
    const f=phone(spec.id,spec.wide?710:296,h)
    if(spec.id==='poker'){
      delete f.game.winnerIds
      f.game.winners=[{id:'p1',amount:200}]
    }
    f.draw()
    assert.ok(f.texts.includes('-123456')&&f.texts.includes('+15325789'),spec.id)
    const score=f.target('查看本桌累计'),rematch=f.target('再来一局')
    assert.ok(rematch.y+rematch.h<=h,spec.id)
    assert.ok(score.y+score.h<=rematch.y||score.x+score.w<=rematch.x,spec.id)
    f.tap('查看本桌累计')
    f.tap('为赢家喝彩')
    f.tap('再来一局')
    assert.deepEqual(f.opened,['scores'])
    assert.deepEqual(f.cheers,['p1'])
    assert.deepEqual(f.sent,[{type:'start',serial:6,settingsVersion:2}])
  }
})

test('小屏满员先展示续局，长名单仍有独立可滚动的区域',()=>{
  for(const {id,max} of gameSpecs.filter(g=>g.max>6)){
    const f=phone(id,296,568,true)
    assert.equal(f.game.players.length,max)
    for(const offline of [false,true]){
      f.s.offline=offline
      f.draw()
      const rematch=f.target('再来一局')
      const list=f.target('查看明细')
      assert.ok(rematch.y+rematch.h<=list.y&&list.y<568,id)
      assert.ok(list.h>0&&list.y+list.h>568,id)
    }
  }
})

test('分池或多人获胜只送全桌喝彩，单机、静音、离线、人机和自己不触发定向喝彩',()=>{
  const f=phone('poker')
  delete f.game.winnerIds
  f.game.winners=[{id:'p1'},{id:'p0'}]
  f.draw()
  assert.ok(f.texts.includes('2 人分池'))
  f.tap('一起喝彩')
  assert.deepEqual(f.cheers,[null])
  f.game.winners=[{id:'p1'}]
  for(const [subject,key,value] of [[f.s,'offline',true],[f.s,'quiet',true],[f.s,'lastReaction',Date.now()],
    [f.players[1],'bot',true],[f.players[1],'online',false],[f.s.session,'id','p1']]){
    const old=subject[key]
    subject[key]=value
    const labels=f.draw()
    assert.ok(!labels.includes('为赢家喝彩')&&!labels.includes('一起喝彩'))
    if(key!=='bot')assert.ok(!labels.includes('喝彩'))
    subject[key]=old
  }
})

test('观战、无效局和存储重试不沿用上一局分数，换座后正常显示本局结果',()=>{
  const f=phone()
  f.players[0].seated=false
  f.draw()
  assert.ok(f.texts.includes('-123456'))
  const self=f.game.players.shift()
  f.draw()
  assert.ok(f.texts.includes('本局观战')&&!f.texts.includes('-123456'))
  f.game.players.unshift(self)
  f.game.voided=true
  f.draw()
  assert.ok(f.texts.includes('本局不计分')&&!f.texts.includes('-123456'))
  f.game.voided=false
  f.room.settling=true
  f.players[0].seated=true
  f.draw()
  assert.ok(f.texts.includes('正在保存战绩…')&&!f.texts.includes('+15325789'))
  assert.ok(!f.target('再来一局')&&!f.target('为赢家喝彩'))
  f.room.settling=false
  assert.ok(f.draw().includes('再来一局'))
})

test('候场点名等待中的朋友，准备进度排除观众、离线和补位，开局仍受座位约束',()=>{
  const f=phone()
  f.room.game=null
  f.players[2].bot=true
  f.players[1].ready=false
  f.players.push({...f.players[1],id:'p3',online:false},{...f.players[1],id:'p4',seated:false})
  assert.ok(!f.draw().includes('开始游戏'))
  assert.ok(f.texts.includes('等 甜橙 准备')&&f.texts.includes('真人就绪 1/2'))
  f.s.session.id='p1'
  f.draw()
  f.tap('准备好了')
  assert.deepEqual(f.sent.pop(),{type:'ready',ready:true,settingsVersion:2})
  f.players[1].ready=true
  assert.ok(f.draw().includes('取消准备'))
  f.s.session.id='p0'
  assert.ok(f.draw().includes('开始游戏'))
  assert.ok(f.texts.includes('全员就绪'))
  f.players[1].online=false
  assert.ok(!f.draw().includes('开始游戏'))
  assert.ok(f.texts.includes('还差 1 人开局'))
})
