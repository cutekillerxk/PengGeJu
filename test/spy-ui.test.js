import test from 'node:test'
import assert from 'node:assert/strict'
import { buildSync } from 'esbuild'
import { spy } from '../client/spy.js'

const noop = () => {}
const longClue = '我觉得它的颜色很鲜艳，远远看过去也能马上认出'

function table(count = 5) {
  const players = Array.from({ length: count }, (_, i) => ({
    id: 'p' + i, name: i ? '机·小猫' + i : '可乐', avatar: i % 8, alive: true,
    bot: i > 0, confirmed: true, voted: false, votes: null, role: null,
  }))
  return {
    phase: 'speak', practice: true, players, round: 1, deadline: 40_000,
    tiebreak: false, turnId: 'p0', spyCount: 1, winnerIds: [], word: '私密词语',
    spoken: false, clues: [], candidateIds: players.map(p => p.id),
  }
}

function fixture(g, me = 'p0') {
  const local = {}, actions = [], reactions = []
  function draw(width = 296, height = 514) {
    const labels = [], hits = new Map(), seats = []
    function hit(name, x, y, w, h, tap) {
      assert.ok(x >= 0 && x + w <= width && y >= 0 && w > 0 && h > 0, name)
      assert.ok(!hits.has(name), '重复按钮 ' + name)
      hits.set(name, { end: y + h, tap })
    }
    const ui = {
      width, height, now: 0, tween: 1, allowReact: true, ctx: { save: noop, restore: noop },
      hit, box: noop, dot: noop, line: noop, icon: noop, avatar: noop, art: noop,
      seat: id => seats.push(id),
      text(value, x, y, size) {
        assert.ok(x >= 0 && x < width && y > 0 && size > 0)
        labels.push(String(value))
      },
      button(name, x, y, w, h, fn, color, opts) {
        if (!opts?.disabled) hit(name, x, y, w, h, fn)
      },
    }
    const used = spy(ui, g, me, a => actions.push(a), local, noop,
      { react: id => reactions.push(id) }, { players: g.players })
    for (const [label, { end }] of hits) assert.ok(end <= used, label + ' 超出可滚动范围')
    const tap = name => {
      assert.ok(hits.has(name), '找不到按钮 ' + name)
      hits.get(name).tap()
    }
    return { labels, copy: labels.join(''), hits: [...hits.keys()], seats, used, tap }
  }
  return { draw, actions, reactions }
}

test('陪练看词与真人发言由本人确认，词语默认隐藏，切换发言者后重新盖住', () => {
  const g = table()
  const { draw, actions } = fixture(g)
  g.phase = 'reveal'
  g.players[0].confirmed = false
  const reveal = draw(366, 790)
  assert.match(reveal.copy, /机器人听不到你的声音/)
  assert.ok(!reveal.hits.includes('记住了，盖好词卡'))
  reveal.tap('查看我的词语')
  draw(366, 790).tap('记住了，盖好词卡')
  assert.deepEqual(actions, [{ type: 'confirm' }])
  g.phase = 'speak'
  const mine = draw()
  assert.match(mine.copy, /轮到你发言.*机器人听不到你的声音/)
  assert.ok(!mine.copy.includes(g.word))
  mine.tap('查看我的词语')
  assert.ok(draw().copy.includes(g.word))
  draw().tap('我说完了')
  assert.deepEqual(actions, [{ type: 'confirm' }, { type: 'done' }])
  draw().tap('查看我的词语')
  g.turnId = 'p1'
  const other = draw()
  assert.ok(!other.copy.includes(g.word))
  assert.ok(!other.hits.includes('我说完了'))
})

test('正在发言的机器人只展示本次公开线索，22 字完整换行，倒计时不代为操作', () => {
  assert.equal([...longClue].length, 22)
  const g = table()
  g.turnId = 'p2'
  g.tiebreak = true
  g.candidateIds = ['p2', 'p3']
  g.clues.push({ id: 'p2', text: '上一轮的描述', round: 1, tiebreak: false })
  const { draw, actions, reactions } = fixture(g)
  const pending = draw()
  assert.match(pending.copy, /正在想线索/)
  assert.doesNotMatch(pending.copy, /上一轮的描述/)
  g.clues.push({ id: 'p2', text: longClue, round: 1, tiebreak: true })
  g.spoken = true
  g.deadline = 4000
  const before = structuredClone(g)
  for (const [width, height] of [[296,514],[366,790],[520,670]]) {
    const current = draw(width, height)
    assert.ok(current.used <= height)
    assert.ok(current.copy.split('发言记录')[0].includes(longClue))
    assert.match(current.copy, /4s 后继续/)
    assert.doesNotMatch(current.copy, /上一轮的描述|私密词语/)
    assert.equal(current.seats.length, 5)
  }
  draw().tap('回应 机·小猫2')
  assert.deepEqual(reactions, ['p2'])
  draw().tap('上一页线索')
  const past = draw()
  assert.match(past.copy, /上一轮的描述/)
  assert.ok(past.copy.split('发言记录')[0].includes(longClue))
  assert.deepEqual(actions, [])
  assert.deepEqual(g, before)
})

test('投票按玩家回看多轮及加赛，翻页不会误投或改变当前轮候选人', () => {
  const g = table()
  g.phase = 'vote'
  g.turnId = null
  g.round = 2
  g.candidateIds = ['p0','p1','p2','p3']
  g.players[4].alive = false
  g.clues = [
    { id: 'p1', text: '上一轮的描述', round: 1, tiebreak: false },
    { id: 'p1', text: '加赛时的描述', round: 1, tiebreak: true },
    { id: 'p1', text: longClue, round: 2, tiebreak: false },
    { id: 'p2', text: '这一轮的描述', round: 2, tiebreak: false },
    { id: 'p3', text: '我喜欢冰镇的', round: 2, tiebreak: false },
  ]
  const { draw, actions } = fixture(g)
  const page = draw()
  assert.ok(page.used <= 514)
  assert.ok(page.copy.includes(longClue))
  assert.match(page.copy, /这一轮的描述/)
  assert.doesNotMatch(page.copy, /上一轮的描述|加赛时的描述|私密词语/)
  assert.deepEqual(page.hits.filter(label => label.startsWith('选择')), ['选择机·小猫1','选择机·小猫2','选择机·小猫3'])
  page.tap('选择机·小猫2')
  draw().tap('上一页线索')
  assert.match(draw().copy, /加赛时的描述/)
  draw().tap('上一页线索')
  assert.match(draw().copy, /上一轮的描述/)
  assert.ok(!draw().hits.includes('上一页线索'))
  draw().tap('下一页线索')
  draw().tap('下一页线索')
  assert.deepEqual(actions, [])
  draw().tap('确认投给 机·小猫2')
  assert.deepEqual(actions, [{ type: 'vote', targetId: 'p2' }])
  g.players[0].voted = true
  assert.ok(!draw().hits.some(label => /^(选择|确认投给)/.test(label)))
})

test('混合陪练房保留其他真人发言，12 人可滚动查看，平票只可选当前候选人', () => {
  const g = table(12)
  g.players[1].name = '小满'
  g.players[1].bot = false
  g.turnId = 'p1'
  const { draw } = fixture(g)
  const other = draw()
  assert.match(other.copy, /小满正在现场发言/)
  assert.ok(!other.hits.includes('我说完了'))
  assert.ok(other.used > 514)
  assert.equal(other.seats.length, 12)
  g.phase = 'vote'
  g.tiebreak = true
  g.turnId = null
  g.candidateIds = ['p1','p11']
  g.clues.push({ id: 'p11', round: 1, tiebreak: true, text: '加赛提示' })
  const vote = draw()
  assert.deepEqual(vote.hits.filter(n => n.startsWith('选择')), ['选择小满','选择机·小猫11'])
  vote.tap('选择机·小猫11')
  assert.ok(draw().hits.includes('确认投给 机·小猫11'))
  for (const id of ['p0','observer']) {
    g.players[0].alive = false
    const spectator = fixture(g, id).draw()
    assert.match(spectator.copy, /加赛提示/)
    assert.ok(!spectator.hits.some(n => /^(选择|确认投给|查看我的词语|我说完了)/.test(n)))
  }
})

test('真人房维持原界面，关闭测试开关后发布包不含陪练线索逻辑与文案', () => {
  const g = table()
  delete g.practice
  delete g.clues
  for (const p of g.players) delete p.bot
  const { draw, actions } = fixture(g)
  const turn = draw()
  assert.doesNotMatch(turn.copy, /发言记录|机器人|线索/)
  turn.tap('我说完了')
  assert.deepEqual(actions, [{ type: 'done' }])
  const bundle = buildSync({
    entryPoints: ['client/spy.js'], platform: 'browser', bundle: true, write: false,
    format: 'esm', target: 'es2018', charset: 'utf8', minify: true,
    define: { ENABLE_SPY_PRACTICE: 'false' },
  }).outputFiles[0].text
  assert.match(bundle, /我说完了/)
  assert.doesNotMatch(bundle, /机器人|陪练|发言记录|线索|\.clues|\.practice|\.spoken/)
})

test('真人发言交棒和提交都盖词，复看不隐藏完成按钮，不挤动选票', () => {
  const g = table(12)
  g.practice = false
  g.turnId = 'p1'
  g.word = '加班到深夜的程序员甲'
  const { draw, actions } = fixture(g)
  draw().tap('查看我的词语')
  assert.ok(draw().copy.includes(g.word))
  g.turnId = 'p0'
  assert.ok(!draw().copy.includes(g.word))
  const before = draw().used
  draw().tap('查看我的词语')
  assert.equal(draw().used, before)
  assert.ok(draw().copy.includes(g.word))
  draw().tap('我说完了')
  assert.ok(!draw().copy.includes(g.word))
  assert.deepEqual(actions, [{ type: 'done' }])
  g.phase = 'vote'
  g.turnId = null
  const short = () => draw(296, 452)
  short().tap('查看我的词语')
  short().tap('选择机·小猫2')
  assert.ok(short().used <= 452, '带微信胶囊的 320 小屏仍能直接确认投票')
  g.retry = true
  assert.match(short().copy, /无人投票，重投/)
  assert.ok(!short().hits.some(s => s.startsWith('确认投给')))
  assert.ok(!short().copy.includes(g.word))
  g.phase = 'ended'
  g.voided = true
  g.spyWord = '蜻蜓'
  g.civilianWord = '蝴蝶'
  g.message = '连续两次无人投票，本局作废，不计战绩'
  assert.match(draw().copy, /本局作废.*不计战绩/)
  assert.doesNotMatch(draw().copy, /获胜/)
})
