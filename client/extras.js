import {ink,muted,white,yellow} from './draw.js'
import {pokerCard} from './poker.js'

const mint='#a6efd6',lavender='#e6dfff'
export const teamNames=['红队','蓝队','绿队','橙队','紫队']
const teamColors=['#ffb8b6','#acd8ff','#94eaca','#ffcf80','#d9bfff']
export const signals={safe:'可以抽',danger:'有炸弹！',help:'帮我拆弹',yes:'收到！',wait:'等一下',thanks:'谢啦搭档'}
export function fusePanel(ui,s,a,w){
  const {room,modal:m,session}=s
  const {button,text,box,hit,avatar}=ui
  const host=room.hostId===session.id
  if(m.type==='teamSignal'){
    const mate=room.game?.players.find(p=>p.id===room.game.partnerId)
    return {title:'队内信号',height:275,draw(){
      text('仅你和 '+(mate?.name||'搭档')+' 可见',20,73,14,muted,600,'left',w-40)
      const bw=(w-50)/2
      for(const [i,[kind,label]] of Object.entries(signals).entries()){
        button(label,20+(bw+10)*(i%2),97+Math.floor(i/2)*55,bw,42,()=>{
          a.send({type:'teamSignal',kind,serial:room.serial})
          a.close()
        },[mint,'#ffbbae',yellow,lavender,white,white][i],{size:15})
      }
    }}
  }
  const seated=room.players.filter(p=>p.seated&&p.online)
  const key=seated.map(p=>p.id+'-'+p.team).join(',')
  if(m.key!==key){
    m.key=key
    m.selected=-1
    m.order=seated.map((p,i)=>({p,i})).sort((a,b)=>a.p.team-b.p.team||a.i-b.i).map(v=>v.p.id)
  }
  const valid=seated.length>=4 && seated.length%2===0
  const rows=Math.ceil(seated.length/2),bottom=119+rows*63
  return {title:'搭档分组',height:bottom+(valid&&host?86:52),draw(){
    text(valid?host?'依次点两位玩家，交换位置':'同色两人一队，搭档坐对面':'每队 2 人，需要 4 至 10 人上桌',18,73,14,ink,700,'left',w-32)
    text(valid?'队友共享手牌和查看结果':'人数不足时可添加机器人补位',18,95,12,muted,600,'left',w-32)
    const cell=(w-44)/2
    for(const [i,id] of m.order.entries()){
      const p=seated.find(p=>p.id===id)
      const row=Math.floor(i/2),x=17+(cell+10)*(i%2),y=116+63*row
      box(x,y,cell,54,13,teamColors[row],m.selected===i?ink:null,2.6,m.selected===i?3:0)
      avatar(p.avatar,x+22,y+27,32)
      text(teamNames[row],x+43,y+15,11,ink,600)
      text(p.name,x+43,y+35,13,ink,900,'left',cell-46)
      if(host&&valid)hit('分组 '+p.name,x,y,cell,54,()=>{
        const j=m.selected
        if(j===-1)m.selected=i
        else{
          ;[m.order[i],m.order[j]]=[m.order[j],m.order[i]]
          m.selected=-1
        }
        a.refresh()
      })
    }
    if(valid&&host){
      button('随机组队',17,bottom,cell,43,()=>a.send({type:'teams',random:true,settingsVersion:room.settingsVersion}),white,{size:15})
      button('确认分组',27+cell,bottom,cell,43,()=>{
        const left=m.order.filter((_,i)=>i%2===0),right=m.order.filter((_,i)=>i%2)
        a.send({type:'teams',order:[...left,...right],settingsVersion:room.settingsVersion})
      },yellow,{size:15})
      text(s.offline?'新的分组从下一局开始生效':'调整后朋友需要重新准备',w/2,bottom+65,12,muted,600,'center')
    }else text(valid?'由房主调整队伍':'等人数凑齐后再分组',w/2,bottom+18,13,muted,600,'center')
  }}
}

export function pokerPanel(ui,s,a,w){
  const {room,modal:m,session}=s
  const {button,text,box,hit,avatar}=ui
  const me=room.players.find(p=>p.id===session.id)
  const send=extra=>a.send({...extra,serial:room.serial,settingsVersion:room.settingsVersion})
  const inner=w-36,bw=(inner-10)/2
  if(m.type==='blinds'){
    const host=room.hostId===me.id
    return {title:'盲注设置',height:229,draw(){
      text('小盲 / 大盲',18,76,14,muted,600)
      const cell=(inner-14)/3
      for(const [i,smallBlind] of [10,50,100].entries()){
        const label=smallBlind+'/'+smallBlind*2
        const active=smallBlind===room.smallBlind
        button(label,18+(cell+7)*i,97,cell,47,()=>host?send({type:'blinds',smallBlind}):a.close(),active?mint:white,{size:w<320?13:15})
      }
      text('每人 1000 起始筹码，只能补一次。',18,174,13,ink,700,'left',inner)
      text(s.offline?'新的盲注从下一手开始生效。':host?'修改后朋友需要重新准备。':'房主可以在等待区修改盲注。',18,200,13,muted,600,'left',inner)
    }}
  }
  if(m.type==='showCard'){
    const p=room.game?.players.find(p=>p.id===me.id)
    return {title:'亮一张底牌',height:338,draw(){
      if(!p||p.shownCard||p.cards.length!==2)return text('本手无法继续亮牌',20,93,15)
      text('全桌可见，每手一次，亮出后不能收回',w/2,72,13,muted,600,'center',inner)
      for(let i=0;i<2;i++){
        const x=w/2-96+106*i
        box(x,95,86,117,11,m.index===i?yellow:lavender,m.index===i?ink:null)
        pokerCard(ui,p.cards[i],x+6,101,74,105)
        const label=i?'亮右牌':'亮左牌'
        text(label,x+43,232,14,ink,800,'center')
        hit(label,x-3,91,92,153,()=>{m.index=i;a.refresh()})
      }
      button('取消',18,266,bw,46,a.close,white)
      button('确认亮牌',28+bw,266,bw,46,()=>{a.close();send({type:'showCard',index:m.index})},yellow,{disabled:m.index==null})
    }}
  }
  const loans=room.loans??[]
  const owed=loans.some(l=>l.borrowerId===me.id)
  const live=room.game&&room.game.phase!=='ended'
  const eligible=room.players.filter(p=>!p.bot&&p.id!==me.id&&p.online&&p.chips>1)
  const canAsk=me.busted&&!owed&&!live
  const target=canAsk&&eligible.find(p=>p.id===m.target)
  if(target){
    const limit=target.chips-1
    m.amount=Math.max(1,Math.min(m.amount??100,limit))
    const step=n=>{m.amount+=n;a.refresh()}
    return {title:'向好友借筹码',height:390,draw(){
      avatar(target.avatar,43,91,42)
      text(target.name,74,80,16,ink,800,'left',w-95)
      text('最多可借 '+limit+'，需对方确认',74,104,13,muted,600,'left',w-95)
      box(18,134,inner,66,16,'#daf3e7',null)
      text(m.amount,w/2,167,28,ink,900,'center',inner-112)
      for(const [i,n] of [-1,1].entries())button(i?'＋':'−',i?w-70:26,146,44,39,()=>step(n),white)
      const cell=(inner-21)/4
      for(const [i,n] of [-100,-10,10,100].entries())button(n>0?'+'+n:String(n),18+(cell+7)*i,214,cell,38,()=>step(n),white,{size:14})
      text('仅限本房娱乐筹码，借还不影响战绩。',w/2,278,13,muted,600,'center',inner)
      button('重选',18,310,72,48,()=>{m.target=null;a.refresh()},white)
      button('申请借入 '+m.amount,100,310,inner-82,48,()=>{send({type:'borrow',id:target.id,amount:m.amount});m.target=null},yellow,{size:15})
    }}
  }
  const rowH=l=>l.lenderId===me.id&&l.status==='active'?55:94
  const body=loans.reduce((n,l)=>n+rowH(l),0)
  const height=157+body+(me.canRebuy?60:0)+(canAsk?48+Math.max(1,eligible.length)*57:loans.length?22:70)
  return {title:'本桌筹码',height,draw(){
    box(18,62,inner,72,14,'#d7f6e8',null)
    text('余额 '+me.chips+'   ·   补码剩 '+(me.buyIns===1?1:0)+' 次',30,84,16,ink,800,'left',inner-22)
    text('借还不计输赢，离房重进保留原账。',30,112,13,muted,600,'left',inner-22)
    let y=148
    if(me.canRebuy){
      button('补 1000 上桌',18,y,inner,43,()=>{send({type:'rebuy'});a.close()},yellow)
      y+=60
    }
    for(const l of loans){
      const mine=l.borrowerId===me.id,pending=l.status==='pending'
      const title=mine?'向 '+l.lenderName+(pending?' 申请借入 ':' 待还 '):l.borrowerName+(pending?' 想借 ':' 应还 ')
      text(title+l.amount,19,y+12,15,ink,800,'left',inner)
      const loanId=l.loanId
      if(!mine&&pending){
        button('拒绝',18,y+33,bw,40,()=>send({type:'loanReply',loanId,accept:false}),white,{size:14})
        button('同意借出 '+l.amount,28+bw,y+33,bw,40,()=>send({type:'loanReply',loanId,accept:true}),mint,{size:14})
      }else if(mine){
        button(pending?'取消申请':'归还 '+l.amount,18,y+33,inner,40,()=>send({type:pending?'cancelLoan':'repay',loanId}),white,
          {size:15,disabled:!pending&&me.chips<l.amount})
      }
      y+=rowH(l)
    }
    if(canAsk){
      text('向在线好友申请 · 开局前需确认',18,y+13,13,muted,600,'left',inner)
      y+=34
      if(!eligible.length)text('暂无可出借筹码的真人好友',w/2,y+20,14,ink,700,'center')
      for(const p of eligible){
        box(18,y,inner,49,12,white,'#dcd9cf',1)
        avatar(p.avatar,44,y+24,34)
        text(p.name,69,y+24,14,ink,800,'left',inner-142)
        text('余 '+p.chips,w-50,y+24,13,muted,600,'right')
        ui.icon('arrow',w-34,y+24,17,ink)
        hit('向 '+p.name+' 借筹码',18,y,inner,49,()=>{m.target=p.id;m.amount=100;s.modalScroll=0;a.refresh()})
        y+=57
      }
    }else if(!loans.length)text(live?'本手结束后可借还筹码':'暂无借还记录，输光后可申请借入',w/2,y+20,13,muted,600,'center',inner)
  }}
}
