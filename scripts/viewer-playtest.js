import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright'
import { openAccounts } from '../server/accounts.js'
import { launchViewer } from './player-viewer.js'
import { requireIsolatedTest } from './playtest-server.js'

// Keep UI automation on synthetic data, even when launched by an administrator.
requireIsolatedTest()
if(process.argv.includes('--cloud'))throw Error('管理页面测试仅使用临时数据库')
const db=openAccounts(':memory:')
const now=Date.now()
const meter={modelPlays:342,finishPlays:2,rulePlays:39,douzero:true,startedAt:now-25*3600_000}
const runtime={now,online:14,rooms:6,active:6,games:{spy:1,uno:1,poker:1,ddz:2,fuse:0,sync:1,dice:0,sketch:0,tianji:0},loopP95Ms:4.2,
  rssMiB:148.5,aiFallbacks:1,pendingResults:0,pendingRooms:0,backupAt:now-5*3600_000,backupFailedAt:null}
let fixture={...meter,runtime},offline=false,legacy=false,permission=true,nextError
const writes=[]
const query=q=>{
  if(offline)throw Error('模拟离线')
  if(q.action==='setLabel'){
    const {action,...change}=q
    writes.push(change)
    const reason=nextError
    nextError=undefined
    if(reason==='lost'){
      db.setLabel(change)
      throw Error('模拟已写入但回执丢失')
    }
    return {report:reason?{ok:false,reason}:db.setLabel(change)}
  }
  const report=db.report(q)
  // The in-memory accounts were just created, but the mock rounds span a week.
  if(report.user)report.user.createdAt-=7*86400_000
  if(legacy){
    delete report.analytics
    for(const user of report.users??[report.user]){
      delete user.label
      delete user.version
    }
    return {report,meter:fixture}
  }
  return {report,meter:fixture,canLabel:permission}
}
{
  const names=['夜猫子','豆沙包','月亮邮递员','蓝莓派','山茶','小北','小熊饼干','小海豚','格子衫','小满','大橘','团子','奶糖','流星','雨天也想打牌的可乐']
  const ids=names.map((name,i)=>db.create({name,avatar:i%8}).uid)
  for(const i of [4,8,12,13]){
    assert.ok(db.setLabel({uid:ids[i],label:i===4||i===13?'suspect':'test',version:0}).ok)
  }
  db.record('fuse-1','fuse','friends',[{uid:ids.at(-1),change:1},{uid:ids[1],change:0}],now)
  db.record('tianji-draw','tianji','friends',[{uid:ids.at(-1),change:0},{uid:ids[1],change:0}],now)
  for(let i=0;i<48;i++){
    const game=['ddz','spy','uno','poker'][i%4]
    const mode=i%5===0?'practice':'friends'
    const players=[ids.at(-1),ids[(i*3)%13+1],ids[(i*3+1)%13+1]]
    db.record('round-'+i,game,mode,players.map((uid,k)=>({
      uid,change:game==='ddz'?[4,-2,-2][k]*(i%3===0?1:-1):game==='poker'?[100,-50,-50][k]:+(k===i%3),
    })),now-[5,17,20,26,35,39,48].findIndex(limit=>i<limit)*86400_000)
  }
  for(let i=0;i<17;i++){
    const players=i%4===0?[ids[8],ids[12]]:[ids[5],ids[6]]
    db.record('extra-'+i,i<12?'ddz':'uno',i%3?'practice':'friends',
      players.map((uid,k)=>({uid,change:1-k})),now-(i%6)*86400_000)
  }
}
const app=await launchViewer(query)
const browser=await chromium.launch({channel:process.env.TEST_BROWSER||'chrome',headless:true})
const errors=[]
try{
  const page=await browser.newPage({viewport:{width:1440,height:972}})
  page.on('pageerror',e=>errors.push(e.message))
  page.on('response',r=>{
    if(r.status()>=400&&r.request().resourceType()==='script')errors.push('管理端模块加载失败 '+new URL(r.url()).pathname)
  })
  page.setDefaultTimeout(9000)
  const ready=async()=>page.locator('#pages span').waitFor()
  const shot=async kind=>{await page.screenshot({path:'.artifacts/viewer-'+kind+'.png'})}
  await mkdir('.artifacts',{recursive:true})
  await page.goto(app.url)
  await ready()
  assert.ok(!page.url().includes('#'))
  const rows=page.locator('#players tr')
  const count=await rows.count()
  assert.ok(count<=12)
  await shot('list')
  {
    const text=id=>page.locator('#'+id).innerText()
    const visible=id=>page.locator('#'+id).isVisible()
    const refresh=async data=>{
      fixture=data
      await page.locator('#refresh').click()
      await page.locator('#refresh:enabled').waitFor()
    }
    assert.equal(await text('online'),'14')
    assert.equal(await text('rooms'),'6')
    assert.equal(await text('playing'),'6 桌游戏中')
    assert.match(await text('delay'),/4\.2\s*ms/)
    assert.match(await text('memory'),/148\.5\s*MiB/)
    assert.equal(await text('rule-plays'),'37 次')
    assert.equal(await text('fallbacks'),'1 次')
    assert.equal(await text('backup-state'),'已备份')
    assert.deepEqual(await page.locator('#tables b').allTextContents(),
      db.report().analytics.games.map(g=>String(runtime.games[g.gameId])))
    assert.equal(await visible('failure-row'),false)
    const daily=page.locator('#daily button')
    const pick=async(id,value)=>{
      await page.locator('#'+id).selectOption(value)
      await page.locator('#refresh:enabled').waitFor()
    }
    const checkOverview=async scope=>{
      const {summary,analytics}=db.report({scope})
      assert.equal(await text('users'),String(summary.users))
      assert.equal(await text('active'),String(summary.active))
      assert.equal(await text('friends'),String(summary.matches-summary.practice))
      assert.equal(await text('practice'),String(summary.practice))
      assert.equal(await text('participations'),'累计 · '+analytics.participations+' 人次')
      assert.deepEqual(await daily.evaluateAll(items=>items.map(b=>b.dataset.date)),analytics.daily.map(d=>d.date))
      assert.deepEqual(await page.locator('#daily b').allTextContents(),analytics.daily.map(d=>String(d.active)))
      assert.equal(await page.locator('#heat tr').count(),analytics.games.length)
      for(const g of analytics.games){
        const row=page.locator('#heat tr').filter({has:page.locator('.'+g.gameId)})
        assert.deepEqual((await row.locator('td').allTextContents()).slice(1),[g.matches,g.matches-g.practice,g.practice,g.active,g.participations].map(String))
      }
    }
    assert.equal(await text('access'),'可修改账号标签')
    assert.equal(await text('users'),'13')
    await checkOverview('live')
    await daily.first().click()
    const day=db.report().analytics.daily[0]
    assert.match(await text('day'),new RegExp(day.active+' 个活跃账号 · '+day.matches+' 局 · '+day.participations+' 人次'))
    await daily.last().click()
    await page.screenshot({path:'.artifacts/runtime-demo.png',fullPage:true})
    await page.locator('#toggle-runtime').click()
    assert.equal(await visible('runtime-details'),false)
    await page.mouse.move(0,0)
    await shot('overview')
    await pick('scope','all')
    await checkOverview('all')
    assert.equal(await text('users'),'15')
    await pick('label','test')
    assert.equal(await rows.count(),2)
    assert.equal(await page.locator('#players .tag.test').count(),2)
    await pick('scope','normal')
    await checkOverview('normal')
    assert.equal(await text('users'),'11')
    assert.equal(await rows.count(),2)
    await page.locator('#clear').click()
    await page.locator('#pages span').getByText('共 15 个账号').waitFor()
    assert.equal(await page.locator('#scope').inputValue(),'normal')
    await pick('scope','live')
    await page.locator('#jump').click()
    await page.mouse.move(0,0)
    await shot('labels')
    await page.evaluate(()=>window.scrollTo(0,0))
    await refresh({...meter,runtime:{...runtime,pendingResults:2,pendingRooms:1,backupFailedAt:now,loopP95Ms:null}})
    assert.equal(await visible('runtime-details'),false)
    assert.equal(await text('health'),'需关注')
    assert.equal(await text('delay'),'—')
    await page.locator('#toggle-runtime').click()
    assert.equal(await text('pending-results'),'2 局')
    assert.equal(await text('pending-rooms'),'1 桌')
    assert.equal(await text('backup-state'),'备份失败')
    assert.ok(await visible('failure-row'))
    for(const width of [320,390,768,922,1440]){
      await page.setViewportSize({width,height:width===1440?972:844})
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'超出屏幕 '+width)
      assert.ok(await page.locator('#runtime').evaluate(box=>[box,...box.querySelectorAll('section,.metrics div')].every(el=>el.scrollWidth<=el.clientWidth+1)),'状态溢出 '+width)
      assert.ok(await page.locator('#analytics').evaluate(box=>[box,...box.querySelectorAll('section,button')].every(el=>el.scrollWidth<=el.clientWidth+1)),'运营统计溢出 '+width)
      if(width===390){
        await page.locator('#runtime').screenshot({path:'.artifacts/runtime-alert-mobile.png'})
        await page.locator('#overview').screenshot({path:'.artifacts/viewer-activity-mobile.png'})
      }
    }
    await refresh({...meter,runtime:{...runtime,backupAt:now-37*3600_000}})
    assert.equal(await text('backup-state'),'备份已超 36 小时')
    await refresh({...meter,runtime:{...runtime,backupAt:now-36*3600_000,backupFailedAt:now-37*3600_000}})
    assert.equal(await text('backup-state'),'已备份')
    assert.equal(await visible('failure-row'),false)
    await refresh({...meter,runtime:{...runtime,backupAt:null,active:0,games:{},aiFallbacks:null}})
    assert.equal(await text('backup-state'),'暂无备份记录')
    assert.equal(await text('fallbacks'),'—')
    await refresh(meter)
    assert.ok(await visible('model'))
    assert.equal(await visible('metrics'),false)
    assert.equal(await text('health'),'指标未上报')
    await refresh(undefined)
    assert.equal(await visible('toggle-runtime'),false)
    assert.equal(await rows.count(),12)
    const openFirst=async()=>{
      await rows.first().click()
      await page.locator('#history span').waitFor()
    }
    const closeDetail=()=>page.locator('#close').click()
    legacy=true
    await refresh(undefined)
    assert.equal(await visible('analytics'),false)
    assert.equal(await visible('scope'),false)
    assert.equal(await visible('label'),false)
    await openFirst()
    assert.equal(await visible('label-line'),false)
    await closeDetail()
    legacy=false
    permission=undefined
    await refresh({...meter,runtime})
    assert.equal(await text('access'),'云端只读')
    await openFirst()
    assert.equal(await visible('label-line'),true)
    assert.equal(await visible('edit-label'),false)
    await closeDetail()
    permission=true
    await refresh({...meter,runtime})
    offline=true
    await refresh(undefined)
    assert.equal(await text('health'),'刷新失败')
    assert.match(await text('runtime-note'),/上次读取/)
    offline=false
    await refresh({...meter,runtime})
    assert.equal(await text('health'),'已同步')
    assert.equal(await visible('runtime-note'),false)
    assert.equal(count,12)
    await page.locator('#game').selectOption('fuse')
    await page.locator('#pages span').getByText('共 2 个账号').waitFor()
    assert.equal(await page.locator('#head th').getByText('拆弹搭档分').count(),1)
    await page.locator('#game').selectOption('all')
    await page.locator('#pages span').getByText('共 15 个账号').waitFor()
    await page.locator('#pages button').last().click()
    await page.locator('#pages b').getByText('2 / 2').waitFor()
    assert.equal(await rows.count(),3)
    await page.locator('#q').fill('雨天')
    await page.locator('#pages span').getByText('共 1 个账号').waitFor()
    assert.equal(await rows.count(),1)
    await page.locator('#clear').click()
    await page.locator('#pages span').getByText('共 15 个账号').waitFor()
    const first=db.report().users[0]
    const edit=async label=>{
      await page.locator('#edit-label').click()
      assert.ok(await page.locator('#save-label').isDisabled())
      await page.locator('#target-label').selectOption(label)
      assert.ok(await page.locator('#save-label').isEnabled())
      assert.ok((await text('change-note')).includes(first.uid))
      assert.ok((await text('change-note')).includes(first.name))
    }
    const save=async message=>{
      await page.locator('#save-label').click()
      await page.locator('#label-status').getByText(message).waitFor()
      await page.locator('#close:enabled').waitFor()
    }
    await openFirst()
    const draw=page.locator('#records tr').filter({hasText:'田忌赛马'})
    assert.equal(await draw.locator('td').nth(3).innerText(),'未胜')
    await shot('detail')
    await edit('test')
    await shot('edit-label')
    await page.setViewportSize({width:320,height:680})
    assert.ok(await page.locator('#detail').evaluate(box=>box.scrollWidth<=box.clientWidth))
    await page.setViewportSize({width:1440,height:972})
    await page.locator('#cancel-label').click()
    assert.equal(await visible('editor'),false)
    await edit('suspect')
    await page.keyboard.press('Escape')
    assert.equal(await visible('editor'),false)
    assert.equal(await visible('detail'),true)
    assert.equal(writes.length,0)
    await edit('test')
    await save(/已更新/)
    assert.deepEqual(writes,[{uid:first.uid,label:'test',version:0}])
    assert.equal(await text('current-label'),'测试')
    assert.equal(await text('users'),'12')
    await checkOverview('live')
    await closeDetail()
    await pick('label','test')
    assert.equal(await rows.count(),3)
    await openFirst()
    await edit('normal')
    assert.ok(db.setLabel({uid:first.uid,label:'suspect',version:1}).ok)
    await save(/已在别处修改/)
    assert.equal(await text('current-label'),'疑似测试')
    assert.equal(await rows.count(),2)
    assert.equal(writes.length,2)
    await checkOverview('live')
    await edit('normal')
    nextError='busy'
    await save(/服务繁忙/)
    assert.equal(await visible('editor'),true)
    nextError='lost'
    await save(/未能确认保存结果/)
    assert.equal(await text('current-label'),'正常')
    assert.equal(writes.length,4)
    assert.equal(db.report({uid:first.uid}).user.version,3)
    await edit('test')
    nextError='missing'
    await save(/账号已不存在/)
    assert.equal(await visible('edit-label'),false)
    assert.equal(await visible('personal'),false)
    await closeDetail()
    await pick('label','all')
    await openFirst()
    await edit('test')
    nextError='denied'
    await save(/只读/)
    assert.equal(await visible('edit-label'),false)
    assert.equal(await text('access'),'云端只读')
    await closeDetail()
  }
  if(count){
    await rows.first().click()
    await page.locator('#history span').waitFor()
    {
      assert.equal(await page.locator('#records tr').count(),10)
      await page.locator('#dg').selectOption('fuse')
      await page.locator('#history span').getByText('共 1 局').waitFor()
      assert.match(await page.locator('#records tr').innerText(),/拆弹搭档.*胜.*\+1/)
      await page.locator('#dg').selectOption('all')
      await page.locator('#history span').getByText('共 50 局').waitFor()
      await page.locator('#dm').selectOption('practice')
      await page.locator('#history span').waitFor()
      await page.locator('#dg').selectOption('ddz')
      await page.locator('#history span').waitFor()
      assert.equal(await page.locator('#records tr').count(),3)
      await page.setViewportSize({width:390,height:844})
      await shot('mobile')
    }
    await page.locator('#close').click()
  }
  await page.locator('#refresh').click()
  await page.locator('#refresh:enabled').waitFor()
  await page.reload()
  await ready()
  {
    assert.equal(await page.locator('#toggle-runtime').getAttribute('aria-expanded'),'false')
    assert.ok(await page.locator('#metrics').isVisible())
    await page.locator('#toggle-runtime').press('Enter')
    assert.ok(await page.locator('#runtime-details').isVisible())
  }
  assert.equal(errors.length,0)
  console.log('模拟数据运营统计、账号标签、确认与冲突、只读兼容、运行告警、分页、搜索、个人详情及刷新通过')
}finally{
  await browser.close()
  app.close()
  db.close()
}
