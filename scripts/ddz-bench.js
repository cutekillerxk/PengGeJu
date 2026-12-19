// Paired deals: keep the initial hands, bidding and landlord identical,
// exchange the model side and rule side, and require every inference to succeed.
import assert from 'node:assert/strict'
import * as ddz from '../server/games/ddz.js'
import { chooseDdzAction } from '../server/bots/ddz.js'
import { requestDouzero, startDouzero, stopDouzero } from '../server/bots/douzero.js'

const deals = Number(process.argv[2] ?? 50)
assert.ok(Number.isInteger(deals) && deals > 0 && deals <= 10000)
if (!await startDouzero()) throw Error('请先安装 DouZero 模型并启用 DDZ_MODEL')
const ms = [], byRole = [0, 0, 0], wins = [0, 0]
const seats = ['A','B','C'].map(id => ({ id, name: id, bot: true }))
const rule = game => chooseDdzAction(ddz.view(game, game.turnId), game.turnId)
try {
  for (let deal = 0; deal < deals; deal++) {
    const initial = ddz.create(seats, {}, 0)
    while (initial.phase === 'bid') ddz.act(initial, initial.turnId, rule(initial), 0)
    for (const modelSide of [0, 1]) {
      const game = structuredClone(initial)
      const landlord = seats.findIndex(p => p.id === game.landlordId)
      for (let step = 0; game.phase !== 'ended'; step++) {
        assert.ok(step < 165)
        const id = game.turnId
        const position = (seats.findIndex(p => p.id === id) - landlord + 3) % 3
        let action
        if ((position === 0 ? 0 : 1) === modelSide) {
          const start = performance.now()
          action = await requestDouzero(ddz.botView(game, id), id)
          ms.push(performance.now() - start)
          assert.ok(action, '模型未按时返回有效动作')
          byRole[position]++
        } else action = rule(game)
        ddz.act(game, id, action, 0)
      }
      if ((game.winnerIds.length === 1 ? 0 : 1) === modelSide) wins[modelSide]++
      assert.equal(game.players.reduce((n,p) => n + p.delta, 0), 0)
    }
  }
  ms.sort((a,b) => a-b)
  const quantile = p => Number(ms[Math.ceil(p * ms.length) - 1].toFixed(2))
  console.log(JSON.stringify({ deals, games: deals * 2, modelWinsAsLandlord: wins[0], modelWinsAsFarmers: wins[1],
    calls: ms.length, byRole, medianMs: quantile(.5), p95Ms: quantile(.95), maxMs: quantile(1) }))
} finally { stopDouzero() }
