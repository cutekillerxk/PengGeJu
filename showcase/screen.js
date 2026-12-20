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
  poker:['德州扑克',6,'turn',{pot:1260,board:['As','Jh','Tc','Ad'],dealerId:'2',currentBet:240,smallBlind:10,bigBlind:20}],
  ddz:['斗地主',3,'play',{landlordId:'0',baseScore:3,multiplier:4,
    lastAction:{id:'0',label:'顺子',cards:['♠','♥','♦','♣','♦','♠'].map((suit,i)=>({rank:i+7,suit}))}}],
  spy:['谁是卧底',9,'speak',{round:2,spyCount:2}],
  uno:['UNO',6,'penalty',{top:{color:'blue',value:'draw2'},direction:1,color:'blue',drawCount:4,deckCount:46}],
  fuse:['拆弹搭档',8,'rescue',{direction:1,rescuerId:'1',deckCount:21,danger:3,remaining:1}],
  sync:['默契大考验',6,'result',{round:3,total:5,turnId:null,question:'如果明天突然放假，大家最想去哪儿？',
    options:['山里露营','海边度假','窝在家里','夜市扫街'],result:{counts:[1,3,2,0]}}],
  recap:['精彩回顾',6]
}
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
let timer
function show(){
  clearTimeout(timer)
  const id=select.value
  const [,n,phase,state]=games[id]
  const players=roster.slice(0,n)
  const now=Date.now(),duration=24000
  const game=!state?null:{phase,turnId:'1',deadline:now+duration,clockMs:duration,...state,
    players:players.map((p,i)=>({...p,count:[4,7,11,6,1,3][i%6],alive:i!==7,team:i%4+1,
      stack:[1320,860,540,2450,330,770][i],lastAction:['加注 240','','跟注','弃牌','弃牌','跟注'][i],folded:id==='poker'&&(i===3||i===4)}))}
  render({now,room:{gameId:id,partyCount:8,players,game,ranking:players,highlights,recap:id==='recap'}})
  if(game)timer=setTimeout(show,duration)
}
select.onchange=show
show()
