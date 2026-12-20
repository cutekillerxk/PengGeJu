import test from 'node:test'
import assert from 'node:assert/strict'
import {buildSync} from 'esbuild'

const code=buildSync({
  stdin:{contents:`
    export {festivalModal,festivalStrip} from './client/festival.js'
    export {ceremonyCard,ceremonyText,saveCeremony} from './client/festival-awards.js'
    export {screenPanel} from './client/display-panel.js'
    export {painter} from './client/draw.js'
    export {games} from './client/catalog.js'
    export {table} from './client/table.js'
  `,resolveDir:process.cwd()},
  platform:'browser',bundle:true,write:false,format:'cjs',
  define:Object.fromEntries(['UNO','SPY','DDZ','POKER','FUSE','SYNC','SPY_PRACTICE'].map(k=>['ENABLE_'+k,'true'])),
}).outputFiles[0].text
const mod={}
new Function('module',code)(mod)
const {festivalModal,festivalStrip,screenPanel,ceremonyCard,ceremonyText,saveCeremony,painter,games,table}=mod.exports
const noop=()=>{}
const ctx=texts=>new Proxy({
  fillText:(str,x,y)=>texts.push({str,x,y}),
  measureText(str){
    const size=parseFloat(/([0-9.]+)px/.exec(this.font)?.[1]||14)
    return {width:Array.from(str).reduce((v,c)=>v+(c.codePointAt(0)<128?.55:1)*size,0)}
  },
},{get:(t,k)=>t[k]||noop})

function sample(phase='ready',count=4){
  const ranking=Array.from({length:count},(_,i)=>({
    id:'seat-secret-'+i,name:'柠檬汽水特别加冰第'+'一二三四五六七八九十甲乙'[i],avatar:i%8,
    points:17,played:3,won:1,rank:1,last:4,uid:'secret-uid',cards:['secret-card'],
    breakdown:{attendance:6,win:5,mvp:2,special:3,prediction:1},
  }))
  const awards=['全场 MVP','最佳搭档','火眼金睛'].map((title,i)=>({
    title,players:i?ranking:[ranking[0]],reason:'本场聚会积分最高，获得 17 分',token:'secret-token',
  }))
  return {phase,mode:phase==='free'?'free':'league',ranking,awards,
    plan:['fuse','poker','uno'],round:2,completed:1,skipped:[],suggested:['spy','ddz','uno','sync','fuse','poker','uno']}
}

function phone(f,{guest=false,width=390,height=844}={}){
  const sent=[],texts=[],notices=[],opened=[]
  const ui=painter(ctx(texts),{})
  ui.screenWidth=width
  ui.screenHeight=height
  ui.width=width-24
  ui.height=height
  const s={games,modal:{type:'festival'},modalScroll:0,reducedMotion:true,session:{id:f.ranking[guest?1:0].id},
    room:{hostId:f.ranking[0].id,festival:f,players:f.ranking,serial:1,gameId:'poker',code:'test'},
  }
  const a={refresh:noop,close:()=>{s.modal=null},send:msg=>sent.push(msg),toast:x=>notices.push(x),open:(...v)=>opened.push(v)}
  const platform={wechat:true}
  const draw=()=>{
    texts.length=0
    assert.ok(festivalModal(ui,s,a,platform))
    for(const t of ui.targets)assert.ok(t.x>=0&&t.x+t.w<=width+4&&t.y>=0&&t.y<height,t.label)
    return ui.targets.map(t=>t.label)
  }
  const tap=label=>{
    draw()
    const target=ui.targets.find(t=>t.label===label)
    assert.ok(target,'找不到 '+label)
    return target.fn()
  }
  return {s,a,platform,ui,draw,tap,sent,texts,notices,opened}
}

test('锦标赛推荐和手动编排互不覆盖，随机派对仅发送轮数，规则页可返回原草稿',()=>{
  const f=sample('free'),p=phone(f)
  p.tap('3 轮')
  p.tap('修改第 1 轮')
  p.tap('选择 德州扑克')
  p.tap('积分规则')
  p.tap('返回')
  p.tap('开启聚会')
  assert.deepEqual(p.sent[0],{type:'festival',action:'begin',mode:'league',length:3,plan:['poker','ddz','uno']})
  assert.equal(f.suggested[0],'spy')
  p.tap('按人数重排')
  p.tap('随机派对')
  p.tap('7 轮')
  p.tap('开启聚会')
  assert.deepEqual(p.sent[1],{type:'festival',action:'begin',mode:'random',length:7})
  const g=phone(f,{guest:true})
  g.draw()
  assert.equal(g.s.modal,null)
  g.s.offline=true
  assert.equal(festivalStrip(g.ui,g.s,g.a,42),42)
})

test('换游戏、加赛、跳过和提前颁奖遵循当前阶段和房主权限，退出赛程需确认',()=>{
  const f=sample(),p=phone(f)
  for(const [label,action] of [['更换游戏','replace'],['再加一轮','add']]){
    p.tap(label)
    p.tap('选择 拆弹搭档')
    assert.deepEqual(p.sent.pop(),{type:'festival',action,gameId:'fuse'})
    p.tap('返回')
  }
  for(const [label,action] of [['跳过本轮','skip'],['提前颁奖','finish'],['回到自由娱乐','free']]){
    p.tap(label);p.tap('取消')
    assert.equal(p.sent.length,0)
    p.tap(label);p.tap('确认'+label)
    assert.deepEqual(p.sent.pop(),{type:'festival',action})
    p.tap('返回')
  }
  f.mode='random';p.tap('重新抽取')
  assert.equal(p.sent.pop().action,'shuffle')
  f.phase='between'
  assert.ok(!p.draw().includes('更换游戏'))
  p.tap('进入下一轮')
  assert.equal(p.sent.pop().action,'advance')
  for(const phase of ['ready','between','live','awards']){
    f.phase=phase
    const g=phone(f,{guest:true})
    assert.ok(!g.draw().some(label=>['进入下一轮','更换游戏','回到自由娱乐','跳过本轮','再加一轮','提前颁奖'].includes(label)))
  }
})

test('结算后回到房间不会误开自由局，已颁奖可从等待区重看',()=>{
  for(const phase of ['between','awards']){
    const p=phone(sample(phase))
    table(p.ui,p.s,p.a)
    const buttons=p.ui.targets.map(t=>t.label)
    assert.ok(!buttons.some(l=>['开始游戏','再来一局','换游戏','下一局玩什么'].includes(l)))
    assert.ok(buttons.includes(phase==='awards'?'颁奖典礼':'进入下一轮'))
    assert.ok(buttons.includes('聚会积分榜'))
  }
})

test('小屏保留自己的加分明细和并列奖项，海报与文字仅含展示数据',async()=>{
  const f=sample('awards',12),p=phone(f,{width:320,height:568})
  p.tap('积分榜')
  p.tap('查看 '+f.ranking[0].name+' 的积分')
  p.draw()
  for(const label of ['单局 MVP','观战预测','+6'])assert.ok(p.texts.some(t=>t.str===label))
  p.tap('颁奖典礼')
  p.tap('下一奖')
  assert.equal(p.s.modal.awardIndex,1)
  p.draw()
  assert.ok(p.s.modalLimit>0)
  p.s.modalScroll=p.s.modalLimit
  p.draw()
  assert.ok(p.ui.targets.every(t=>t.y>=112||['积分榜','聚会赛程','颁奖典礼','关闭'].includes(t.label)))
  const card=ceremonyCard(f)
  const words=ceremonyText(card)
  assert.doesNotMatch(JSON.stringify(card)+words,/secret|seat-|breakdown|uid|token/)
  for(const a of f.awards)assert.ok(words.includes(a.title))
  const drawn=[]
  await saveCeremony({savePoster(w,h,render){
    assert.ok(w<=780&&h<=4000)
    render({getContext:()=>ctx(drawn)})
    assert.ok(drawn.every(t=>t.y>0&&t.y*w/390<h))
  }},card)
  for(const row of f.ranking)assert.ok(drawn.filter(t=>t.str===row.name).length>=3)
  p.s.modalScroll=0
  p.tap('上一奖')
  p.platform.savePoster=async()=>{throw Error('denied')}
  p.platform.copyText=async()=>true
  await p.tap('保存颁奖海报')
  await p.tap('复制颁奖词')
  assert.deepEqual(p.notices,['当前设备无法保存，请复制颁奖词','颁奖词已复制'])
})

test('遥控只能在局间切榜，颁奖视图待活动结束后开放',()=>{
  const f=sample('ready'),{ui,s,a,platform,sent}=phone(f)
  s.display={status:'live',view:'table'}
  const controls=()=>{
    ui.targets=[]
    screenPanel(ui,s,a,340,platform).draw()
    return new Map(ui.targets.map(t=>[t.label,t.fn]))
  }
  assert.ok(!controls().has('颁奖典礼'))
  s.room.game={phase:'play'}
  assert.deepEqual([...controls().keys()],['实时牌桌','断开大屏'])
  s.room.game.phase='ended'
  f.phase='awards'
  for(const [name,view] of [['聚会积分榜','scores'],['实时牌桌','table'],['精彩回顾','recap'],['颁奖典礼','awards']]){
    controls().get(name)()
    assert.deepEqual(sent.pop(),{type:'screen',action:'view',view})
  }
})
