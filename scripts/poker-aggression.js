// node scripts/poker-aggression.js [hands=300] [players=6]
// Matched deals, fixed 50 BB at the start of every trial. This isolates the
// bot's response, not the bankroll outcome of a continuous tournament.
import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import { act, create, START, view } from '../server/games/poker.js'
import { hasFullhouse, modelAction, pokerAction } from '../server/bots/poker.js'

const count=Number(process.argv[2]??300)
const n=Number(process.argv[3]??6)
assert.ok(Number.isInteger(count)&&count>0)
assert.ok(Number.isInteger(n)&&n>=2&&n<=9)
const players=Array.from({length:n},(_,i)=>({id:'p'+i,name:'席'+i,avatar:i%8}))
function rng(seed){
  let state=seed>>>0
  return ()=>{
    state=(Math.imul(state,1664525)+1013904223)>>>0
    return state/4294967296
  }
}
function deal(i,botLevel){
  const g=create(players,{handNumber:i+1,botLevel},0)
  const cards=[...'23456789TJQKA'].flatMap(r=>[...'shdc'].map(s=>r+s))
  const random=rng(Math.imul(i+1,0x9e3779b1))
  for(let k=cards.length-1;k>0;k--){
    const j=Math.floor(random()*(k+1))
    const tmp=cards[j];cards[j]=cards[k];cards[k]=tmp
  }
  for(const player of g.players)player.cards=[cards.pop(),cards.pop()]
  g.deck=cards
  return g
}
function run(label,botLevel,shoves,decide=pokerAction){
  let first=0,showdown=0,profit=0,wins=0
  const times=[]
  for(let i=0;i<count;i++){
    const g=deal(i,botLevel)
    const jammer=g.turnId
    act(g,jammer,{type:'allIn'},1)
    let step=0
    while(g.phase!=='ended'){
      const v=view(g,g.turnId)
      v.aggression=shoves?[{id:jammer,hands:shoves,shoves}]:[]
      assert.ok(v.players.every(p=>p.id===v.turnId||!p.cards.length))
      const random=rng(Math.imul((i+1)*16+step,0x85ebca6b))
      const at=performance.now()
      const decision=decide(v,g.turnId,random)
      times.push(performance.now()-at)
      if(step++===0 && decision.type!=='fold')first++
      act(g,g.turnId,decision,step+1)
      assert.ok(step<n)
    }
    const delta=g.players.find(p=>p.id===jammer).stack-START
    profit+=delta
    if(delta>0)wins++
    if(g.showdown)showdown++
    assert.equal(g.players.reduce((total,p)=>total+p.stack,0),START*n)
  }
  times.sort((a,b)=>a-b)
  return {
    '策略':label,'首位跟注':first,'至少一人跟注':showdown,
    '全下者盈利手数':wins,'全下者平均净分':+(profit/count).toFixed(2),
    '决策P95毫秒':+times[Math.ceil(times.length*.95)-1].toFixed(2)
  }
}
console.log(`${n} 人桌，${count} 组固定牌序，翻牌前首位推满 50 个大盲。每组测试独立重置筹码。`)
const rows=[]
if(n===6&&hasFullhouse())rows.push(run('原始模型','normal',0,modelAction))
rows.push(run('标准 · 首次','normal',0))
for(const [level,title] of [['easy','休闲'],['normal','标准'],['hard','高手']]){
  rows.push(run(title+' · 过去 12 手均全下',level,12))
}
console.table(rows)
