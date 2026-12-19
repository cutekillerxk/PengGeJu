import test from 'node:test'
import assert from 'node:assert/strict'
import { painter } from '../client/draw.js'
import { clearHighlight, drawHighlight, updateHighlight } from '../client/table-highlights.js'
import * as ddz from '../server/games/ddz.js'
import * as poker from '../server/games/poker.js'
import * as uno from '../server/games/uno.js'
import * as fuse from '../server/games/fuse.js'
import * as spy from '../server/games/spy.js'

const engines={ddz,poker,uno,fuse,spy}
const players=Array.from({length:4},(_,i)=>({id:'p'+i,name:'测试'+i,avatar:i}))
function table(gameId,size=3,options={}){
  const engine=engines[gameId]
  const state=engine.create(players.slice(0,size),options,0)
  const view=(decision=0,id='viewer')=>({
    gameId,code:'135790',serial:9,
    game:{...engine.view(state,id),decision,match:9,handNumber:1},
  })
  const act=(id,type,fields={})=>engine.act(state,id,{seq:state.seq,type,...fields},50)
  return {state,view,act}
}
const update=(prev,room,ui={},s={},mute=false)=>updateHighlight(ui,s,prev,room,1000,mute)

test('炸弹和王炸只在对应公开出牌时触发，不因保留上手牌、过牌或重复广播重放',()=>{
  for(const [kind,ranks] of [['rocket',[16,17]],['bomb',[7,7,7,7]]]){
    const {state,view,act}=table('ddz')
    const id=state.turnId
    act(id,'bid',{score:3})
    const p=state.players.find(p=>p.id===id)
    p.hand=[...ranks,3].map((rank,i)=>({rank,id:'c'+i}))
    const prev=view(1)
    act(id,'play',{ids:p.hand.slice(0,-1).map(c=>c.id)})
    const room=view(2),ui={}
    assert.equal(update(prev,room,ui).kind,kind)
    assert.equal(ui.highlight.sound,'boom')
    assert.deepEqual(ui.highlight.ids,[id])
    assert.equal(updateHighlight(ui,{},room,view(2),1100),null)
    assert.equal(ui.highlight.at,1000)
    act(state.turnId,'pass')
    assert.equal(update(room,view(3)),null)
  }
})

test('全下、全下跟注和独立亮牌按真实德州视图区分，徽记不保存牌面',()=>{
  const {state,view,act}=table('poker')
  const prev=view()
  act(state.turnId,'allIn')
  const raised=view(1)
  assert.equal(update(prev,raised).kind,'allIn')
  const who=state.turnId
  poker.showCard(state,who,1)
  const shown=view(1)
  const effect=update(raised,shown)
  assert.equal(effect.kind,'show')
  assert.equal(effect.sound,null)
  assert.deepEqual(effect.ids,[who])
  assert.deepEqual(Object.keys(effect).sort(),['color','ids','kind','sound'])
  assert.equal(update(shown,view(1)),null)
  act(who,'call')
  assert.equal(update(shown,view(2)).kind,'allIn')
})

function colorTable(hand,options){
  const t=table('uno',3,options)
  Object.assign(t.state,{phase:'play',color:'red',direction:1,turnId:'p0',top:{id:'top',color:'red',value:'5'}})
  t.state.players[0].hand=hand.map((value,i)=>({id:'u'+i,color:value==='draw4'?'black':'red',value}))
  return t
}

test('报牌和补报都标记本人，漏报窗口、7 换手和 0 传牌不产生误报',()=>{
  for(const declared of [true,false]){
    const {view,act}=colorTable(['3','8'])
    const before=view()
    act('p0','play',{cardId:'u0',uno:declared})
    const played=view(1)
    if(declared)assert.equal(update(before,played).kind,'one')
    else{
      assert.equal(update(before,played),null)
      act('p0','uno')
      assert.equal(update(played,view(2)).kind,'one')
    }
  }
  for(const value of ['7','0']){
    const {view,act}=colorTable([value,'8'])
    const before=view()
    act('p0','play',{cardId:'u0',targetId:'p1'})
    assert.equal(update(before,view(1)),null)
  }
})

test('仅按实际罚摸数量提示，区分质疑成功与失败，立即罚摸无需等待回应',()=>{
  for(const [mode,response,who,count] of [
    ['party','accept','p1',4],['party','challenge','p0',4],
    ['party','challenge','p1',6],['classic',null,'p1',4],
  ]){
    const {view,act,state}=colorTable(['draw4','8','3'],{mode,challenge:!!response})
    if(count===6)for(const card of state.players[0].hand.slice(1))card.color='blue'
    let old=view()
    act('p0','play',{cardId:'u0',color:'red'})
    if(response){
      assert.equal(update(old,view(1)),null)
      old=view(1)
      act('p1',response)
    }
    const item=update(old,view(response?2:1))
    assert.equal(item.kind,'penalty')
    assert.equal(item.count,count)
    assert.deepEqual(item.ids,[who])
  }
})

test('拆弹救援仅响应公开成功事件，救援前有无拆弹牌呈现一致',()=>{
  for(const help of [true,false]){
    const {state,view,act}=table('fuse',4)
    state.deck.unshift('alarm')
    state.players[0].hand=['skip']
    state.players[2].hand=help?['kit']:['scan']
    const before=view()
    act('p0','draw')
    for(const id of ['p0','p1','p2','viewer'])assert.equal(update(before,view(1,id)),null)
    const waiting=view(1)
    act('p2',help?'rescue':'decline')
    if(help){
      const item=update(waiting,view(2))
      assert.equal(item.kind,'rescue')
      assert.deepEqual(item.ids,['p2','p0'])
      assert.deepEqual(item,update(waiting,view(2,'p3')))
    }else assert.equal(update(waiting,view(2)),null)
  }
  const {state,view,act}=table('fuse',4)
  state.deck.unshift('alarm')
  const prev=view()
  act('p0','draw')
  assert.equal(update(prev,view(1)).kind,'defuse')
})

test('卧底只在有效结算时揭晓，词语、线索和投票过程均不进入徽记',()=>{
  const {state,view,act}=table('spy')
  for(const p of state.players)act(p.id,'confirm')
  while(state.phase==='speak')act(state.turnId,'done')
  const before=view()
  const spyId=state.players.find(p=>p.role==='spy').id
  const others=state.players.filter(p=>p.id!==spyId)
  for(const p of others)act(p.id,'vote',{targetId:spyId})
  const voted=view()
  assert.equal(update(before,voted),null)
  act(spyId,'vote',{targetId:others[0].id})
  const room=view(1)
  const item=update(voted,room)
  assert.equal(item.kind,'unmask')
  assert.deepEqual(item.ids,[spyId])
  assert.equal(update(room,view(1)),null)
  room.game.voided=true
  assert.equal(update(voted,room),null)
})

function canvas(){
  const clips=[],text=[]
  let depth=0
  const ctx=new Proxy({
    save(){depth++},restore(){depth--},rect(...box){clips.push(box)},
    fillText(value){text.push(value)},
  },{get:(o,key)=>o[key]??(()=>{})})
  const ui=Object.assign(painter(ctx,{}),{
    safeTop:30,safeBottom:500,screenWidth:320,
    seats:new Map([['p0',{x:40,y:72,r:18}],['p1',{x:142,y:108,r:16}]]),
    clockRect:{x:0,y:96,w:94,h:32},clock:{actor:'p0'},
    targets:[{label:'互动 测试',x:17,y:50,w:46,h:44},{label:'出牌',x:67,y:52,w:64,h:36}],
  })
  return {ui,clips,text,depth:()=>depth}
}

test('所有印章都限于头像周围并裁开按钮、读秒和安全区，不添加点击目标，无闲置刷新',()=>{
  const room=table('uno').view()
  for(const kind of ['rocket','bomb','show','allIn','one','penalty','rescue','defuse','unmask']){
    const {ui,clips,text,depth}=canvas()
    const targets=structuredClone(ui.targets)
    ui.highlight={kind,ids:kind==='rescue'?['p0','p1']:['p0'],count:6,at:50,
      color:'#ffffff',code:room.code,gameId:room.gameId,serial:room.serial}
    assert.equal(drawHighlight(ui,{room},250),true)
    assert.equal(depth(),0)
    assert.equal(clips.length,kind==='rescue'?2:1)
    const [x,y,w,h]=clips[0]
    assert.ok(x>=0&&x+w<=67&&y>=ui.safeTop&&y+h<=96)
    assert.deepEqual(ui.targets,targets)
    assert.deepEqual(text,kind==='penalty'?['+6']:[])
    assert.equal(drawHighlight(ui,{room},950),false)
    assert.equal(drawHighlight(ui,{room},990),false)
    assert.equal(ui.highlight,null)
  }
})

test('重连、跨局、跳帧、盖牌、离线和弹窗均不补播，弱动效与离屏不请求动画帧',()=>{
  const {act,view}=colorTable(['3','8'])
  const prev=view()
  act('p0','play',{cardId:'u0',uno:true})
  const room=view(1),{ui}=canvas()
  assert.equal(update(null,room,ui),null)
  assert.equal(update(prev,room,ui,{},true),null)
  for(const patch of [{code:'111111'},{gameId:'ddz'},{serial:11},{game:null},{game:{...room.game,decision:3}}]){
    assert.equal(update(prev,{...room,...patch},ui),null)
  }
  for(const state of [{modal:{type:'invite'}},{modal:{type:'rules'}},{online:false},{reducedMotion:true},
    ...['hideUno','hideDdz','hidePoker','hideFuse'].map(key=>({local:{[key]:true}}))]){
    assert.equal(update(prev,room,ui,state),null)
    assert.ok(update(prev,room,ui))
    assert.equal(drawHighlight(ui,{room,...state},1080),false)
    assert.equal(drawHighlight(ui,{room},1090),false)
  }
  assert.ok(update(prev,room,ui))
  clearHighlight(ui)
  assert.equal(drawHighlight(ui,{room},1100),false)
  assert.ok(update(prev,room,ui))
  ui.seats.clear()
  assert.equal(drawHighlight(ui,{room},1180),false)
})
