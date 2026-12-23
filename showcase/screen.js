import {examples} from '../server/bots/sketch.js'
import {laneLabel,laneValues} from '../server/games/tianji-rules.js'
import {$,start} from '../client/screen/board.js'

// Entirely fictional and self-contained. This entry point does not import
// the connection module or read a phone session, even on a shared browser.
const roster=['小橘','苏打','阿布','小满','黑芝麻','桃子','小北','汤圆','甜筒','奶盖','青豆','星星'].map((name,i)=>({
  id:String(i),name,avatar:[1,5,2,3,7,4,6,0][i%8],online:true,ready:true,seated:true,played:8,won:5-Math.floor(i/2)
}))
const highlights=[
  {gameId:'ddz',number:8,title:'炸出新高度',player:roster[0],text:'小橘连出两手炸弹，拿下了这一局！'},
  {gameId:'fuse',number:5,title:'及时救援',player:roster[1],text:'苏打拆掉了警报，救下了搭档小满。'},
  {gameId:'sync',number:3,title:'全桌同频',text:'六个人不约而同，选了同一个答案。'},
  {gameId:'poker',number:2,title:'全下反击',player:roster[3],text:'小满全下赢得 1,200 筹码。'}
]
const games={
  awards:['颁奖典礼',8], scores:['聚会积分榜',8],
  poker:['德州扑克',6,'turn',{pot:1260,board:['As','Jh','Tc','Ad'],dealerId:'2',currentBet:240,smallBlind:10,bigBlind:20}],
  ddz:['斗地主',3,'play',{landlordId:'0',baseScore:3,multiplier:4,
    lastAction:{id:'0',label:'顺子',cards:['♠','♥','♦','♣','♦','♠'].map((suit,i)=>({rank:i+7,suit}))}}],
  spy:['谁是卧底',9,'speak',{round:2,spyCount:2}],
  uno:['UNO',6,'penalty',{top:{color:'blue',value:'draw2'},direction:1,color:'blue',drawCount:4,deckCount:46}],
  fuse:['拆弹搭档',8,'rescue',{direction:1,rescuerId:'1',deckCount:21,danger:3,remaining:1}],
  sync:['默契大考验',6,'predict',{round:3,total:5,turnId:null,question:'如果明天突然放假，大家最想去哪儿？',
    options:['山里露营','海边度假','窝在家里','夜市扫街'],result:null}],
  dice:['吹牛骰子',4,'bid',{round:2,total:3,wild:true,bid:{id:'0',count:7,face:5}}],
  sketch:['你画我猜',6,'draw',{round:2,total:6,length:2,category:'自然',ink:examples['雪人'].slice(0,3).join(''),rev:3}],
  tianji:['田忌赛马',4,'arrange',{turnId:null,revealed:0,winnerIds:[]}],
  recap:['精彩回顾',6]
}

// Four fictional hands. Only revealed lanes are passed to the display.
const raceHands=[
  [['9c'],['Th','Qd'],['6s','7s','8s']],
  [['Ah'],['5d','4h'],['5s','6c','7d']],
  [['Kc'],['8h','4d'],['2d','2s','4s']],
  [['Js'],['Ac','7c'],['Ad','Td','3d']],
]
function raceFrame(room,step,opened=0,started=Date.now()){
  const ended=step===4,now=Date.now(),scored=opened===room.players.length
  const revealed=ended?3:Math.max(0,step-(scored?0:1))
  const phase=ended?'ended':!step?'arrange':scored?'scored':'show'
  const players=room.players.map((p,i)=>{
    const visible=phase==='show'&&(i+step)%room.players.length<opened?step:revealed
    const lanes=raceHands[i].slice(0,visible).map((cards,j)=>({
      cards,label:laneLabel(j,cards),won:j<revealed&&i===[1,0,0][j],
    }))
    const points=lanes.reduce((n,l,j)=>n+(l.won?laneValues[j]:0),0)
    return {...p,done:step>0||i!==1,lanes,points}
  })
  const clockMs=step?scored?850:10000:45000
  const game={...room.game,phase,revealed,laneValues,players,seq:step+1,
    clockMs,deadline:ended?null:scored?now+clockMs:started+(step?clockMs:17000),winnerIds:ended?['0']:[]}
  cheer.hidden=ended||step===0
  const festival=ended?{...room.festival,phase:'awards',completed:room.festival.round}:room.festival
  render({now,room:{...room,game,festival,partyCount:ended?room.partyCount+1:room.partyCount}})
  if(phase==='show')example=setTimeout(()=>raceFrame(room,step,opened+1,started),[720,430,310,690][opened])
  else if(!ended)example=setTimeout(()=>raceFrame(room,step+1),step?clockMs:2800)
}
const plan=['sync','spy','fuse','ddz','poker']
const ranking=[29,27,25,25,18,16,11,8].map((points,i)=>({
  ...roster[i],points,played:5,rank:i===3?3:i+1,last:[10,2,3,8,2,3,0,2][i]
}))
const awards=[
  {kind:'mvp',title:'全场 MVP',reason:'5 轮拿下 29 分，聚会总分第一',players:[ranking[0]]},
  {kind:'rescue',title:'最佳搭档',reason:'各为搭档拆弹 2 次，携手守住胜利',players:[ranking[1],ranking[3]]},
  {kind:'bombs',title:'爆破专家',reason:'斗地主累计打出 3 炸',players:[ranking[4]]},
  {kind:'attendance',title:'全勤之星',reason:'5 轮聚会，一场不落',players:ranking}
]
const render=start()
const select=document.createElement('select')
select.setAttribute('aria-label','选择演示场景')
for(const [key,[title]] of Object.entries(games))select.add(new Option(title,key))
const home=document.createElement('a')
home.href='../'
home.textContent='返回'
$('tools').prepend(select)
$('tools').append(home)
$('status').textContent='模拟演示'
const gift=document.createElement('button')
gift.textContent='送花'
gift.id='demoGift'
gift.title='模拟手机给牌桌上的朋友送花'
const cheer=document.createElement('button')
cheer.textContent='喝彩'
cheer.title='演示三位朋友给全桌加油'
select.after(gift,cheer)
let timer,example,serial=0
function diceFrame(room,opened=1,started=Date.now()){
  const dice=[[2,5,5,4,6],[3,1,4,6,3],[5,2,1,5,3],[3,1,5,6,4]]
  const now=Date.now(),done=opened===dice.length
  const players=room.game.players.map((p,i)=>[1,3,2,0].indexOf(i)>=opened?p:
    {...p,dice:dice[i],points:done?[2,-1,0,-1][i]:p.points})
  const game={...room.game,seq:1+opened,players,turnId:null,challengerId:'1',
    phase:done?'show':'uncup',clockMs:done?950:7000,deadline:done?now+950:started+7000,
    openCount:[0,1,3,6,8][opened],result:done?{winnerId:'0',loserId:'1',challengerId:'1',actual:8}:null}
  render({now,room:{...room,game}})
  example=setTimeout(done?show:()=>diceFrame(room,opened+1,started),done?950:940)
}
function show(){
  clearTimeout(timer)
  clearTimeout(example)
  const id=select.value
  const [,n,phase,state]=games[id]
  const players=roster.slice(0,n)
  const now=Date.now(),duration=24000
  const game=!state?null:{phase,turnId:'1',seq:1,deadline:now+duration,clockMs:duration,...state,
    players:players.map((p,i)=>({...p,points:[1,0,0,-1][i],score:i<2?2:0,hits:0,done:i!==1,count:[4,7,11,6,1,3][i%6],alive:i!==7,team:i%4+1,saves:0,
      stack:[1320,860,540,2450,330,770][i],lastAction:['加注 240','','跟注','弃牌','弃牌','跟注'][i],folded:id==='poker'&&(i===3||i===4)}))}
  const active=plan.includes(id)?plan:['sync','spy','fuse','ddz',id]
  const round=game?active.indexOf(id)+1:active.length
  const festival={plan:active,round,completed:game?round-1:round,mode:'league',phase:game?'live':'awards',
    skipped:[],ranking:game?[]:ranking,awards:game?[]:awards}
  const room={gameId:game?id:'poker',serial:++serial,partyCount:8,players,game,ranking:players,highlights,
    view:game?'table':id,festival}
  gift.hidden=!game
  cheer.hidden=!['poker','ddz','dice'].includes(id)
  cheer.onclick=()=>render({type:'screenReact',serial,kind:'cheer',id:'2',targetId:null,chorus:true,count:3})
  gift.onclick=()=>render({type:'screenReact',serial,kind:'flower',id:'0',targetId:String(n-1)})
  if(!game)return render({now,room})
  timer=setTimeout(show,duration)
  if(id==='tianji')return raceFrame(room,0)
  render({now,room})
  // Simulate only public state changes, using the same renderer as a live room.
  example=setTimeout(()=>{
    const next={...game,seq:2,players:game.players.map(p=>({...p}))}
    if(id==='poker')Object.assign(next.players[1],{allIn:true,stack:0})
    if(id==='poker')Object.assign(next,{turnId:'2',pot:2120,currentBet:860})
    if(id==='ddz'){
      next.lastAction={id:'1',label:'炸弹',cards:['♠','♥','♦','♣'].map(suit=>({rank:10,suit}))}
      next.multiplier=8
      next.players[1].count=3
      next.turnId='2'
    }
    if(id==='dice')return diceFrame(room)
    if(id==='sketch'){
      next.ink=examples['雪人'].join('')
      next.players[0].solved=true
      next.players[0].score+=2
    }
    if(id==='spy')Object.assign(next,{phase:'vote',turnId:null})
    if(id==='uno')Object.assign(next,{drawCount:6,turnId:'2'})
    if(id==='fuse'){next.players[1].saves=1;next.phase='route'}
    if(id==='sync')Object.assign(next,{phase:'result',result:{votes:6,counts:[1,3,2,0]}})
    render({now:Date.now(),room:{...room,game:next}})
  },5000)
}
select.onchange=()=>{render({room:null,now:Date.now()});show()}
show()
