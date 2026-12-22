import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {PNG} from 'pngjs'
import {gameSpecs} from '../server/game-specs.js'
import {home} from '../client/home.js'
import {painter} from '../client/draw.js'
import {positionTour} from '../client/lobby-tour.js'

const games=gameSpecs.map(game=>({
  ...game, range:game.min===game.max?String(game.min):game.min+'–'+game.max,
  time:'3–12',tag:'聚会游戏',color:'#4c5391',tagColor:'#abedff',
}))
const noop=()=>{}
const overlaps=(a,b)=>a.x<b.x+b.w&&a.x+a.w>b.x&&a.y<b.y+b.h&&a.y+a.h>b.y

function lobby(W,H,n=games.length,returning=false){
  const calls=[],images=[],names=[]
  let depth=0
  const ctx=new Proxy({
    save(){depth++},restore(){assert.ok(depth>0);depth--},
    measureText:v=>({width:[...v].length*12}),
    fillText:v=>names.push(v),
    drawImage(img,...coords){
      assert.ok(coords.every(Number.isFinite))
      assert.ok(coords[2]>0&&coords[3]>0&&coords[6]>0&&coords[7]>0)
      images.push(img.id)
    },
    createLinearGradient:()=>({addColorStop:noop}),
  },{get:(obj,k)=>obj[k]??noop})
  const selected=games.slice(0,n)
  const assets=Object.fromEntries(['party',...selected.map(g=>g.id)].map(id=>[id,{id,width:762,height:506}]))
  const ui=painter(ctx,assets)
  ui.width=W<768?Math.min(W-32,480):Math.min(Math.max(732,W-100),1100)
  ui.height=H
  ui.now=1000
  const state={
    games:selected,online:true,profile:{name:'测试',avatar:3},
    resumeRooms:returning?[{gameId:selected[0].id,code:'123456',playing:true,expiresAt:61000}]:[],
  }
  let content
  ui.within(Math.round((W-ui.width)/2),0,()=>{
    content=home(ui,state,{open:(...args)=>calls.push(args),openScreen:noop,continueGame:noop})
  })
  assert.equal(depth,0)
  for(const t of ui.targets){
    assert.ok(t.x>=0&&t.x+t.w<=W&&t.y>=0&&t.y+t.h<=content,t.label)
    for(const s of ui.targets)if(t!==s)assert.ok(!overlaps(s,t),t.label+' / '+s.label)
  }
  const tiles=selected.map(g=>{
    assert.ok(images.includes(g.id))
    assert.ok(names.includes(g.title))
    const t=ui.targets.find(t=>t.label===g.title)
    assert.ok(t.w>125&&t.h>=(n>8?60:70))
    t.fn()
    assert.deepEqual(calls.pop(),['rules',g.id])
    return t
  })
  return {ui,state,content,tiles}
}

test('大厅横竖屏都能找到九款游戏，常用手机和电脑无需滚动',()=>{
  for(const [w,h] of [[320,568],[375,667],[390,726],[390,844],[430,932],[768,1024],[1280,720],[1440,900]]){
    const {ui,state,content,tiles}=lobby(w,h)
    assert.ok(content<=h,w+'×'+h+' / '+content)
    assert.equal(tiles.length,9)
    state.tour={steps:[{target:'tiles',icon:'game'}],index:0}
    const focus=positionTour(ui,state,w,h,0,0,0)
    assert.ok(focus.y<=tiles[0].y&&focus.y+focus.h>=tiles[0].y+tiles[0].h)
    assert.ok(focus.panelY+focus.cardH<focus.y)
  }
})

test('横屏、独立游戏包与断线续局保持可点击区域独立',()=>{
  for(const [w,h] of [[320,568],[512,320],[844,390],[1024,768],[1400,900]]){
    for(let i=1;i<=games.length;i++){
      const {ui}=lobby(w,h,i,true)
      const seat=ui.targets.find(t=>t.label==='继续游戏')
      assert.ok(seat.y+seat.h<=h)
      assert.ok(ui.targets.some(t=>t.label==='单人陪练'))
    }
  }
})

test('新增封面可在不支持 SVG 的微信画布加载，沿用统一构图尺寸',()=>{
  for(const id of ['dice','sketch','tianji']){
    const bytes=readFileSync(new URL('../client/assets/'+id+'.png',import.meta.url))
    const image=PNG.sync.read(bytes)
    assert.deepEqual([image.width,image.height],[762,506])
  }
})
