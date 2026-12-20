import {test} from 'node:test'
import assert from 'node:assert/strict'
import {sketch} from '../client/sketch.js'
import {drawInk} from '../client/sketch-ink.js'
import {point,pen} from '../server/games/sketch-ink.js'

function board(id='me'){
  const buttons=new Map(),texts=[],sent=[],local={}
  const g={match:1,phase:'draw',deadline:61000,round:1,total:2,word:'火箭',category:'交通',length:2,
    rev:0,ink:'',turnId:'me',players:[{id:'me',score:0},{id:'you',score:0}],winnerIds:[]}
  if(id!=='me')delete g.word
  let area,submit
  const noop=()=>{}
  const ctx={save:noop,beginPath:noop,clip:noop,rect:noop,translate:noop,scale:noop,moveTo:noop,lineTo:noop,stroke:noop,restore:noop}
  const ui={width:296,height:515,now:1000,ctx,art:noop,actionClock:noop,box:noop,seat:noop,
    text:t=>texts.push(t),line:noop,icon:noop,dot:noop,avatar:noop,sound:noop,
    drag(label,x,y,w,h,handlers){area={x,y,w,h,handlers}},
    button(label,x,y,w,h,fn,fill,opts){if(!opts?.disabled)buttons.set(label,fn)},
    hit(label,x,y,w,h,fn){buttons.set(label,fn)}}
  function render(){
    texts.length=0
    buttons.clear()
    area=null
    sketch(ui,g,id,op=>sent.push(op),local,noop,{toast:noop,input(opts,fn){submit=fn}})
  }
  return {local,g,buttons,texts,sent,render,submit:t=>submit(t),area:()=>area}
}

test('画手点按隐藏后仍能作画，连续落笔即时预览，每次仅一个在途批次',()=>{
  const b=board()
  b.render()
  assert.ok(b.texts.includes('火箭'))
  b.buttons.get('隐藏画词')()
  b.render()
  assert.ok(!b.texts.includes('火箭'))
  const {x,y,w,h,handlers}=b.area()
  handlers.start(x,y)
  b.render()
  assert.equal(b.sent.length,1)
  handlers.move(x+w/2,y+h/2)
  handlers.end(x+w,y+h)
  b.render()
  assert.equal(b.sent.length,1)
  assert.equal(b.local.sketch.sheet,pen(0,1)+point(0,0)+point(256,192)+point(511,383))
  b.g.rev++
  b.g.ink=b.sent[0].chunk
  b.local.sketch.nextAt=0
  b.render()
  assert.equal(b.sent.length,2)
  assert.equal(b.sent[1].base,1)
  assert.equal(b.local.sketch.sheet,b.sent[0].chunk+b.sent[1].chunk)
  b.buttons.get('点开看词')()
  b.render()
  assert.ok(b.texts.includes('火箭'))
})

test('重连时只恢复服务器画板，选词和正在画的词都须主动点开',()=>{
  const b=board()
  b.local.hideSketch=true
  b.g.phase='choose'
  b.g.choices=[{word:'秘密词',category:'自然'}]
  b.render()
  assert.ok(!b.texts.includes('秘密词')&&!b.buttons.has('画词 秘密词'))
  b.buttons.get('点开看词')()
  b.render()
  assert.ok(b.texts.includes('秘密词'))
  b.g.phase='draw'
  b.render()
  b.area().handlers.start(75,175)
  b.render()
  b.local.hideSketch=true
  b.render()
  assert.equal(b.local.sketch.sheet,b.g.ink)
  assert.equal(b.local.sketch.sent,null)
  assert.ok(!b.texts.includes('火箭'))
  assert.ok(b.buttons.has('点开看词'))
})

test('猜词输入跨回合时不提交旧答案，旁观者没有输入或作画入口',()=>{
  for(const id of ['you','guest']){
    const b=board(id)
    b.g.ink=pen(1,1)+point(10,20)
    b.render()
    assert.equal(b.area(),null)
    if(id==='guest'){
      assert.ok(!b.buttons.has('输入答案')&&!b.buttons.has('放弃本题'))
      continue
    }
    b.buttons.get('输入答案')()
    b.g.phase='result'
    b.g.word='火箭'
    b.render()
    b.submit('火箭')
    assert.deepEqual(b.sent,[])
  }
})

test('大屏和手机在不同像素密度下使用相同落笔坐标',()=>{
  const ink=pen(1,1)+point(7,10)+point(29,54)+pen(2,1)+point(78,86)
  for(const width of [268,1024]){
    const trace=[]
    const ctx=new Proxy({},{
      get:(target,key)=>target[key]??((...args)=>trace.push([key,...args]))
    })
    drawInk(ctx,ink,10,20,width,width*.75)
    assert.deepEqual(trace.find(t=>t[0]==='scale'),['scale',width/512,width/512])
    assert.deepEqual(trace.filter(t=>t[0]==='moveTo'),[['moveTo',7,10],['moveTo',78,86]])
    assert.equal(trace.filter(t=>t[0]==='stroke').length,2)
    assert.equal(trace.at(-1)[0],'restore')
  }
})
