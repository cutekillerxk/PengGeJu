import test from 'node:test'
import assert from 'node:assert/strict'
import { evaluate } from '../server/games/poker.js'
import { exampleDeal, pokerHands, pokerHelp } from '../client/poker-help.js'

test('十种图例从强到弱，逐张用服务端牌力和比较顺序校对', () => {
  const scores = [
    [8, 14], [8, 9], [7, 12, 4], [6, 8, 4], [5, 14, 11, 9, 6, 3],
    [4, 5], [3, 7, 13, 3], [2, 13, 4, 8], [1, 10, 14, 8, 6], [0, 14, 11, 8, 7, 3],
  ]
  assert.equal(pokerHands.length, scores.length)
  assert.equal(new Set(pokerHands.map(([name]) => name)).size, scores.length)
  for (const [i, [name, hint, cards]] of pokerHands.entries()) {
    assert.ok(hint.length)
    assert.equal(cards.length, 5)
    assert.equal(new Set(cards).size, 5)
    cards.forEach(card => assert.match(card, /^[2-9TJQKA][shdc]$/))
    assert.deepEqual(evaluate(cards), { handName: name, score: scores[i] })
  }
})

test('七选五示例正好用一张手牌和四张公共牌，整手牌与标出的五张牌力一致', () => {
  const [, , best] = pokerHands.find(([name]) => name === '葫芦')
  assert.equal(exampleDeal.length, 7)
  assert.equal(new Set(exampleDeal).size, 7)
  assert.equal(exampleDeal.slice(0, 2).filter(c => best.includes(c)).length, 1)
  assert.equal(exampleDeal.slice(2).filter(c => best.includes(c)).length, 4)
  assert.deepEqual(evaluate(exampleDeal), evaluate(best))
})

const info = { id: 'poker', title: '德州扑克', range: '2–9', time: '5' }
const blank = () => {}
function dialog(room, width) {
  const s = { profile: { name: '测试玩家', avatar: 2 }, modal: { type: 'rules', arg: 'poker' }, room }
  const events = []
  const a = { close: () => events.push('close'), send: e => events.push(e), refresh: () => events.push('refresh') }
  function render() {
    const buttons = new Map(), copy = []
    const hit = (label, x, y, w, h, fn) => {
      assert.ok(x >= 0 && x + w <= width && y >= 59 && y + h <= page.height)
      buttons.set(label, fn)
    }
    const ui = {
      ctx: {
        save: blank, restore: blank, translate: blank, scale: blank, beginPath: blank, closePath: blank,
        moveTo: blank, lineTo: blank, bezierCurveTo: blank, arc: blank, fill: blank,
      },
      hit, button: hit, box: blank, dot: blank, line: blank,
      text(value, x, y) {
        assert.ok(x > 0 && x < width && y > 0 && y < page.height - 63)
        copy.push(String(value))
      },
    }
    const wrap = (_, str, max, size) => str.match(new RegExp('.{1,' + Math.floor(max / size) + '}', 'gu'))
    const page = pokerHelp(ui, s, a, width, info, wrap)
    assert.equal(page.title, info.title)
    page.tabs()
    page.draw()
    return { buttons, text: copy.join(''), height: page.height }
  }
  return { s, events, render }
}

test('小屏与宽屏切换帮助页后回到顶部，牌型页包含比较规则，局内只关闭弹窗', () => {
  for (const w of [288, 343, 400]) {
    const { s, render, events } = dialog({ game: { phase: 'flop' } }, w)
    const play = render()
    assert.match(play.text, /1000 娱乐分/)
    assert.match(play.text, /0、1 或 2 张手牌/)
    assert.match(play.text, /超时能过牌就过牌，否则弃牌/)
    assert.ok(!play.buttons.has('创建房间'))
    s.modalScroll = 72
    play.buttons.get('牌型大小')()
    assert.equal(s.modalScroll, 0)
    const ranks = render()
    assert.ok(ranks.height > 568)
    for (const [name, hint] of pokerHands) assert.ok(ranks.text.includes(name + hint))
    assert.match(ranks.text, /花色不分高低/)
    assert.match(ranks.text, /A2345 是最小顺子/)
    assert.match(ranks.text, /同牌型.*逐张比余牌.*平分/)
    s.modalScroll = 145
    ranks.buttons.get('玩法说明')()
    assert.equal(s.modalScroll, 0)
    const back = render()
    assert.equal(back.text, play.text)
    back.buttons.get('知道了')()
    assert.deepEqual(events, ['refresh', 'refresh', 'close'])
  }
})

test('大厅两个帮助页均可用当前昵称和头像创建德州扑克房间', () => {
  for (const switchPage of [false, true]) {
    const { s, render, events } = dialog(null, 343)
    if (switchPage) render().buttons.get('牌型大小')()
    const { buttons } = render()
    assert.ok(!buttons.has('知道了'))
    buttons.get('创建房间')()
    assert.deepEqual(events.filter(e => e !== 'refresh'), [{ type: 'create', gameId: 'poker', ...s.profile }])
  }
})
