import {painter} from '../draw.js'
import {face,pile,colorName} from '../uno-cards.js'
import {gameSpecs} from '../../server/game-specs.js'

export const $=id=>document.getElementById(id)
const titles=Object.fromEntries(gameSpecs.map(g=>[g.id,g.title]))
const phases={preflop:'翻牌前',flop:'翻牌',turn:'转牌',river:'河牌',bid:'叫分',play:'出牌',
  reveal:'看词',speak:'发言',vote:'投票',answer:'选答案',predict:'猜多数',result:'本题揭晓',
  route:'放回警报',rescue:'搭档救援',drawn:'摸牌',color:'选色',penalty:'罚摸',uno:'报 UNO',ended:'本局结束'}
const suitIcons={h:'♥',s:'♠',d:'♦',c:'♣'}
const ranks={11:'J',12:'Q',13:'K',14:'A',15:'2',16:'小王',17:'大王',T:'10'}
function el(className,...items){
  const node=document.createElement('div')
  node.className=className
  node.append(...items.filter(x=>x!=null))
  return node
}
function draw(canvas,w,h,paint){
  canvas.width=w*3
  canvas.height=h*3
  const ctx=canvas.getContext('2d')
  ctx.scale(3,3)
  paint(painter(ctx,{}))
  return canvas
}
function portrait(p){
  const canvas=document.createElement('canvas')
  canvas.className='portrait'
  return draw(canvas,80,80,ui=>p?ui.avatar(p.avatar||0,40,40,79):ui.logo(40,40,68))
}
function pip(card){
  const rank=card.rank??card[0], suit=card.suit??suitIcons[card[1]]??''
  return [ranks[rank]||rank,suit]
}
function cards(list,slots){
  const row=el('cards'+(list.length>6?' packed':''))
  const total=Math.max(slots||0,list.length)
  if(total>6)row.style.setProperty('--stride',Math.min(3.3,40/(total-1))+'rem')
  for(let i=0;i<total;i++){
    const card=list[i]
    if(!card){row.append(el('card blank','✦'));continue}
    const [rank,suit]=pip(card)
    const red=suit==='♥'||suit==='♦'||rank==='大王'
    const node=el('card'+(red?' red':''),el('pip',rank),el('suit',suit||'★'))
    node.style.animationDelay=(i*32)+'ms'
    row.append(node)
  }
  return row
}
function badge(game,id,p){
  const end=game.phase==='ended'
  if(id==='poker'){
    const extra=p.folded?'弃牌':p.allIn?'全下':p.lastAction||''
    return extra?p.stack+' · '+extra:p.stack+' 筹码'
  }
  if(id==='spy')return !p.alive?'已出局':game.phase==='reveal'?(p.confirmed?'看过了':'看词中'):
    game.phase==='vote'?(p.voted?'已投票':'思考中'):game.turnId===p.id?'正在发言':'在场'
  if(id==='sync')return end?'猜中 '+p.hits+' 题':game.phase==='result'?'已揭晓':p.done?'已提交':'思考中'
  if(id==='fuse')return p.team+' 队 · '+(!p.alive?'已出局':p.count+' 张')
  if(id==='ddz')return game.phase==='bid'?(p.bid==null?'等待叫分':p.bid?p.bid+' 分':'不叫'):
    (p.id===game.landlordId?'地主':'农民')+' · '+p.count+' 张'
  return end&&p.rank?'第 '+p.rank+' 名':p.count===1?'剩 1 张！':p.count+' 张'
}
function seat(room,p,turn){
  const game=room.game
  const member=room.players.find(q=>q.id===p.id)
  const offline=member?.online===false&&!p.bot
  const meta=game?badge(game,room.gameId,p):p.id===room.hostId?'房主':p.ready?'已准备':p.seated!==false?'等准备':'观战'
  const info=el('info',el('name',p.name),el('meta',offline?'已离线':meta))
  const active=p.id===turn
  const node=el('seat'+(active?' active':'')+(!active&&(p.folded||p.alive===false||offline)?' dim':''),portrait(p),info)
  if(game&&room.gameId==='poker'){
    if(game.dealerId===p.id)node.append(el('dealer','D'))
    if(p.shownCard)node.append(el('shown',pip(p.shownCard).join('')))
  }
  return node
}
const metric=(name,value)=>el('metric',el('small',name),el('number',value))
function center(room){
  const game=room.game
  const id=room.gameId
  const who=pid=>game.players.find(p=>p.id===pid)?.name||''
  if(!game){
    const next=room.next
    if(next?.open)return el('middle',el('prompt','下一局玩什么？'),el('options',
      ...next.choices.map(c=>el('choice',titles[c.id],el('votes',c.votes+' 票')))),el('hint',next.voted+' / '+next.online+' 人已投票'))
    const players=room.players.filter(p=>p.seated!==false)
    return el('middle',portrait(),el('prompt','等朋友到齐'),el('hint',players.length+' 人入座 · 请在手机上准备'))
  }
  const g=game, dir=g.direction===-1?'逆时针':'顺时针'
  if(id==='poker'){
    const board=el('middle',el('pot',el('chip','★'),'底池',el('pot-num',g.pot)),
      cards(g.board,5),el('hint','盲注 '+g.smallBlind+' / '+g.bigBlind+'　·　本轮下注 '+g.currentBet))
    return board
  }
  if(id==='ddz'){
    const a=g.lead||g.lastAction
    return el('middle',g.phase==='bid'?metric('当前最高',g.highBid+' 分'):
      el('pot','底分 '+g.baseScore,el('pot-num','× '+g.multiplier)),
      cards(a?.cards?.length?a.cards:g.bottom||[],3),
      el('hint',g.phase==='bid'?'等待地主揭晓':a?.cards?.length?who(a.id)+'　'+a.label+(g.lead&&!g.lastAction?.cards.length?'　·　上家不出':''):'地主底牌'))
  }
  if(id==='uno'){
    const canvas=draw(document.createElement('canvas'),215,138,ui=>{
      pile(ui,14,13,75,109,g.deckCount)
      if(g.top)face(ui,g.top,113,6,88,123)
    })
    return el('middle',el('uno',canvas),el('hint',dir+'　·　'+colorName(g.color)+(g.drawCount?'　·　待摸 '+g.drawCount+' 张':'')))
  }
  if(id==='fuse')return el('middle',el('metrics',metric('牌堆剩余',g.deckCount),metric('警报',g.danger)),
    el('hint',g.phase==='rescue'?'等待搭档救援':dir+'　·　还需抽 '+g.remaining+' 张'))
  if(id==='sync'){
    const opts=el('options'+(g.options.length>6?' many':''))
    g.options.forEach((text,i)=>{
      const count=g.result?.counts?.[i]
      const top=count>0&&count===Math.max(...g.result.counts)
      opts.append(el('choice'+(top?' best':''),el('letter',String.fromCharCode(65+i)),el('answer',text),
        count!=null?el('votes',count+' 票'):null))
    })
    return el('middle',el('question',g.question),opts)
  }
  const alive=g.players.filter(p=>p.alive)
  const count=g.phase==='reveal'?alive.filter(p=>p.confirmed).length:g.phase==='vote'?alive.filter(p=>p.voted).length:null
  return el('middle',el('prompt',g.tiebreak?'平票加赛':'第 '+g.round+' 轮'),
    count!=null?metric(g.phase==='vote'?'已投票':'已确认',count+' / '+alive.length):
      el('speaker',...Array.from({length:13},(_,i)=>{const line=el('bar');line.style.animationDelay=-i*.21+'s';return line})),
    el('hint','场上 '+alive.length+' 人　·　开局 '+g.spyCount+' 名卧底'))
}
function clock(){
  const node=el('clock',el('seconds'))
  node.id='clock'
  return node
}
function table(room){
  const g=room.game, id=room.gameId
  const ps=g?.players??room.players.filter(p=>p.seated!==false).slice(0,12)
  const ended=g?.phase==='ended'
  const turn=ended?null:g?.phase==='rescue'?g.rescuerId:g?.turnId
  const player=ps.find(p=>p.id===turn)
  const left=el('side left'),right=el('side right')
  ps.forEach((p,i)=>(i<Math.ceil(ps.length/2)?left:right).append(seat(room,p,turn)))
  const phase=!g?'候场':phases[g.phase]||'进行中'
  const sub=id==='sync'&&g?'第 '+g.round+' / '+g.total+' 题':g?'第 '+(room.partyCount+(ended?0:1)||1)+' 局':'已玩 '+room.partyCount+' 局'
  const top=el('heading',el('subject',titles[id]),el('phase',phase),el('sub',sub))
  const bottom=el('focus')
  if(ended){
    const names=ps.filter(p=>g.winnerIds?.includes(p.id)).map(p=>p.name)
    const outcome=id==='spy'&&g.winner?(g.winner==='spy'?'卧底获胜':'平民获胜'):names.length?'获胜　'+names.join('、'):id==='sync'&&g.agreement!=null?'默契度 '+g.agreement+'%':'本局结束'
    bottom.append(el('focus-text',outcome))
  }else if(!g)bottom.append(el('focus-text',room.next?.open?'手机投票中':'等待房主开局'))
  else{
    const text=player?(id==='spy'?'请发言':g.phase==='rescue'?'等待救援':'轮到')+'　'+player.name:
      id==='sync'&&g.phase!=='result'?'已提交　'+ps.filter(p=>p.done).length+' / '+ps.length:phase
    bottom.append(el('focus-text',text))
    if(g.deadline)bottom.append(clock())
  }
  return el('arena'+(ps.length>8?' crowded':''),el('felt'),left,
    el('field',top,center(room),bottom),right)
}
function recap(room,i){
  const items=room.highlights
  const h=items[i]
  const list=el('ranking',el('rank-label','今晚战绩　·　'+room.partyCount+' 局'))
  room.ranking.slice(0,6).forEach((p,j)=>list.append(el('rank-row',el('rank',j+1),
    portrait(p),el('name',p.name),el('won',p.won+' 胜'))))
  if(room.rankingExcludesSpy)list.append(el('hint','大屏个人榜不含卧底局'))
  else if(!room.ranking.length)list.append(el('hint','完成一局后，看看谁先上榜'))
  const card=el('poster',el('stamp','✦　精彩回顾　✦'),el('medal',portrait(h?.player)),
    el('laurel',h?h.title:'今晚的聚会'),el('story',h?h.text:'完成游戏后，精彩时刻会在这里轮播。'),
    el('source',h?'第 '+h.number+' 局　·　'+titles[h.gameId]+'　　 '+(i%items.length+1)+' / '+items.length:'碰个局'))
  return el('reel',card,list)
}

// All inputs come from the public projection. Never interpolate names or
// prompts into markup. The same renderer drives the disconnected Pages demo.
export function start(){
  draw($('logo'),70,70,ui=>ui.logo(35,36,57))
  const full=$('full')
  full.hidden=!document.fullscreenEnabled
  full.onclick=async()=>{
    try{
      if(document.fullscreenElement)await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    }catch{full.hidden=true}
  }
  document.addEventListener('fullscreenchange',()=>full.textContent=document.fullscreenElement?'退出全屏':'⛶ 全屏')
  let room,skew=0,index=0,last='',nextAt=0
  function tick(){
    const clock=$('clock'), g=room?.game
    if(!clock||!g)return
    const end=Math.min(g.deadline,g.roundEnd||Infinity)
    const ms=Math.max(0,end-Date.now()-skew)
    const seconds=Math.ceil(ms/1000)
    const shown=seconds+'s'
    if(clock.firstChild.textContent!==shown)clock.firstChild.textContent=shown
    clock.classList.toggle('hurry',ms<=5000)
    clock.style.setProperty('--sweep',Math.min(1,ms/(g.clockMs||30000))*360+'deg')
  }
  function render(){
    const board=$('board')
    const next=room.recap?recap(room,index):table(room.next?.open?{...room,game:null}:room)
    // Existing community cards stay on the felt when only a bet changes.
    // Animate newly turned cards once and never replay a whole board on a heartbeat.
    if(!room.recap&&room.gameId==='poker'&&board.dataset.round===String(room.serial)){
      const prev=board.querySelectorAll('.card')
      next.querySelectorAll('.card').forEach((card,i)=>{
        if(prev[i]?.textContent===card.textContent)card.classList.add('settled')
      })
    }
    board.dataset.round=String(room.serial)
    board.replaceChildren(next)
    tick()
  }
  function rotate(){
    const moments=room.highlights
    const h=moments[index]
    $('tag').textContent=room.recap?'今晚留念':h?'精彩回顾':'同桌提示'
    $('ticker').textContent=room.recap?'房间菜单 → 聚会战报 → 精彩回顾，在手机上保存纪念海报':
      h?'第 '+h.number+' 局 · '+h.title+'　'+h.text:'只看公开信息，手牌和身份留在手机上。'
    $('pager').textContent=room.recap?'自动轮播':'已玩 '+room.partyCount+' 局'
    nextAt=Date.now()+8000
  }
  setInterval(()=>{
    if(!room)return
    if(Date.now()>=nextAt&&room.highlights.length>1){
      index=(index+1)%room.highlights.length
      if(room.recap)render()
      rotate()
    }
    tick()
  },120)
  return ({room:next,now})=>{
    skew=now-Date.now()
    const changed=!room||room.recap!==next?.recap||room.partyCount!==next?.partyCount
    room=next
    $('board').hidden=!room
    if(!room){
      $('board').replaceChildren()
      $('tag').textContent='只读观战'
      $('ticker').textContent='大屏不占座。每个人只在自己的手机上看手牌和身份。'
      $('pager').textContent=''
      last=''
      return
    }
    const key=JSON.stringify(room)
    if(changed){index=0;rotate()}
    if(key!==last)render()
    last=key
    tick()
  }
}
