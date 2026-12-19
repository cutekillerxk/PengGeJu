import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { loadDouzero, validWeight, modelDir } from '../server/bots/douzero-model.js'
import { hasDouzero, startDouzero, stopDouzero, requestDouzero } from '../server/bots/douzero.js'
import { create, act, botView } from '../server/games/ddz.js'

const installed = existsSync(new URL('landlord.onnx', modelDir)) && process.env.DDZ_MODEL !== 'off'

function sample(id) {
  const ranks=[3,3,4,4,5,6,7,8,8,9,11,11,13,15,16,17,14]
  if (id === 0) ranks.push(3,5,10)
  return { phase:'play', seq:5, landlordId:0, turnId:id, canPass:id!==0,
    history:[{id:0,ranks:[3]},{id:1,ranks:[]}].slice(0,id),
    hand:ranks.map((rank,id)=>({rank,id})),
    options:id===0?[[0],[0,1],[0,2,4,5,6],[14,15]]:[[2],[4],[6],[14,15]],
    players:[{id:0,count:id===0?20:19},{id:1,count:17},{id:2,count:17}] }
}

test('未启用模型时无需运行库，拒绝截断和损坏的模型文件', async () => {
  assert.equal(validWeight('landlord', Buffer.alloc(100)), false)
  assert.equal(validWeight('landlord_up', Buffer.alloc(6061463)), false)
  const old = process.env.DDZ_MODEL
  try {
    process.env.DDZ_MODEL = 'off'
    assert.equal(await startDouzero(), false)
    assert.equal(hasDouzero(), false)
    assert.equal(await requestDouzero(sample(0), 0), null)
  } finally {
    if (old === undefined) delete process.env.DDZ_MODEL
    else process.env.DDZ_MODEL = old
  }
})

test('三套 WP 模型固定输入回归、跨批次候选与连续不出', {skip:!installed}, async () => {
  const pick = await loadDouzero()
  const expected = [
    ['landlord', -0.34462145, [0,1]],
    ['landlord_down', 0.64340132, [6]],
    ['landlord_up', 0.33676776, [6]]
  ]
  for (const [id, [role, value, ids]] of expected.entries()) {
    const g = sample(id)
    const result = await pick(g, id)
    assert.equal(result.role, role)
    assert.ok(Math.abs(result.value-value) < 0.0001)
    assert.deepEqual(result.action, { type:'play', ids, seq:g.seq })
    g.options = [...Array(65).fill(g.options[0]), ids]
    assert.deepEqual((await pick(g,id)).action, result.action)
    if (id !== 0) {
      g.options = []
      assert.deepEqual((await pick(g,id)).action, { type:'pass', seq:g.seq })
    }
  }
})

// Reconstruct a complete legal replay, with x/y denoting the small/big joker
// and empty fields denoting passes. Opponents' undealt ranks are irrelevant:
// botView only exposes their total counts and public plays.
function endgame(line, held) {
  const game = create(['A','B','C'].map(id => ({ id, name:id })), {}, 0)
  game.turnId = 'A'
  act(game, 'A', { type:'bid', score:3, seq:game.seq }, 0)
  const deck = game.players.flatMap(p => p.hand)
  const take = face => {
    const rank = '3456789TJQKA2xy'.indexOf(face) + 3
    const at = deck.findIndex(c => c.rank === rank)
    assert.notEqual(at, -1, face)
    return deck.splice(at, 1)[0]
  }
  const moves = line.split('/').map(group => [...group].map(take))
  const seat = moves.length % 3
  const last = [...held].map(take)
  game.players.forEach((p, i) => {
    const used = moves.filter((_, j) => j % 3 === i).flat()
    const left = p.hand.length - used.length
    p.hand = used.concat(i === seat ? last : deck.splice(0, left))
    assert.equal(p.hand.length, i === 0 ? 20 : 17)
  })
  assert.equal(deck.length, 0)
  game.bottom = game.players[0].hand.slice(-3)
  for (const cards of moves) {
    const action = cards.length ? { type:'play', ids:cards.map(c => c.id) } : { type:'pass' }
    act(game, game.turnId, { ...action, seq:game.seq }, 0)
  }
  return game
}

test('已知可赢的最后一手优先于模型高估的不出、拆王炸和漏带单张，修正动作单独标记', {skip:!installed}, async () => {
  const pick = await loadDouzero()
  for (const [line, held, score] of [
    ['33/88//TT//JJ/QQ//KK/AA///44/99//22///66/77///33///4//5/6//7/T//J/Q//K/A//2//y///55///88///99///2', 'x', 0.944215],
    ['34QQQQ///JJJAA///7/9//T/K//2///9KKK//', 'yx', 0.976979],
    ['667788///33/55//TT/QQ//AA/22///3//4/6//9/T//Q/K//A/2//y///5/7//K/x//', 'JJJ4', 1.008209],
  ]) {
    const game = endgame(line, held)
    const id = game.turnId
    const g = botView(game, id)
    const win = g.options.find(ids => ids.length === g.hand.length)
    assert.ok(win)
    const { action, value } = await pick(g, id)
    assert.deepEqual(action, { type:'play', ids:win, seq:g.seq, source:'finish' })
    assert.ok(Math.abs(value - score) < 0.0001)
    // The raw network ranks another candidate higher, even if it's a pass.
    const other = await pick({ ...g, options:g.options.filter(ids => ids !== win) }, id)
    assert.ok(other.value > value)
    // If the model itself picks the winning move, it retains the usual credit.
    const sole = await pick({ ...g, options:[win], canPass:false }, id)
    assert.deepEqual(sole.action, { type:'play', ids:win, seq:g.seq })
    act(game, id, action, 0)
    assert.equal(game.phase, 'ended')
    assert.ok(game.winnerIds.includes(id))
  }
})

test('独立进程执行全机器人牌局，逐手通过规则校验，停用后恢复规则', {skip:!installed, timeout:30000}, async t => {
  assert.ok(await startDouzero())
  t.after(stopDouzero)
  assert.ok(hasDouzero())
  const late = { ...sample(0), botLevel:'easy' }
  assert.equal(await requestDouzero(late, 0), null)
  const hand = [17,16,5,5,4,4,3,3].map((rank,id) => ({rank,id}))
  const forced = await requestDouzero({ ...late, botLevel:'hard', hand, options:[[1,0],[2,3,4,5,6,7]] }, 0)
  assert.deepEqual(forced, { type:'play', ids:[1,0], seq:late.seq, source:'finish' })
  const finish = endgame('34QQQQ///JJJAA///7/9//T/K//2///9KKK//', 'yx')
  const answer = await requestDouzero(botView(finish, finish.turnId), finish.turnId)
  assert.equal(answer.source, 'finish')
  act(finish, finish.turnId, answer, 0)
  assert.equal(finish.phase, 'ended')
  const game = create(['甲','乙','丙'].map(id => ({ id, name:id })), {}, 0)
  assert.equal(await requestDouzero(botView(game,game.turnId), game.turnId), null)
  act(game, game.turnId, { type:'bid', score:3, seq:game.seq }, 0)
  let turns = 0
  while (game.phase !== 'ended') {
    const id = game.turnId
    const view = botView(game,id)
    assert.ok(++turns < 165)
    const action = await requestDouzero(view,id)
    assert.ok(action)
    if (action.type === 'pass') assert.ok(view.canPass)
    else assert.ok(view.options.some(ids => ids.join(',') === action.ids.join(',')))
    act(game,id,action,0)
  }
  assert.equal(game.players.reduce((sum,p) => sum+p.delta,0),0)
  stopDouzero()
  assert.equal(await requestDouzero(sample(1),1), null)
})
