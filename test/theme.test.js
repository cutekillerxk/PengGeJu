import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {openAccounts} from '../server/accounts.js'
import {appearances} from '../server/look-catalog.js'
import {painter} from '../client/draw.js'
import {themePanel} from '../client/theme.js'
import {prepareLook,growthPanel} from '../client/wardrobe.js'

test('新主题向初始账号开放，保留旧装扮、等级限制和个人可见范围',t=>{
  const dir=mkdtempSync(join(tmpdir(),'pgj-theme-'))
  const db=openAccounts(join(dir,'accounts.sqlite'))
  t.after(()=>{
    db.close()
    rmSync(dir,{force:true,recursive:true,maxRetries:3})
  })
  const {uid}=db.create({name:'主题测试',avatar:3})
  for(const theme of ['night','arcade','sea','']) {
    assert.ok(db.equip(uid,{theme}))
    assert.equal(db.read(uid).growth.look.theme,theme)
    assert.equal(db.publicFlair(uid),null)
  }
  for(const theme of ['lilac','peach','__proto__','#fff']) assert.equal(db.equip(uid,{theme}),false)
  for(let i=0;i<4;i++) db.record('table'+i,'sync','friends',[{uid,change:1}],i+1)
  assert.ok(db.equip(uid,{theme:'peach',back:'berry',frame:'sun',fx:'stars'}))
  assert.ok(db.equip(uid,{theme:'night'}))
  assert.deepEqual(db.read(uid).growth.look,{theme:'night',back:'berry',frame:'sun',fx:'stars',title:''})
  assert.deepEqual(db.publicFlair(uid),{frame:'sun',title:''})
})

// Record fills and transforms through the real canvas painter. No pixels,
// browser profile, timers, or network are needed in the test runner.
function surface() {
  const fills=[],stack=[]
  const noop=()=>{}
  const ctx=new Proxy({
    globalAlpha:1,
    save(){stack.push(this.globalAlpha)},
    restore(){assert.ok(stack.length);this.globalAlpha=stack.pop()},
    fill(){fills.push(this.fillStyle)},
    measureText:s=>({width:String(s).length*13}),
    createLinearGradient:()=>({addColorStop:noop}),
  },{get:(o,k)=>o[k]??noop})
  const ui=painter(ctx,{})
  return {ui,fills,stack}
}

test('窄屏选择器只更新所选主题，离线试玩不发出账号请求',()=>{
  const {ui}=surface()
  const calls=[]
  const a={close:()=>calls.push('close'),profile:patch=>calls.push(patch),toast:message=>calls.push(message)}
  const s={online:true,account:{growth:{level:1,look:{theme:'sea'}}}}
  const choices=()=>{
    ui.targets=[]
    prepareLook(ui,s)
    const panel=themePanel(ui,s,a,288)
    panel.draw()
    for(const {x,y,w,h} of ui.targets) assert.ok(x>=0&&x+w<=288&&y>=52&&y+h<=panel.height)
    return new Map(ui.targets.map(({label,fn})=>[label,fn]))
  }
  const online=choices()
  online.get('切换至深夜牌局')()
  assert.deepEqual(calls.splice(0),[{look:{theme:'night'}},'close'])
  assert.equal(prepareLook(ui,s).id,'sea')
  online.get('切换至蜜桃')()
  assert.deepEqual(calls.splice(0),['Lv.3 解锁蜜桃'])
  s.online=false
  online.get('切换至经典派对')()
  assert.deepEqual(calls.splice(0),['正在恢复连接，请稍后再试'])
  s.offline=true
  const solo=choices()
  assert.equal(solo.size,3)
  solo.get('切换至复古街机')()
  assert.deepEqual(calls,['close'])
  assert.equal(prepareLook(ui,s).id,'arcade')
  assert.equal(s.account.growth.look.theme,'sea')
})

test('六个主题完整绘制且还原画布，切换卡背无需重建主题',()=>{
  const {ui,fills,stack}=surface()
  const look={theme:'',back:'',fx:'',frame:''}
  const s={account:{avatar:0,growth:{level:6,badges:[],look}},modal:{tab:2}}
  for(const {id} of appearances.theme) {
    look.theme=id
    look.back=''
    const theme=prepareLook(ui,s)
    assert.equal(theme.id,id)
    ui.themeBackdrop(320,568)
    for(const dark of [false,true]) ui.themeCloth(1,5,296,206,30,dark)
    assert.equal(ui.themeSky(296,206,87),id==='night'||id==='arcade')
    const draw=ui.themeBack
    assert.ok(draw(4,4,14,20,3))
    look.back='tide'
    prepareLook(ui,s)
    assert.equal(ui.themeBack,draw)
    fills.length=0
    assert.ok(draw(22,50,69,100,8))
    assert.ok(fills.includes('#1d8076'))
    assert.equal(stack.length,0)
    assert.equal(ui.ctx.globalAlpha,1)
  }
  const panel=growthPanel(ui,s,{},288)
  panel.draw()
  const targets=ui.targets.filter(t=>t.label.startsWith('桌面主题'))
  assert.equal(targets.length,6)
  for(const a of targets) for(const b of ui.targets) {
    if(a===b) continue
    assert.ok(a.x+a.w<=b.x||b.x+b.w<=a.x||a.y+a.h<=b.y||b.y+b.h<=a.y)
  }
})
