import { requireValid } from './room-protocol.js'

// Predictions belong to this deal, never to the game, score or public recap.
// Authentication survives changing seats. A participant who leaves and rejoins
// as a spectator still knows privileged information and cannot submit a guess.
const key = p => p.uid || p.id
function eligible(room, p) {
  const { game, match, gameId } = room
  if (!game || !match || game.voided || match.voided || match.uids.size < 2 || p.bot || room.seats.has(p.id)) return false
  if (p.uid && [...match.uids.values()].includes(p.uid)) return false
  return gameId === 'poker' || gameId === 'fuse' || gameId === 'tianji' || gameId === 'ddz' && !!game.landlordId
}

// Lock guesses before the first card is shown. Existing picks stay visible
// to their owners through the remaining lanes and settle at the end.
const open = ({gameId, game}) => gameId === 'tianji' ? game.phase === 'arrange' && !game.revealed :
  game.phase !== 'ended' && !(gameId === 'poker' && game.phase === 'runout')

function options({ gameId, game }) {
  if (gameId === 'ddz') return [{ id:'landlord', label:'地主' }, { id:'farmers', label:'农民' }]
  if (gameId === 'tianji') return game.players.map(p => ({id:p.id, label:p.name}))
  if (gameId === 'poker') return game.players.filter(p => !p.folded).map(p => ({id:p.id, label:p.name}))
  const teams = new Set(game.players.filter(p => p.alive).map(p => p.team))
  return [...teams].map(team => ({id:String(team), team}))
}

function correct({ gameId,game }, pick) {
  if (gameId === 'ddz') return game.winnerIds.includes(game.landlordId) === (pick.id === 'landlord')
  if (gameId === 'poker') return game.winners.some(p => p.id === pick.id)
  if (gameId === 'tianji') return game.winnerIds.includes(pick.id)
  return game.players.some(p => p.team === pick.team && game.winnerIds.includes(p.id))
}

export function predictionView(room, player) {
  if (!eligible(room, player)) return
  const pick = room.match.guesses?.get(key(player))
  const ended = room.game.phase === 'ended'
  if (pick) return {pick, ...(ended ? {hit:correct(room,pick)} : {})}
  if (open(room)) return {options:options(room)}
}

export function predict(room, player, request, now) {
  const { game, match } = room
  requireValid(eligible(room,player),'仅限本局观战的朋友预测')
  requireValid(request.serial === room.serial && request.decision === room.decision &&
    open(room) && game.deadline > now, '牌局已更新，请查看当前局势')
  requireValid(!match.guesses?.has(key(player)), '每局只能预测一次')
  const pick = options(room).find(o => o.id === request.choice)
  requireValid(pick,'请选择仍在场的选项')
  match.guesses ??= new Map()
  match.guesses.set(key(player),pick)
}
