import { ink, muted, yellow, white } from './draw.js'
import { gameById } from './catalog.js'

const themes=[
  ['free','自由娱乐','随时换游戏，也可以请大家投票'],
  ['warmup','快速暖场','优先推荐耗时较短、可立即凑桌的玩法'],
  ['everyone','全员参与','优先让想玩的朋友一起上桌'],
  ['league','竞技之夜','本房纯真人局按胜局数、胜率排位'],
  ['random','随机开局','优先从全员能玩的游戏里随机抽取']
]
const name=mode=>themes.find(([id])=>id===mode)?.[1]||'自由娱乐'
const title=id=>gameById[id]?.title
const accent='#6945ba'
const lilac='#ede6ff'

function description(c){
  const seats=c.people+' 人'+(c.bots?' + '+c.bots+' 机':'')
  if(!c.people)return '请安排朋友上桌'
  if(c.need)return seats+' · 还差 '+c.need+' 人'
  if(c.wait)return seats+' · '+c.wait+' 排队'
  return seats+(c.all?'同玩':'上桌')
}

function sortedChoices(next,current){
  const cost=c=>{
    const minutes=String(gameById[c.id].time).split('–').map(Number)
    const time=minutes.reduce((sum,x)=>sum+x,0)/minutes.length||10
    const ready=c.viable?0:1000
    const all=c.all?0:1
    const repeat=c.id===current?1:0
    if(next.mode==='warmup')return ready+time*10+all*2+repeat
    if(next.mode==='everyone')return ready+all*100-c.people*2+repeat
    return ready+all*10+repeat
  }
  return next.choices.filter(c=>gameById[c.id]).sort((a,b)=>cost(a)-cost(b))
}

export function nextPanel(ui,s,a,w){
  const {room,session,modal:m}=s
  const {box,text,hit,art,button,icon}=ui
  const host=room.hostId===session.id
  const next=room.next
  const left=15,width=w-2*left,half=(width-10)/2
  if(!next||s.offline)return {title:'下一局安排',height:145,draw(){
    button('返回牌桌',left,72,width,44,a.close)
  }}
  const {mode,open,poll}=next
  const send=(action,fields={})=>a.send({
    type:'next',action,poll,serial:room.serial,settingsVersion:room.settingsVersion,...fields,
  })
  if(host&&m.editMode&&!open)return {title:'选择主持模式',height:445,draw(){
    themes.forEach(([id,label,copy],index)=>{
      const y=64+index*64,active=id===mode
      box(left,y,width,55,13,active?yellow:white,ink,1.6,2)
      text(label,left+12,y+17,16,ink,800)
      text(copy,left+12,y+39,12,muted,500,'left',width-47)
      if(active)icon('check',w-left-18,y+26,20)
      hit('模式 '+label,left,y,width,55,()=>{
        m.editMode=false
        m.selection=null
        s.modalScroll=0
        if(!active)send('mode',{mode:id})
      })
    })
    button('返回候选',left,387,width,40,()=>{m.editMode=false;s.modalScroll=0},white,{size:15})
  }}
  const random=mode==='random'&&!open
  const choices=sortedChoices(next,room.gameId)
  const leading=choices.reduce((best,c)=>!best||c.votes>best.votes?c:best,null)
  const selected=choices.find(c=>c.id===(random?next.pick:open?next.mine:m.selection))||
    (!random?leading:null)
  const leaders=next.leaders||[]
  const top=mode==='league'?161:134
  const row=53,end=top+choices.length*row
  return {title:'下一局玩什么',height:end+(host?86:51),draw(){
    if(host){
      button(name(mode)+(open?'':' ›'),left,63,half,37,()=>{
        m.editMode=true
        s.modalScroll=0
      },lilac,{size:14,disabled:open})
      button(open?'取消投票':random?(selected?'再抽一次':'抽取游戏'):'发起投票',left+half+10,63,half,37,()=>{
        m.selection=null
        send(open?'cancel':random?'shuffle':'open')
      },open?white:'#bff2e0',{size:14,disabled:!open&&!random&&next.online<2})
    }else{
      box(left,63,width,37,12,lilac,null)
      text(name(mode)+' · '+(open?'点选游戏投票，可改选':'等待房主安排'),w/2,81,14,ink,700,'center',width-12)
    }
    const info=open?next.voted+' / '+next.online+' 已投票 · '+(host?'点选投票并指定下一局':'观战也能投票'):
      next.willing+' 人想上桌 · '+(random?(selected?'优先抽取全员局':'点上方按钮抽取'):mode==='warmup'?'短局优先':mode==='everyone'?'全员优先':'按人数推荐')
    text(info,w/2,118,13,muted,600,'center',width)
    if(mode==='league'){
      const label=leaders.length?'胜局榜  '+leaders.map(p=>Array.from(p.name).slice(0,3).join('')+' '+p.won+'胜').join('   '):'纯真人局累计胜局，同胜局看胜率'
      text(label,w/2,143,13,accent,800,'center',width)
    }
    choices.forEach((choice,index)=>{
      const id=choice.id,y=top+index*row
      const active=host?choice===selected:id===next.mine
      const fill=active?'#fff1b6':white
      const badge=open?choice.votes+' 票':active?random?'抽中':'已选':room.gameId===id?'本局':choice.all?'全员':choice.viable?'可玩':'待凑'
      box(left,y,width,46,13,fill,active?ink:'#e2dcd1',active?2:1.5,active?2:0)
      art(id,left+6,y+5,48,36,9)
      const tx=left+62
      text(title(id),tx,y+14,15,ink,800,'left',width-123)
      text(description(choice)+' · '+gameById[id].time+' 分',tx,y+33,12,muted,600,'left',width-113)
      const bx=w-left-29
      box(bx-21,y+7,42,open?24:31,10,active?yellow:lilac,null)
      text(badge,bx,y+(open?19:22),12,ink,800,'center',40)
      if(open){
        box(bx-20,y+35,40,4,2,'#ece5d8',null)
        if(choice.votes)box(bx-20,y+35,Math.max(4,40*choice.votes/next.online),4,2,accent,null)
      }
      if(open||host&&!random)hit((open?'投票 ':'选择 ')+title(id),left,y,width,46,()=>{
        if(open){
          if(next.mine!==id)send('vote',{gameId:id})
        }else m.selection=id
      })
    })
    if(!host){
      text(next.mine?'已投给 '+title(next.mine)+' · 等待房主确认':'由房主确认，投票不改变座位',w/2,end+18,14,ink,700,'center',width)
      return
    }
    const valid=selected&&(!random||selected.viable)
    const label=!valid?'请调整人数或重新抽取':(selected.ready?'直接开局 · ':'确认选择 · ')+title(selected.id)
    const tip=selected?.ready?'按已准备的座位和规则立即开局':
      selected?.id===room.gameId?'返回等待区，调整座位和准备状态':'切换后保留排队顺序，朋友需重新准备'
    button(label,left,end+4,width,43,()=>{
      send('choose',{gameId:selected.id,start:selected.ready})
      a.close()
    },yellow,{size:16,disabled:!valid})
    text(tip,w/2,end+67,12,muted,500,'center',width)
  }}
}
