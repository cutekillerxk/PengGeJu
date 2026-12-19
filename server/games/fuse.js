import {randomInt} from 'node:crypto'

const skills=['skip','reverse','shuffle','bottom','gift','double','scan']
const slots=['front','middle','back']
function check(ok,message){if(!ok)throw Error(message)}
function shuffle(a){
  for(let i=a.length-1;i>0;i--){const j=randomInt(i+1);[a[i],a[j]]=[a[j],a[i]]}
  return a
}
const seat=(s,id)=>s.players.find(p=>p.id===id)
const partner=(s,p)=>s.players.find(q=>q.team===p.team&&q.id!==p.id)
function nextSeat(s,p){
  const n=s.players.length,index=s.players.indexOf(p)
  for(let k=1;k<=n;k++){
    const next=s.players[(index+n+k*s.direction)%n]
    if(next.alive)return next
  }
}
function event(s,p,type,text,extra={}){
  s.lastEvent={id:p.id,type,text:p.name+' '+text,...extra}
  s.message=s.lastEvent.text
  s.seq++
}
function start(s,p,now,remaining=1){
  s.phase='play';s.turnId=s.drawId=p.id;s.deadline=now+20000
  s.remaining=remaining;s.toolsUsed=0;s.rescuerId=null;s.turn++
}
// A rescue can transfer the right to return a bomb, never the pending draw.
function finishDraw(s,now){
  const drawer=seat(s,s.drawId)
  if(drawer.alive&&s.remaining>1)return start(s,drawer,now,s.remaining-1)
  start(s,nextSeat(s,drawer),now)
}

export function create(players,{handNumber=1,botLevel='normal',teams,direction=1}={},now=Date.now()){
  const n=players.length,half=n/2
  check([4,6,8,10].includes(n)&&new Set(players.map(p=>p.id)).size===n,'需要 4、6、8 或 10 名不同的玩家')
  check(direction===1||direction===-1,'请选择顺时针或逆时针')
  check(Number.isSafeInteger(handNumber)&&handNumber>0,'局数无效')
  const pairs=Array.from({length:half},()=>[])
  players.forEach(({id,name,avatar,bot},i)=>{
    const team=teams==null?i%half+1:teams[id]
    check(Number.isInteger(team)&&team>=1&&team<=half&&pairs[team-1].length<2,'每队需要两名玩家')
    pairs[team-1].push({id,name,avatar,bot:!!bot,team,alive:true,saves:0,helps:0})
  })
  const seats=[...pairs.map(pair=>pair[0]),...pairs.map(pair=>pair[1])]
  const deck=shuffle(Array.from({length:5*n+3},(_,i)=>skills[i%skills.length]))
  for(const p of seats)p.hand=['kit','scan',deck.pop(),deck.pop()]
  deck.push(...Array(n-1).fill('alarm'),...Array(Math.floor(n/3)).fill('kit'))
  shuffle(deck)
  const first=seats[(handNumber-1)%n]
  const message=first.name+' 先抽牌，与你对坐的是队友'
  const s={players:seats,deck,botLevel,direction,handNumber,turn:0,seq:0,peek:{},winnerIds:[],
    message,lastEvent:{id:first.id,type:'deal',text:message},lastDraw:null}
  start(s,first,now)
  return s
}

function eliminate(s,p,now){
  p.alive=false;p.hand=[]
  s.rescuerId=null
  const teams=new Set(s.players.filter(q=>q.alive).map(q=>q.team))
  if(teams.size===1){
    s.phase='ended';s.turnId=s.drawId=null;s.deadline=null;s.remaining=0
    s.winnerIds=s.players.filter(q=>teams.has(q.team)).map(q=>q.id)
  }else finishDraw(s,now)
}
function spend(p,card){
  const i=p.hand.indexOf(card)
  check(i>=0,'你没有这张牌')
  p.hand.splice(i,1)
}
function defuse(s,p,now){
  spend(p,'kit');p.saves++
  s.phase='route';s.turnId=p.id;s.rescuerId=null;s.deadline=now+10000
}
function draw(s,p,type,now){
  const bottom=type==='bottom'
  const card=bottom?s.deck.pop():s.deck.shift()
  // Team scans cover the current prefix only. A bottom draw can overlap a
  // scan when there are three cards or fewer.
  for(const seen of Object.values(s.peek)){
    if(!bottom)seen.shift()
    else if(seen.length>s.deck.length)seen.pop()
  }
  const label=bottom?'从牌底抽到':'抽到'
  if(card!=='alarm'){
    p.hand.push(card)
    event(s,p,type,label+'一张牌')
    s.lastDraw={team:p.team,card,seq:s.seq}
    return finishDraw(s,now)
  }
  if(p.hand.includes('kit')){
    defuse(s,p,now)
    return event(s,p,type,label+'炸弹，已自动拆弹',{alarm:true})
  }
  const helper=partner(s,p)
  if(!helper.alive){
    event(s,p,type,label+'炸弹，已出局',{alarm:true})
    return eliminate(s,p,now)
  }
  // Give the same window regardless of the teammate's private cards.
  s.phase='rescue';s.rescuerId=helper.id;s.deadline=now+6000
  event(s,p,type,label+'炸弹，等待队友救援',{alarm:true})
}
function decline(s,p,now){
  const drawer=seat(s,s.drawId)
  event(s,p,'decline','未能救援，'+drawer.name+' 出局',{targetId:drawer.id})
  eliminate(s,drawer,now)
}
function route(s,p,slot,now){
  const index=slot==='front'?0:slot==='middle'?Math.ceil(s.deck.length/2):s.deck.length
  s.deck.splice(index,0,'alarm')
  s.peek={}
  event(s,p,'route','已秘密放回炸弹')
  finishDraw(s,now)
}

export function act(s,id,a,now=Date.now()){
  check(s.phase!=='ended'&&now<s.deadline,'本次操作已结束')
  check(a?.seq===s.seq,'牌局已更新')
  const p=seat(s,id)
  check(p?.alive,'观战中')
  const {type}=a
  if(s.phase==='rescue'){
    check(id===s.rescuerId,'等待队友救援')
    if(type==='decline')return decline(s,p,now)
    check(type==='rescue','请选择救援或放弃')
    const target=seat(s,s.drawId)
    defuse(s,p,now)
    p.helps++
    return event(s,p,type,'救下了 '+target.name,{targetId:target.id})
  }
  check(id===s.turnId,'请等待你的回合')
  if(s.phase==='route'){
    check(type==='route'&&slots.includes(a.slot),'请选择放回位置')
    return route(s,p,a.slot,now)
  }
  if(type==='draw')return draw(s,p,type,now)
  check(s.toolsUsed<2,'每次抽牌前最多使用两张技能牌')
  if(type==='scan'){
    spend(p,type)
    s.peek[p.team]=s.deck.slice(0,3)
    event(s,p,type,'查看了牌顶，情报已共享给队友')
  }else if(type==='shuffle'){
    spend(p,type)
    shuffle(s.deck);s.peek={}
    event(s,p,type,'洗了牌，原有情报已失效')
  }else if(type==='gift'){
    const target=partner(s,p)
    check(target.alive&&(a.targetId===undefined||a.targetId===target.id),'只能赠送给还在场的队友')
    check(p.hand.indexOf(a.card)>=0&&(a.card!==type||p.hand.indexOf(type)!==p.hand.lastIndexOf(type)),
      '除赠送牌外，请再选一张手牌')
    spend(p,type);spend(p,a.card)
    target.hand.push(a.card)
    event(s,p,type,'赠送给 '+target.name+' 一张牌',{targetId:target.id})
  }else if(type==='skip'||type==='reverse'){
    spend(p,type)
    if(type==='reverse')s.direction*=-1
    event(s,p,type,type==='skip'?'跳过了一次抽牌':'反转了方向，免抽一次')
    return finishDraw(s,now)
  }else if(type==='bottom'){
    spend(p,type)
    return draw(s,p,type,now)
  }else if(type==='double'){
    check(s.remaining===1,'还需抽两张，先完成一次抽牌')
    const target=nextSeat(s,p)
    spend(p,type)
    event(s,p,type,'让 '+target.name+' 连抽两张',{targetId:target.id})
    return start(s,target,now,2)
  }else throw Error('无效的操作')
  s.toolsUsed++
  s.deadline=Math.max(s.deadline,now+6000)
}

export function tick(s,now=Date.now()){
  if(s.phase==='ended'||now<s.deadline)return false
  if(s.phase==='rescue')decline(s,seat(s,s.rescuerId),now)
  else if(s.phase==='route')route(s,seat(s,s.turnId),slots[randomInt(slots.length)],now)
  else draw(s,seat(s,s.turnId),'draw',now)
  return true
}

export function view(s,id){
  const me=seat(s,id),mate=me&&partner(s,me)
  return {phase:s.phase,turnId:s.turnId,drawId:s.drawId,seq:s.seq,turn:s.turn,deadline:s.deadline,
    botLevel:s.botLevel,handNumber:s.handNumber,direction:s.direction,remaining:s.remaining,
    toolsUsed:s.toolsUsed,message:s.message,lastEvent:{...s.lastEvent},winnerIds:[...s.winnerIds],
    players:s.players.map(({hand,...p})=>({...p,count:hand.length})),
    deckCount:s.deck.length,danger:s.deck.filter(card=>card==='alarm').length,
    team:me?.team??null,partnerId:mate?.id??null,hand:me?[...me.hand]:[],partnerHand:mate?[...mate.hand]:[],
    peek:me?[...(s.peek[me.team]??[])]:[],
    drawn:me&&s.lastDraw?.team===me.team&&s.lastDraw.seq===s.seq?s.lastDraw.card:null,
    rescuerId:s.rescuerId,canRescue:!!(me&&s.phase==='rescue'&&id===s.rescuerId&&me.hand.includes('kit'))}
}
