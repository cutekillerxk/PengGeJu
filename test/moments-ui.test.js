import {recordExchange,exchangeHighlights} from '../server/social-record.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import {buildSync} from 'esbuild'

const define=Object.fromEntries(['SPY','SPY_PRACTICE','POKER','FUSE','SYNC','UNO','DDZ'].map(k=>['ENABLE_'+k,'true']))
const bundle=buildSync({
  stdin:{contents:`
    export * from './client/moments.js'
    export {partyModal,partyMessage} from './client/party.js'
    export {painter} from './client/draw.js'
  `,resolveDir:process.cwd()},
  write:false,bundle:true,format:'cjs',platform:'browser',define,
}).outputFiles[0].text
const module={}
new Function('module',bundle)(module)
const {painter,partyModal,partyMessage,keepsake,reportText,selection,savePoster}=module.exports
const noop=()=>{}

function context(texts){
  return new Proxy({
    fillText:(str,x,y)=>texts.push({str,x,y}),
    measureText(str){
      const size=parseFloat(/([0-9.]+)px/.exec(this.font)?.[1]||14)
      const width=Array.from(str).reduce((w,c)=>w+size*(c.codePointAt(0)<128?.55:1),0)
      return {width}
    },
  },{get:(obj,key)=>obj[key]||noop})
}

function sample(){
  const players=Array.from({length:12},(_,i)=>({
    id:'secret-id-'+i,name:'柠檬汽水特别加冰第'+'一二三四五六七八九十甲乙'[i],avatar:i%8,
    played:24,won:i>1?2:8,bestStreak:2,uid:'secret-uid',stats:[],
    honors:['多面手','单局大赢家','抓漏高手','潜伏高手','救援之星','清手达人'],
  }))
  const moments=players.slice(0,2).map((p,i)=>({
    title:'搭档救援',text:p.name+' 替 '+players[i+2].name+' 拆弹 2 次',
    matchId:'secret-match-'+i,number:i+1,kind:'rescue',gameId:'fuse',at:500+i,
    player:p,word:'secret-word',cards:['secret-card'],
  }))
  const recent=moments.map(m=>({...m,winners:[m.player.name],duration:500}))
  return {total:24,players,mvpId:players[0].id,moments,recent,code:'secret-room',token:'secret-key'}
}

function phone(report,{offline=false,width=320,height=568}={}){
  const sent=[],notices=[],texts=[]
  const ui=painter(context(texts),{})
  ui.screenWidth=width;ui.screenHeight=height
  const s={room:{code:'test'},session:{id:report.players[0].id},modal:{type:'party',report},modalScroll:0,offline}
  const a={refresh:noop,send:msg=>sent.push(msg),toast:str=>notices.push(str)}
  const platform={wechat:true}
  function draw(){
    texts.length=0
    assert.ok(partyModal(ui,s,a,platform))
    return texts.map(t=>t.str)
  }
  function tap(label){
    draw()
    const target=ui.targets.find(t=>t.label===label)
    assert.ok(target,'未找到 '+label)
    assert.ok(target.x>=0&&target.x+target.w<=width+5)
    return target.fn()
  }
  return {s,sent,notices,platform,tap,draw,message:msg=>partyMessage(s,a,{code:'test',...msg})}
}

test('高光可切换并回看对应局，迟到的回顾不能替换用户选择',()=>{
  const r=sample(),p=phone(r)
  p.tap('查看精彩回顾')
  p.tap('上一幕')
  p.tap('回看第 2 局')
  assert.deepEqual(p.sent,[{type:'recap',matchId:r.recent[1].matchId}])
  p.message({type:'recap',recap:r.recent[0]})
  assert.ok(p.draw().includes('正在读取回顾…'))
  const m={...r.moments[1],kind:'finish',title:'双双过关',text:'一起坚持到了最后',player:null}
  p.message({type:'recap',recap:{...r.recent[1],events:[],players:[],moments:[m]}})
  p.tap('用第 1 个名场面做海报')
  assert.ok(p.draw().includes('双双过关'))
  p.tap('榜单与荣誉')
  p.tap('精彩回顾')
  assert.ok(p.draw().includes('双双过关'))
  p.tap('下一幕')
  assert.ok(p.draw().includes(r.players[0].name))
  p.tap('上一幕')
  assert.ok(p.draw().includes('双双过关'))
  assert.equal(selection(r,{...m,matchId:'expired'}).list.length,2)
})

test('海报与文字仅取所选高光及公开资料，保留十二人长昵称、并列 MVP 和所有荣誉',async()=>{
  const r=sample(),edition=keepsake(r,r.moments[1],false,'')
  assert.doesNotMatch(JSON.stringify(edition),/secret-/)
  const copy=reportText(edition)
  assert.ok(copy.includes(r.moments[1].text)&&!copy.includes(r.moments[0].text))
  const texts=[]
  await savePoster({savePoster(w,h,draw){
    assert.equal(w,780)
    assert.ok(h<=4000)
    draw({getContext:()=>context(texts)})
    for(const {x,y} of texts)assert.ok(x>=0&&x*2<w&&y>=0&&y*2<h)
  }},edition)
  const values=texts.map(t=>t.str)
  assert.equal(values.filter(s=>s==='并列 MVP').length,2)
  for(const p of r.players)assert.ok(values.includes(p.name))
  for(const honor of r.players[0].honors)assert.equal(values.filter(s=>s.includes(honor)).length,12)
  assert.doesNotMatch(values.join(''),/secret-/)
})

test('旧版战报无高光时仍可回看、查看个人荣誉和保存',async()=>{
  const r=sample()
  delete r.moments
  const p=phone(r)
  p.tap('精彩回顾')
  p.tap('查看对局回顾')
  p.tap('回顾第 1 局')
  p.tap('返回战报')
  p.tap('榜单与荣誉')
  p.tap('查看 '+r.players[0].name+' 的荣誉')
  p.tap('返回战报')
  p.platform.savePoster=(_w,_h,draw)=>draw({getContext:()=>context([])})
  await p.tap('保存战报')
  assert.deepEqual(p.notices,['已保存到相册'])
})

test('单机战报允许选片，设备拒绝保存或复制时提供替代操作',async()=>{
  const r=sample(),p=phone(r,{offline:true})
  p.tap('精彩回顾')
  p.tap('下一幕')
  p.platform.savePoster=async()=>{throw Error('denied')}
  p.platform.copyText=async()=>false
  await p.tap('保存战报')
  await p.tap('复制战报')
  p.tap('我的表现')
  p.platform.copyText=async text=>{p.copy=text;return true}
  await p.tap('复制战报')
  assert.match(p.copy,/单机战报/)
  assert.ok(p.copy.includes(r.moments[1].text))
  assert.deepEqual(p.notices,['当前设备无法保存，请复制战报','复制失败，请保存图片','战报已复制'])
})

test('聚会趣味称号只记录已完成真人互动，导出不含账号、票据或房间标识',()=>{
  const room={players:[{id:'seatA',uid:'privateA',name:'小七',avatar:1},{id:'seatB',name:'初夏',avatar:3},{id:'botC',name:'机器人',bot:true,avatar:2}]}
  const pair={id:'seatA',targetId:'seatB',ticket:'secretTicket'}
  for(const kind of ['toast','highfive','egg','tomato','roundToast'])recordExchange(room,{...pair,kind})
  recordExchange(room,{...pair,kind:'pairedFive',targetId:'botC'})
  assert.deepEqual(exchangeHighlights(room),[])
  recordExchange(room,{...pair,kind:'pairedFive'})
  recordExchange(room,{kind:'pairedFive',id:'seatB',targetId:'seatA'})
  const social=exchangeHighlights(room)
  assert.equal(social.length,1)
  assert.match(social[0].caption,/击掌 2 次/)
  const record=keepsake({total:1,players:[],social},null,false,'')
  assert.match(reportText(record),/默契搭档/)
  assert.doesNotMatch(JSON.stringify(record),/privateA|seatA|seatB|secretTicket/)
})
