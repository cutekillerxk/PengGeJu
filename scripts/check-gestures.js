import assert from 'node:assert/strict'

// Use the production pointer dispatcher with isolated, deterministic room
// snapshots. Nothing can reach a network table or write to a player account.
export async function checkGestures(page,base,scene,out){
  const button=name=>page.getByRole('button',{name,exact:typeof name==='string'}).first()
  const center=async name=>{
    const {x,y,width,height}=await button(name).boundingBox()
    return [x+width/2,y+height/2]
  }
  const actions=()=>page.evaluate(()=>window.actionsSent)
  const paint=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))))
  const show=async fixture=>{
    await page.goto(base,{waitUntil:'domcontentloaded'})
    await page.evaluate(f=>window.showScene(f,f.room.game.clockMs),fixture)
    await paint()
  }
  const drag=async ([x,y],[endX,endY],snapshot,back=false)=>{
    await page.mouse.move(x,y)
    await page.mouse.down()
    await page.mouse.move(endX,endY,{steps:6})
    await paint()
    if(snapshot)await page.screenshot({path:out+'/'+snapshot+'.png'})
    if(back)await page.mouse.move(x,y,{steps:5})
    await page.mouse.up()
    await paint()
  }
  for(const [width,height] of [[320,568],[390,844]]){
    await page.setViewportSize({width,height})
    for(const [id,deck] of [['uno','摸牌堆'],['fuse','抽牌堆']]){
      const fixture=scene(id)
      await show(fixture)
      const [x,y]=await center(deck)
      await drag([x,y],[x+8,y+90],null,true)
      assert.deepEqual(await actions(),[],id+' 拉回牌堆应当取消')
      await drag([x,y],[x+18,y+113],id+'-draw-'+width)
      assert.deepEqual((await actions()).map(a=>a.type),['draw'])
      await show(fixture)
      await button(deck).tap()
      assert.deepEqual((await actions()).map(a=>a.type),['draw'])
    }
    const bidding=scene('ddz',(engine,g,me)=>{
      engine.act(g,me,{type:'bid',score:3,seq:g.seq},0)
    })
    await show(bidding)
    await button('定位底牌').tap()
    assert.deepEqual(await actions(),[])
    const first=/^选牌 .* #1$/
    await button(first).tap()
    await button('出牌').waitFor()
    const [x,y]=await center(first)
    await drag([x,y],[x+4,y-150],null,true)
    assert.deepEqual(await actions(),[],'拉回不应出牌')
    await drag([x,y],[x+4,y-150],'ddz-throw-'+width)
    const plays=await actions()
    assert.equal(plays.length,1)
    assert.equal(plays[0].type,'play')
    assert.deepEqual(plays[0].ids,[bidding.room.game.hand[0].id])

    const bomb=rescue=>scene('fuse',(engine,g,me)=>{
      const drawer=g.players.find(p=>p.id===me)
      if(rescue)drawer.hand=drawer.hand.filter(k=>k!=='kit')
      g.deck.unshift('alarm')
      engine.act(g,me,{type:'draw',seq:g.seq},0)
      return rescue?g.rescuerId:me
    })
    await show(bomb(true))
    const [kx,ky]=await center('手牌 拆弹')
    await drag([kx,ky],[kx,ky-179],'fuse-rescue-'+width)
    assert.deepEqual((await actions()).map(a=>a.type),['rescue'])
    // The right-hand pile mirrors the stock on this board.
    const fixture=bomb(false)
    await show(fixture)
    const rows=await page.evaluate(()=>window.lines)
    const counter=rows.find(t=>t.text.startsWith('炸弹 ')&&t.text.endsWith(' 张'))
    const title=rows.find(t=>t.text.includes('自动拆弹'))
    assert.ok(counter&&title)
    const start=[counter.x+counter.w/2,(title.y+counter.y)/2]
    await drag(start,await center('中间'),'fuse-route-'+width)
    assert.deepEqual((await actions()).map(a=>[a.type,a.slot]),[['route','middle']])

    await show(scene('uno',(engine,g,me)=>{
      const hand=g.players.find(p=>p.id===me).hand
      hand[0]={id:'wild',value:'wild',color:'black'}
      g.phase='play'
    }))
    await button(/^选牌 .* #1$/).tap()
    await button('红色').waitFor()
    await paint()
    const colors=await page.evaluate(()=>window.lines.filter(t=>['红','蓝','黄','绿'].includes(t.text)))
    const red=colors.find(t=>t.text==='红'),blue=colors.find(t=>t.text==='蓝')
    assert.ok(red&&blue)
    await drag([blue.x+blue.w/2,blue.y],[red.x+red.w/2,red.y],'uno-wheel-'+width)
    assert.deepEqual((await actions()).map(a=>[a.type,a.color]),[['play','red']])
    console.log('通过',width,'摸牌、取消、打牌、救援、放回、滑动选色')
  }
}
