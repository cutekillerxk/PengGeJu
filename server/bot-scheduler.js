import { games } from './game-registry.js'
import { randomInt } from 'node:crypto'
import { chooseBotAction } from './bots/index.js'
import { useDdzModel } from './bots/ddz.js'
import { hasDouzero, requestDouzero } from './bots/douzero.js'
import { pokerHistory } from './poker-table.js'

export function planBots(room, now) {
  const { game, gameId } = room
  room.botJobs = []
  if (game.phase === 'ended' || !games.get(gameId).practiceSize) return
  if (gameId === 'dice' && game.phase === 'uncup') {
    for (const p of game.players) {
      if (p.bot && !p.opened) room.botJobs.push({id:p.id,at:now+randomInt(360,1050)})
    }
    room.botJobs.sort((a,b) => a.at - b.at)
    return
  }
  if (gameId === 'tianji') {
    // Schedule once per shared window, including after a restored game.
    // A full table of bots should take no longer than a single opponent.
    for (const p of game.players) {
      if (!p.bot) continue
      const delay = game.phase === 'arrange' && !p.done ? randomInt(810,1500) :
        game.phase === 'show' && p.lanes.length === game.revealed ? randomInt(540,1350) : 0
      if (delay) room.botJobs.push({id:p.id,at:now+delay})
    }
    room.botJobs.sort((a,b) => a.at - b.at)
    return
  }
  if (gameId === 'sync') {
    const pending=game.players.filter(p=>p.bot&&!p.done)
    if(pending.length){
      const {id}=pending[randomInt(pending.length)]
      const delay=game.phase==='result'?randomInt(240,440):randomInt(300,650)
      room.botJobs.push({id,at:now+delay})
    }
    return
  }
  if (gameId === 'spy') {
    if (!game.practice) return
    // Everyone can confirm and vote. Schedule one eligible seat at a time
    // and re-evaluate after each action, including a tie or elimination.
    const pending = game.players.filter(p => p.bot && p.alive &&
      (game.phase === 'reveal' ? !p.confirmed : game.phase === 'vote' ? !p.targetId : game.turnId === p.id))
    if (!pending.length) return
    const { id } = pending[randomInt(pending.length)]
    const delay = game.phase === 'speak' ? (game.spoken ? 3650 : 400) : randomInt(260,490)
    room.botJobs.push({id, at:now + delay})
    return
  }
  if(gameId==='fuse'&&game.phase==='rescue'){
    const partner=game.players.find(p=>p.bot&&p.alive&&p.id===game.rescuerId)
    if(partner)room.botJobs.push({id:partner.id,at:now+randomInt(1000,1500)})
    return
  }
  const catchWindow = gameId === 'uno' && game.phase === 'uno'
  for (const { id, bot } of room.players) {
    if (!bot || !room.seats.has(id) || (!catchWindow && game.turnId !== id)) continue
    const firstBid=gameId==='ddz'&&game.phase==='bid'&&game.players.every(p=>p.bid===null)
    const opening=gameId!=='ddz'&&room.decision===0
    const delay = firstBid ? randomInt(1820,1971) : opening ? randomInt(1360,1531) :
      catchWindow && game.turnId !== id ? 1250 : randomInt(800, 1051)
    const job = { id, at: now + delay }
    room.botJobs.push(job)
    if (gameId === 'ddz' && game.phase === 'play' && hasDouzero() && useDdzModel(game.botLevel)) {
      // Decide during the existing animation delay. Results stay attached to
      // this exact job, so a timeout, rematch or room switch discards them.
      job.requested = true
      try {
        requestDouzero(games.get(gameId).engine.botView(game, id), id).then(action => { job.action = action }, () => {})
      } catch (error) {
        console.warn('DouZero 备选牌生成失败', error.message)
      }
    }
  }
  room.botJobs.sort((a, b) => a.at - b.at)
}

function countDecision(room, source) {
  const count = field => {
    room.game[field] = (room.game[field] || 0) + 1
    room.meter[field]++
  }
  count(source === 'model' ? 'modelPlays' : 'rulePlays')
  if (source === 'finish') count('finishPlays')
}

export function runBots(room, now, applyAction) {
  const jobs = room.botJobs
  if (!jobs.length || jobs[0].at > now || !room.players.some(p => p.client)) return false
  const { engine } = games.get(room.gameId)
  let changed = false
  // Replanning replaces the array, invalidating the remaining jobs at once.
  while (jobs === room.botJobs && jobs.length && jobs[0].at <= now) {
    const { id, action: proposed, requested } = jobs.shift()
    try {
      if (proposed && room.gameId === 'ddz' && proposed.seq === room.game.seq && room.game.turnId === id) {
        try {
          applyAction(room, id, proposed, now)
          countDecision(room, proposed.source === 'finish' ? 'finish' : 'model')
          changed = true
          continue
        } catch (error) {
          console.warn('DouZero 动作校验失败，本回合使用规则', error.message)
        }
      }
      const snapshot=engine.view(room.game,id)
      if(room.gameId==='poker')snapshot.aggression=pokerHistory(room)
      const action=chooseBotAction(room.gameId,snapshot,id,now)
      if (!action) continue
      const rulePlay = room.gameId === 'ddz' && room.game.phase === 'play'
      applyAction(room, id, action, now)
      if (rulePlay) {
        countDecision(room, 'fallback')
        if (requested) room.meter.aiFallbacks++
      }
      changed = true
    } catch (error) {
      // A bad decision should fall back to the normal timeout, never end a hand.
      console.warn('Bot action failed', room.gameId, error.message)
    }
  }
  return changed
}
