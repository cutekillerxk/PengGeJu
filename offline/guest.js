import { requireValid, send } from '../server/room-protocol.js'

export const BOT_PREFIX = '机·'
export const RESUME_GRACE = 0
export const isOnline = p => p.bot || !!p.client

// One page, one guest and one table. Nothing here accepts, generates or
// persists a login or seat token. A new page gets an entirely new game.
export function createRoomSessions({ rooms, createRoom }) {
  let guest, session
  return {
    accountRequest(client, {type, name, avatar}) {
      requireValid(type === 'account' || type === 'getAccount', '单机试玩不提供账号功能')
      if (!guest) {
        const label = typeof name === 'string' ? name.trim().normalize() : ''
        const valid = label && [...label].length <= 10 && !label.startsWith(BOT_PREFIX) &&
          !/[<>\p{Cc}\p{Cs}\p{Bidi_Control}\u200b]/u.test(label)
        guest = {
          name: valid ? label : '游客',
          avatar: Number.isInteger(avatar) && avatar >= 0 && avatar < 8 ? avatar : 0,
        }
      }
      send(client, {type:'account', account:{uid:'guest', ...guest, stats:[], recent:[]}, resumeRooms:[]})
    },
    enter(client, request, now) {
      requireValid(guest && !session && request.type === 'create' && request.practice === true,
        '单机试玩仅支持本页陪练')
      const player = {id:'guest', ...guest, bot:false, client, ready:false, offlineAt:null}
      const room = createRoom(player, request, now)
      rooms.set(room.code, room)
      session = {room, player}
      send(client, {type:'session', id:player.id, code:room.code})
      return room
    },
    get: client => session?.player.client === client ? session : undefined,
    remove(room, player, reason) {
      room.players = room.players.filter(p => p !== player)
      if (player !== session?.player) return
      session = null
      send(player.client, {type:'left', reason})
      player.client = null
    },
    expire: () => false,
    checkHost: () => false,
    forget() { session = null },
    disconnect() { session = null },
  }
}
