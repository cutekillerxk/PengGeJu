import test from 'node:test'
import assert from 'node:assert/strict'
import { buildSync } from 'esbuild'
import { spyLibraryPanel } from '../client/spy-library.js'
import { builtinWords } from '../server/spy-words.js'

const themes = ['蔬菜瓜果', '美食饮品', '日常用品', '家居数码', '文体娱乐', '城市出行', '自然万象', '动物世界']
const words = themes.map(theme => ({ theme, count: builtinWords.filter(row => row.theme === theme).length }))
const pack = { id: 'original', name: '团队 ABC', count: 2 }
const noop = () => {}

function fixture(packs = [], width = 288) {
  const s = {
    room: { gameId: 'spy', hostId: 'host', game: null, spySettings: { theme: '', packId: '', count: 400 } },
    session: { id: 'host' }, library: { themes, words, packs }, modalScroll: 0,
    modal: { type: 'spyLibrary' },
  }
  const sent = []
  const a = { refresh: noop, close: () => { s.modal = null }, send: msg => sent.push(msg) }
  let keyboard
  const platform = { input: (opts, submit) => { keyboard = { ...opts, submit } } }
  function draw() {
    const hits = new Map(), labels = []
    const hit = (label, x, y, w, h, action) => {
      assert.ok(x >= 0 && w > 0 && x + w <= width && y >= 52 && h > 0 && y + h <= panel.height, label)
      assert.ok(!hits.has(label), label)
      hits.set(label, { y, action })
    }
    const ui = {
      box: noop, dot: noop, icon: noop, line: noop, hit,
      text(label, x, y, size) {
        assert.ok(x > 0 && x < width && y > 52 && y < panel.height && size > 0, String(label))
        labels.push(String(label))
      },
      button(label, x, y, w, h, action, color, opts) {
        if (!opts?.disabled) hit(label, x, y, w, h, action)
      },
    }
    const panel = spyLibraryPanel(ui, s, a, width, platform)
    panel.tabs?.()
    panel.draw()
    return { title: panel.title, height: panel.height, hits, text: labels.join(' ') }
  }
  function tap(label) {
    const target = draw().hits.get(label)
    assert.ok(target, '缺少按钮 ' + label)
    target.action()
  }
  function input(label, value) {
    keyboard = null
    tap(label)
    assert.ok(keyboard)
    if (value !== undefined) keyboard.submit(value)
    return keyboard
  }
  return { s, sent, draw, tap, input }
}

test('只读房主等待区目录，加载与无数据时无法提交，横向滚动不误触固定页签', () => {
  assert.equal(spyLibraryPanel({}, { modal: { type: 'profile' } }, {}, 288), null)
  const { s, sent, draw, tap } = fixture([pack])
  s.session.id = 'guest'
  assert.deepEqual([...draw().hits.keys()], ['返回房间'])
  assert.doesNotMatch(draw().text, /团队/)
  s.session.id = 'host'
  s.room.game = { phase: 'reveal' }
  assert.deepEqual([...draw().hits.keys()], ['返回房间'])
  s.room.game = null
  const catalog = s.library
  s.library = null
  tap('重新加载')
  assert.deepEqual(sent, [{ type: 'spyCatalog' }])
  s.library = { themes: [], words: [], packs: [] }
  assert.match(draw().text, /暂无词对/)
  assert.ok(!draw().hits.has('应用词库'))
  s.library = catalog
  s.modalScroll = 153
  const { hits } = draw()
  assert.ok(!hits.has('全部主题'))
  for (const [name, rect] of hits) {
    if (!['内置词库', '我的词库'].includes(name)) assert.ok(rect.y >= 106 + 153, name)
  }
  tap('我的词库')
  assert.equal(s.modalScroll, 0)
})

test('内置词库仅按主题统计，全部 400 对，动物世界 54 对，零词对禁止应用', () => {
  for (const width of [288, 358, 400]) {
    const { draw, tap, sent, s } = fixture([], width)
    const original = structuredClone(s.room)
    const initial = draw()
    assert.ok(initial.height <= 550)
    assert.doesNotMatch([initial.text, ...initial.hits.keys()].join(' '), /难度|入门|进阶|挑战/)
    assert.match(initial.text, /全部主题 400 对/)
    assert.match(initial.text, /可用 400 对/)
    assert.ok(initial.hits.has('全部主题'))
    for (const { theme, count } of words) {
      assert.ok(initial.text.includes(theme + ' ' + count + ' 对'))
      tap(theme)
      assert.ok(draw().text.includes('可用 ' + count + ' 对'))
    }
    tap('动物世界')
    assert.match(draw().text, /动物世界 可用 54 对/)
    assert.deepEqual(sent, [])
    tap('应用词库')
    tap('全部主题')
    assert.match(draw().text, /可用 400 对/)
    tap('应用词库')
    assert.deepEqual(sent, [
      { type: 'spySettings', theme: '动物世界', packId: '' },
      { type: 'spySettings', theme: '', packId: '' },
    ])
    assert.deepEqual(s.room, original)
    s.library.words = words.filter(row => row.theme !== '动物世界')
    tap('动物世界')
    assert.match(draw().text, /暂无词对/)
    assert.ok(!draw().hits.has('应用词库'))
  }
})

test('陪练仅开放内置筛选，不暴露自定义词对，正式包不含机器人提示', () => {
  const { s, draw, tap, sent } = fixture([pack])
  s.room.spyPractice = true
  s.modal.arg = { edit: { ...pack, pairs: [['甲', '乙']] } }
  const data = draw()
  assert.match(data.text, /没有机器人线索/)
  assert.doesNotMatch(data.text, /团队|甲|乙/)
  assert.ok(!data.hits.has('我的词库'))
  tap('动物世界')
  tap('应用词库')
  assert.deepEqual(sent, [{ type: 'spySettings', theme: '动物世界', packId: '' }])
  const bundle = buildSync({
    entryPoints: ['client/spy-library.js'], platform: 'browser', bundle: true, write: false,
    format: 'esm', target: 'es2018', charset: 'utf8', minify: true,
    define: { ENABLE_SPY_PRACTICE: 'false' },
  }).outputFiles[0].text
  assert.match(bundle, /新建词库/)
  assert.doesNotMatch(bundle, /陪练|机器人|spyPractice/)
})

test('新建支持手输和整批粘贴，保存后自动选中新库，需另点应用才改变房间', () => {
  const { s, draw, tap, input, sent } = fixture()
  tap('我的词库')
  assert.match(draw().text, /还没有自己的词库/)
  tap('新建词库')
  assert.ok(!draw().hits.has('保存词库'))
  assert.equal(input('输入词库名', ' 周末趣味 ').maxLength, 16)
  const raw = '  电影   电视剧 \r\n\n西瓜，哈密瓜\n苹果 / 梨\n鸡, 鸭\n兔子／龙猫'
  const field = input('输入词对', raw)
  assert.equal(field.maxLength, 4096)
  assert.equal(field.multiline, true)
  assert.match(draw().text, /5 \/ 100 对/)
  assert.equal(input('输入词对').value, raw)
  tap('保存词库')
  assert.deepEqual(sent, [{ type: 'spySave', name: '周末趣味', pairs: [
    ['电影', '电视剧'], ['西瓜', '哈密瓜'], ['苹果', '梨'], ['鸡', '鸭'], ['兔子', '龙猫'],
  ] }])
  s.library.packs = [{ id: 'new', name: '周末趣味', count: 5 }]
  s.modal = { type: 'spyLibrary', arg: { saved: 'new' } }
  assert.match(draw().text, /已选 · 周末趣味/)
  assert.equal(sent.length, 1)
  tap('应用词库')
  assert.deepEqual(sent[1], { type: 'spySettings', theme: '', packId: 'new' })
})

test('校验名称、词长、条数和反序重复，兼容全角大小写并准确报告原始行号', () => {
  const { draw, tap, input, sent } = fixture([pack])
  tap('我的词库')
  tap('新建词库')
  input('输入词对', 'a b')
  for (const name of [' ', '团队 ａｂＣ', '甲'.repeat(17), '名<字']) {
    input('输入词库名', name)
    assert.ok(!draw().hits.has('保存词库'))
  }
  input('输入词库名', '新词库')
  for (const text of ['', '三个 词 语', '一个', '甲,,乙', 'Ａ a', '词'.repeat(11) + ' 甲', '甲 <乙>']) {
    input('输入词对', text)
    assert.ok(!draw().hits.has('保存词库'))
  }
  const hundred = Array.from({ length: 100 }, (_, i) => 'ABC' + i + ' 中文' + i).join('\n')
  input('输入词对', '\n' + hundred + '\n中文0／ａｂＣ0')
  assert.match(draw().text, /第 102 行与第 2 行重复/)
  input('输入词对', hundred + '\n甲 乙')
  assert.match(draw().text, /最多 100 对/)
  assert.ok(!draw().hits.has('保存词库'))
  input('输入词对', hundred)
  tap('保存词库')
  assert.equal(sent[0].pairs.length, 100)
  assert.deepEqual(sent[0].pairs[0], ['ABC0', '中文0'])
})

test('使用中允许编辑并携带原始版本，输入失败保留草稿，退出不会误改下一本词库', () => {
  const { s, draw, tap, input, sent } = fixture([pack])
  s.room.spySettings.packId = pack.id
  assert.ok(!draw().hits.has('删除词库 ' + pack.name))
  tap('编辑词库')
  assert.deepEqual(sent, [{ type: 'spyRead', packId: pack.id }])
  const edit = { ...pack, revision: 'r3', pairs: [['西瓜', '哈密瓜'], ['草莓', '杨梅']] }
  s.modal = { type: 'spyLibrary', arg: { edit } }
  assert.equal(draw().title, '编辑词库')
  assert.equal(input('输入词库名').value, pack.name)
  assert.ok(draw().hits.has('保存词库'))
  const changed = '西瓜 哈密瓜\n冰茶 绿茶\n杨梅 草莓'
  assert.equal(input('输入词对', changed).value, '西瓜 哈密瓜\n草莓 杨梅')
  tap('保存词库')
  assert.deepEqual(sent[1], {
    type: 'spySave', packId: pack.id, revision: 'r3', name: pack.name,
    pairs: [['西瓜', '哈密瓜'], ['冰茶', '绿茶'], ['杨梅', '草莓']],
  })
  assert.equal(draw().title, '编辑词库')
  const pending = input('输入词对')
  assert.equal(pending.value, changed)
  tap('返回词库')
  tap('新建词库')
  pending.submit('迟到 回调')
  assert.equal(input('输入词对').value, '')
  assert.equal(input('输入词库名').value, '')
})

test('十个库时停止新建，跨页选库、取消与确认删除分离，回执返回列表', () => {
  const packs = Array.from({ length: 10 }, (_, i) => ({ name: '第' + i + '库', id: 'k' + i, count: 3 }))
  const { s, draw, tap, sent } = fixture(packs)
  tap('我的词库')
  assert.ok(!draw().hits.has('新建词库'))
  assert.ok(draw().height <= 550)
  tap('下一页词库')
  tap('下一页词库')
  assert.ok(!draw().hits.has('下一页词库'))
  tap('选择词库 第9库')
  tap('编辑词库')
  assert.deepEqual(sent, [{ type: 'spyRead', packId: 'k9' }])
  tap('删除词库 第9库')
  tap('取消')
  assert.equal(sent.length, 1)
  tap('删除词库 第9库')
  tap('确认删除')
  assert.deepEqual(sent[1], { type: 'spyRemove', packId: 'k9' })
  s.library.packs = packs.slice(0, 9)
  s.modal = { type: 'spyLibrary', arg: { removed: true } }
  assert.ok(draw().hits.has('新建词库'))
})
