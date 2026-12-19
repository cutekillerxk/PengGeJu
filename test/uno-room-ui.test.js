import test from 'node:test'
import assert from 'node:assert/strict'
import {ruleSections,ruleChange} from '../client/uno-room.js'

for(const mode of ['classic','party']){
  for(const challenge of [false,true]){
    test('规则说明与房规一致 '+mode+' / 质疑'+(challenge?'开':'关'),()=>{
      const timed=mode==='classic'
      const sections=ruleSections({mode,challenge,timed})
      const labels=sections.map(([label])=>label)
      const copy=sections.flat(Infinity).join(' ')
      assert.equal(labels.includes('+4 质疑'),challenge)
      assert.equal(copy.includes('质疑'),challenge)
      assert.equal(copy.includes('猜错你摸 6'),challenge)
      assert.equal(copy.includes('8 秒'),mode==='party'||challenge)
      assert.equal(copy.includes('5 分钟'),timed)
      assert.equal(copy.includes('不限时'),!timed)
      for(const effect of ['换手','轮换','扇子','叠加']){
        assert.equal(copy.includes(effect),mode==='party',effect)
      }
      assert.equal(copy.includes('一旦叠加，就不能再质疑'),mode==='party'&&challenge)
      assert.match(copy,/2 秒补报/)
      assert.match(copy,/别人先抓到才罚摸 2 张，没人抓就继续/)
      assert.match(copy,/不会暂停/)
    })
  }
}
test('修改房规清晰告知成员具体变化',()=>{
  const start={mode:'party',challenge:true,timed:false}
  assert.match(ruleChange(start,{...start,challenge:false}),/有同色牌也能出/)
  assert.equal(ruleChange(start,{mode:'classic',challenge:false,timed:true}),'经典局 · +4 质疑已关闭 · 限时 5 分钟')
})
