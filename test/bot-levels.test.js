import test from 'node:test'
import assert from 'node:assert/strict'
import * as ddz from '../server/games/ddz.js'
import * as poker from '../server/games/poker.js'
import * as spy from '../server/games/spy.js'
import * as uno from '../server/games/uno.js'
import { chooseBotAction } from '../server/bots/index.js'
import { chooseDdzAction } from '../server/bots/ddz.js'
import { pokerAction } from '../server/bots/poker.js'
import { spyAction } from '../server/bots/spy.js'
import { spyClues } from '../server/bots/spy-clues.js'
import { unoAction } from '../server/bots/uno.js'

import * as fuse from '../server/games/fuse.js'

const games = { ddz, poker, spy, uno, fuse }
const levels = ['easy', 'normal', 'hard']
const seats = n => Array.from({ length: n }, (_, i) => ({ id: String(i), name: '玩家' + i, avatar: i % 8, bot: true }))

test('五款游戏默认标准难度，房间选择的难度传到本座位视图和模型请求', () => {
  for (const engine of Object.values(games)) {
    const s = engine.create(seats(engine === fuse ? 4 : 3), { practice: true }, 0)
    assert.equal(engine.view(s, '0').botLevel, 'normal')
    for (const level of levels) {
      s.botLevel = level
      assert.equal(engine.view(s, '0').botLevel, level)
      if (engine === ddz) assert.equal(ddz.botView(s, '0').botLevel, level)
    }
  }
})

test('限时 UNO 最后 250 毫秒优先卸掉 50 分万能牌，正常回合则保留它收尾', () => {
  for (const botLevel of levels) {
    const s = uno.create(seats(3), { mode: 'classic', timed: true, botLevel }, 0)
    const card = (id, color, value) => ({ id, color, value })
    Object.assign(s, { turnId: '0', direction: 1, phase: 'play', top: card(1, 'red', '5'),
      color: 'red', deadline: 300000, roundEnd: 300000 })
    s.players[0].hand = [card(2, 'red', '8'), card(3, 'black', 'wild')]
    s.players[1].hand = [card(4, 'blue', '9')]
    s.players[2].hand = [card(5, 'green', 'skip'), card(6, 'red', '1')]
    const g = uno.view(s, '0')
    if (botLevel !== 'easy') assert.equal(chooseBotAction('uno', g, '0', 260000).cardId, 2)
    const move = chooseBotAction('uno', g, '0', 299750)
    assert.equal(move.cardId, 3)
    uno.act(s, '0', move, 299750)
    uno.tick(s, 300000)
    assert.equal(s.endReason, 'time')
    assert.deepEqual(s.players.map(p => p.score), [8, 9, 21])
    assert.deepEqual(s.winnerIds, ['0'])
  }
})

test('UNO 高手优先截断只剩一张的下家，质疑只参考公开张数，休闲可错过抓漏', () => {
  const hand = ['skip', 'draw2', '3'].map((value, id) => ({ value, id, color: 'red' }))
  const g = { mode: 'classic', phase: 'play', direction: 1, turnId: '0', hand, playableIds: [0, 1, 2],
    players: seats(3).map((p, i) => ({ ...p, count: [3, 1, 5][i] })) }
  const pick = botLevel => unoAction({ ...g, botLevel }, '0', () => .48)
  assert.equal(pick('normal').cardId, 1)
  assert.equal(pick('hard').cardId, 0)
  Object.assign(g, { phase: 'penalty', playableIds: [], canChallenge: true, canAccept: true, sourceId: '2' })
  assert.deepEqual(levels.map(level => pick(level).type), ['accept', 'accept', 'challenge'])
  Object.assign(g, { phase: 'uno', canCatch: true, turnId: '1' })
  assert.equal(pick('easy'), null)
  assert.equal(pick('normal').type, 'catch')
})

test('德州三档调整模拟预算和下注，公共牌皇家同花顺不会误弃平分池', () => {
  const g = { phase: 'river', board: ['Ah', 'Kh', 'Qh', '2s', '4s'], pot: 200, currentBet: 0, turnId: '0',
    legal: { call: 0, check: true, minRaise: 20, maxRaise: 900, allIn: true },
    players: [{ id: '0', cards: ['Jh', 'Th'], stack: 900 }, { id: '1' }] }
  const calls = []
  for (const botLevel of levels) {
    let used = 0
    const move = pokerAction({ ...g, botLevel }, '0', () => { used++; return .7 })
    assert.equal(move.type, botLevel === 'hard' ? 'raise' : 'check')
    calls.push(used)
  }
  assert.ok(calls[0] < calls[1] && calls[1] < calls[2])
  g.board = ['As', 'Ks', 'Qs', 'Js', 'Ts']
  g.legal = { call: 900, check: false, minRaise: null, maxRaise: null, allIn: true }
  for (const botLevel of levels) assert.equal(pokerAction({ ...g, botLevel }, '0', () => 0).type, 'call')
})

test('卧底休闲偏向具体描述，高手先说共性、对不符自身词语的公开线索更敏感', () => {
  const [word, alternative] = spy.WORD_PAIRS[0]
  const g = { word, practice: true, players: seats(3).map(p => ({ ...p, alive: true })),
    turnId: '0', candidateIds: ['0', '1', '2'], round: 1, phase: 'speak', clues: [] }
  const speak = botLevel => spyAction({ ...g, botLevel }, '0', () => 0).text
  assert.ok(spyClues.get(word).details.includes(speak('easy')))
  assert.ok(spyClues.get(word).shared.includes(speak('hard')))
  g.phase = 'vote'
  g.clues.push({ id: '2', text: spyClues.get(alternative).details[0] })
  const votes = levels.map(botLevel => {
    let count = 0
    for (let i = 0; i < 100; i++) {
      if (spyAction({ ...g, botLevel }, '0', () => (i + .5) / 100).targetId === '2') count++
    }
    return count
  })
  assert.ok(votes[0] < votes[1] && votes[1] < votes[2])
})

test('斗地主各档叫分考虑不同牌力，高手可先出王炸保留一手连对收尾', () => {
  const hand = [...'334455667789TJQxy'].map((c, id) => ({ id, rank: '3456789TJQKA2xy'.indexOf(c) + 3 }))
  const bid = { hand, phase: 'bid', turnId: '0', highBid: 0 }
  assert.deepEqual(levels.map(botLevel => chooseDdzAction({ ...bid, botLevel }, '0').score), [1, 2, 3])
  const s = ddz.create(seats(3), { botLevel: 'hard' }, 0)
  const id = s.turnId
  ddz.act(s, id, { type: 'bid', seq: s.seq, score: 3 }, 1)
  s.players.find(p => p.id === id).hand = [...hand.slice(0, 6), ...hand.slice(-2)]
  const move = chooseBotAction('ddz', ddz.view(s, id), id)
  ddz.act(s, id, move, 2)
  assert.equal(s.lead.type, 'rocket')
  for (const time of [3, 4]) ddz.act(s, s.turnId, { type: 'pass', seq: s.seq }, time)
  ddz.act(s, id, chooseBotAction('ddz', ddz.view(s, id), id), 5)
  assert.deepEqual(s.winnerIds, [id])
})

test('五款游戏三档完整对局只用本座位视图，所有决策均能由引擎接受', () => {
  for (const [gameId, engine] of Object.entries(games)) for (const botLevel of levels) {
    const s = engine.create(seats(gameId === 'ddz' ? 3 : gameId === 'fuse' ? 6 : 5), { botLevel, practice: true }, 0)
    let now = 0
    while (s.phase !== 'ended') {
      assert.ok(++now < 4000, gameId + ' ' + botLevel)
      const id = s.rescuerId ?? s.turnId ?? s.players.find(p => p.alive &&
        (s.phase === 'reveal' ? !p.confirmed : p.targetId === null)).id
      const g = engine.view(s, id)
      const hidden = { get() { throw Error('不能读取隐藏信息') } }
      for (const p of g.players) if (p.id !== id) {
        Object.defineProperties(p, { hand: hidden, cards: hidden, role: hidden, word: hidden })
      }
      const action = chooseBotAction(gameId, g, id, now)
      assert.ok(action)
      engine.act(s, id, action, now)
    }
    if (gameId === 'poker') assert.equal(s.players.reduce((v, p) => v + p.stack, 0), 5000)
    else assert.ok(s.winnerIds.length)
  }
})
