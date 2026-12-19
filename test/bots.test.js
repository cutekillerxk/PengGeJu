import test from 'node:test'
import assert from 'node:assert/strict'
import * as poker from '../server/games/poker.js'
import * as uno from '../server/games/uno.js'
import {chooseBotAction} from '../server/bots/index.js'
import {unoAction} from '../server/bots/uno.js'
import {estimateEquity,hasFullhouse,modelAction} from '../server/bots/poker.js'
import {assets,validAsset,loadFullhouse,policy} from '../server/bots/fullhouse.js'

const seats=n=>Array.from({length:n},(_,i)=>({id:String(i),name:'玩家'+i,avatar:i%8}))
const constant=()=>.4
const match={players:[{id:'a',count:6},{id:'b',count:4},{id:'c',count:1}],turnId:'a',mode:'party',direction:1,
  phase:'play',hand:[{id:0,color:'red',value:'7'},{id:1,color:'red',value:'1'},{id:2,color:'yellow',value:'8'},
    {id:3,color:'black',value:'wild'},{id:4,color:'red',value:'fan'},{id:5,color:'red',value:'6'}],seq:91}

test('UNO 只从可出牌中选择，换手看公开张数，扇子按持牌颜色评分，预报并绑定版本',()=>{
  const action=(playableIds,extra={})=>chooseBotAction('uno',{...match,playableIds,...extra},'a')
  assert.equal(action([0,1]).targetId,'c')
  assert.equal(action([0,1],{mode:'classic'}).targetId,undefined)
  assert.deepEqual(action([1,4]),{type:'play',cardId:4,uno:true,seq:91})
  assert.deepEqual(action([3]),{type:'play',cardId:3,color:'red',uno:true,seq:91})
  assert.equal(action([],{canDraw:true}).type,'draw')
  assert.equal(action([],{phase:'color'}).color,'red')
  assert.equal(action([],{phase:'uno',canCallUno:true}).type,'uno')
  assert.equal(action([],{phase:'uno',turnId:'b',canCatch:true}).type,'catch')
  assert.equal(action([0],{turnId:'b'}),null)
})
test('UNO 首发 +4 可质疑，关闭后接受，叠加中使用可出的 +4',()=>{
  const g={...match,sourceId:'b',phase:'penalty',canAccept:true,canChallenge:true,playableIds:[]}
  assert.equal(unoAction(g,'a',()=>0).type,'challenge')
  assert.equal(unoAction({...g,canChallenge:false},'a',()=>0).type,'accept')
  const hand=[{color:'black',value:'draw4',id:9},...match.hand]
  const chosen=unoAction({...g,hand,playableIds:[9]},'a',constant)
  assert.equal(chosen.cardId,9)
  assert.equal(chosen.color,'red')
})
test('UNO 两种玩法、两种质疑设置，2–10 人只靠机器人动作均可自然结算',()=>{
  for(const mode of ['party','classic'])for(const challenge of [true,false])for(const n of [2,4,10]){
    const s=uno.create(seats(n),{mode,challenge},0)
    let now=0
    while(s.phase!=='ended'){
      assert.ok(++now<4000)
      const v=uno.view(s,s.turnId)
      const action=chooseBotAction('uno',v,s.turnId)
      assert.ok(action)
      uno.act(s,s.turnId,action,now)
    }
    assert.ok(s.winnerIds.length)
  }
})
test('德州胜率估算识别绝对胜、桌面平分和确定败局',()=>{
  assert.equal(estimateEquity(['As','Ks'],['Qs','Js','Ts','7d','2h'],5),1)
  assert.equal(estimateEquity(['Ah','Kh'],['Qs','Js','Ts','As','Ks'],3),.25)
  assert.equal(estimateEquity(['2s','2c'],['3c','3d','3h','3s','2h'],1),0)
})
test('2–9 人德州均从自己的视图行动，手牌隔离，每局总分守恒',()=>{
  for(let n=2;n<=9;n++){
    const s=poker.create(seats(n),{},0)
    let now=0
    while(s.phase!=='ended'){
      assert.ok(++now<300)
      const g=poker.view(s,s.turnId)
      assert.ok(g.players.every(p=>p.id===s.turnId||!p.cards.length))
      poker.act(s,s.turnId,chooseBotAction('poker',g,s.turnId),now)
    }
    assert.equal(s.players.reduce((sum,p)=>sum+p.stack,0),1000*n)
  }
})
test('模型加载拒绝不匹配的文件',()=>{
  for(const asset of assets)assert.equal(validAsset(Buffer.from('bad'),asset),false)
})
test('本地 Deep CFR 按独立参考值输出合法动作概率',{skip:!hasFullhouse()},()=>{
  const {weights}=loadFullhouse()
  // Independent double-precision reference on a fixed input with all-in masked.
  const features=Float32Array.from([...Array.from({length:46},(_,i)=>(5*i%17)/16),1,1,1,1,0])
  const expected=[0,.3859823,.3834999,.2305177,0]
  const probabilities=policy(features,weights)
  probabilities.forEach((v,i)=>assert.ok(Math.abs(expected[i]-v)<.00001))
  assert.throws(()=>policy(new Float32Array(51),weights))
  assert.deepEqual(policy([...features.slice(0,46),0,1,0,0,0],weights),[0,1,0,0,0])
})
test('六人桌通过实际权重推理完成 20 局，无静默降级',{skip:!hasFullhouse()},()=>{
  for(let handNumber=1;handNumber<=20;handNumber++){
    const s=poker.create(seats(6),{handNumber},0)
    let now=0
    while(s.phase!=='ended'){
      assert.ok(++now<300)
      const g=poker.view(s,s.turnId)
      const decision=modelAction(g,s.turnId)
      poker.act(s,s.turnId,decision,now)
    }
    assert.equal(s.players.reduce((sum,p)=>sum+p.stack,0),6000)
  }
})
