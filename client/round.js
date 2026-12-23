import {ink,muted,white,yellow} from './draw.js'
import {reactionCooldown} from '../server/reaction-types.js'

// Read the hand roster, not next round's seating. A spectator may still have
// a change from their previous hand. A void hand also leaves that row intact.
export function roundSummary(room,id){
  const {game,players}=room
  const mine=players.find(p=>p.id===id)
  const seated=game.players.some(p=>p.id===id)
  const ids=game.voided?[]:game.winnerIds??game.winners?.map(p=>p.id)??[]
  const winners=game.players.filter(p=>ids.includes(p.id))
  const recipients=players.filter(p=>ids.includes(p.id)&&p.id!==id&&p.online&&!p.bot)
  return {
    winners,recipients,seated,
    change:seated&&!game.voided&&!room.settling?mine?.change:null,
    total:!room.settling&&(seated||mine?.played)?mine?.score:null
  }
}

// Keep the sign and all digits even on a small phone after a long series.
function points(ui,label,value,x,cy,width){
  const {text,ctx}=ui
  const score=Number.isFinite(value)?(value>0?'+':'')+value:'—'
  const color=value>0?'#087456':value<0?'#b62d4a':ink
  ctx.font='bold 18px "PingFang SC", "Microsoft YaHei", sans-serif'
  const size=18*Math.min(1,(width-5)/ctx.measureText(score).width)
  text(score,x,cy+8,size,color,900,'center')
  text(label,x,cy-10,11,muted,700,'center')
}

export const roundHeight=62

export function roundStrip(ui,s,a,y,w){
  const {box,text,icon,avatar,line,hit}=ui
  const {room,session}=s
  const {winners,recipients,seated,change,total}=roundSummary(room,session.id)
  const many=winners.length>1,first=winners[0]
  const cy=y+25,cell=Math.min(118,Math.floor(w*.225)),split=w-2*cell-10
  const race=(typeof ENABLE_TIANJI==='undefined'||ENABLE_TIANJI)&&room.gameId==='tianji'
  const multiPot=!!room.game.winners&&many
  const title=many?winners.length+(multiPot?' 人分池':' 人获胜'):
    first?first.name:room.game.voided?'本局不计分':race?'本局平手':'无人获胜'
  const cheer=recipients.length&&!room.settling&&!s.offline&&!s.quiet&&ui.allowReact&&a.cheer
  // A shared win gets a table-wide cheer. Never silently choose the first
  // person in a team or tie as a recipient.
  const target=many?null:recipients[0]?.id
  const action=many?'一起喝彩':'为赢家喝彩'
  const cooling=Date.now()-(s.lastReaction??0)<reactionCooldown
  const label=cheer?(cooling?'稍等一下':action):!first?'再接再厉':
    winners.some(p=>p.id===session.id)?'你赢啦！':'本局赢家'
  if(ui.themeCloth)ui.themeCloth(3,y,w-9,50,14,true)
  else box(3,y,w-9,50,14,ink,null)
  const pair=many&&split>=174
  const x=pair?70:53
  if(first){
    if(pair)avatar(winners[1].avatar,46,cy+1,30,'happy',winners[1].id)
    avatar(first.avatar,29,cy+1,32,'happy',first.id)
    icon('spark',17,cy-13,15,yellow)
  }else icon('people',28,cy,24,white)
  text(title,x,cy-9,14,white,850,'left',split-x-7)
  if(cheer){
    const width=Math.min(split-x-6,90)
    const active=ui.down===action
    box(x-2,cy+1+(active?1:0),width,18,9,cooling?'#c5f5df':yellow,null)
    text(label,x-2+width/2,cy+10+(active?1:0),12,ink,800,'center',width-4)
    if(!cooling)hit(action,3,y,split-3,50,()=>a.cheer(target))
  }else text(label,x,cy+10,12,'#ffebac',700,'left',split-x-6)
  box(split,y+4,cell*2,42,11,ui.surface?.paper||white,null)
  if(room.settling){
    text('正在保存战绩…',split+cell,cy,14,ink,800,'center')
    return y+roundHeight
  }
  line([split+cell,cy-12,split+cell,cy+12],'#15193327',1.3)
  points(ui,seated?race?'本局胜场':'本局得分':'本局观战',change,split+cell*.5,cy,cell)
  points(ui,race?'本桌胜场':'本桌累计',total,split+cell*1.5,cy,cell)
  hit('查看本桌累计',split,y,cell*2,50,()=>a.open('scores'))
  return y+roundHeight
}

// The host only waits for people actually seated and connected. A full
// practice table shouldn't look like several friends are still getting ready.
export function readyStrip(ui,online,me,host,missing,shortage,y){
  const {width:w,box,icon,text}=ui
  const people=online.filter(p=>!p.bot)
  const pending=people.filter(p=>!p.ready)
  const done=people.length-pending.length
  const ready=!missing&&!pending.length
  const color=ready?'#0b745a':ink
  const waiting=pending.length===1?'等 '+pending[0].name+' 准备':'等 '+pending.length+' 位朋友准备'
  const message=missing||(ready?host?'全员就绪':'就绪，等房主开局':
    me?.seated&&!me.ready?pending.length===1?'就等你啦':'准备好就点下方':waiting)
  if(ready){
    ui.dot(14,y+11,9,'#158165')
    icon('check',14,y+11,13,white)
  }else icon(missing?'people':'time',14,y+11,19,muted)
  text(message,30,y+11,14,color,800,'left',w-146)
  const count=shortage?online.length:done
  const total=shortage?online.length+shortage:people.length
  if(total){
    const label=shortage?'已上桌':online.length===people.length?'已准备':'真人就绪'
    text(label+' '+count+'/'+total,w-6,y+10,13,color,700,'right')
    const gap=3,cell=(w-9+gap)/total
    for(let i=0;i<total;i++)box(4+i*cell,y+25,cell-gap,4,2,i<count?'#169b7b':'#15193321',null)
  }
  return y+37
}
