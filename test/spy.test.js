import test from 'node:test'
import assert from 'node:assert/strict'
import { create, act, tick, view } from '../server/games/spy.js'

const seats = n => Array.from({ length: n }, (_, i) => ({
  id: 'p' + i, name: '玩家' + i, avatar: i % 8, token: 'do-not-reveal'
}))

test('谁是卧底普通桌只接受真人座位', () => {
  const players = seats(4)
  players[2].bot = true
  assert.throws(() => create(players), /真人/)
  assert.equal(create(players.filter(p => !p.bot)).phase, 'reveal')
})

function finishSpeeches(state) {
  const speakers = [...state.candidateIds]
  for (const id of speakers) {
    assert.equal(state.turnId, id)
    assert.equal(act(state, id, { type: 'done' }, 100), true)
  }
  assert.equal(state.phase, 'vote')
  assert.equal(state.turnId, null)
}

function toVote(n) {
  const state = create(seats(n), {}, 0)
  for (const { id } of state.players) act(state, id, { type: 'confirm' }, 100)
  finishSpeeches(state)
  return state
}

function eliminate(state, targetId) {
  const other = state.candidateIds.find(id => id !== targetId)
  for (const player of state.players.filter(p => p.alive)) {
    act(state, player.id, { type: 'vote', targetId: player.id === targetId ? other : targetId }, 100)
  }
}

test('卧底人数按房间大小调整，观战和玩家在结算前看不到身份或他人的词', () => {
  assert.throws(() => create(seats(2)))
  assert.throws(() => create(seats(13)))
  for (const [n, spies] of [[3, 1], [6, 1], [7, 2], [10, 2], [11, 3], [12, 3]]) {
    const state = create(seats(n))
    const observer = view(state, 'visitor')
    assert.equal(observer.spyCount, spies)
    assert.equal(state.players.filter(p => p.role === 'spy').length, spies)
    assert.notEqual(state.spyWord, state.civilianWord)
    assert.equal(observer.word, null)
    assert.equal(observer.spyWord, undefined)
    assert.equal(observer.civilianWord, undefined)
    for (const p of state.players) {
      const own = view(state, p.id)
      assert.deepEqual(own, { ...observer, word: p.role === 'spy' ? state.spyWord : state.civilianWord })
      assert.ok(own.players.every(person => person.role === null && !('token' in person)))
    }
  }
})

test('所有玩家确认后轮流发言，重复确认、越权操作和重复投票均被拒绝', () => {
  const state = create(seats(4), { handNumber: 3 }, 0)
  const confirm = id => act(state, id, { type: 'confirm' }, 100)
  assert.throws(() => confirm('visitor'))
  assert.throws(() => act(state, 'p0', { type: 'done' }, 100))
  confirm('p0')
  assert.throws(() => confirm('p0'))
  assert.equal(view(state, 'p2').players[0].confirmed, true)
  for (const id of ['p1', 'p2', 'p3']) confirm(id)
  assert.equal(state.phase, 'speak')
  assert.equal(state.turnId, 'p2')
  assert.throws(() => act(state, 'p1', { type: 'done' }, 100))
  finishSpeeches(state)
  const vote = targetId => act(state, 'p0', { type: 'vote', targetId }, 100)
  assert.throws(() => vote('p0'))
  assert.throws(() => vote('visitor'))
  vote('p1')
  assert.throws(() => vote('p2'))
  const observer = view(state, 'visitor')
  assert.equal(observer.players[0].voted, true)
  assert.ok(observer.players.every(p => !('targetId' in p) && p.votes === null))
})

test('平票只让并列候选人加赛发言，所有人可重投，再次平票后抽签淘汰', () => {
  const state = toVote(6)
  const vote = (from, to) => act(state, from, { type: 'vote', targetId: to }, 100)
  const split = () => {
    for (let i = 0; i < 6; i++) vote('p' + i, i % 2 ? 'p0' : 'p1')
  }
  split()
  assert.equal(state.tiebreak, true)
  assert.deepEqual(state.candidateIds, ['p0', 'p1'])
  assert.ok(state.players.every(p => p.targetId === null))
  assert.deepEqual(state.players.map(p => p.votes), [3, 3, 0, 0, 0, 0])
  finishSpeeches(state)
  assert.throws(() => vote('p3', 'p4'))
  split()
  const out = state.players.filter(p => !p.alive)
  assert.equal(out.length, 1)
  assert.ok(['p0', 'p1'].includes(out[0].id))
  assert.equal(state.tiebreak, false)
  assert.throws(() => act(state, out[0].id, { type: 'done' }, 100))
})

test('两名卧底依次被淘汰后平民胜出，结算公开词组与身份', () => {
  const state = toVote(7)
  const [first, second] = state.players.filter(p => p.role === 'spy')
  eliminate(state, first.id)
  assert.equal(state.round, 2)
  assert.equal(state.phase, 'speak')
  assert.equal(first.votes, 6)
  assert.equal(view(state, 'visitor').players.find(p => p.id === first.id).role, null)
  assert.ok(!state.candidateIds.includes(first.id))
  finishSpeeches(state)
  assert.throws(() => act(state, second.id, { type: 'vote', targetId: first.id }, 100))
  eliminate(state, second.id)
  const final = view(state, 'visitor')
  assert.equal(final.phase, 'ended')
  assert.equal(final.winner, 'civilian')
  assert.equal(final.deadline, null)
  assert.equal(final.winnerIds.length, 5)
  assert.equal(final.spyWord, state.spyWord)
  assert.equal(final.civilianWord, state.civilianWord)
  assert.ok(final.players.every(p => p.role === (p.alive ? 'civilian' : 'spy')))
  assert.equal(tick(state, 1_000_000), false)
})

test('投票超时按已收到的票结算，双方人数相等时卧底获胜', () => {
  const state = toVote(3)
  const spy = state.players.find(p => p.role === 'spy')
  const civilian = state.players.find(p => p.role === 'civilian')
  act(state, spy.id, { type: 'vote', targetId: civilian.id }, 100)
  assert.equal(tick(state, state.deadline - 1), false)
  assert.equal(tick(state, state.deadline), true)
  assert.equal(state.winner, 'spy')
  assert.deepEqual(state.winnerIds, [spy.id])
})

test('无人操作先给全桌一次重投机会，再无人投票则作废，不抽签也不判胜负', () => {
  const state = create(seats(12), {}, 0)
  assert.throws(() => act(state, 'p0', { type: 'confirm' }, state.deadline))
  for (let i = 0; i < 13; i++) {
    const before = state.deadline
    assert.equal(tick(state, before), true)
    assert.ok(state.deadline > before)
  }
  const before = view(state, 'p0')
  assert.equal(before.phase, 'vote')
  tick(state, before.deadline)
  const retry = view(state, 'p0')
  assert.equal(retry.phase, 'vote')
  assert.equal(retry.retry, true)
  assert.equal(retry.deadline, before.deadline + 20000)
  assert.deepEqual(retry.candidateIds, before.candidateIds)
  tick(state, retry.deadline)
  const end = view(state, 'visitor')
  assert.equal(end.phase, 'ended')
  assert.equal(end.voided, true)
  assert.equal(end.winner, null)
  assert.equal(end.deadline, null)
  assert.deepEqual(end.winnerIds, [])
  assert.ok(end.players.every(p => p.alive))
  assert.match(end.message, /无人投票.*作废/)
})

test('重投收到票恢复正常计票，加赛零票仍只允许在并列者之间重投', () => {
  const s = toVote(4)
  tick(s, s.deadline)
  for (let i = 0; i < 4; i++) {
    act(s, 'p' + i, { type: 'vote', targetId: i % 2 ? 'p0' : 'p1' }, s.deadline - 1)
  }
  assert.ok(!s.retry && s.tiebreak && !s.voided)
  while (s.phase === 'speak') tick(s, s.deadline)
  tick(s, s.deadline)
  assert.equal(s.retry, true)
  assert.deepEqual(s.candidateIds, ['p0', 'p1'])
  assert.throws(() => act(s, 'p3', { type: 'vote', targetId: 'p2' }, s.deadline - 1))
  act(s, 'p2', { type: 'vote', targetId: 'p0' }, s.deadline - 1)
  tick(s, s.deadline)
  assert.ok(!s.retry && !s.voided)
  assert.equal(s.players[0].alive, false)
})
