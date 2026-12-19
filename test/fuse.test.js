import test from 'node:test'
import assert from 'node:assert/strict'
import {create,act,tick,view} from '../server/games/fuse.js'
import {fuseAction} from '../server/bots/fuse.js'

const players=n=>Array.from({length:n},(_,i)=>({id:'p'+i,name:'玩家'+i,avatar:i%8,bot:i!==0}))
const fresh=(n=4,options={})=>create(players(n),options,0)
const move=(s,type,params={},id=s.turnId,now=1)=>act(s,id,{type,seq:s.seq,...params},now)
function reject(s,type,params={},id=s.turnId,now=1){
  const before=structuredClone(s)
  assert.throws(()=>move(s,type,params,id,now))
  assert.deepEqual(s,before)
}
function danger(){
  const s=fresh()
  s.players[0].hand=[]
  s.deck=['alarm','skip','alarm','alarm']
  move(s,'draw',{},'p0',20)
  return s
}

test('仅 4/6/8/10 人成对开局，单堆包含人数减一枚炸弹，同队对坐，首抽逐局轮转',()=>{
  for(const n of [0,1,2,3,5,7,9,11,12])assert.throws(()=>fresh(n))
  assert.throws(()=>create([...players(3),players(1)[0]]))
  assert.throws(()=>fresh(4,{direction:0}))
  for(const n of [4,6,8,10])for(let handNumber=1;handNumber<=n+1;handNumber++){
    const s=fresh(n,{handNumber})
    assert.equal(s.turnId,'p'+((handNumber-1)%n))
    assert.equal(s.deadline,20000)
    assert.equal(s.deck.filter(k=>k==='alarm').length,n-1)
    assert.equal(view(s,'guest').danger,n-1)
    assert.ok(!('piles' in s))
    for(const [i,p] of s.players.entries()){
      assert.equal(p.team,1+i%(n/2))
      assert.equal(p.hand.length,4)
      assert.equal(p.hand.filter(k=>k==='kit').length,1)
      assert.ok(p.hand.includes('scan')&&!p.hand.includes('alarm'))
      assert.equal(view(s,p.id).partnerId,s.players[(i+n/2)%n].id)
    }
  }
})

test('自定义队伍重新排座，组内保留先后，拒绝漏选、超员和非法队号',()=>{
  const teams={p0:2,p1:2,p2:1,p3:1}
  const s=fresh(4,{teams,direction:-1})
  assert.deepEqual(s.players.map(p=>p.id),['p2','p0','p3','p1'])
  assert.equal(view(s,'p3').partnerId,'p2')
  s.deck[0]='scan'
  move(s,'draw')
  assert.equal(s.turnId,'p1')
  for(const p0 of [undefined,0,1,3,1.5,'2',null])assert.throws(()=>fresh(4,{teams:{...teams,p0}}))
})

test('同队共享查看前三张，随抽牌实时更新，不向对手或旁观者泄露私有数据',()=>{
  const s=fresh()
  s.players[0].hand=['scan','scan','gift','skip']
  s.players[1].hand=['bottom']
  s.deck=['gift','reverse','alarm','skip']
  move(s,'scan',{},'p0',19000)
  const me=view(s,'p0'),mate=view(s,'p2')
  assert.deepEqual(me.peek,['gift','reverse','alarm'])
  assert.deepEqual(mate.peek,me.peek)
  assert.deepEqual(mate.partnerHand,me.hand)
  assert.deepEqual(mate.hand,me.partnerHand)
  assert.equal(me.deadline,25000)
  assert.equal(me.toolsUsed,1)
  for(const id of ['p1','p3','guest']){
    const g=view(s,id)
    assert.deepEqual(g.peek,[])
    assert.ok(g.players.every(p=>!('hand' in p)))
    assert.ok(!('deck' in g||'lastDraw' in g))
    if(id==='guest'){
      assert.deepEqual([g.hand,g.partnerHand],[[],[]])
      assert.equal(g.team,null)
      assert.equal(g.partnerId,null)
    }
  }
  me.peek.length=mate.partnerHand.length=me.hand.length=0
  me.players[1].name='改名'
  assert.equal(s.peek[1].length,3)
  assert.equal(s.players[0].hand.length,3)
  assert.equal(s.players[1].name,'玩家1')
  move(s,'scan',{},'p0',19200)
  reject(s,'skip',{},'p0',19300)
  move(s,'draw',{},'p0',19400)
  for(const id of ['p0','p2']){
    const g=view(s,id)
    assert.deepEqual(g.peek,['reverse','alarm'])
    assert.equal(g.drawn,'gift')
  }
  for(const id of ['p1','p3','guest'])assert.equal(view(s,id).drawn,null)
  move(s,'bottom')
  assert.equal(view(s,'p0').drawn,null)
  assert.deepEqual(view(s,'p2').peek,['reverse','alarm'])
  assert.equal(view(s,'p3').drawn,'skip')
  assert.deepEqual(s.players[1].hand,['skip'])
  s.players[2].hand=['bottom']
  move(s,'bottom')
  assert.deepEqual(view(s,'p2').peek,['reverse'])
  assert.equal(s.phase,'rescue')
  assert.equal(s.lastEvent.alarm,true)
})

test('每队情报相互独立，洗牌会清除全部情报且不改变剩余牌组成',()=>{
  const s=fresh()
  s.players[0].hand=['scan','skip']
  s.players[1].hand=['scan','shuffle']
  s.deck=['gift','skip','alarm','skip','alarm','alarm']
  move(s,'scan')
  move(s,'skip')
  move(s,'scan')
  assert.notEqual(s.peek[1],s.peek[2])
  const pool=[...s.deck].sort()
  move(s,'shuffle')
  assert.deepEqual([...s.deck].sort(),pool)
  for(const p of s.players)assert.deepEqual(view(s,p.id).peek,[])
})

test('赠送须另付一张牌，仅限在场队友，卡面不写入任何公开消息',()=>{
  const s=fresh()
  const [me,,mate]=s.players
  me.hand=['gift','kit','skip']
  mate.hand=[]
  for(const card of [null,'gift','alarm','scan'])reject(s,'gift',{card})
  for(const targetId of ['p0','p1','guest'])reject(s,'gift',{card:'kit',targetId})
  mate.alive=false
  reject(s,'gift',{card:'kit'})
  mate.alive=true
  const copy=structuredClone(s)
  move(s,'gift',{card:'kit'})
  move(copy,'gift',{card:'skip'})
  assert.deepEqual(me.hand,['skip'])
  assert.deepEqual(view(s,'p2').hand,['kit'])
  assert.equal(s.lastEvent.targetId,mate.id)
  assert.deepEqual(view(s,'p1'),view(copy,'p1'))
  assert.deepEqual(view(s,'guest'),view(copy,'guest'))
  assert.equal(s.turnId,'p0')
  me.hand=['gift','gift']
  move(s,'gift',{card:'gift'})
  assert.deepEqual(mate.hand,['kit','gift'])
  assert.equal(me.hand.length,0)
})

test('逆向轮转跳过出局者；连抽不能直接转嫁，反转和跳过各免抽一次',()=>{
  const s=fresh(6)
  s.players[0].hand=['reverse','skip']
  s.players[5].alive=false
  s.players[4].hand=['double']
  s.players[3].hand=['double','reverse']
  const deck=[...s.deck]
  move(s,'reverse')
  assert.equal(s.direction,-1)
  assert.equal(s.turnId,'p4')
  move(s,'double')
  assert.equal(s.turnId,'p3')
  assert.equal(s.remaining,2)
  reject(s,'double')
  move(s,'reverse')
  assert.equal(s.turnId,'p3')
  assert.equal(s.direction,1)
  assert.equal(s.remaining,1)
  move(s,'double')
  s.players[4].hand=['skip','skip']
  move(s,'skip')
  assert.equal(s.turnId,'p4')
  assert.equal(s.remaining,1)
  move(s,'skip')
  assert.equal(s.turnId,'p0')
  assert.deepEqual(s.deck,deck)
})

test('旧的双堆技能、越权、过期指令、重复请求和无牌操作均不改变局面',()=>{
  const s=fresh()
  s.players[0].hand=['scan','kit']
  for(const type of ['kit','lock','swap','reverse','skip','shuffle','double','gift','route','bottom','decline','rescue',null]){
    reject(s,type)
  }
  reject(s,'scan',{},'p1')
  reject(s,'draw',{},'guest')
  reject(s,'draw',{},'p0',s.deadline)
  move(s,'scan')
  reject(s,'draw',{seq:0})
  reject(s,'scan')
})

test('自动拆弹优先且只消耗一张，三处放回的公开视图一致，情报全清',()=>{
  const s=fresh()
  s.deck=['alarm','scan','skip','alarm','alarm']
  s.players[0].hand=['kit','kit','scan']
  move(s,'scan')
  move(s,'draw',{},'p0',11)
  assert.equal(s.phase,'route')
  assert.equal(s.deadline,10011)
  assert.equal(s.players[0].saves,1)
  assert.deepEqual(s.players[0].hand,['kit'])
  assert.equal(view(s,'guest').danger,2)
  reject(s,'draw')
  reject(s,'route',{slot:0})
  reject(s,'route',{slot:'middle'},'p2')
  let visible
  for(const [slot,i] of [['front',0],['middle',2],['back',4]]){
    const copy=structuredClone(s),expected=[...s.deck]
    expected.splice(i,0,'alarm')
    move(copy,'route',{slot},'p0',55)
    assert.deepEqual(copy.deck,expected)
    assert.equal(copy.turnId,'p1')
    assert.deepEqual(view(copy,'p2').peek,[])
    const g=view(copy,'p1')
    assert.equal(g.danger,3)
    if(visible)assert.deepEqual(visible,g)
    visible=g
  }
})

test('救援窗口固定六秒，仅队友有权操作，放回后从原抽牌者继续',()=>{
  const s=danger()
  assert.equal(s.phase,'rescue')
  assert.equal(s.rescuerId,'p2')
  assert.equal(s.deadline,6020)
  assert.equal(view(s,'p2').canRescue,true)
  for(const id of ['p0','p1','p3','guest']){
    const g=view(s,id)
    assert.equal(g.canRescue,false)
    assert.equal(fuseAction(g,id),null)
    reject(s,'rescue',{},id)
    reject(s,'decline',{},id)
  }
  reject(s,'draw',{},'p2')
  reject(s,'rescue',{},'p2',s.deadline)
  const observer=view(s,'p1'),helper=s.players[2]
  helper.hand[0]='scan'
  assert.deepEqual(view(s,'p1'),observer)
  assert.equal(view(s,'p2').canRescue,false)
  reject(s,'rescue',{},'p2')
  assert.equal(fuseAction(view(s,'p2'),'p2').type,'decline')
  helper.hand[0]='kit'
  const original=[...helper.hand]
  const a=fuseAction(view(s,'p2'),'p2')
  assert.deepEqual(a,{type:'rescue',seq:s.seq})
  act(s,'p2',a,s.deadline-1)
  assert.equal(helper.helps,1)
  assert.equal(helper.saves,1)
  assert.deepEqual(helper.hand,original.slice(1))
  assert.equal(s.turnId,'p2')
  assert.equal(s.drawId,'p0')
  assert.equal(s.phase,'route')
  assert.ok(s.players[0].alive)
  reject(s,'rescue',{seq:a.seq},'p2',6021)
  reject(s,'route',{slot:'front'},'p0',6021)
  move(s,'route',{slot:'front'},'p2',6022)
  assert.equal(s.deck[0],'alarm')
  assert.equal(s.turnId,'p1')
  assert.equal(view(s,'guest').danger,3)
})

test('连抽首张遇险并获救，归还超时后仍须第二抽；若出局则取消余下抽牌',()=>{
  const s=fresh()
  s.players[0].hand=['double']
  s.players[1].hand=[]
  s.deck=['alarm','scan','alarm','alarm']
  move(s,'double')
  move(s,'draw')
  const copy=structuredClone(s)
  move(copy,'decline',{},'p3')
  assert.equal(copy.turnId,'p2')
  assert.equal(copy.remaining,1)
  assert.equal(copy.players[1].alive,false)
  move(s,'rescue',{},'p3')
  assert.equal(tick(s,s.deadline),true)
  assert.equal(s.phase,'play')
  assert.equal(s.turnId,'p1')
  assert.equal(s.remaining,1)
  assert.equal(view(s,'p3').danger,3)
})

test('超时自动抽牌，救援超时淘汰；仅存一队时已出局的队友同样获胜',()=>{
  const s=fresh()
  s.deck=['alarm','alarm','alarm']
  for(const p of s.players)p.hand=[]
  assert.equal(tick(s,s.deadline-1),false)
  assert.equal(tick(s,s.deadline),true)
  assert.equal(s.phase,'rescue')
  assert.equal(tick(s,s.deadline),true)
  assert.equal(s.players[0].alive,false)
  assert.equal(s.turnId,'p1')
  move(s,'draw')
  move(s,'decline',{},'p3')
  assert.equal(s.turnId,'p2')
  move(s,'draw')
  assert.equal(s.phase,'ended')
  assert.equal(s.turnId,null)
  assert.equal(s.deadline,null)
  assert.deepEqual(s.winnerIds,['p1','p3'])
  assert.equal(view(s,'guest').danger,0)
  assert.equal(tick(s,50000),false)
  reject(s,'draw',{},'p3')
})

test('机器人从队友情报避险，不会把连抽炸弹放在队友牌顶',()=>{
  const s=fresh(4,{botLevel:'hard'})
  s.players[0].hand=['scan','double','kit']
  s.deck=['alarm','gift','alarm','alarm']
  const pick=()=>fuseAction(view(s,s.turnId),s.turnId,()=>.6)
  assert.deepEqual(pick(),{type:'scan',seq:0})
  move(s,'scan')
  assert.deepEqual(pick(),{type:'double',seq:1})
  move(s,'double')
  move(s,'draw')
  assert.equal(s.phase,'route')
  assert.equal(pick().slot,'back')
  move(s,'route',{slot:'back'})
  assert.equal(s.turnId,'p1')
  assert.equal(s.remaining,1)
})

test('四种人数、三档难度、双方向共 360 局，验证序号、隐私、炸弹守恒、终局和胜者',()=>{
  for(const n of [4,6,8,10])for(const botLevel of ['easy','normal','hard'])for(let i=0;i<30;i++){
    const s=fresh(n,{botLevel,direction:i%2?1:-1,handNumber:i+1})
    let now=0
    while(s.phase!=='ended'){
      const {seq}=s
      assert.ok(seq<n*32)
      const waiting=s.phase==='route'||s.phase==='rescue'
      const live=s.players.filter(p=>p.alive)
      const id=s.rescuerId??s.turnId,g=view(s,id)
      assert.equal(g.danger+Number(waiting),live.length-1)
      assert.ok(g.players.some(p=>p.id===id&&p.alive))
      assert.ok(g.players.every(p=>!('hand' in p)))
      assert.ok(!g.hand.includes('alarm')&&!g.partnerHand.includes('alarm'))
      assert.deepEqual(g.peek,s.deck.slice(0,g.peek.length))
      assert.deepEqual(view(s,g.partnerId).peek,g.peek)
      if(i===0||i===1){
        now=s.deadline
        assert.ok(tick(s,now))
      }else{
        const a=fuseAction(g,id)
        assert.ok(a)
        act(s,id,a,++now)
      }
      assert.equal(s.seq,seq+1)
    }
    const winners=s.players.filter(p=>s.winnerIds.includes(p.id))
    assert.equal(winners.length,2)
    assert.equal(winners[0].team,winners[1].team)
    assert.ok(s.players.every(p=>!p.alive||p.team===winners[0].team))
    assert.equal(fuseAction(view(s,winners[0].id),winners[0].id),null)
  }
})
