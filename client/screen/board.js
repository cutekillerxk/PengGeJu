import {drawInk} from '../sketch-ink.js'
import {hints} from '../../server/games/sketch-signals.js'
import {appendInk} from '../live-ink.js'
import {cup,die} from '../dice-art.js'
import {$,draw,el,portrait} from './draw.js'
import {standings,ceremony,ceremonyPages,modeName,planned,stageText,stepText} from './festival.js'
import {screenEffects} from './effects.js'
import {face,pile,colorName} from '../uno-cards.js'
import {gameSpecs} from '../../server/game-specs.js'

export {$}
const titles=Object.fromEntries(gameSpecs.map(g=>[g.id,g.title]))
const phases={choose:'选词',draw:'画猜中',show:'开盅',preflop:'翻牌前',flop:'翻牌',turn:'转牌',river:'河牌',runout:'全下比牌',bid:'叫分',play:'出牌',
  reveal:'看词',speak:'发言',vote:'投票',answer:'选答案',predict:'猜多数',result:'本题揭晓',
  route:'放回警报',rescue:'搭档救援',drawn:'摸牌',color:'选色',penalty:'罚摸',uno:'报 UNO',ended:'本局结束'}
const suitIcons={h:'♥',s:'♠',d:'♦',c:'♣'}
const lanes=['前道 · 高牌','中道 · 十点半','后道 · 炸金花']
const ranks={11:'J',12:'Q',13:'K',14:'A',15:'2',16:'小王',17:'大王',T:'10'}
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
    node.style.animationDelay='calc(var(--elapsed, 0ms) + '+(i*32)+'ms)'
    row.append(node)
  }
  return row
}
function badge(game,id,p){
  const end=game.phase==='ended'
  if(id==='tianji'){
    if(game.phase==='arrange')return p.done?'已锁定':'排牌中'
    const status=end?game.winnerIds.includes(p.id)?'获胜':'':
      game.phase==='show'?p.lanes.length>game.revealed?'已开':'待开':
      p.lanes[game.revealed-1]?.won?'本道胜出':''
    return p.points+' 分'+(status?' · '+status:'')
  }
  if(id==='poker'){
    const extra=p.folded?'弃牌':p.allIn?'全下':p.lastAction||''
    return extra?p.stack+' · '+extra:p.stack+' 筹码'
  }
  if(id==='spy')return !p.alive?'已出局':game.phase==='reveal'?(p.confirmed?'看过了':'看词中'):
    game.phase==='vote'?(p.voted?'已投票':'思考中'):game.turnId===p.id?'正在发言':'在场'
  if(id==='dice')return p.points+' 分'+(game.result?.winnerId===p.id?' · 本轮胜':'')
  if(id==='sketch')return p.score+' 分 · '+(end?'猜中 '+p.hits+' 题':p.order?'第 '+p.order+' 个猜中':p.solved?'猜中了':p.id===game.turnId?'画手':'猜词')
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
  const mood=offline||p.folded||p.alive===false?'down':p.allIn?'shades':active?'focus':p.ready||p.done?'happy':undefined
  const node=el('seat'+(active?' active':'')+(!active&&(p.folded||p.alive===false||offline)?' dim':''),portrait(p,mood),info)
  node.dataset.seat=p.id
  if(game&&room.gameId==='poker'){
    if(game.dealerId===p.id)node.append(el('dealer','D'))
    if(p.shownCard)node.append(el('shown',pip(p.shownCard).join('')))
  }
  return node
}
const metric=(name,value)=>el('metric',el('small',name),el('number',value))
function paintSheet(canvas,ink){
  if(!canvas)return
  const ctx=canvas.getContext('2d')
  ctx.fillStyle='#fff'
  ctx.fillRect(0,0,canvas.width,canvas.height)
  drawInk(ctx,ink,0,0,canvas.width,canvas.height)
}

// In "show", revealed counts the lanes already scored. In "scored", the
// lane just completed is still on the table for the score animation.
const currentLane=g=>g.phase==='show'?g.revealed:g.revealed-1
function race(g){
  const name=(p,max)=>{
    const chars=[...p.name]
    const tag=el('name',chars.length>max?chars.slice(0,max-2).join('')+'…'+chars.at(-1):p.name)
    tag.title=p.name
    return tag
  }
  if(g.voided)return el('middle',el('prompt','本局已中止'))
  if(g.phase==='arrange'){
    return el('middle',el('race-start',...lanes.map((name,i)=>
      el('race-slot',cards([],i+1),el('hint',name),el('race-value',g.laneValues[i]+' 分')))),
      el('hint','排好 6 张牌，锁定后在手机上逐道开牌'))
  }
  if(g.phase==='ended'){
    const row=(...cols)=>el('race-line',...cols)
    const hand=lane=>el('race-result'+(lane.won?' best':''),...lane.cards.map(c=>{
      const [rank,suit]=pip(c)
      return el('race-pip'+(suit==='♥'||suit==='♦'?' red':''),rank+suit)
    }))
    return el('middle race-grid'+(g.players.length>5?' compact':''),
      row(...['玩家',...['高牌','十点半','炸金花'].map((name,i)=>name+' · '+g.laneValues[i]+'分'),'总分'].map(name=>el('race-heading',name))),
      ...g.players.map(p=>row(name(p,6),...p.lanes.map(hand),el('race-total',p.points))))
  }
  // Columns mirror the left and right rails. Only the latest public lane
  // turns over. Keep the earlier wins in the running totals on each rail.
  const index=currentLane(g)
  const layout=g.players.length>4?' compact':g.players.length===2?' duel':''
  const grid=el('middle race-open'+layout,...g.players.map(p=>{
    const lane=p.lanes[index]
    const row=el('race-pair'+(lane?.won?' best':lane?'':' pending'),name(p,3),cards(lane?.cards||[],index+1),
      el('race-label',lane?.label||'待开',lane?.won?el('race-plus','+'+g.laneValues[index]):null))
    row.dataset.player=p.id
    return row
  }))
  grid.dataset.lane=index
  grid.style.setProperty('--rows',Math.ceil(g.players.length/2))
  return grid
}

function raceProgress(g){
  if(g.phase==='arrange')return '已锁定　'+g.players.filter(p=>p.done).length+' / '+g.players.length
  if(g.phase==='show'){
    const opened=g.players.filter(p=>p.lanes.length>g.revealed).length
    return '手机点「开！」　'+opened+' / '+g.players.length+' 已开'
  }
  const current=g.players.map(p=>p.lanes[g.revealed-1])
  const n=current.filter(l=>l.won).length
  if(!n)return current.every(l=>l.label==='爆牌')?'全桌爆牌 · 不计分':'全桌平手 · 不计分'
  return n+' 人胜出　·　'+(n>1?'各':'')+'加 '+g.laneValues[g.revealed-1]+' 分'
}

function center(room){
  const game=room.game
  const id=room.gameId
  const who=pid=>game.players.find(p=>p.id===pid)?.name||''
  if(!game){
    const next=room.next
    if(next?.open)return el('middle',el('prompt','下一局玩什么？'),el('options'+(next.choices.length>6?' many':''),
      ...next.choices.map(c=>el('choice',titles[c.id],el('votes',c.votes+' 票')))),el('hint',next.voted+' / '+next.online+' 人已投票'))
    const players=room.players.filter(p=>p.seated!==false)
    const plannedRound=planned(room.festival)&&room.festival.phase==='ready'
    return el('middle',portrait(),el('prompt',plannedRound?'第 '+room.festival.round+' 轮准备中':'等朋友到齐'),el('hint',players.length+' 人入座 · 请在手机上准备'))
  }
  const g=game, dir=g.direction===-1?'逆时针':'顺时针'
  if(id==='tianji')return race(g)
  if(id==='sketch'){
    if(g.phase==='choose')return el('middle',portrait(game.players.find(p=>p.id===g.turnId),'focus'),
      el('prompt','画手正在选词'),el('hint','准备好，看看谁先猜中'))
    const canvas=document.createElement('canvas')
    canvas.width=1024
    canvas.height=768
    canvas.id='public-sheet'
    paintSheet(canvas,g.ink)
    const clue=g.word?'答案 · '+g.word:[g.category,g.length+' 个字'].join(' · ')
    const label=el('hint',clue+'　'+g.players.filter(p=>p.solved).length+' 人猜中'+(g.badgeCount?'　'+g.badgeCount+' 枚徽章':''))
    if(g.hint){
      const note=document.createElement('span')
      note.id='artist-note'
      note.textContent='　画手说「'+hints[g.hint.index]+'」'
      label.append(note)
    }
    return el('middle sketch-stage',canvas,label)
  }
  if(id==='dice'){
    const {bid,result}=g
    const opening=g.phase==='uncup'
    if(!bid)return el('middle',el('prompt','准备起叫'),el('hint','每人 5 颗 · 1 点可作万能'))
    const canvas=draw(document.createElement('canvas'),106,106,ui=>die(ui,53,53,68,bid.face,{angle:-.09}))
    const summary=result?'实有 '+result.actual+' 颗 · '+who(result.winnerId)+' 赢得本轮':
      opening?who(g.challengerId)+' 开盅 · '+(g.wild?'1 点万能':'1 只算 1'):
      who(bid.id)+' 叫了 '+bid.count+' 颗 '+bid.face+' 点'
    const detail=result||opening?el('cup-row',...g.players.map(p=>{
      const row=draw(document.createElement('canvas'),114,28,ui=>!p.dice?cup(ui,57,14,24,0,0):p.dice.forEach((value,i)=>
        die(ui,12+i*22.5,13,18,value,{flat:true,selected:value===bid.face||value===1&&g.wild})))
      return el('cup-info',el('cup-name',p.name),row)
    })):el('hint',g.wild?'1 点可作万能 · 加叫或开盅':'已叫过 1 点 · 只数本点')
    return el('middle'+(result||opening?' opened':''),el('hint',summary),
      el('pot dice-bid',canvas,el('pot-num',opening?'已中 '+g.openCount+' / '+bid.count+' 颗':'× '+bid.count)),detail)
  }
  if(id==='poker'){
    const hint=g.phase==='runout'?'全下比牌　·　在局玩家可开'+(g.board.length===4?'河牌':g.board.length?'转牌':'翻牌'):
      '盲注 '+g.smallBlind+' / '+g.bigBlind+'　·　本轮下注 '+g.currentBet
    const board=el('middle',el('pot',el('chip','★'),'底池',el('pot-num',g.pot)),
      cards(g.board,5),el('hint',hint))
    return board
  }
  if(id==='ddz'){
    const a=g.lead||g.lastAction
    return el('middle',g.phase==='bid'?el('pot','当前最高',el('pot-num',g.highBid+' 分')):
      el('pot','底分 '+g.baseScore,el('pot-num','× '+g.multiplier)),
      a?.cards?.length?cards(a.cards):cards(g.bottom||[],3),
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
  const turn=ended||g?.phase==='result'?null:g?.phase==='rescue'?g.rescuerId:g?.turnId
  const player=ps.find(p=>p.id===turn)
  const left=el('side left'),right=el('side right')
  ps.forEach((p,i)=>(i<Math.ceil(ps.length/2)?left:right).append(seat(room,p,turn)))
  const phase=!g?'候场':id==='tianji'&&!ended?g.phase==='arrange'?'排牌中':
    lanes[currentLane(g)]+'　'+g.laneValues[currentLane(g)]+' 分':
    id==='dice'&&g.phase==='uncup'?'开盅中':id==='dice'&&g.phase==='bid'?'叫点':phases[g.phase]||'进行中'
  const sub=id==='dice'&&g?'第 '+g.round+' / '+g.total+' 轮':(id==='sync'||id==='sketch')&&g?'第 '+g.round+' / '+g.total+' 题':g?'第 '+(room.partyCount+(ended?0:1)||1)+' 局':'已玩 '+room.partyCount+' 局'
  const top=el('heading',el('subject',titles[id]),el('phase',phase),el('sub',sub))
  const bottom=el('focus')
  if(ended){
    const names=ps.filter(p=>g.winnerIds?.includes(p.id)).map(p=>p.name)
    const outcome=id==='spy'&&g.winner?(g.winner==='spy'?'卧底获胜':'平民获胜'):
      id==='tianji'&&!g.voided&&!names.length?'全桌同分 · 平局':
      id==='tianji'&&names.length>2?names.length+' 人并列获胜':
      names.length?'获胜　'+names.join('、'):id==='sync'&&g.agreement!=null?'默契度 '+g.agreement+'%':'本局结束'
    bottom.append(el('focus-text',outcome))
  }else if(!g)bottom.append(el('focus-text',room.next?.open?'手机投票中':'等待房主开局'))
  else{
    const text=id==='tianji'?raceProgress(g):player?(id==='spy'?'请发言':g.phase==='rescue'?'等待救援':'轮到')+'　'+player.name:
      id==='dice'&&g.phase==='uncup'?'已开　'+ps.filter(p=>p.dice).length+' / '+ps.length+' 盅':
      id==='sync'&&g.phase!=='result'?'已提交　'+ps.filter(p=>p.done).length+' / '+ps.length:phase
    bottom.append(el('focus-text',text))
    if(g.deadline&&g.phase!=='scored')bottom.append(clock())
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
  const effects=screenEffects()
  let room,skew=0,index=0,last='',nextAt=0,view='',frames=[],pages=0
  function tick(){
    const clock=$('clock'), g=room?.game
    if(g?.hint&&room.gameId==='sketch'&&g.hint.until<=Date.now()+skew)$('artist-note')?.remove()
    if(!clock||!g)return
    const end=Math.min(g.deadline,g.roundEnd||Infinity)
    const ms=Math.max(0,end-Date.now()-skew)
    const seconds=Math.ceil(ms/1000)
    const shown=seconds+'s'
    if(clock.firstChild.textContent!==shown)clock.firstChild.textContent=shown
    clock.classList.toggle('hurry',ms<=(room.gameId==='tianji'&&g.phase==='show'?3000:5000))
    clock.style.setProperty('--sweep',Math.min(1,ms/(g.clockMs||30000))*360+'deg')
  }
  function render(){
    const board=$('board')
    const next=view==='scores'?standings(room.festival,index):view==='awards'?ceremony(room.festival,frames,index):
      view==='recap'?recap(room,index):table(room.next?.open?{...room,game:null}:room)
    // Existing community cards stay on the felt when only a bet changes.
    // Animate newly turned cards once and never replay a whole board on a heartbeat.
    if(view==='table'&&room.gameId==='poker'&&board.dataset.round===String(room.serial)){
      const prev=board.querySelectorAll('.card')
      next.querySelectorAll('.card').forEach((card,i)=>{
        if(prev[i]?.textContent===card.textContent)card.classList.add('settled')
      })
    }
    if(view==='table'&&room.gameId==='tianji'){
      const old=board.querySelector('.race-open'),grid=next.querySelector('.race-open')
      if(old&&grid&&board.dataset.round===String(room.serial)&&old.dataset.lane===grid.dataset.lane){
        // Friends often flip almost together. Keep each flip on its own
        // timeline instead of restarting it with the next player's packet.
        const previous=new Map([...old.children].map(row=>[row.dataset.player,row]))
        for(const row of grid.children){
          const before=previous.get(row.dataset.player)
          if(!before||row.classList.contains('pending'))continue
          if(before.classList.contains('pending')){
            row.dataset.flipped=performance.now()
            row.classList.add('flipping')
          }else if(before.dataset.flipped){
            const age=performance.now()-Number(before.dataset.flipped)
            if(age<540){
              row.dataset.flipped=before.dataset.flipped
              row.classList.add('flipping')
              row.style.setProperty('--elapsed',-age+'ms')
            }
          }
          if(row.classList.contains('best')&&!before.classList.contains('best'))row.classList.add('scoring')
        }
      }
    }
    board.dataset.round=String(room.serial)
    board.replaceChildren(next)
    if(view==='awards'&&frames.length)effects.salute()
    tick()
  }
  function footer(){
    const f=room.festival,h=room.highlights[index]
    const number=pages>1?(index+1)+' / '+pages:''
    let tag,body,pager
    if(view==='awards'){
      tag='今晚荣誉'
      body=pages>1?'为获奖的朋友鼓掌！下一幕自动揭晓。':'感谢每一位参与的朋友！'
      pager=number
    }else if(view==='scores'){
      tag='聚会积分'
      body='绿色为最近一轮加分，箭头表示名次升降，同分并列。'
      pager=number||stepText(f,titles)
    }else if(view==='recap'){
      tag='今晚留念'
      body='房间菜单 → 聚会战报 → 精彩回顾，在手机上保存纪念海报'
      pager='自动轮播'
    }else if(planned(f)){
      tag=modeName(f)
      const next=f.plan[f.round]
      const lead=f.ranking[0]
      body=stageText(f)+'　·　'+stepText(f,titles)
      if(f.phase==='live'&&next)body+='　→　下一轮 '+titles[next]
      pager=lead?'最高 '+lead.points+' 分':'已完成 '+f.completed+' 轮'
    }else{
      tag=h?'精彩回顾':'同桌提示'
      body=h?'第 '+h.number+' 局 · '+h.title+'　'+h.text:'只看公开信息，手牌和身份留在手机上。'
      pager='已玩 '+room.partyCount+' 局'
    }
    $('tag').textContent=tag
    $('ticker').textContent=body
    $('pager').textContent=pager
    $('advance').hidden=view==='table'||pages<2
  }
  function advance(){
    if(!room||pages<2)return
    index=(index+1)%pages
    if(view!=='table'){
      effects.clear()
      render()
    }
    footer()
    nextAt=Date.now()+8000
  }
  $('advance').onclick=advance
  setInterval(()=>{
    if(!room)return
    if(Date.now()>=nextAt)advance()
    tick()
  },120)
  return msg=>{
    if(msg.type==='screenReact')return effects.react(room,msg)
    if(msg.type==='sketchInk'){
      if(appendInk(room,msg))paintSheet($('public-sheet'),room.game.ink)
      return
    }
    const {room:next,now}=msg
    skew=now-Date.now()
    const prev=room,oldView=view
    room=next
    $('board').hidden=!room
    $('motion').hidden=!room
    if(!room){
      effects.clear()
      $('advance').hidden=true
      $('board').replaceChildren()
      $('tag').textContent='只读观战'
      $('ticker').textContent='大屏不占座。每个人只在自己的手机上看手牌和身份。'
      $('pager').textContent=''
      frames=[]
      view=last=''
      return
    }
    view=room.view||(room.recap?'recap':'table')
    if(!room.festival&&(view==='scores'||view==='awards'))view='table'
    frames=view==='awards'?ceremonyPages(room.festival):[]
    pages=view==='awards'?frames.length:view==='scores'?Math.ceil(room.festival.ranking.length/6):
      view==='table'&&planned(room.festival)?1:room.highlights.length
    const changed=!prev||oldView!==view||prev.partyCount!==room.partyCount||index>=pages
    if(changed){index=0;nextAt=Date.now()+8000}
    if(oldView!==view||prev?.serial!==room.serial||prev?.gameId!==room.gameId)effects.clear()
    // A spectator joining in the middle of an award must not restart it.
    const key=JSON.stringify(view==='awards'||view==='scores'?[view,room.festival]:room)
    if(key!==last){
      render()
      footer()
      if(view==='table'&&oldView==='table')effects.change(prev,room)
    }
    last=key
    tick()
  }
}
