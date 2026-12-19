// Usage: node scripts/ddz-difficulty.js 300
// Compare all three policies on the same deals and rotate the reference
// player across seats. This measures a fixed bot's wins, not human win rates.
import assert from 'node:assert/strict'
import * as ddz from '../server/games/ddz.js'
import {chooseDdzAction,useDdzModel} from '../server/bots/ddz.js'
import {requestDouzero,startDouzero,stopDouzero} from '../server/bots/douzero.js'

const deals=Number(process.argv[2]??300)
assert.ok(Number.isInteger(deals)&&deals>0&&deals<=10000,'请传入 1–10000 之间的牌局数量')
if(!await startDouzero())throw Error('请先安装 DouZero 模型并启用 DDZ_MODEL')
const policies=['easy','normal','hard'].map(level=>({level,wins:[0,0,0],rules:0,models:0,finishes:0}))
const seats=['A','B','C'].map(id=>({id,name:id,bot:true}))
const bySeat=[0,0,0]
try{
  for(let i=0;i<deals;i++){
    const first=ddz.create(seats,{},0)
    // Isolate play strength from the randomness of bidding and redeals.
    ddz.act(first,first.turnId,{type:'bid',score:3,seq:first.seq},0)
    const role=i%3
    const landlord=first.players.findIndex(p=>p.id===first.landlordId)
    const reference=first.players[(landlord+role)%3].id
    bySeat[role]++
    for(const policy of policies){
      const game=structuredClone(first)
      game.botLevel=policy.level
      for(let step=0;game.phase!=='ended';step++){
        assert.ok(step<165)
        const id=game.turnId
        let action
        if(id===reference){
          // Keep the ordinary deterministic rules path on every deal.
          action=chooseDdzAction({...ddz.view(game,id),botLevel:'normal'},id,()=>.99)
        }else if(useDdzModel(policy.level)){
          action=await requestDouzero(ddz.botView(game,id),id)
          assert.ok(action,'模型未按时返回有效动作')
          if(action.source==='finish')policy.finishes++
          else policy.models++
        }else{
          action=chooseDdzAction(ddz.view(game,id),id)
          policy.rules++
        }
        ddz.act(game,id,action,step)
      }
      if(game.winnerIds.includes(reference))policy.wins[role]++
      assert.equal(game.players.reduce((n,p)=>n+p.delta,0),0)
    }
  }
  console.log(JSON.stringify({deals,games:deals*3,seats:['landlord','down','up'],bySeat,
    referenceResults:policies.map(p=>({...p,winRate:p.wins.reduce((n,k)=>n+k,0)/deals}))}))
}finally{
  stopDouzero()
}
