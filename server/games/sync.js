import { randomInt } from 'node:crypto'
import { requireValid } from '../room-protocol.js'
import { rounds, defaults, readQuestions } from './sync-settings.js'
import { polls, people } from './sync-prompts.js'

const budgets={answer:25000,predict:15000,result:10000,ended:0}

export function applySyncSettings(room, {mode,anonymous,custom}) {
  const next={mode,anonymous,custom}
  try { readQuestions(next) } catch(error) { requireValid(false,error.message) }
  room.syncSettings=next
}

export function syncSettingsView(room,id) {
  const {anonymous,mode,custom}=room.syncSettings||defaults
  const count=custom.split(/\r?\n/).filter(line=>line.trim()).length
  return {anonymous,mode,count,...(id===room.hostId&&!room.game?{custom}:{})}
}

function prepare(players,settings) {
  const selected=readQuestions(settings)
  const named=settings.mode==='people'
  const pool=(named?people:polls).filter(line=>!selected.some(q=>
    q.question.normalize('NFKC')===line.split('|')[0].normalize('NFKC')))
  while(selected.length<rounds) {
    const [raw]=pool.splice(randomInt(pool.length),1)
    const [question,...options]=raw.split('|')
    selected.push({question,options})
  }
  if (named) for (const q of selected) q.options=players.map(p=>p.name)
  return selected
}

function phase(g,next,now) {
  g.phase=next
  g.deadline=next==='ended'?null:now+budgets[next]
  for(const p of g.players) {
    if(next==='answer') p.answer=p.guess=null
    // An abstention is never replaced by a vote. Only participants predict.
    p.done=next==='ended'||(next==='predict'&&p.answer===null)
  }
}

export function create(roster,settings={},now=Date.now()) {
  requireValid(roster.length>=3&&roster.length<=12,'默契大考验需要 3–12 人')
  const config={...defaults,...settings}
  const players=roster.map(({id,name,avatar,bot})=>({id,name,avatar,bot,hits:0,attempts:0}))
  const g={mode:config.mode,anonymous:config.anonymous,players,round:1,total:rounds,
    questions:prepare(players,config),result:null,winnerIds:[],voided:false,
    // Matching pairs / all possible pairs, summed over valid questions.
    matched:0,pairs:0}
  phase(g,'answer',now)
  return g
}

const pairCount=n=>n*(n-1)/2

function tally(g,now) {
  const counts=g.questions[g.round-1].options.map(()=>0)
  let votes=0
  for(const p of g.players) if(p.answer!==null){counts[p.answer]++;votes++}
  const top=Math.max(...counts)
  const leading=[]
  // A lone answer does not constitute a table or a scoreable question.
  if(votes>=2){
    for(let i=0;i<counts.length;i++) if(counts[i]===top)leading.push(i)
    g.matched+=counts.reduce((sum,n)=>sum+pairCount(n),0)
    g.pairs+=pairCount(votes)
    for(const p of g.players) if(p.guess!==null){
      p.attempts++
      if(leading.includes(p.guess))p.hits++
    }
  }else counts.fill(0)
  g.result={votes,counts,leading}
  phase(g,'result',now)
}

function advance(g,now) {
  if(g.phase==='answer'){
    if(g.players.filter(p=>p.answer!==null).length<2)tally(g,now)
    else phase(g,'predict',now)
  }else if(g.phase==='predict')tally(g,now)
  else if(g.phase==='result'){
    if(g.round===g.total){
      const best=Math.max(...g.players.map(p=>p.hits))
      g.voided=!g.players.some(p=>p.attempts>0)
      g.winnerIds=g.players.filter(p=>best>0&&p.hits===best).map(p=>p.id)
      phase(g,'ended',now)
    }else{
      g.round++
      g.result=null
      phase(g,'answer',now)
    }
  }
}

export function act(g,id,action,now=Date.now()) {
  const p=g.players.find(p=>p.id===id)
  requireValid(p&&g.phase!=='ended'&&now<g.deadline,'当前不能操作')
  requireValid(!p.done,'已经提交，请等待其他人')
  requireValid(action?.type===g.phase&&action.round===g.round,'题目已更新')
  if(g.phase!=='result') {
    const {index}=action
    requireValid(Number.isInteger(index)&&index>=0&&index<g.questions[g.round-1].options.length,'请选择本题提供的选项')
    p[g.phase==='answer'?'answer':'guess']=index
  }
  p.done=true
  if(g.players.every(q=>q.done))advance(g,now)
}

export function tick(g,now=Date.now()) {
  if(g.phase==='ended'||now<g.deadline)return false
  advance(g,now)
  return true
}

export function view(g,id) {
  const {phase,deadline,round,total,anonymous,mode,result,winnerIds,voided}=g
  const q=g.questions[round-1]
  const me=g.players.find(p=>p.id===id)
  const attributed=!anonymous&&result?.votes>=2
  const players=g.players.map(({id,name,avatar,bot,hits,attempts,done,answer})=>({
    id,name,avatar,bot,hits,attempts,done,...(attributed?{answer}:{})
  }))
  return {phase,deadline,round,total,anonymous,mode,players,voided,question:q.question,
    options:[...q.options],winnerIds:[...winnerIds],botLevel:g.botLevel,
    ...(me?{mine:{answer:me.answer,guess:me.guess}}:{}),
    ...(result?{result:{votes:result.votes,counts:[...result.counts],leading:[...result.leading]}}:{}),
    ...(phase==='ended'?{agreement:g.pairs?Math.round(g.matched/g.pairs*100):null}:{})}
}
