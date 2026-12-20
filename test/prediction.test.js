import assert from 'node:assert/strict'
import test from 'node:test'
import { predict, predictionView } from '../server/prediction.js'

const guest={id:'watch-1',uid:'reserved'}
const choose=(room,choice,p=guest)=>predict(room,p,{serial:room.serial,decision:room.decision,choice},100)
function fixture(gameId){
  const players=Array.from({length:4},(_,i)=>({id:'p'+i,name:'甲乙丙丁'[i]}))
  return { gameId, serial:4, decision:3, seats:new Set(players.map(p=>p.id)),
    match:{uids:new Map(players.map(p=>[p.id,'user'+p.id]))},
    game:{phase:'play',deadline:200,players} }
}

test('斗地主定地主后开放，按地主、农民两方判定，未定角色无法猜',()=>{
  for(const ids of [['p0'],['p1','p2']]){
    const room=fixture('ddz')
    room.game.players.pop()
    assert.equal(predictionView(room,guest),undefined)
    room.game.landlordId='p0'
    const other={id:'other'}
    const view=predictionView(room,guest)
    assert.deepEqual(view.options.map(o=>o.id),['landlord','farmers'])
    choose(room,'landlord')
    choose(room,'farmers',other)
    room.game.winnerIds=ids
    room.game.phase='ended'
    assert.equal(predictionView(room,guest).hit,ids.length===1)
    assert.equal(predictionView(room,other).hit,ids.length===2)
  }
})

test('拆弹只选仍有队员在场的队伍，未提交者不看到别人猜了什么',()=>{
  const room=fixture('fuse')
  room.game.players.forEach((p,i)=>Object.assign(p,{team:i%2+1,alive:true,hand:['kit','scan']}))
  const other={id:'other'}
  assert.deepEqual(predictionView(room,guest),{options:[{id:'1',team:1},{id:'2',team:2}]})
  choose(room,'1')
  room.game.players[0].alive=false
  assert.equal(predictionView(room,other).options.length,2)
  room.game.players[2].alive=false
  assert.throws(()=>choose(room,'1',other),/仍在场/)
  assert.deepEqual(predictionView(room,other),{options:[{id:'2',team:2}]})
  Object.assign(room.game,{phase:'ended',winnerIds:['p1','p3']})
  assert.equal(predictionView(room,other),undefined)
  assert.equal(predictionView(room,guest).hit,false)
})

test('德州不能猜已弃牌玩家，边池获胜也算猜中，重进和本人身份检查不能绕过限制',()=>{
  const room=fixture('poker')
  room.game.players[0].folded=true
  assert.throws(()=>choose(room,'p0'),/仍在场/)
  assert.throws(()=>choose(room,'p1',{id:'new-id',uid:'userp0'}),/观战/)
  choose(room,'p2')
  assert.throws(()=>choose(room,'p3',{...guest,id:'another-seat'}),/一次/)
  Object.assign(room.game,{phase:'ended',winners:[{id:'p1',amount:99},{id:'p2',amount:10}]})
  assert.equal(predictionView(room,guest).hit,true)
})

test('单人陪练局无预测，超过当前回合截止时间也不能预测',()=>{
  const room=fixture('poker')
  room.game.deadline=100
  assert.throws(()=>choose(room,'p2'),/已更新/)
  room.match.uids=new Map([['p1','userp1']])
  assert.equal(predictionView(room,guest),undefined)
})
