import test from 'node:test'
import assert from 'node:assert/strict'
import {painter} from '../client/draw.js'
import {characterFrame,characterPose,characterTick} from '../client/characters.js'

function table(){
  const a={id:'a',avatar:0,count:3},b={id:'b',avatar:0,count:4}
  const game={players:[a,b],turnId:b.id,phase:'play'}
  const s={room:{gameId:'test',code:'123123',serial:4,game},session:{id:'a'},bubbles:[]}
  const ui={clock:{hot:false},tween:0}
  const step=now=>characterFrame(ui,s,now)
  const seat=id=>characterPose(ui,id)
  step(1000)
  return {a,b,game,s,ui,step,seat}
}

test('同款头像按座位各自眨眼，空闲重绘有上限，弹窗与低帧率下休眠',()=>{
  const {s,ui,step,seat}=table()
  assert.equal(seat('b').mood,'focus')
  assert.equal(seat('a').active,false)
  ui.clock.hot=true
  step(3400)
  assert.equal(seat('a').blink,true)
  assert.equal(seat('b').mood,'sweat')
  assert.ok(!characterTick(ui,s,3479))
  assert.ok(characterTick(ui,s,3480))
  step(3640)
  assert.equal(seat('a').blink,false)
  assert.ok(!characterTick(ui,s,3700))
  for(const key of ['lowFx','reducedMotion']){
    ui[key]=true
    step(3800)
    assert.equal(seat('b').mood,'sweat')
    assert.equal(seat('a').bob,undefined)
    assert.ok(!characterTick(ui,s,9999))
    ui[key]=false
  }
  s.modal={type:'invite'}
  step(4200)
  assert.equal(ui.characters,null)
  assert.ok(!characterTick(ui,s,9999))
})

test('只从公开动作匹配赢家、全下、炸弹与被迫摸牌，不读私有信息',()=>{
  const {a,b,game,ui,seat,step}=table()
  for(const data of [game,a,b])for(const field of ['hand','mine','word','role','answer','cards','partnerHand','targetId'])
    Object.defineProperty(data,field,{get(){throw Error('读取了 '+field)}})
  a.allIn=true
  step(1100)
  assert.equal(seat('a').mood,'shades')
  a.allIn=false
  game.lastAction={id:'a'}
  ui.feedback={boom:true}
  step(1200)
  assert.equal(seat('a').mood,'smirk')
  assert.equal(seat('b').mood,'shock')
  step(2800)
  assert.equal(seat('b').mood,'focus')
  game.top={value:'draw4'}
  game.lastEvent={type:'accept',id:'a'}
  a.count+=4
  ui.feedback={drawId:'a'}
  step(2900)
  assert.equal(seat('a').mood,'cry')
  game.phase='ended'
  game.winners=[{id:'b'}]
  ui.feedback={winners:['b']}
  step(3100)
  assert.equal(seat('b').mood,'happy')
  assert.equal(seat('a').mood,null)
  step(3240)
  assert.ok(seat('b').bob<0)
})

test('救援、拆弹出局、等待答题或投票时采用公开状态，头像不暗示选了谁',()=>{
  const {game,a,b,ui,step,seat}=table()
  Object.assign(game,{phase:'rescue',danger:2,drawId:'b',rescuerId:'a'})
  step(1500)
  assert.equal(seat('a').mood,'sweat')
  assert.equal(seat('b').mood,'shock')
  Object.assign(game,{phase:'play',turnId:'a'})
  b.alive=false
  step(2000)
  assert.equal(seat('b').mood,'down')
  assert.ok(seat('b').burnt)
  b.alive=true
  game.turnId=null
  for(const [phase,flag] of [['vote','voted'],['reveal','confirmed'],['answer','done'],['predict','done']]){
    game.phase=phase
    a[flag]=false
    ui.clock.hot=false
    step(2300)
    assert.equal(seat('a').mood,'focus')
    assert.equal(seat('b').mood,'think')
    ui.clock.hot=true
    a[flag]=true
    step(2400)
    assert.equal(seat('a').mood,null)
    assert.equal(seat('b').mood,'sweat')
  }
})

test('鸡蛋落地再触发目标表情，双向碰杯双方回应，未响应的玩家保持原状',()=>{
  const {s,ui,game,step,seat}=table()
  game.players.push({id:'c',avatar:0})
  const e={kind:'egg',id:'a',targetId:'b',at:1100}
  s.bubbles=[e]
  ui.lowFx=true
  step(1659)
  assert.equal(seat('a').mood,'smirk')
  assert.equal(seat('b').mood,'focus')
  step(1660)
  assert.equal(seat('b').mood,'egg')
  ui.lowFx=false
  e.kind='pairedToast'
  step(1800)
  assert.equal(seat('a').mood,'happy')
  assert.equal(seat('b').mood,'happy')
  assert.equal(seat('c').mood,null)
  e.kind='roundToast'
  step(1900)
  assert.equal(seat('b').mood,'focus')
  s.bubbles=[{kind:'cry',id:'b',at:2000}]
  step(2100)
  assert.equal(seat('b').mood,'cry')
  s.quiet=true
  step(2200)
  assert.equal(seat('b').mood,'focus')
  s.quiet=false
  ui.reducedMotion=true
  s.bubbles=[{kind:'flower',id:'a',targetId:'b',at:2400}]
  step(2400)
  assert.equal(seat('b').mood,'flower')
  assert.equal(seat('b').wave,undefined)
  step(4500)
  assert.equal(seat('b').mood,'focus')
})

test('重连、换桌和手数变更不重播上一手的瞬时表情',()=>{
  const {s,game,ui,step,seat}=table()
  game.lastAction={id:'b'}
  ui.feedback={boom:true}
  step(1150)
  assert.equal(seat('b').mood,'smirk')
  s.room.serial++
  step(1250)
  assert.equal(seat('b').mood,'focus')
  ui.feedback={boom:true}
  step(1300)
  assert.equal(seat('b').mood,'smirk')
  game.handNumber=2
  step(1400)
  assert.equal(seat('b').mood,'focus')
  s.online=false
  step(1500)
  assert.equal(ui.characters,null)
  s.online=true
  ui.feedback={boom:true}
  step(1600)
  assert.equal(seat('b').mood,'focus')
  ui.tween=1
  ui.feedback={boom:true}
  step(1800)
  assert.equal(seat('b').mood,'focus')
})

test('八个角色适配旧版 Canvas 的椭圆降级，绘制不会改变操作区或泄露变换',()=>{
  let depth=0,paths=0
  const ctx={save(){depth++},restore(){depth--}}
  for(const name of ['beginPath','closePath','arc','arcTo','clip','lineTo','moveTo','scale','translate','rotate',
    'quadraticCurveTo','bezierCurveTo','fill','stroke'])ctx[name]=(...args)=>{
      assert.ok(args.every(Number.isFinite),name)
      paths++
    }
  const ui=painter(ctx,{})
  for(let i=0;i<8;i++)for(const size of [21,48])for(const mood of [
    null,'coin','flower','tomato','salute','highfive','blank','smirk','shock','cry','legend','think'
  ]){
    ui.avatar(i,26,26,size,mood)
    assert.equal(depth,0)
  }
  assert.equal(typeof ctx.ellipse,'function')
  assert.ok(paths>0)
  assert.deepEqual(ui.targets,[])
})
