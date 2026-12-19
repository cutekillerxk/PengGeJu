import { randomInt } from 'node:crypto'

import { builtinWords } from '../spy-words.js'

export const WORD_PAIRS = builtinWords.map(({ a, b }) => [a, b])

function startSpeech(state, now) {
  state.phase = 'speak'
  state.spoken = false
  state.turnId = state.candidateIds[0]
  state.deadline = now + (state.tiebreak ? 20_000 : 40_000)
}

function advanceSpeech(state, now) {
  state.spoken = false
  const next = state.candidateIds.indexOf(state.turnId) + 1
  if (next < state.candidateIds.length) {
    state.turnId = state.candidateIds[next]
    state.deadline = now + (state.tiebreak ? 20_000 : 40_000)
  } else {
    state.phase = 'vote'
    state.turnId = null
    state.deadline = now + (state.tiebreak ? 20_000 : 30_000)
  }
}

function resolveVotes(state, now) {
  const survivors = state.players.filter(p => p.alive)
  const tallies = new Map(state.candidateIds.map(id => [id, 0]))
  for (const player of survivors) {
    if (player.targetId !== null) {
      tallies.set(player.targetId, tallies.get(player.targetId) + 1)
      player.targetId = null
    }
  }
  for (const player of survivors) player.votes = tallies.get(player.id) ?? null

  const highest = Math.max(...tallies.values())
  if (!highest) {
    // Abstention is not a tied vote. Keep exactly the eligible candidates,
    // including in a runoff, and give the table a single retry.
    if (!state.retry) {
      state.retry = true
      state.deadline = now + 20_000
      state.message = '无人投票，请在 20 秒内重新投票'
      return
    }
    state.phase = 'ended'
    state.voided = true
    state.retry = state.tiebreak = false
    state.deadline = state.turnId = null
    state.candidateIds = []
    state.message = '连续两次无人投票，本局作废，不计战绩'
    return
  }
  state.retry = false
  const tied = survivors.filter(p => p.votes === highest)
  if (tied.length > 1 && !state.tiebreak) {
    state.tiebreak = true
    state.candidateIds = tied.map(p => p.id)
    state.message = '最高票并列，平票玩家加赛'
    startSpeech(state, now)
    return
  }

  // Only a repeated tie with actual votes is settled by drawing lots.
  const out = tied[randomInt(tied.length)]
  out.alive = false
  state.message = tied.length > 1 ? '再次平票，抽签淘汰了' + out.name : out.name + ' 获得 ' + highest + ' 票，出局'
  state.tiebreak = false
  const remaining = survivors.filter(p => p.alive)
  const spies = remaining.filter(p => p.role === 'spy').length
  if (!spies || spies * 2 >= remaining.length) {
    state.winner = spies === 0 ? 'civilian' : 'spy'
    state.winnerIds = state.players.filter(p => p.role === state.winner).map(p => p.id)
    state.phase = 'ended'
    state.candidateIds = []
    state.turnId = null
    state.deadline = null
    return
  }

  // The player immediately after the eliminated seat starts the next round.
  const seat = survivors.indexOf(out)
  state.round += 1
  state.candidateIds = [...survivors.slice(seat + 1), ...survivors.slice(0, seat)].map(p => p.id)
  startSpeech(state, now)
}

export function create(players, options = {}, now = Date.now()) {
  const practice = players.some(p => p.bot)
  if (practice && options.practice !== true) throw new Error('普通房仅支持真人入座')
  if (players.length < 3 || players.length > 12) throw new Error('谁是卧底需要 3 至 12 人')
  const spyCount = players.length <= 6 ? 1 : players.length <= 10 ? 2 : 3
  const seats = players.map(({ id, name, avatar, bot }) => ({
    id, name, avatar, bot: !!bot, role: 'civilian', alive: true, confirmed: false, targetId: null, votes: null
  }))
  const pool = [...seats]
  for (let i = 0; i < spyCount; i++) {
    const [spy] = pool.splice(randomInt(pool.length), 1)
    spy.role = 'spy'
  }

  // Live rooms supply a server-side draw. Direct engine simulations have no database.
  const words = options.words ?? WORD_PAIRS[randomInt(WORD_PAIRS.length)]
  const spyIndex = randomInt(2)
  const first = ((options.handNumber ?? 1) - 1) % seats.length
  return {
    players: seats, phase: 'reveal', round: 1, turnId: null, deadline: now + 45_000,
    practice, clues: [], spoken: false, retry: false, voided: false, botLevel: options.botLevel ?? 'normal',
    tiebreak: false, candidateIds: [...seats.slice(first), ...seats.slice(0, first)].map(p => p.id),
    spyCount, spyWord: words[spyIndex], civilianWord: words[1 - spyIndex],
    message: '请单独查看自己的词语，别让旁边的人看到', winner: null, winnerIds: []
  }
}

export function act(state, playerId, action, now = Date.now()) {
  const player = state.players.find(p => p.id === playerId)
  if (!player || !player.alive) throw new Error('旁观或出局玩家不能操作')
  if (state.phase === 'ended') throw new Error('本局已结束')
  if (now >= state.deadline) throw new Error('本阶段已超时')
  if (state.phase === 'reveal' && action?.type === 'confirm') {
    if (player.confirmed) throw new Error('已经确认过词语')
    player.confirmed = true
    if (state.players.every(p => p.confirmed)) {
      state.message = '请轮流描述自己的词语，不能直接说出词语'
      startSpeech(state, now)
    }
  } else if (state.phase === 'speak' && action?.type === 'clue') {
    if (!player.bot || !state.practice || state.turnId !== playerId || state.spoken) throw Error('当前不能发送线索')
    const { text } = action
    if (typeof text !== 'string' || !text.trim() || [...text].length > 22 ||
        text.includes(state.spyWord) || text.includes(state.civilianWord)) throw Error('无效线索')
    state.clues.push({id:playerId, text, round:state.round, tiebreak:state.tiebreak})
    state.spoken = true
    state.deadline = now + 4_000
  } else if (state.phase === 'speak' && action?.type === 'done') {
    if (state.turnId !== playerId) throw new Error('请等轮到你发言')
    advanceSpeech(state, now)
  } else if (state.phase === 'vote' && action?.type === 'vote') {
    if (player.targetId !== null) throw new Error('本轮已经投过票')
    if (action.targetId === playerId || !state.candidateIds.includes(action.targetId)) {
      throw new Error('请选择另一位候选玩家')
    }
    player.targetId = action.targetId
    if (state.players.every(p => !p.alive || p.targetId !== null)) resolveVotes(state, now)
  } else {
    throw new Error('当前阶段不能这样操作')
  }
  return true
}

export function tick(state, now = Date.now()) {
  if (state.phase === 'ended' || now < state.deadline) return false
  if (state.phase === 'reveal') {
    state.message = '看词时间到，请轮流描述自己的词语'
    startSpeech(state, now)
  } else if (state.phase === 'speak') {
    advanceSpeech(state, now)
  } else if (state.phase === 'vote') {
    resolveVotes(state, now)
  }
  return true
}

export function view(state, playerId) {
  const ended = state.phase === 'ended'
  const me = state.players.find(p => p.id === playerId)
  return {
    phase: state.phase, turnId: state.turnId, deadline: state.deadline, message: state.message,
    retry: state.retry, voided: state.voided, botLevel: state.botLevel,
    round: state.round, tiebreak: state.tiebreak, candidateIds: [...state.candidateIds],
    spyCount: state.spyCount, winnerIds: [...state.winnerIds],
    word: me ? (me.role === 'spy' ? state.spyWord : state.civilianWord) : null,
    ...(state.practice ? {practice:true, spoken:state.spoken, clues:state.clues.map(c=>({...c}))} : {}),
    players: state.players.map(({ id, name, avatar, bot, confirmed, alive, targetId, votes, role }) => ({
      id, name, avatar, ...(state.practice ? {bot} : {}), confirmed, alive, voted: targetId !== null, votes, role: ended ? role : null
    })),
    ...(ended ? { winner: state.winner, spyWord: state.spyWord, civilianWord: state.civilianWord } : {})
  }
}
