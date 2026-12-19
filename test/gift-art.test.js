import test from 'node:test'
import assert from 'node:assert/strict'
import {drawGift,drawFlight} from '../client/gift-art.js'

const kinds=['flower','tomato','egg','toast','highfive','coin']
const start={x:73,y:672}, end={x:330,y:121}

// Small Canvas2D subset: no fonts, images or browser APIs available.
function record(draw){
  const stack=[],commands=[],alpha=[]
  const ctx={
    globalAlpha:.6,lineCap:'butt',lineJoin:'miter',lineWidth:8,fillStyle:'blue',strokeStyle:'green',
    save(){stack.push({...this})},
    restore(){assert.ok(stack.length);Object.assign(this,stack.pop())},
  }
  for(const method of ['beginPath','moveTo','lineTo','closePath','bezierCurveTo','quadraticCurveTo',
    'arc','translate','scale','rotate','fill','stroke']){
    ctx[method]=(...args)=>{
      assert.ok(args.every(Number.isFinite),method)
      if(method==='fill'||method==='stroke'){
        assert.ok(ctx.globalAlpha>0&&ctx.globalAlpha<=.6)
        alpha.push(ctx.globalAlpha)
        args.push(ctx[method+'Style'],ctx.globalAlpha)
      }
      commands.push([method,...args])
    }
  }
  const before={...ctx}
  draw(ctx)
  assert.equal(stack.length,0)
  assert.deepEqual(ctx,before)
  return {commands,alpha,origin:commands.find(c=>c[0]==='translate')?.slice(1)}
}
const frame=(kind,t,scale,from=start,to=end)=>record(ctx=>drawFlight(ctx,kind,from,to,t,scale))

test('六种道具独立矢量绘制，直径按比例缩放且不污染牌桌画笔',()=>{
  const designs=new Set()
  for(const kind of kinds){
    const {commands,alpha,origin}=record(ctx=>drawGift(ctx,kind,25,70,24))
    assert.deepEqual(origin,[25,70])
    assert.deepEqual(commands.find(c=>c[0]==='scale'),['scale',.5,.5])
    assert.ok(alpha.length>0)
    designs.add(JSON.stringify(commands))
  }
  assert.equal(designs.size,6)
})

test('各道具从绝对坐标出发，560ms 命中，跳帧与视口缩放不改变落点',()=>{
  const bursts=new Set()
  for(const kind of kinds){
    assert.deepEqual(frame(kind,0).origin,[start.x,start.y])
    const near=frame(kind,.55999).origin
    assert.ok(Math.hypot(near[0]-end.x,near[1]-end.y)<.1)
    for(const scale of [.55,1.4]){
      for(const t of [.56,.609,.72,.94]){
        const {origin,alpha}=frame(kind,t,scale)
        assert.deepEqual(origin,[end.x,end.y])
        assert.ok(alpha.length>0)
      }
    }
    const impact=frame(kind,.8)
    assert.deepEqual(frame(kind,.8),impact)
    bursts.add(JSON.stringify(impact.commands))
    assert.ok(Math.max(...frame(kind,.999).alpha)<.01)
  }
  assert.equal(bursts.size,6)
})

test('同席位小跳、纵向避开直线、横屏顶部向桌内飞行',()=>{
  const mid=(from,to)=>frame('flower',.28,1,from,to).origin
  const [x,y]=mid(start,start)
  assert.equal(x,start.x)
  assert.ok(y<start.y&&y>start.y-36)
  const [side]=mid(start,{x:start.x,y:92})
  assert.ok(side>start.x)
  const [center,arc]=mid({x:700,y:34},{x:100,y:34})
  assert.ok(Math.abs(center-400)<.01)
  assert.ok(arc>34&&arc<120)
  const [,tilted]=mid({x:50,y:102},{x:688,y:35})
  assert.ok(tilted>25)
})

test('未知道具、未开始及过期互动不绘制',()=>{
  for(const kind of ['other','constructor','__proto__']){
    assert.equal(record(ctx=>drawGift(ctx,kind,8,8,24)).commands.length,0)
    assert.equal(frame(kind,.7).commands.length,0)
  }
  for(const t of [-1,1,2,NaN])assert.equal(frame('egg',t).commands.length,0)
  assert.equal(frame('egg',.1,0).commands.length,0)
})
