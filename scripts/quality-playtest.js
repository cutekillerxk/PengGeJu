import assert from 'node:assert/strict'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import {checkGestures} from './check-gestures.js'
import {games} from '../server/game-registry.js'
import {examples} from '../server/bots/sketch.js'
import {requireIsolatedTest,runtimeEnv} from './playtest-server.js'

// Exercise the real web renderer and touch targets, without a server, accounts,
// or timing races against bots. Only the room transport is replaced. All views
// come from the game engines, from the perspective of a player due to act.
requireIsolatedTest()
const {version}=JSON.parse(await readFile('package.json','utf8'))
const out='.artifacts/quality290'
await mkdir(out,{recursive:true})
const primary={
  spy:/^查看我的词语$/,uno:/^摸 1 张$/,ddz:/^(不叫|[123]分)$/,
  poker:/^(弃牌|过牌|跟注 .+|加注)$/,fuse:/^抽一张$/,sync:/^锁定答案$/,
  dice:/^叫 /,sketch:/^(输入答案|放弃本题)$/,tianji:/^锁定排阵$/
}
assert.deepEqual(Object.keys(primary).sort(),[...games.keys()].sort())
const names=['小满','柚子','栗子','橘子汽水','云朵','听雨','星星','慢吞吞','小熊','多多','奶糖','蓝鲸']
function scene(id,prepare){
  const {engine,practiceSize}=games.get(id)
  const n=id==='sketch'?4:practiceSize
  const players=Array.from({length:n},(_,i)=>({
    id:'p'+i,name:names[i],avatar:i%8,bot:false,online:true,playing:true,seated:true,ready:true,score:0
  }))
  const g=engine.create(players,{},0)
  // A wild opening requires a colour before regular draw controls appear.
  if(id==='uno'&&g.phase==='color')engine.act(g,g.turnId,{type:'color',color:'red',seq:g.seq},0)
  let me=g.turnId??players[0].id
  if(id==='sketch'){
    me=players[1].id
    g.choices[0]={word:'雪人',category:'自然'}
    const act=action=>engine.act(g,g.turnId,{round:g.round,...action},0)
    act({type:'choose',index:0})
    for(const chunk of examples['雪人'])act({type:'ink',chunk,base:g.rev})
  }
  if(prepare)me=prepare(engine,g,me)??me
  const game={...engine.view(g,me),decision:1,handNumber:1,match:1,clockMs:g.deadline}
  return {me,room:{gameId:id,code:'000000',serial:1,hostId:players[0].id,players,game,settingsVersion:1,
    uno:{mode:'party',challenge:true,timed:false},smallBlind:10,spySettings:{count:1200}}}
}

const transport=`
  export const standalone=false,storage=()=>new Map([['lobbyTourV1','done'],['sound','off']])
  export function discoverLan(){}
  export function connect({open,message}){
    const send=m=>message(JSON.stringify(m))
    window.showScene=({room,me},remaining)=>{
      const now=Date.now()
      room.game.deadline=now+remaining
      send({type:'session',code:room.code,id:me})
      send({type:'state',room,now})
    }
    queueMicrotask(open)
    window.actionsSent=[]
    return {send(raw){const m=JSON.parse(raw);if(m.type==='act')window.actionsSent.push(m.action)},close(){}}
  }`
const js=(await build({entryPoints:['client/web.js'],bundle:true,write:false,platform:'browser',
  define:{WEBP_COVERS:'false',...Object.fromEntries([...games.keys(),'practice','spy_practice']
    .map(k=>['ENABLE_'+k.toUpperCase(),'true']))},
  plugins:[{name:'fixture',setup(b){
    b.onLoad({filter:/[\\/]client[\\/]socket\.js$/},()=>({contents:transport,loader:'js'}))
  }}]
})).outputFiles[0].contents
const files=new Map([
  ['/',['text/html; charset=utf-8',await readFile('client/index.html')]],
  ['/app.js',['text/javascript; charset=utf-8',Buffer.from(js)]],
  ['/assets/click.wav',['audio/wav',await readFile('web/assets/click.wav')]]
])
for(const id of ['party',...games.keys()])files.set('/assets/'+id+'.png',['image/png',await readFile('web/assets/'+id+'.png')])

// Canvas labels and native buttons share the same CSS pixel coordinates.
// Read the actual time and prompt drawn in the last frame, not the adjacent
// seat rings or a fallback countdown pinned to the top of a scrolled page.
function instrument(){
  const ctx=CanvasRenderingContext2D.prototype,fill=ctx.fillText,rect=ctx.fillRect
  window.lines=[]
  ctx.fillRect=function(x,y,w,h){
    if(this.canvas===document.querySelector('canvas')&&x===0&&y===0&&w===innerWidth&&h===innerHeight)
      window.lines.length=0
    return rect.apply(this,arguments)
  }
  ctx.fillText=function(value,x,y){
    if(this.canvas===document.querySelector('canvas')){
      const pos=this.getTransform().transformPoint({x,y})
      pos.x*=innerWidth/this.canvas.width
      pos.y*=innerHeight/this.canvas.height
      const {width}=this.measureText(value)
      const left=pos.x-(this.textAlign==='center'?width/2:this.textAlign==='right'?width:0)
      window.lines.push({text:String(value),x:left,y:pos.y,w:width})
    }
    return fill.apply(this,arguments)
  }
}

function inspect(){
  const controls=Array.from(document.querySelectorAll('#actions button'),b=>{
    const {x,y,width:w,height:h}=b.getBoundingClientRect()
    const hit=document.elementFromPoint(x+w/2,y+h/2)===b
    return {label:b.getAttribute('aria-label'),x,y,w,h,hit}
  })
  const i=window.lines.findLastIndex(t=>t.text==='秒')
  return {controls,clock:i>0?window.lines.slice(i-1,i+2):[]}
}

function check(id,{controls,clock},width,height,urgent){
  const buttons=controls.filter(b=>primary[id].test(b.label))
  const expected=({ddz:4,poker:3,sketch:2})[id]??1
  assert.equal(buttons.length,expected,'本轮操作不齐。当前有 '+controls.map(b=>b.label).join('、'))
  assert.equal(clock.length,3,'操作区缺少倒计时或提示语')
  const [seconds,,hint]=clock
  assert.ok(Number(seconds.text)>0&&Number(seconds.text)<=60,'倒计时数字异常')
  assert.equal(Number(seconds.text)<=3,urgent,'倒计时阶段不正确')
  assert.ok(hint.text.length&&!hint.text.endsWith('…')&&hint.x+hint.w<=width&&seconds.x>=0,
    '倒计时文案被截断或超出屏幕')
  assert.ok(seconds.y>14&&seconds.y<height-14,'倒计时不在首屏')
  for(const b of buttons){
    const {x,y,w,h,hit,label}=b
    assert.ok(hit&&x>=0&&x+w<=width+1&&y>=0&&y+h<=height+1,label+' 被遮挡或超出首屏')
    assert.ok(w>=32&&h>=32,label+' 触控区过小')
    assert.ok(y>=seconds.y+13||y+h<=seconds.y-13,label+' 与倒计时冲突')
  }
  return {buttons:buttons.map(({label,x,y,w,h})=>[label,x,y,w,h]),seconds:seconds.text,
    y:seconds.y,hint:hint.text}
}

// Build the contact sheets from this run's screenshots only. A failed check
// leaves its individual diagnostic images; an old frame cannot fill its slot.
async function sheets(context){
  const sheet=await context.newPage()
  for(const [width,urgent] of [[320,false],[390,false],[320,true]]){
    const frames=report.scenes.filter(s=>s.width===width)
    const height=frames[0].height,stage=urgent?'最后三秒':'常规回合'
    const title='碰个局  ·  v'+version+'    '+width+' × '+height+'    '+stage
    const file=out+'/'+(urgent?'urgent-':'overview-')+width+'.png'
    const pics=await Promise.all(frames.map(async frame=>{
      const name=urgent?frame.file.replace('.png','-urgent.png'):frame.file
      return 'data:image/png;base64,'+(await readFile(out+'/'+name)).toString('base64')
    }))
    await sheet.setViewportSize({width:3*width+64,height:3*height+126})
    await sheet.setContent(`<style>
      body{background:#161833;color:#fff;margin:16px;display:grid;gap:16px;
        grid-template-columns:repeat(3,1fr);font:bold 24px/46px sans-serif}
      header{grid-column:1/-1}
      img{border-radius:16px}
    </style><header>${title}</header>`+pics.map(src=>'<img src="'+src+'">').join(''))
    await sheet.screenshot({path:file})
  }
  await sheet.close()
}

const report={version,scenes:[],errors:[]}
const browser=await chromium.launch({channel:process.env.TEST_BROWSER||'chrome',headless:true,
  args:['--no-proxy-server','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND'],env:runtimeEnv()})
try{
  const context=await browser.newContext({isMobile:true,hasTouch:true,reducedMotion:'reduce',
    deviceScaleFactor:1,serviceWorkers:'block'})
  const base='http://127.0.0.1/'
  await context.route('**/*',route=>{
    const url=new URL(route.request().url())
    const pair=url.origin+'/'===base&&files.get(url.pathname)
    if(pair)return route.fulfill({contentType:pair[0],body:pair[1]})
    report.errors.push('已阻止意外资源请求')
    return route.abort()
  })
  await context.routeWebSocket(/.*/,ws=>{report.errors.push('已阻止 WebSocket 请求');return ws.close()})
  context.on('weberror',e=>report.errors.push(e.error().message))
  await context.addInitScript(instrument)
  const page=await context.newPage()
  page.setDefaultTimeout(6000)
  for(const [id,{title}] of games){
    const fixture=scene(id)
    const screens=[[320,568],[390,844]]
    if(id==='ddz')screens.push([568,320],[844,390])
    for(const [width,height] of screens){
      const key=id+'-'+width+'x'+height
      const row={id,title,width,height,file:key+'.png'}
      report.scenes.push(row)
      try{
        await page.setViewportSize({width,height})
        await page.goto(base,{waitUntil:'domcontentloaded'})
        for(const urgent of [false,true]){
          await page.evaluate(async ({fixture,urgent})=>{
            window.showScene(fixture,urgent?3000:fixture.room.game.clockMs)
            await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))
          },{fixture,urgent})
          if(id==='sync'&&!urgent)await page.getByRole('button',{name:/^选择 A /}).tap()
          await page.screenshot({path:out+'/'+key+(urgent?'-urgent':'')+'.png'})
          row[urgent?'urgent':'normal']=check(id,await page.evaluate(inspect),width,height,urgent)
        }
        assert.deepEqual(row.urgent.buttons,row.normal.buttons,'最后三秒主操作跳位')
        assert.equal(row.urgent.y,row.normal.y,'最后三秒倒计时跳位')
        console.log('通过',key,row.normal.hint,'→',row.urgent.hint)
      }catch(error){
        const msg=key+' '+error.message
        console.error(msg)
        report.errors.push(msg)
      }
    }
  }
  if(!report.errors.length)await sheets(context)
  await checkGestures(page,base,scene,out)
}finally{
  await browser.close()
  await writeFile(out+'/report.json',JSON.stringify(report,null,2)+'\n')
}
console.log('v'+version,report.scenes.length+' 个布局，结果见 '+out+'/report.json')
assert.deepEqual(report.errors,[])
