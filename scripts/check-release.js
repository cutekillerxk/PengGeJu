import { execFileSync } from 'node:child_process'
import { readFileSync,readdirSync } from 'node:fs'
import assert from 'node:assert/strict'
const fixture='.artifacts/check/'
const build=GAMES=>execFileSync(process.execPath,['scripts/build.js','--release','--check'],{
  env:{ ...process.env, WX_APPID:'wx0000000000000000', WX_SOCKET:'wss://play.example.com/ws',GAMES },
  stdio:'inherit'
})
const read=name=>readFileSync(fixture+name,'utf8')
for (const [id,title,other] of [['dice','吹牛骰子','你画我猜'],['sketch','你画我猜','吹牛骰子'],['tianji','田忌赛马','你画我猜']]){
  build(id)
  assert.deepEqual(JSON.parse(read('web/games.json')),[id])
  for(const file of ['wechat/game.js','web/app.js']){
    const code=read(file)
    assert.ok(code.includes(title)&&code.includes('单人陪练'))
    assert.ok(!code.includes(other))
    if(id!=='tianji')assert.doesNotMatch(code,/田忌赛马|十点半|锁定排阵/)
    assert.doesNotMatch(code,/德州扑克|谁是卧底|拆弹搭档|抓漏报|王炸|默契大考验/)
    assert.deepEqual(readdirSync(fixture+file.split('/')[0]+'/assets').sort(),['click.wav','party.png',id+'.png'].sort())
  }
}
build('sync')
assert.deepEqual(JSON.parse(read('web/games.json')),['sync'])
for(const file of ['wechat/game.js','web/app.js']){
  const code=read(file)
  assert.match(code,/默契大考验/)
  assert.match(code,/机器人难度/)
  assert.match(code,/单人陪练/)
  assert.doesNotMatch(code,/德州扑克|谁是卧底|拆弹搭档|抓漏报|王炸/)
  assert.deepEqual(readdirSync(fixture+file.split('/')[0]+'/assets').sort(),['click.wav','party.png','sync.png'])
}
console.log('通过默契大考验独立构建')
build('fuse')
assert.deepEqual(JSON.parse(read('web/games.json')),['fuse'])
for(const file of ['wechat/game.js','web/app.js']){
  const code=read(file)
  assert.match(code,/拆弹搭档/)
  assert.match(code,/队内信号/)
  assert.doesNotMatch(code,/默契大考验|德州扑克|谁是卧底|抓漏报|王炸/)
  assert.deepEqual(readdirSync(fixture+file.split('/')[0]+'/assets').sort(),['click.wav','fuse.png','party.png'])
}
console.log('通过拆弹搭档单独构建与资源隔离')
build('ddz')
assert.deepEqual(JSON.parse(read('web/games.json')),['ddz'])
for (const file of ['wechat/game.js','web/app.js']){
  const code=read(file)
  assert.match(code,/只能叫更高分/)
  assert.match(code,/四带二可用对子当两单/)
  assert.doesNotMatch(code,/每人 17 张|顺子至少 5 张|领出时走最小单张/)
  assert.match(code,/重看新手引导/)
  assert.doesNotMatch(code,/皇家同花顺|牌型大小/)
  assert.match(code,/王炸/)
  assert.match(code,/单人陪练/)
  assert.match(code,/添加机器人/)
  assert.doesNotMatch(code,/德州扑克|谁是卧底|抓漏报/)
  assert.deepEqual(readdirSync(fixture+file.split('/')[0]+'/assets').sort(),['click.wav','ddz.png','party.png'])
}
console.log('通过：单独构建斗地主，保留陪练入口和机器人座位')
// Check the opt-in package first, then rebuild into the same folder to catch leftover assets.
build('spy,uno')
assert.deepEqual(JSON.parse(read('web/games.json')),['spy','uno'])
for(const file of ['wechat/game.js','web/app.js']){
  const code=read(file)
  assert.match(code,/谁是卧底/)
  assert.doesNotMatch(code,/卧底测试局|测试局 · 4 位机器人|不听取语音|上一页线索/)
  assert.doesNotMatch(code,/皇家同花顺|牌型大小/)
  for(const term of ['UNO','好友欢乐局','抓漏报','修改房规','质疑','单人陪练','添加机器人'])assert.ok(code.includes(term))
  assert.doesNotMatch(code,/德州扑克|全下|弃牌|poker|127\.0\.0\.1/i)
  const assets=readdirSync(fixture+file.split('/')[0]+'/assets')
  assert.ok(assets.includes('uno.png')&&!assets.includes('poker.png'))
}
console.log('通过：可指定构建谁是卧底和 UNO，不带德州素材或界面')
build('')
assert.deepEqual(JSON.parse(read('web/games.json')),['spy'])
assert.equal(JSON.parse(read('wechat/project.config.json')).setting.urlCheck,true)
for(const file of ['wechat/game.js','web/app.js']){
  const code=read(file)
  assert.match(code,/谁是卧底/)
  assert.match(code,/全部主题/)
  assert.doesNotMatch(code,/全部难度|不限主题和难度|两词相近，更难分辨/)
  assert.doesNotMatch(code,/虹光接力|flux|拆弹搭档|队内信号/i)
  assert.doesNotMatch(code,/地主|王炸|ddz/i)
  assert.ok(!readdirSync(fixture+file.split('/')[0]+'/assets').includes('ddz.png'))
  assert.doesNotMatch(code,/机器人|陪练|自动看词|发文字线索/)
  assert.doesNotMatch(code,/\buno\b|欢乐局|经典局|抓漏报|修改房规|质疑|回应罚摸/i)
  assert.ok(!readdirSync(fixture+file.split('/')[0]+'/assets').includes('uno.png'))
  assert.ok(!readdirSync(fixture+file.split('/')[0]+'/assets').includes('flux.png'))
  assert.doesNotMatch(code,/德州扑克|全下|弃牌|poker|127\.0\.0\.1/i)
  assert.ok(!readdirSync(fixture+file.split('/')[0]+'/assets').includes('poker.png'))
}
assert.ok(read('wechat/game.js').includes('wss://play.example.com/ws'))
console.log('通过：默认发布包只含谁是卧底，已启用域名校验，未使用本机地址')
