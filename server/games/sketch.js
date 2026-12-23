import {randomInt} from 'node:crypto'
import {requireValid} from '../room-protocol.js'
import {canAppend,undoInk} from './sketch-ink.js'
import {normalizeGuess,prompts} from './sketch-words.js'
import {examples} from '../bots/sketch.js'
import {hints,badges,hintMs} from './sketch-signals.js'

const retryAfter=new WeakMap()
const featuredInk=new WeakMap()
const budgets={choose:12000,draw:60000,result:8000}
const demoPool=prompts.filter(({word})=>examples[word])

function phase(g,next,now){
  g.phase=next
  g.deadline=next==='ended'?null:now+budgets[next]
  for(const p of g.players){
    p.done=next==='choose'?p.id!==g.turnId:next==='draw'?!!p.bot:next==='ended'||!!p.bot
    if(next==='choose'){
      p.solved=false
      p.order=0
      p.badge=null
      p.gain=0
      p.passed=false
    }
  }
}

function prepare(g,now){
  const artist=g.players[g.round++]
  const pool=(artist.bot?demoPool:prompts).filter(q=>!g.used.includes(q.word))
  const choices=[]
  while(choices.length<3)choices.push(pool.splice(randomInt(pool.length),1)[0])
  g.used.push(...choices.map(q=>q.word))
  Object.assign(g,{choices,turnId:artist.id,category:'',length:0,word:'',ink:'',rev:0,lastChunk:'',
    hint:null,badges:badges.map(()=>0)})
  phase(g,'choose',now)
}

export function create(roster,options={},now=Date.now()){
  requireValid(roster.length>=2&&roster.length<=12,'你画我猜需要 2–12 人')
  requireValid(roster.filter(p=>p.bot).length<=1,'最多添加一名示范画手')
  const players=roster.map(({id,name,avatar,bot})=>({id,name,avatar,bot,score:0,hits:0}))
  // In practice the human guesses an example first, then tries painting.
  if(players.some(p=>p.bot))players.sort((a,b)=>Number(!!b.bot)-Number(!!a.bot))
  const g={players,round:0,total:players.length,used:[],winnerIds:[],voided:false,
    solo:players.length===2&&!!players[0].bot}
  prepare(g,now)
  return g
}

function choose(g,index,now){
  const {category,word}=g.choices[index]
  Object.assign(g,{category,word,length:[...word].length})
  phase(g,'draw',now)
}

function advance(g,now){
  if(g.phase==='choose')choose(g,0,now)
  else if(g.phase==='draw')phase(g,'result',now)
  else if(g.round<g.total)prepare(g,now)
  else{
    const best=Math.max(...g.players.map(p=>p.score))
    g.voided=best===0
    g.winnerIds=g.players.filter(p=>!p.bot&&best>0&&p.score===best).map(p=>p.id)
    phase(g,'ended',now)
  }
}

function paint(g,action,now){
  if(action.type==='finish'){
    requireValid(g.solo,'请等待大家猜完')
    return advance(g,now)
  }
  requireValid(action.base===g.rev,'画板已更新，请重新落笔')
  if(action.type==='ink'){
    requireValid(canAppend(g.ink,action.chunk),'笔迹无效或画板已满')
    g.lastChunk=action.chunk
    g.ink+=action.chunk
  }else{
    requireValid(g.ink&&(action.type==='undo'||action.type==='clear'),'当前无法修改画板')
    g.ink=action.type==='undo'?undoInk(g.ink):''
    g.lastChunk=''
  }
  g.rev++
}

function guess(g,p,action,now){
  requireValid(!p.done,'本题已提交')
  if(action.type==='pass')p.passed=true
  else{
    requireValid(action.type==='guess'&&typeof action.text==='string'&&action.text.length<=24,'请输入答案')
    const text=normalizeGuess(action.text)
    requireValid(text&&[...text].length<=12,'请输入 1–12 字的答案')
    requireValid(g.ink,'等画手落笔再猜')
    requireValid(now>=(retryAfter.get(p)||0),'提交太快，请稍等一下')
    // Wrong answers are only acknowledged privately. Neither room snapshots,
    // screens nor any other player receive or store the text of guesses.
    const prompt=g.choices.find(q=>q.word===g.word)
    if(![prompt.word,...prompt.aliases].some(v=>normalizeGuess(v)===text)){
      retryAfter.set(p,now+750)
      requireValid(false,'还没猜中，换个答案试试')
    }
    p.order=1+g.players.filter(q=>q.solved).length
    p.gain=p.order===1?3:2
    p.score+=p.gain
    p.solved=true
    p.hits++
    const artist=g.players.find(q=>q.id===g.turnId)
    if(!artist.bot){artist.gain++;artist.score++}
  }
  p.done=true
  if(g.players.every(q=>q.id===g.turnId||q.done))advance(g,now)
}

function signal(g,p,index,now){
  requireValid(!g.solo&&p.id===g.turnId&&g.ink&&Number.isInteger(index)&&hints[index],'请画手落笔后选择提示')
  requireValid(!g.hint||now>=g.hint.until,'上一条提示还在展示中')
  g.hint={index,until:now+hintMs}
}

function rate(g,p,index){
  requireValid(g.ink&&!g.solo&&p.id!==g.turnId&&!p.bot&&!p.done&&p.badge==null,'每题只能给其他画手评一次')
  requireValid(Number.isInteger(index)&&badges[index],'请选择作品徽章')
  p.badge=index
  // A restored room may have started this round before badges existed.
  g.badges??=badges.map(()=>0)
  g.badges[index]++
  const votes=g.badges.reduce((sum,n)=>sum+n,0)
  // Keep just one public, already revealed sheet in this match. The recap
  // records only its round, artist and commendations. No word or strokes.
  if(!g.featured||votes>g.featured.votes){
    g.featured={round:g.round,artist:g.turnId,votes,badges:[...g.badges]}
    featuredInk.set(g,g.ink)
  }
}

export function act(g,id,action,now=Date.now()){
  const p=g.players.find(q=>q.id===id)
  requireValid(p&&g.phase!=='ended'&&now<g.deadline,'当前不能操作')
  requireValid(action?.round===g.round,'题目已更新')
  if(g.phase==='choose'){
    const {type,index}=action
    requireValid(p.id===g.turnId&&type==='choose'&&Number.isInteger(index)&&index>=0&&index<3,'请画手选择一个词')
    choose(g,index,now)
  }else if(g.phase==='draw'){
    if(action.type==='hint')signal(g,p,action.index,now)
    else if(p.id===g.turnId)paint(g,action,now)
    else guess(g,p,action,now)
  }else if(action.type==='badge'){
    rate(g,p,action.index)
  }else{
    requireValid(action.type==='result'&&!p.done,'已确认，请等待大家')
    p.done=true
    if(g.players.every(q=>q.done))advance(g,now)
  }
}

export function tick(g,now=Date.now()){
  if(g.phase==='ended'||now<g.deadline)return false
  advance(g,now)
  return true
}

export function view(g,id){
  const {round,total,phase,turnId,deadline,category,length,word,ink,rev,solo,voided}=g
  const mine=id===turnId
  const me=g.players.find(p=>p.id===id)
  const show=phase==='result'||phase==='ended'
  return {round,total,phase,turnId,deadline,category,length,ink,rev,solo,voided,
    players:g.players.map(({id,name,avatar,bot,done,score,hits,solved,gain,passed,order})=>
      ({id,name,avatar,bot,done,score,hits,solved,gain,passed,...(show&&order?{order}:{})})),
    ...(phase==='draw'&&g.hint?{hint:{...g.hint}}:{}),
    ...(phase==='result'&&ink&&!solo?{badges:g.badges?.slice()??badges.map(()=>0),myBadge:me?.badge??null}:{}),
    ...(phase==='ended'&&g.featured&&me?{featured:{...g.featured,badges:[...g.featured.badges],
      ink:featuredInk.get(g)??(g.round===g.featured.round?ink:'')}}:{}),
    winnerIds:[...g.winnerIds],
    ...(mine&&phase==='choose'?{choices:g.choices.map(({category,word})=>({category,word}))}:{}),
    ...(mine&&phase==='draw'||phase==='result'||phase==='ended'?{word}:{})}
}
