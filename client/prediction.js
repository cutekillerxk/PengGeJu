import {ink,muted,white,yellow} from './draw.js'
import {teamNames} from './extras.js'

const label=pick=>pick.label||teamNames[pick.team-1]

export function predictionControls(ui,s,a,y,seatLabel){
  const {width:w,button}=ui
  const {prediction:p}=s.room
  const half=(w-18)/2
  button(seatLabel,3,y,p?half:w-9,42,()=>a.open('seating'),'#ccf3e8',{size:p?14:16})
  if(p)button(p.pick?'已猜 · '+label(p.pick):'猜谁会赢',half+12,y,half,42,()=>a.open('predict'),'#e6daff',{size:14})
  return y+52
}

export function predictionResult(ui,room,y){
  const p=room.prediction
  if(typeof p?.hit!=='boolean')return y
  const {width:w,box,text}=ui
  box(3,y,w-9,40,13,p.hit?'#baf3d9':'#e9e0ff',null)
  text((p.hit?'猜中了！':'这次没猜中')+'  ·  你选了'+label(p.pick),w/2,y+20,15,ink,800,'center',w-25)
  return y+50
}

export function predictionPanel(ui,s,a,w){
  const {room,modal:m}=s
  const {text,button}=ui
  const p=room.prediction
  const contest=room.festival?.phase==='live'
  const options=p?.options||[]
  const selected=options.find(o=>o.id===m.choice)
  const half=(w-42)/2
  const bottom=122+Math.ceil(options.length/2)*54
  if(!options.length)return {title:'我的预测',height:214,draw(){
    text(p?.pick?'我选了 '+label(p.pick):'本轮预测已结束',w/2,83,18,ink,800,'center',w-30)
    text(contest?'选项保密，猜中聚会积分 +1':'只对你可见，结果不计分',w/2,115,14,muted,600,'center')
    button('返回观战',18,149,w-36,44,a.close)
  }}
  return {title:'猜谁会赢',height:bottom+69,draw(){
    text(contest?'选项保密 · 猜中公开加 1 聚会分':'仅你可见 · 每局一次 · 不计分',w/2,72,14,ink,700,'center',w-24)
    const help=ENABLE_POKER&&room.gameId==='poker'?'分到任一底池即算猜中':
      typeof ENABLE_TIANJI!=='undefined'&&ENABLE_TIANJI&&room.gameId==='tianji'?'亮牌前选定 · 并列获胜也算猜中':'点选胜方，结算时揭晓'
    text(help,w/2,98,13,muted,600,'center',w-20)
    for(const [i,item] of options.entries()){
      button(label(item),16+(half+10)*(i%2),119+Math.floor(i/2)*54,half,42,
        ()=>{m.choice=item.id},item===selected?yellow:white,{size:15})
    }
    button('确认预测',16,bottom,w-32,44,()=>{
      a.send({type:'predict',choice:selected.id,serial:room.serial,decision:room.game.decision})
      a.close()
    },yellow,{disabled:!selected})
  }}
}
