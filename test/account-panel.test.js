import test from 'node:test'
import assert from 'node:assert/strict'
import { buildSync } from 'esbuild'
import { accountPanel } from '../client/account-panel.js'

const games = [
  { id: 'spy', title: '谁是卧底' },
  { id: 'ddz', title: '斗地主', practiceSize: 3 },
  { id: 'uno', title: 'UNO', practiceSize: 4 },
  { id: 'poker', title: '德州扑克', practiceSize: 6 },
]
const stats = [
  ['spy', 'friends', 3, 1, 1],
  ['ddz', 'friends', 5, 2, -12],
  ['poker', 'friends', 4, 3, 835],
  ['uno', 'practice', 7, 1, 1],
  ['poker', 'practice', 3, 0, -189],
  ['unavailable', 'friends', 70, 40, 9999],
].map(([gameId, mode, played, won, score]) => ({ gameId, mode, played, won, score }))
const recent = [
  ['spy', 'friends', 1, 1], ['ddz', 'friends', -8, 3],
  ['poker', 'friends', 0, 5], ['poker', 'friends', 882, 4],
  ['ddz', 'friends', 4, 2], ['uno', 'practice', 1, 6],
  ['poker', 'practice', -189, 7], ['unavailable', 'friends', 9999, 8],
].map(([gameId, mode, change, day]) => ({
  gameId, mode, change, won: change > 0, at: new Date(2026, 0, day, 13, 5).getTime(),
}))
const account = { uid: '00182345', name: '小白兔', avatar: 3, stats, recent }
const noop = () => {}

function fixture(width = 343, enabled = games, data = account) {
  const s = { games: enabled, account: data, modal: { type: 'stats' }, modalScroll: 0 }
  const events = []
  const a = { close: () => events.push('close'), refresh: () => events.push('refresh') }
  function draw() {
    const labels = [], covers = [], portraits = [], hits = new Map()
    const hit = (label, x, y, w, h, fn) => {
      assert.ok(x >= 0 && y >= 54 && x + w <= width && y + h <= panel.height, label)
      assert.ok(!hits.has(label))
      hits.set(label, fn)
    }
    const ui = {
      button: hit, hit, box: noop, line: noop, dot: noop, icon: noop,
      avatar: i => portraits.push(i), art: id => covers.push(id),
      text(value, x, y, size) {
        assert.ok(x > 0 && x < width && y >= 54 && y < panel.height - 63 && size > 0)
        labels.push(String(value))
      },
    }
    const panel = accountPanel(ui, s, a, width)
    assert.equal(panel.title, '我的战绩')
    panel.tabs?.()
    panel.draw()
    return { labels, hits, covers, portraits, copy: labels.join(' ').replace(/ +/g, ' ') }
  }
  return { s, draw, events }
}

test('战绩只处理自己的弹窗，未同步时可安全返回个人资料', () => {
  assert.equal(accountPanel({}, { modal: null }, {}, 343), null)
  assert.equal(accountPanel({}, { modal: { type: 'scores' } }, {}, 343), null)
  const { draw, events } = fixture(288, games, null)
  const panel = draw()
  assert.match(panel.copy, /暂未同步/)
  panel.hits.get('返回资料')()
  assert.deepEqual(events, ['close'])
})

test('内测版卧底的陪练成绩对真人局统计无影响', () => {
  const f=fixture(320,[{...games[0],practiceSize:5}],{...account,
    stats:[...stats,{gameId:'spy',mode:'practice',played:2,won:2,score:2}]})
  const friends=f.draw()
  assert.match(friends.copy,/总局数 3 胜场 1/)
  friends.hits.get('陪练局')()
  assert.match(f.draw().copy,/谁是卧底 \+2 2 局 · 2 胜 · 胜率 100%/)
})

test('仅统计本包和当前模式，切换时清除页码与滚动位置，保持账号数据原样', () => {
  const original = structuredClone(account)
  for (const width of [288, 343, 400]) {
    const { s, draw, events } = fixture(width)
    const friends = draw()
    assert.deepEqual(friends.portraits, [3])
    assert.deepEqual(friends.covers, ['spy', 'ddz', 'uno', 'poker'])
    assert.match(friends.copy, /小白兔 UID 00182345 总局数 12 胜场 6/)
    assert.match(friends.copy, /谁是卧底 \+1 3 局 · 1 胜 · 胜率 33.3%/)
    assert.match(friends.copy, /斗地主 -12 5 局 · 2 胜 · 胜率 40%/)
    assert.match(friends.copy, /UNO 0 0 局 · 0 胜 · 胜率 —/)
    assert.match(friends.copy, /德州扑克 \+835 4 局 · 3 胜 · 正收益率 75%/)
    assert.match(friends.copy, /净收益大于 0 才计为胜场/)
    assert.doesNotMatch(friends.copy, /9999|-189/)
    s.modalScroll = 100
    s.modal.page = 1
    friends.hits.get('陪练局')()
    assert.equal(s.modalScroll, 0)
    assert.equal(s.modal.page, 0)
    const practice = draw()
    assert.deepEqual(practice.covers, ['ddz', 'uno', 'poker'])
    assert.match(practice.copy, /总局数 10 胜场 1/)
    assert.match(practice.copy, /有机器人参与的对局都计入陪练局/)
    assert.match(practice.copy, /UNO \+1 7 局 · 1 胜 · 胜率 14.3%/)
    assert.match(practice.copy, /德州扑克 -189 3 局 · 0 胜 · 正收益率 0%/)
    assert.doesNotMatch(practice.copy, /谁是卧底|835|9999/)
    practice.hits.get('真人局')()
    assert.equal(draw().copy, friends.copy)
    practice.hits.get('返回资料')()
    assert.deepEqual(events, ['refresh', 'refresh', 'close'])
  }
  assert.deepEqual(account, original)
})

test('最近对局按设备时间倒序显示并可翻页，净收益为零的牌局标明平手', () => {
  const { draw } = fixture()
  const first = draw()
  assert.match(first.copy, /1 \/ 2 德州扑克 平 2026\/01\/05 13:05 0 德州扑克 胜 2026\/01\/04 13:05 \+882/)
  assert.match(first.copy, /斗地主 负 2026\/01\/03 13:05 -8/)
  assert.ok(!first.hits.has('上一页'))
  first.hits.get('下一页')()
  const second = draw()
  assert.match(second.copy, /2 \/ 2 谁是卧底 胜 2026\/01\/01 13:05 \+1/)
  assert.doesNotMatch(second.copy, /882/)
  assert.ok(!second.hits.has('下一页'))
  second.hits.get('上一页')()
  assert.equal(draw().copy, first.copy)
})

test('田忌赛马 · 战绩中 0 分涵盖平局和落败，真人与陪练均显示未胜', () => {
  const game = {id:'tianji', title:'田忌赛马', practiceSize:2}
  const recent = ['friends','practice'].flatMap(mode => [0,1].map(change => ({
    mode, change, won:change > 0, gameId:game.id, at:Date.now(),
  })))
  const { draw } = fixture(288, [game], {...account, recent})
  const first = draw()
  first.hits.get('陪练局')()
  for (const {copy} of [first, draw()]) {
    assert.match(copy, /田忌赛马 未胜/)
    assert.match(copy, /田忌赛马 胜 /)
    assert.doesNotMatch(copy, /田忌赛马 [负平]/)
  }
})

test('仅卧底版本隐藏不可用游戏、陪练页签及对应文案，空记录有提示', () => {
  const spy = [games[0]]
  const only = fixture(288, spy).draw()
  assert.deepEqual([...only.hits.keys()], ['返回资料'])
  assert.match(only.copy, /总局数 3 胜场 1/)
  assert.doesNotMatch(only.copy, /UNO|地主|德州|收益|机器人|陪练/)
  const empty = fixture(288, spy, { ...account, stats: [], recent: [] }).draw()
  assert.match(empty.copy, /总局数 0 胜场 0/)
  assert.match(empty.copy, /还没有战绩/)
  assert.doesNotMatch(empty.copy, /NaN|Infinity|undefined/)
  const { outputFiles } = buildSync({
    entryPoints: ['client/account-panel.js'], platform: 'browser', bundle: true, write: false,
    format: 'esm', target: 'es2018', charset: 'utf8', minify: true,
    define: { ENABLE_PRACTICE:'false', ENABLE_SYNC:'false', ENABLE_FUSE:'false', ENABLE_SPY: 'true', ENABLE_SPY_PRACTICE:'false', ENABLE_DDZ: 'false', ENABLE_UNO: 'false', ENABLE_POKER: 'false' },
  })
  assert.doesNotMatch(outputFiles[0].text, /\buno\b|\bddz\b|poker|地主|德州|收益|机器人|陪练/i)
})
