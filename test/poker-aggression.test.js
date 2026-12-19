import assert from 'node:assert/strict'
import test from 'node:test'
import {create,view,act} from '../server/games/poker.js'
import {estimateEquity,pokerAction} from '../server/bots/poker.js'

function random(seed) {
  return ()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
}
function shove(stacks,action={type:'allIn'}) {
  const g=create(stacks.map((stack,i)=>({stack,id:'p'+i,name:'玩家'+i})),{},0)
  act(g,g.turnId,action,1)
  return g
}
function scenario(g,hand,shoves=0,hands=shoves) {
  const v=view(g,g.turnId)
  v.players.find(p=>p.id===v.turnId).cards=hand.split(' ')
  v.aggression=[{id:g.lastRaiserId,hands,shoves}]
  return v
}
function calls(v,n=16) {
  let result=0
  for(let i=0;i<n;i++){
    const action=pokerAction(v,v.turnId,random(301*i+8))
    assert.ok(['fold','call'].includes(action.type))
    if(action.type==='call')result++
  }
  return result
}

test('已亮牌作为已知底牌计算，已弃玩家亮出的牌不再进入公共牌或对手手牌',()=>{
  const hand=['9s','8c'],board=['As','Ks','Qs','Js','2h']
  assert.equal(estimateEquity(hand,board,1,random(1),240,['Ts']),0)
  assert.equal(estimateEquity(hand,board,1,random(2),240,[null,'Ts']),1)
  const g=scenario(shove([1000,1000]),hand.join(' '))
  g.phase='river'
  g.board=board
  g.players[0].shownCard='Ts'
  Object.defineProperty(g.players[0],'cards',{get(){throw Error('读取暗牌')}})
  assert.equal(calls(g,4),0)
  g.players[0].shownCard=null
  g.players.push({id:'folded',folded:true,shownCard:'Ts',total:0})
  assert.equal(calls(g,4),4)
})

test('六人桌前位能跟强牌，读到连续推满才放宽范围，弱牌仍能弃',()=>{
  const g=shove(Array(6).fill(1000))
  const before=structuredClone(g)
  assert.equal(calls(scenario(g,'As Ac')),16)
  assert.equal(calls(scenario(g,'7c 2s',12)),0)
  const tight=calls(scenario(g,'Qd Td',1,12))
  const loose=calls(scenario(g,'Qd Td',12))
  assert.ok(loose>=tight+6)
  const other=scenario(g,'Qd Td',12)
  other.aggression[0].id='other'
  assert.equal(calls(other),calls(scenario(g,'Qd Td')))
  assert.deepEqual(g,before)
})

test('防全下只读本人的牌和公开数据，三档均输出合法动作',()=>{
  const g=shove([1000,1000,1000,1000,1000,1000])
  for (const botLevel of ['easy','normal','hard']){
    const v={...scenario(g,'Kh Kc',4),botLevel}
    for(const p of v.players)if(p.id!==v.turnId){
      Object.defineProperty(p,'cards',{get(){throw Error('偷看底牌')}})
    }
    const one=pokerAction(v,v.turnId,random(1204))
    assert.equal(one.type,'call')
    act(structuredClone(g),g.turnId,one,2)
    assert.equal(pokerAction(v,'visitor'),null)
  }
})

test('深码超额全下与等额下注的保本价格相同，短码不会为不可赢的筹码乱跟',()=>{
  const short=scenario(shove([50000,500]),'7s 2h',12)
  const matched=scenario(shove([500,500]),'7s 2h',12)
  assert.equal(short.contestablePot,1000)
  assert.equal(short.legal.call,480)
  assert.equal(calls(short),0)
  assert.equal(calls(short),calls(matched))
  delete short.contestablePot
  assert.equal(calls(short),0)
  // A covering bet that isn't labelled all-in still puts our whole stack at risk.
  const covered=scenario(shove([50000,500],{type:'raise',amount:25000}),'7s 2h',12)
  assert.equal(calls(covered),0)
  const discount=scenario(shove([21,500]),'7s 2h',12)
  assert.equal(discount.legal.call,1)
  assert.equal(calls(discount),16)
})

test('主池与边池分开估计，跟注前不会把尚未行动的对手算成已经推满',()=>{
  const g=shove([1000,60,1000])
  const short=scenario(g,'As Ah',12)
  assert.equal(calls(short),16)
  act(g,g.turnId,{type:'call'},2)
  assert.equal(view(g,g.turnId).contestablePot,2060)
  assert.ok(calls(scenario(g,'Ac Kd',12))>=14)
  const full=shove([1000,1000,1000])
  act(full,full.turnId,{type:'call'},2)
  assert.ok(calls(scenario(g,'As 6s',12))>calls(scenario(full,'As 6s',12)))
})

test('面对河牌全下，不会放弃必然平分的公共牌或自己的坚果牌',()=>{
  const g=shove([1000,1000])
  const v=scenario(g,'2d 3c')
  v.phase='river'
  v.board=['Kh','Kc','Ks','Kd','As']
  assert.equal(calls(v),16)
  v.board=['4c','5c','6c','7c','2s']
  v.players.find(p=>p.id===v.turnId).cards=['8c','9c']
  assert.equal(calls(v),16)
  v.players.find(p=>p.id===v.turnId).cards=['2d','3d']
  assert.equal(calls(v),0)
})
