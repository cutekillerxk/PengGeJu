// Drive the real browser build with local, synthetic room snapshots. No
// account, game action or authentication request is sent to a real room.
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { launchPlaytest, markGuideRead } from './open-lobby.js'
import * as fuse from '../server/games/fuse.js'
import * as spy from '../server/games/spy.js'
import * as uno from '../server/games/uno.js'
import * as ddz from '../server/games/ddz.js'
import * as poker from '../server/games/poker.js'

await mkdir('.artifacts',{recursive:true})
const seats = ['阿岚','栗子','小木','毛豆','饼干','阿春'].map((name,avatar)=>({
  id:'seat'+avatar, name, avatar, playing:true, online:true, score:0, ready:true,
}))
const cases = [
  ['fuse',fuse,4,6000,'后搭档出局'],
  ['uno',uno,4,2000,'内可补报 UNO'],
  ['poker',poker,6,30000,'后自动弃牌'],
  ['ddz',ddz,3,45000,'后出最小单牌'],
  ['spy',spy,6,30000,'后结束投票'],
]
function setup([gameId,engine,count,clockMs],serial){
  const players=seats.slice(0,count)
  const s=engine.create(players)
  if(engine===ddz)ddz.act(s,s.turnId,{type:'bid',score:3,seq:s.seq})
  if(engine===fuse){
    const partner=s.players[2]
    s.turnId=s.drawId=partner.id
    partner.hand=['skip','scan']
    s.players[0].hand=['kit','scan','skip','gift']
    s.deck[0]='alarm'
    fuse.act(s,partner.id,{type:'draw',seq:s.seq})
    assert.equal(s.phase,'rescue')
  }
  if(engine===uno){
    s.phase='uno'
    s.turnId=players[0].id
    s.players[0].hand.length=1
    s.message=players[0].name+' 只剩 1 张牌'
  }
  if(engine===spy){
    for(const p of players)spy.act(s,p.id,{type:'confirm'})
    while(s.phase==='speak')spy.tick(s,s.deadline)
    assert.equal(s.phase,'vote')
  }
  const id=s.rescuerId||s.turnId||players[0].id
  const game={...engine.view(s,id),handNumber:1,match:serial,decision:4,clockMs,canExtend:engine===ddz||engine===poker}
  return {id,room:{code:'123456',hostId:id,serial,gameId,players,settingsVersion:0,game}}
}
const { url: origin, browser, close } = await launchPlaytest()
try{
  for(const [width,height] of [[390,844],[320,568],[844,390]]){
    const page=await browser.newPage({viewport:{width,height},hasTouch:true})
    const errors=[],actions=[]
    let socket
    page.setDefaultTimeout(3200)
    page.on('pageerror',e=>errors.push(e.message))
    await markGuideRead(page,origin)
    await page.routeWebSocket('**/ws',ws=>{
      socket=ws
      ws.onMessage(raw=>{
        const message=JSON.parse(raw)
        if(message.type==='ping')ws.send(JSON.stringify({type:'pong',time:message.time,now:Date.now()}))
        else actions.push(message)
      })
    })
    await page.goto(origin,{waitUntil:'networkidle'})
    await page.evaluate(()=>{
      const ctx=document.querySelector('canvas').getContext('2d')
      const fill=ctx.fillRect.bind(ctx),text=ctx.fillText.bind(ctx)
      window.paints=[]
      ctx.fillRect=(x,y,w,h)=>{
        if(!x&&!y&&w===innerWidth&&h===innerHeight)window.paints=[]
        fill(x,y,w,h)
      }
      ctx.fillText=(t,x,y,...args)=>{
        const pos=ctx.getTransform().transformPoint({x,y})
        const scale=ctx.canvas.width/innerWidth
        window.paints.push({t:String(t),x:pos.x/scale,y:pos.y/scale})
        text(t,x,y,...args)
      }
    })
    for(const [idx,spec] of cases.entries()){
      const {id,room}=setup(spec,idx+1)
      socket.send(JSON.stringify({type:'session',id,token:'local',code:room.code}))
      socket.send(JSON.stringify({type:'state',now:Date.now(),room:{...room,game:null}}))
      const g=room.game
      g.deadline=Date.now()+Math.min(2950,g.clockMs)
      const publish=()=>socket.send(JSON.stringify({type:'state',now:Date.now(),room}))
      publish()
      const path='.artifacts/clock-'+room.gameId+(width===390?'':'-'+width)+'.png'
      try{
        await page.waitForFunction(label=>window.paints.some(p=>p.t===label||/^轮到你 [123] 秒$/.test(p.t)),spec[4])
        await page.screenshot({path})
        const result=await page.evaluate(()=>window.paints)
        const timer=result.find(p=>p.t===spec[4]||/^轮到你 [123] 秒$/.test(p.t))
        assert.ok(timer&&timer.y>=10&&timer.y<height-8,JSON.stringify(timer))
        assert.ok(width===844&&room.gameId==='spy'||timer.t===spec[4],'竖屏应该显示完整倒计时')
        if(room.gameId==='fuse'&&width===844){
          const save=page.getByRole('button',{name:'拆弹救搭档',exact:true})
          const b=await save.boundingBox()
          assert.ok(b&&b.y>=0&&b.y+b.height<=height)
          await page.mouse.move(width/2,height/2)
          await page.mouse.wheel(0,-500)
          await page.waitForFunction(()=>window.paints.some(p=>/^救搭档 [123] 秒$/.test(p.t)))
          await page.waitForTimeout(170)
          assert.ok(await page.evaluate(()=>window.paints.some(p=>/^救搭档 [123] 秒$/.test(p.t))))
          await page.mouse.wheel(0,500)
          await page.waitForFunction(()=>window.paints.some(p=>p.t==='后搭档出局'))
        }
        const extend=page.getByRole('button',{name:'加时 15 秒',exact:true})
        if(g.canExtend&&timer.t===spec[4]){
          await extend.tap()
          await page.waitForTimeout(90)
          assert.deepEqual(actions.at(-1),{type:'extend',deadline:g.deadline})
          g.deadline+=15000
          g.clockMs+=15000
          g.canExtend=false
          publish()
          await page.waitForFunction(()=>window.paints.some(p=>p.t==='加时成功'))
        }else assert.equal(await extend.count(),0)
        assert.deepEqual(errors,[])
        console.log(width+'×'+height,room.gameId,timer.t)
      }catch(e){
        await page.screenshot({path})
        console.error(path,errors,await page.evaluate(()=>window.paints.map(p=>p.t).slice(-25)))
        throw e
      }
    }
    await page.close()
  }
}finally{await close()}
