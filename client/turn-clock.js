import {owesAction} from './feedback.js'
import {ink,white} from './draw.js'

// The deadline determines eligibility. The duration is only a scale for the
// bar, including actual extra seconds and any cap imposed by a timed round.
function task(id,g){
  if((typeof ENABLE_TIANJI==='undefined'||ENABLE_TIANJI)&&id==='tianji'){
    if(g.phase==='show')return [10,'点「开！」亮出本道','后自动开牌','本道已自动开牌']
    if(g.phase==='scored')return [1,'本道得分','后继续','']
    return [45,'排好六张牌','后自动锁定','已按当前排法锁定']
  }
  if((typeof ENABLE_DICE==='undefined'||ENABLE_DICE)&&id==='dice'){
    if(g.phase==='uncup')return [7,'打开你的骰盅','后自动开盅','已自动开盅']
    if(g.phase==='show')return [1,'查看开盅结果','后进入下轮','']
    return [20,g.bid?'加叫或开盅':'轮到你起叫',g.bid?'后自动开盅':'后自动起叫',g.bid?'已自动开盅':'已自动起叫']
  }
  if((typeof ENABLE_SKETCH==='undefined'||ENABLE_SKETCH)&&id==='sketch'){
    if(g.phase==='choose')return [12,'选一个词来画','后自动选词','已自动选词']
    if(g.phase==='draw')return [60,'画画或猜词','后揭晓答案','本题时间到']
    return [8,'查看本题得分','后继续','']
  }
  if((typeof ENABLE_SYNC==='undefined'||ENABLE_SYNC)&&id==='sync'){
    if(g.phase==='answer')return [25,'选出你的答案','后本题弃权','超时，本题弃权']
    if(g.phase==='predict')return [15,'猜全桌票数最高的选项','后放弃预测','超时，本题未预测']
    return [10,'等待本题结束','后继续','']
  }
  if((typeof ENABLE_FUSE==='undefined'||ENABLE_FUSE)&&id==='fuse'){
    if(g.phase==='rescue')return [6,'救援搭档','后搭档出局','未救援，搭档出局']
    if(g.phase==='route')return [10,'选择放回位置','后随机放回','已随机放回']
    return [20,g.remaining>1?'先抽第 1 张':'使用技能或抽牌','后自动抽牌','已自动抽牌']
  }
  if((typeof ENABLE_UNO==='undefined'||ENABLE_UNO)&&id==='uno'){
    if(g.phase==='uno')return [2,'',g.canCatch?'内可抓漏报':'内可补报 UNO','补报窗口结束']
    if(g.phase==='drawn')return [5,'出牌或保留','后自动保留','已保留手牌']
    if(g.phase==='color')return [5,'选择颜色','后随机选色','已随机选色']
    if(g.phase==='penalty')return [8,'回应罚摸','后接受罚摸','已接受罚摸']
    return [15,'出牌或摸牌','后自动出牌或摸牌','已自动出牌']
  }
  if((typeof ENABLE_POKER==='undefined'||ENABLE_POKER)&&id==='poker'){
    const free=g.legal?.check
    return free?[30,'过牌或加注','后自动过牌','已自动过牌']:
      [30,'跟注需 '+(g.legal?.call??0),'后自动弃牌','已自动弃牌']
  }
  if((typeof ENABLE_DDZ==='undefined'||ENABLE_DDZ)&&id==='ddz'){
    if(g.phase==='bid')return [45,'轮到你叫分','后自动不叫','已自动不叫']
    return g.lead?[45,'跟牌或不出','后自动不出','已自动不出']:
      [45,'轮到你出牌','后出最小单牌','已出最小单牌']
  }
  if(g.phase==='reveal')return [45,'查看并确认词语','后开始发言','看词时间到']
  if(g.phase==='vote')return [g.tiebreak||g.retry?20:30,'选择并确认投票','后结束投票','本轮投票结束']
  return [g.spoken?4:g.tiebreak?20:40,'描述你的词语','后结束发言','发言时间到']
}

export function turnClock(id,g,me,now){
  if(!g?.deadline||g.phase==='ended'||g.phase==='runout')return null
  const seat=g.players.find(p=>p.id===me)
  const optional=!!(seat&&g.canCatch)
  const due=!!seat&&!!owesAction(g,me)
  const active=due||optional
  const actor=g.phase==='rescue'?g.rescuerId:g.turnId
  const [normal,label,ending,done]=task(id,g)
  const ms=Math.max(0,g.deadline-now),seconds=Math.ceil(ms/1000)
  const duration=g.clockMs||normal*1000
  const capped=g.roundEnd!=null&&g.deadline>=g.roundEnd
  const short=duration<=8000
  const hot=seconds<=3
  const warn=short||seconds<=Math.min(10,Math.ceil(duration/3000))
  const extra=g.canExtend&&due&&ms>0&&ms<=10000&&!capped?
    Math.min(15,Math.ceil(((g.roundEnd??Infinity)-g.deadline)/1000)):0
  const key=[id,g.match,g.handNumber,g.phase,actor,g.turn??g.decision??g.seq,g.retry].join('/')
  return {id,key,actor,due,optional,active,seconds,ms,duration,ratio:Math.min(1,ms/duration),
    label,ending:capped?'后整局结算':ending,done:capped?'时间到，整局结算':done,
    hot,warn,extra,short,deadline:g.deadline,phase:g.phase}
}

export function timeoutText(id,old,next,me){
  if(!next?.expired||old?.match!==next.match||old?.decision+1!==next.decision)return ''
  const prev=turnClock(id,old,me,old.deadline)
  if(!prev?.due)return ''
  if(next.endReason==='time')return '时间到，整局结算'
  if(next.lastEvent?.type==='draw'&&next.lastEvent.alarm)return '自动抽到炸弹'
  if((typeof ENABLE_UNO==='undefined'||ENABLE_UNO)&&id==='uno'&&old.phase==='play'&&next.lastEvent?.type==='draw')return '已自动摸牌'
  return prev.done
}

// One update produces at most one cue even if a phone slept through several
// boundaries. A new deadline changes the warning budget, not the turn owner.
export function clockCue(state,c,silent=false){
  if(!c?.active){state.key=null;return null}
  const n=c.seconds
  const fresh=state.key!==c.key
  const changed=fresh||state.deadline!==c.deadline
  const before=changed?n:state.remaining
  state.key=c.key
  state.remaining=Math.min(n,before)
  state.deadline=c.deadline
  if(silent||!n)return null
  if(fresh){
    if(c.optional)return {sound:'flip'}
    if(c.phase==='rescue')return {sound:'rescue',buzz:[36,85,36]}
    if((typeof ENABLE_UNO==='undefined'||ENABLE_UNO)&&c.phase==='uno')return {sound:'urgent',buzz:42}
    return {buzz:24}
  }
  if(c.optional||n>=before)return null
  if(n<=3)return {sound:'tick',buzz:before>3?40:0}
  if(!c.short&&before>5&&n<=5)return {sound:'urgent'}
  return null
}

export function clockFrame(ui,s){
  const room=s.room
  ui.clock=turnClock(room?.gameId,room?.game,s.session?.id,ui.now)
  ui.clockRect=null
  ui.actionClock=(x,y,w,h,options={})=>{
    if(ui.clock?.active)ui.clockRect={x:x+ui.ox,y:y+ui.oy,w,h,...options}
  }
}

function colors(c,dark){
  if(dark)return c.hot?'#ffb5a5':c.warn?'#ffd05b':'#a1f3d7'
  return c.hot?'#b22334':c.warn?'#995000':'#503994'
}

// A compact copy for a scrolled-away control area or an open dialog.
export function miniClock(ui,x,y,w=98){
  const c=ui.clock
  if(!c?.active)return
  const fg=c.hot?'#a7192b':ink
  ui.box(x,y-14,w,28,14,c.hot?'#ffded9':c.warn?'#ffe8b0':'#ece7ff',null)
  const what=c.optional?'可响应':c.phase==='rescue'?'救搭档':'轮到你'
  ui.text(what+' '+c.seconds+' 秒',x+w/2,y,13,fg,800,'center',w-7)
  const bar=(w-22)*c.ratio
  if(bar>0)ui.box(x+11,y+11,bar,3,2,colors(c,false),null)
}

export function seatClock(ui,me){
  const c=ui.clock
  if(!c||!c.actor||c.actor===me||!c.ratio||(typeof ENABLE_DDZ==='undefined'||ENABLE_DDZ)&&c.id==='ddz')return
  const seat=ui.seats.get(c.actor)
  if(!seat)return
  const {x,y,r}=seat,{ctx}=ui
  const ring=(color,width)=>{
    ctx.beginPath()
    ctx.arc(x,y,r+3.2,-Math.PI/2,Math.PI*(2*c.ratio-.5))
    ctx.strokeStyle=color
    ctx.lineWidth=width
    ctx.stroke()
  }
  ctx.save()
  ctx.lineCap='round'
  ring('#28224a90',4.3)
  ring('#ffd24d',2.6)
  ctx.restore()
}

// Draw last so a flight, team message or reaction cannot cover the clock.
// All coordinates are now screen-relative, including the scroll offset.
export function drawClock(ui,s,a){
  const c=ui.clock
  if(!c?.active||s.modal)return ''
  const rect=ui.clockRect
  const message=c.seconds===0?'正在同步…':c.hot||c.phase==='rescue'||c.duration<=5000?
    c.ending:rect?.label||c.label
  const spoken=c.seconds+' 秒'+message
  if(!rect||rect.y<ui.safeTop||rect.y+rect.h>ui.safeBottom){
    const margin=(ui.screenWidth-ui.width)/2
    const px=margin>=112?Math.floor(margin-106):Math.round((ui.screenWidth-100)/2)
    miniClock(ui,px,ui.safeTop+21,100)
    return spoken
  }
  const {x,y,w,h,dark=false}=rect
  const fg=colors(c,dark)
  const track=dark?'#ffffff42':'#ded8cf'
  const high=Math.min(5,Math.max(3,h-33))
  const cy=y+(h-high)/2
  const reserve=c.extra?70:0
  const pulse=c.hot&&!ui.reducedMotion&&c.ms>0?Math.sin(Math.PI*(1-c.ms%1000/1000)):0
  const font=Math.min(h-high-2,25)+pulse*2
  const right=x+w
  const clockWidth=c.seconds>9?53:40
  const surface=c.hot?(dark?'#633444':'#ffe4dc'):c.warn?(dark?'#584932':'#fff0c9'):dark?'#104c43':'#fffaf0'
  ui.box(x,y,w,h,Math.min(9,h/4),surface,null)
  ui.text(c.seconds,x+clockWidth-19,cy,font,fg,900,'right')
  ui.text('秒',x+clockWidth-16,cy+3,13,fg,800)
  const copy=ui.extendedKey===c.key&&ui.extendedUntil>Date.now()&&!c.hot&&c.extra===0?'加时成功':message
  ui.text(copy,x+clockWidth+6,cy,14,c.hot||c.warn?fg:dark?white:ink,800,'left',w-clockWidth-10-reserve)
  ui.box(x,y+h-high,w,high,high/2,track,null)
  const ratio=ui.reducedMotion?Math.min(1,c.seconds*1000/c.duration):c.ratio
  if(ratio>0)ui.box(x,y+h-high,Math.max(1,w*ratio),high,high/2,fg,null)
  if(c.extra){
    const label='加时 '+c.extra+' 秒'
    const bh=Math.min(h-high-2,28)
    ui.box(right-64,cy-bh/2,63,bh,12,ui.down===label?'#ffcf62':'#ffe39b',null)
    ui.text('+'+c.extra+' 秒',right-32,cy,14,'#713b00',800,'center')
    ui.hit(label,right-68,y,68,h,()=>a.send({type:'extend',deadline:c.deadline}))
  }
  return spoken
}
