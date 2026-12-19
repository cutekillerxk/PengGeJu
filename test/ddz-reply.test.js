import test from 'node:test'
import assert from 'node:assert/strict'
import { classify } from '../server/games/ddz-combo.js'
import { replyStatus } from '../client/ddz.js'

const hand = faces => classify([...faces].map(f=>({rank:'3456789TJQKA2xy'.indexOf(f)+3})))
test('选牌反馈区分张数、牌型、主体点数、炸弹与王炸', () => {
  const feedback = (mine, previous) => replyStatus(hand(mine),hand(previous))
  assert.equal(feedback('456789','34567'),'需跟 5 张，已选 6 张')
  assert.equal(feedback('56789','34567'),'已选顺子')
  assert.equal(feedback('4567','34567'),'牌型不成立')
  assert.equal(feedback('333444','334455'),'牌型不同，需跟连对')
  assert.equal(feedback('333444AA','55566678'),'主体点数不够大')
  assert.equal(feedback('3333','4444'),'主体点数不够大')
  assert.equal(feedback('333344','4444'),'需更大的炸弹或王炸')
  assert.equal(feedback('2222','xy'),'王炸最大，无法跟牌')
  assert.equal(feedback('xy','2222'),'已选王炸')
})
