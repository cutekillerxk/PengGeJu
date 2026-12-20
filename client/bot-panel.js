import {ink,white,muted,yellow} from './draw.js'

function soloBots(ui,s,a,w,game,count,tip){
  const {box,button,text,icon}=ui
  const {modal,room}=s
  const step=game.id==='fuse'?2:1
  const min=game.min-1,max=game.max-1
  const fixed=min===max
  const clamp=n=>Math.max(min,Math.min(max,n))
  const n=clamp(modal.count??(count||game.practiceSize-1))
  const set=delta=>{modal.count=clamp(n+delta);a.refresh()}
  const inner=w-40,bw=(inner-16)/3
  return {title:'机器人设置',height:343,draw(){
    box(20,64,inner,95,16,'#c1f2df',ink,2,2)
    icon('robot',w/2-26,95,22)
    text(n+' 位',w/2+16,95,21,ink,900,'center')
    text(fixed?'固定 3 人桌':step===2?'共 '+(n+1)/2+' 队':'共 '+(n+1)+' 人',w/2,132,14,ink,700,'center')
    if(!fixed){
      button('−',32,87,46,45,()=>set(-step),white,{size:24,disabled:n===min})
      button('＋',w-78,87,46,45,()=>set(step),white,{size:24,disabled:n===max})
    }
    text('难度',20,188,15)
    text('点选即生效',w-20,188,12,muted,500,'right')
    for(const [i,level] of ['easy','normal','hard'].entries()){
      button(['休闲','标准','高手'][i],20+i*(bw+8),205,bw,36,()=>{
        if(level!==room.botLevel)a.send({type:'botLevel',level})
      },room.botLevel===level?'#dfd1ff':white,{size:14})
    }
    text(tip,w/2,262,12,muted,600,'center',inner)
    button(n===count?'完成':'确认人数',20,282,inner,42,()=>n===count?a.close():a.send({type:'bots',count:n}),yellow)
  }}
}

// Availability follows reserved human seats, including offline reconnects.
export function botPanel(ui,s,a,w,game){
  if(!game?.practiceSize)return null
  const {room,modal}=s
  const people=room.players.filter(p=>!p.bot&&p.seated!==false)
  const online=people.filter(p=>p.online).length
  const max=Math.max(0,Math.min(game.max-people.length,12-room.players.filter(p=>!p.bot).length))
  const count=room.players.filter(p=>p.bot&&p.seated!==false).length
  const recommended=game.practiceSize
  const clamp=n=>Math.max(0,Math.min(max,n))
  if(modal.count===undefined)modal.count=count||Math.max(1,recommended-online)
  const n=modal.count=clamp(modal.count)
  const set=v=>{modal.count=clamp(v);a.refresh()}
  const total=online+n
  const {box,icon,text,button}=ui
  const inner=w-40
  let tip=''
  const easy=room.botLevel==='easy'
  if(ENABLE_SPY_PRACTICE&&room.spyPractice)tip='文字发言，按公开线索投票，不听取语音。'
  if(ENABLE_DDZ&&room.gameId==='ddz')tip=room.douzero?'休闲用规则，标准混合，高手用 DouZero。':'按手牌叫分、跟牌和配合队友。'
  if(ENABLE_UNO&&room.gameId==='uno')tip=easy?'不会质疑，偶尔会放过漏报。':'按本局房规出牌，留意漏报。'
  if(ENABLE_POKER&&room.gameId==='poker')tip=room.fullhouse&&total===6&&!easy?'六人桌已启用本地 Deep CFR 模型。':'按手牌、公共牌和底池估算胜率。'
  if(typeof ENABLE_FUSE!=='undefined'&&ENABLE_FUSE&&room.gameId==='fuse')tip='与你共享手牌和情报，危急时帮你拆弹。'
  if(typeof ENABLE_DICE!=='undefined'&&ENABLE_DICE&&room.gameId==='dice')tip='只看自己的骰子和公开叫点，判断是否开盅。'
  if(typeof ENABLE_SYNC!=='undefined'&&ENABLE_SYNC&&room.gameId==='sync')tip='先各自选答案，再独立猜全桌的选择。'
  if(s.offline)return soloBots(ui,s,a,w,game,count,tip)
  if(!n)tip=max?'只保留真人座位，随时可以再添加。':'真人座位已满，暂时没有空位。'
  const gap=8,bw=(inner-2*gap)/3
  return {title:count?'管理机器人':'添加机器人',height:388,draw(){
    box(20,64,inner,104,16,'#c1f2df',ink,2,2)
    icon('robot',w/2-37,91,21)
    text('机器人',w/2+12,91,15,ink,800,'center')
    text(n+' 位',w/2,132,28,ink,900,'center')
    button('−',33,93,49,45,()=>set(n-1),white,{size:24,disabled:n===0})
    button('＋',w-82,93,49,45,()=>set(n+1),white,{size:24,disabled:n===max})
    const preset=clamp(recommended-online)
    const min=clamp(game.min-online)
    const middle=ENABLE_SPY_PRACTICE&&room.spyPractice&&min>0 ? min : preset>0&&preset<max?preset:min
    const options=[['清空',0],middle>0&&middle<max?['凑到 '+(middle+online)+' 人',middle]:['恢复',clamp(count)],['坐满',max]]
    for(const [i,[label,value]] of options.entries()){
      button(label,20+(bw+gap)*i,184,bw,36,()=>set(value),value===n?'#dfd1ff':white,
        {size:13,disabled:!max})
    }
    text(online+' 位真人  +  '+n+' 位机器人  =  '+total+' 人',w/2,247,16,ink,800,'center',inner)
    text(tip,w/2,274,13,muted,600,'center',inner)
    const level=easy?'休闲':room.botLevel==='hard'?'高手':'标准'
    const message=level+'难度 · '+(people.length>online?'离线玩家仍保留座位':'满桌时优先给真人让座')
    text(message,w/2,295,12,muted,500,'center',inner)
    button('难度设置',20,320,inner*.40,46,()=>a.open('seating'),white,{size:15})
    button('确认人数',30+inner*.40,320,inner*.60-10,46,()=>n===count?a.close():a.send({type:'bots',count:n}),yellow)
  }}
}
