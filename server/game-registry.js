import { gameSpecs } from './game-specs.js'
import * as tianji from './games/tianji.js'
import { tianjiAction } from './bots/tianji.js'
import * as dice from './games/dice.js'
import * as sketch from './games/sketch.js'
import { diceAction } from './bots/dice.js'
import { sketchAction } from './bots/sketch.js'
import * as sync from './games/sync.js'
import { syncAction } from './bots/sync.js'
import * as spy from './games/spy.js'
import * as uno from './games/uno.js'
import * as ddz from './games/ddz.js'
import * as poker from './games/poker.js'
import * as fuse from './games/fuse.js'
import { spyAction } from './bots/spy.js'
import { unoAction } from './bots/uno.js'
import { chooseDdzAction } from './bots/ddz.js'
import { pokerAction } from './bots/poker.js'
import { fuseAction } from './bots/fuse.js'
import { pokerInfo, pokerRoster, savePoker } from './poker-table.js'
import { teamsFor } from './fuse-teams.js'
import { requireValid } from './room-protocol.js'

// All engines receive public seat profiles, never a connection or login data.
export function profile({id,name,avatar,bot}) {
  return {id,name,avatar,bot}
}

const defaults = {
  score: (game,seat) => Number(game.winnerIds.includes(seat.id)),
  lost: change => change <= 0,
  allowExtend: () => true,
  roster: (_,seated) => seated.map(profile),
  options: () => ({}),
}

const adapters = {
  tianji: {
    engine:tianji, bot:tianjiAction, allowExtend:()=>false,
    lost:(change,game)=>change === 0 && game.winnerIds.length > 0,
  },
  dice: {engine:dice, bot:(view,id)=>diceAction(view,id)},
  sketch: {engine:sketch, bot:sketchAction, allowExtend:()=>false},
  sync: {
    engine:sync, bot:syncAction, allowExtend:()=>false,
    options:room=>room.syncSettings||{},
  },
  spy: {
    engine:spy, bot:(view,id)=>view.practice ? spyAction(view,id) : null,
    allowExtend:()=>false,
    options(room) {
      const host=room.players.find(p=>p.id===room.hostId)
      return { practice:!!room.spyPractice,
        words:room.library.draw({owner:host.uid||host.id,settings:room.spySettings}) }
    },
  },
  uno: {
    engine:uno,
    bot(view,id,now) {
      const action=unoAction(view,id,Math.random,now)
      return action && {...action,seq:view.seq}
    },
    allowExtend: g=>g.phase!=='uno',
    options: (room,seated)=>({...room.uno,previousDealerId:dealerAnchor(room.lastUnoHand,seated)}),
    started(room) {
      room.lastUnoHand={dealerId:room.game.dealerId,seats:[...room.seats]}
    },
  },
  ddz: {
    engine:ddz, bot:(view,id)=>chooseDdzAction(view,id),
    score:(_,seat)=>seat.delta,
    lost:change=>change<0,
  },
  poker: {
    engine:poker, bot:(view,id)=>pokerAction(view,id),
    score:(_,seat)=>seat.stack-(seat.startStack??poker.START),
    lost:change=>change<0,
    options(room,seated) {
      requireValid(!seated.some(p=>pokerInfo(room,p).busted),'有玩家需要先补码或观战')
      return {smallBlind:room.smallBlind??10,previousDealerId:dealerAnchor(room.lastPokerHand,seated)}
    },
    roster:(room,seated)=>pokerRoster(room,seated,profile),
    settled:savePoker,
  },
  fuse: {
    engine:fuse, bot:(view,id)=>fuseAction(view,id),
    allowExtend:g=>g.phase!=='rescue',
    options(room,seated) {
      requireValid(seated.length%2===0,'拆弹搭档需要双人组队，请补齐或减少一人')
      return {teams:teamsFor(room,seated)}
    },
  },
}

export const games = new Map(gameSpecs.map(spec=>{
  const adapter=adapters[spec.id]
  if(!adapter?.bot || !['create','act','tick','view'].every(key=>typeof adapter.engine?.[key]==='function'))
    throw Error('游戏未完整注册 '+spec.id)
  return [spec.id, Object.freeze({...spec,...defaults,...adapter})]
}))

export function deal(room,seated,handNumber,now) {
  const game=games.get(room.gameId)
  const options={handNumber,botLevel:room.botLevel,...game.options(room,seated)}
  const state=game.engine.create(game.roster(room,seated),options,now)
  state.botLevel=room.botLevel
  return state
}

function dealerAnchor(lastHand, online) {
  if (!lastHand) return null
  const { dealerId, seats } = lastHand
  if (online.some(p => p.id === dealerId)) return dealerId

  // The engine advances one seat from its anchor. If the old dealer left,
  // find the first clockwise survivor and anchor just before them in the new
  // seating order, even when spectators have joined the next hand.
  const dealer = seats.indexOf(dealerId)
  for (let offset = 1; offset < seats.length; offset++) {
    const next = seats[(dealer + offset) % seats.length]
    const index = online.findIndex(p => p.id === next)
    if (index >= 0) return online.at(index - 1).id
  }
  return null
}
