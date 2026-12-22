import {ink,white,muted,yellow} from './draw.js'

const mint='#9eebcf', peach='#ffb6a8', lilac='#d8c7ff'
const modeName=(o,offline=false)=>o.mode==='party'?(offline?'欢乐局':'好友欢乐局'):'经典局'
const colorName={red:'红色',green:'绿色',yellow:'黄色',blue:'蓝色'}

export function ruleChange(before,after){
  const changes=[]
  if(before.mode!==after.mode)changes.push(modeName(after))
  if(before.challenge!==after.challenge)changes.push(after.challenge?'+4 可质疑':'+4 质疑已关闭')
  if(before.timed!==after.timed)changes.push(after.timed?'限时 5 分钟':'不限时')
  if(changes.length===1&&before.challenge!==after.challenge&&!after.challenge)return '+4 质疑已关闭，有同色牌也能出'
  return changes.join(' · ')||'房间规则已更新'
}

export function unoLobby(ui,s,a,host,y){
  const {width:w,box,art,text,hit}=ui
  const o=s.room.uno,party=o.mode==='party'
  const openRules=()=>a.open('rules','uno')
  const change=host&&!s.offline&&s.games.length>1
  art('uno',4,y+3,65,52,11)
  text('UNO',80,y+17,18,ink,900)
  text('2–10 人 · 7 张起手',80,y+41,12,muted,500)
  hit('查看玩法',2,y,w-94,58,openRules)
  const label=change?'换游戏':'查看规则'
  box(w-78,y+10,74,38,12,ui.down===label?yellow:'#eeebfa',null)
  text(label,w-41,y+29,14,'#514080',800,'center')
  hit(label,w-86,y+5,84,48,()=>change?a.open('switch','uno'):openRules())
  // The room needs the settings people picked. The help sheet already
  // explains initial cards, timers and the effects of individual cards.
  const hint=(o.challenge?'+4 可质疑':'+4 不可质疑')+(party?' · 可叠加':' · 不叠加')
  const setting='修改房规'
  box(2,y+66,w-6,56,14,'#e6f7ee',null)
  text(modeName(o,s.offline)+(o.timed?' · 限时 5 分钟':' · 不限时'),14,y+82,13,ink,800,'left',w-116)
  text(hint,14,y+105,12,'#20634f',600,'left',w-116)
  if(host){
    box(w-95,y+75,81,38,11,ui.down===setting?yellow:white,null)
    text(setting,w-54,y+94,14,'#116248',800,'center')
    hit(setting,2,y+66,w-6,56,()=>a.open('settings','uno'))
  }else if(!s.offline){
    text('15 秒 / 回合',w-17,y+94,12,'#20634f',600,'right')
  }
  return y+135
}

function settingPanel(ui,s,a,w){
  const m=s.modal
  if(!m.draft){
    m.draft={...s.room.uno}
    m.version=s.room.settingsVersion
  }
  const o=m.draft
  const inner=w-40
  return {title:'修改房规',height:470,draw(){
    const {text,button}=ui
    const option=(y,title,field,choices,hint)=>{
      text(title,20,y,15)
      const cw=(inner-12)/2
      for(const [i,[value,label]] of choices.entries()){
        const selected=o[field]===value
        button(label,20+i*(cw+12),y+18,cw,39,()=>{o[field]=value;a.refresh()},selected?mint:white,
          {size:14,icon:selected?'check':null})
      }
      text(hint,20,y+80,13,muted,500,'left',inner)
    }
    option(76,'玩法','mode',[['classic','经典局'],['party',s.offline?'欢乐局':'好友欢乐局']],
      o.mode==='party'?'可叠加罚牌，含 7 换手、0 轮换和扇子。':'108 张牌，罚摸不能往下传。')
    option(185,'允许质疑 +4','challenge',[[true,'开启'],[false,'关闭']],
      o.challenge?'有同色牌时出 +4，可能被下家抓到。':'有同色牌也能出 +4，不会被质疑。')
    option(294,'整局时限','timed',[[false,'不限时'],[true,'5 分钟']],
      o.timed?'到点按剩牌分排名，分数越低越好。':'先出完的人获胜。每回合仍为 15 秒。')
    text(s.offline?'新规则从下一局开始生效':'修改后，其他玩家需要重新准备',w/2,394,12,muted,500,'center')
    button('保存房规',20,409,inner,41,()=>{
      const old=s.room.uno
      if(Object.keys(o).every(k=>o[k]===old[k]))return a.close()
      a.send({type:'settings',uno:{...o},settingsVersion:m.version})
    },yellow)
  }}
}

// Only describe choices actually available with the current room settings.
export function ruleSections(o){
  const party=o.mode==='party'
  const penalty=party?'有 8 秒回应罚牌，超时自动接受。':
    o.challenge?'遇到 +4 有 8 秒质疑，+2 直接罚摸。':'罚牌直接生效。'
  const sections=[
    ['怎么玩',[
      ['接得上就出','每人 7 张，先出完获胜。接同色、同数字或同符号。蓝 8 上能出蓝色牌、其他颜色的 8 或万能牌。'],
      ['也可以摸 1 张','想留牌或没牌能出时摸一张。摸到能出的牌有 5 秒决定，不能改出原来的手牌。'],
      ['剩 1 张，报 UNO','打出倒数第二张前先点「报 UNO」。漏报有 2 秒补报。别人先抓到才罚摸 2 张，没人抓就继续。'],
      ['回合限 15 秒','每局可点一次加时，最多加 15 秒。超时由系统代打。'+penalty+'查看规则不会暂停。']
    ]],
    ['牌效',[
      ['禁止和反转','禁止会跳过下家，反转会改变方向。只有两个人时，两张牌都让你再出一次。'],
      ['万能变色','指定接下来的颜色，可以保留原色。'],
      ['+2 和 +4','下家摸相应张数并跳过一次。+4 还能指定颜色。'+(o.challenge?'普通回合出的 +4 可以质疑。':'有同色牌也能出 +4。')],
      ...(party?[
        ['7 换手，0 轮换','出 7 选一人交换全部余牌。出 0 按当前方向传牌。换到一张时系统自动报 UNO。'],
        ['扇子清一色','打掉同色牌，附带牌不发动效果。只剩一张时仍要自己报 UNO。']
      ]:[['罚摸不能传递','接受后跳过本次，不能再接一张罚牌。']])
    ]]
  ]
  if(o.challenge||party){
    const rows=[]
    if(o.challenge){
      rows.push(['质疑查什么？','上家用 +4 把蓝色换成红色。点「质疑」检查他出牌前是否还有蓝牌。系统只公布结果。'],
        ['猜对他摸 4，猜错你摸 6','猜对了，你接红色出牌。猜错了，你摸 6 张并跳过。直接接受就摸 4 张并跳过。'])
    }
    if(party)rows.push(['叠加怎么接？','+2 后接 +2 或 +4，+4 后只能接 +4。颜色不限，一次接一张。'],
      ['罚摸会累加','比如 +2 后接 +4，下家摸 6 张或再接 +4。'+(o.challenge?'一旦叠加，就不能再质疑。':'')])
    sections.push([o.challenge?'+4 质疑':'叠加',rows])
  }
  sections.push(['结算',[
    ['出完就赢','任何牌都可以收尾。末张罚牌先让下家摸完再计分，不能再回应。'+(party?'末张 7 或 0 不再换手。':'')],
    [o.timed?'限时 5 分钟':'本局不限时',o.timed?'到点还没人出完，先结清罚摸，再比剩牌分。分数最低的人赢。':'先清空手牌的人获胜，其余人按剩牌分排名。'],
    ['剩牌怎么算？','数字按牌面，彩色功能牌每张 20 分，黑色万能牌每张 50 分。分数越低越好，同分并列。']
  ]])
  return sections
}

function contextTip(g){
  if(!g)return '开局后，点右上角问号随时查看。'
  if(g.phase==='ended')return '本局结束 · 剩牌分越低越好'
  if(g.phase==='uno')return '漏报只有 2 秒，及时补报或抓漏报。'
  if(g.phase==='color')return '首翻万能牌，先选颜色再出牌。'
  if(g.phase==='drawn')return '只能出刚摸到的牌，也可以保留。'
  if(g.phase==='penalty'){
    if(g.canChallenge)return '要查的是上家出牌前有没有'+colorName[g.previousColor]+'牌。'
    return '累计罚摸 '+g.drawCount+' 张，接受后跳过本次。'
  }
  return '当前接'+colorName[g.color]+'，也能接相同数字或符号。'
}

export function unoPanel(ui,s,a,w,wrap){
  if(s.modal.type==='settings')return settingPanel(ui,s,a,w)
  const g=s.room.game,o=g||s.room.uno
  const {box,text,hit,button}=ui
  const sections=ruleSections(o)
  const inner=w-36
  const current=sections.find(([title])=>title===s.modal.section)||
    (g?.phase==='penalty'&&sections.length===4?sections[2]:g?.phase==='ended'?sections[sections.length-1]:sections[0])
  const rows=current[1].map(([name,copy])=>[name,wrap(ui,copy,inner-6,14)])
  s.modal.section=current[0]
  const height=245+rows.reduce((sum,[,lines])=>sum+34+lines.length*21,0)
  return {title:'本局规则',height,draw(){
    text(modeName(o,s.offline)+'  ·  质疑'+(o.challenge?'开':'关')+'  ·  '+(o.timed?'5 分钟':'不限时'),18,67,14,ink,700)
    box(18,87,inner,36,10,'#fee7af',null)
    text(contextTip(g),w/2,105,13,ink,700,'center',inner-8)
    const gap=5,bw=(inner-gap*(sections.length-1))/sections.length
    sections.forEach(([label],idx)=>{
      const x=18+(bw+gap)*idx,selected=current[0]===label
      box(x,137,bw,33,10,selected?lilac:white,ink,1.6,selected?2:0)
      text(label,x+bw/2,153,13,ink,700,'center')
      hit(label,x,132,bw,42,()=>{
        s.modal.section=label
        s.modalScroll=0
        a.refresh()
      })
    })
    let y=196
    for(const [title,lines] of rows){
      text(title,20,y,15)
      y+=22
      for(const line of lines){
        text(line,20,y,14,muted,500)
        y+=21
      }
      y+=12
    }
    button('知道了',18,height-58,inner,39,a.close,yellow)
  }}
}
