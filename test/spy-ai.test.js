import test from 'node:test'
import assert from 'node:assert/strict'
import { WORD_PAIRS, act, create, view } from '../server/games/spy.js'
import { spyAction } from '../server/bots/spy.js'
import { spyClues } from '../server/bots/spy-clues.js'

const seats = n => Array.from({ length: n }, (_, i) => ({
  id: 'p' + i, name: '玩家' + i, avatar: i, bot: i !== 0
}))

test('全库逐一对应，每组有三条共通线索和各三条独有线索，短句不含任何原词', () => {
  const words = WORD_PAIRS.flat()
  assert.ok(WORD_PAIRS.length >= 400)
  assert.deepEqual([...spyClues.keys()], words)
  const all = new Set()
  for (const [a, b] of WORD_PAIRS) {
    const left = spyClues.get(a), right = spyClues.get(b)
    assert.deepEqual(left.shared, right.shared)
    for (const list of [left.shared, left.details, right.details]) {
      assert.equal(list.length, 3)
      for (const text of list) {
        assert.match(text, /^[\p{Script=Han}]{1,16}$/u)
        assert.ok(!words.some(word => text.includes(word)), text)
        assert.ok(!all.has(text), text)
        all.add(text)
      }
    }
  }
})

test('每个词都能供四个同词座位连续发言，首轮有辨识度，加赛和下一轮说具体细节', () => {
  for (const pair of WORD_PAIRS) {
    for (const word of pair) {
      const players = seats(5).map(p => ({ ...p, alive: true }))
      const g = { practice: true, players, word, phase: 'speak', clues: [], spoken: false }
      const { details } = spyClues.get(word)
      const seen = new Set()
      for (const [round, tiebreak] of [[1, false], [1, true], [2, false]]) {
        Object.assign(g, { round, tiebreak })
        let specific = 0
        for (const { id } of players.slice(1)) {
          g.turnId = id
          const { type, text } = spyAction(g, id, () => .37)
          assert.equal(type, 'clue')
          assert.ok(text.length > 0 && text.length <= 22)
          assert.ok(!pair.some(w => text.includes(w)))
          assert.ok(!seen.has(text), word + ' / ' + text)
          seen.add(text)
          g.clues.push({ id, text, round, tiebreak })
          if (details.some(d => text.includes(d))) specific++
        }
        assert.ok(round === 1 && !tiebreak ? specific > 0 : specific === 4)
      }
    }
  }
})

test('只在陪练局代自己确认、发言、结束发言和投票，不越权或重复操作', () => {
  const state = create(seats(5), { practice: true }, 0)
  const decide = id => spyAction(view(state, id), id)
  let now = 0
  const send = (id, action) => act(state, id, action, ++now)
  assert.equal(decide('p0'), null)
  assert.equal(decide('visitor'), null)
  assert.equal(spyAction({ ...view(state, 'p1'), practice: false }, 'p1'), null)
  for (const player of state.players.slice(1)) {
    const action = decide(player.id)
    assert.deepEqual(action, { type: 'confirm' })
    send(player.id, action)
    assert.equal(decide(player.id), null)
  }
  send('p0', { type: 'confirm' })
  for (let pass = 0; pass < 2; pass++) {
    assert.equal(state.tiebreak, pass === 1)
    assert.equal(decide('p1'), null)
    send('p0', { type: 'done' })
    for (const { id } of state.players.slice(1)) {
      const clue = decide(id)
      assert.equal(clue.type, 'clue')
      send(id, clue)
      assert.deepEqual(decide(id), { type: 'done' })
      send(id, decide(id))
    }
    assert.equal(state.phase, 'vote')
    if (!pass) {
      // One vote per player forces everyone into the runoff.
      state.players.forEach(({ id }, i) => send(id, { type: 'vote', targetId: 'p' + ((i + 1) % 5) }))
    }
  }
  assert.equal(state.clues.length, 8)
  for (const { id } of state.players.slice(1)) {
    const vote = decide(id)
    assert.equal(vote.type, 'vote')
    assert.notEqual(vote.targetId, id)
    send(id, vote)
    assert.equal(decide(id), null)
  }
})

test('只按自己的词和公开线索调整投票，未留下文字与相符线索的权重相同', () => {
  const players = seats(5).map(p => ({ ...p, alive: true }))
  const g = {
    practice: true, players, phase: 'vote', word: '西瓜', round: 1, tiebreak: true,
    candidateIds: ['p0', 'p1', 'p2', 'p3', 'p4'],
    clues: [
      { id: 'p2', text: spyClues.get('西瓜').details[0], round: 1, tiebreak: false },
      { id: 'p3', text: spyClues.get('哈密瓜').details[0], round: 1, tiebreak: false }
    ]
  }
  const hidden = { get() { throw Error('不能读取其他座位身份或隐藏信息') } }
  Object.defineProperties(g, { spyWord: hidden, civilianWord: hidden })
  for (const p of players) {
    Object.defineProperties(p, { role: hidden, word: hidden })
    if (p.id !== 'p1') Object.defineProperty(p, 'bot', hidden)
  }
  players[4].alive = false
  const counts = { p0: 0, p2: 0, p3: 0 }
  for (let i = 0; i < 140; i++) {
    const action = spyAction(g, 'p1', () => (i + .5) / 140)
    counts[action.targetId]++
  }
  assert.deepEqual(counts, { p0: 40, p2: 40, p3: 60 })
  g.candidateIds = ['p1', 'p2']
  assert.deepEqual(spyAction(g, 'p1'), { type: 'vote', targetId: 'p2' })
  g.candidateIds = ['p1', 'p4']
  assert.equal(spyAction(g, 'p1'), null)
  g.candidateIds = ['p2', 'p3']
  assert.ok(g.candidateIds.includes(spyAction(g, 'p1').targetId))
  players[1].alive = false
  assert.equal(spyAction(g, 'p1'), null)
})
