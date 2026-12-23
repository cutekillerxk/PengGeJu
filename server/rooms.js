import { randomBytes, randomInt } from 'node:crypto'
import { createRoomSessions, RESUME_GRACE, BOT_PREFIX, isOnline } from './room-sessions.js'
import { createScreens, SCREEN_PROTOCOL } from './screens.js'
import { WebSocket, WebSocketServer } from 'ws'
import { send, requireValid, RequestError } from './room-protocol.js'
import * as spy from './games/spy.js'
import * as poker from './games/poker.js'
import { applySyncSettings, syncSettingsView } from './games/sync.js'
import { flushReply } from './bots/personality.js'
import {teamsFor,assignTeams} from './fuse-teams.js'
import {pokerInfo,buyIn,pokerLoan,clearPending,loanView,restorePokerBots} from './poker-table.js'
import { hasFullhouse } from './bots/poker.js'
import { hasDouzero } from './bots/douzero.js'
import { openSpyLibrary, LibraryError } from './spy-library.js'
import { createPartyService } from './party.js'
import { enroll, watch, seating } from './seating.js'
import { clearPoll, nextPlan, nextRequest } from './next-round.js'
import { festivalView, festivalRequest, checkStage, beginStage } from './festival.js'
import { predict, predictionView } from './prediction.js'
import {canWatchCheer} from './live-social.js'
import { handleReaction, flushReactions } from './reaction-service.js'
import { createRuntime, MAINTENANCE_MS } from './runtime.js'
import { games, deal, profile } from './game-registry.js'
import { settle, settlementRetry } from './room-settlement.js'
import { canExtend, advance, applyAction } from './room-turns.js'
import { runBots, planBots } from './bot-scheduler.js'

const MAX_PLAYERS = 12
const BOT_NAMES = ['白猫', '柯基', '黑猫', '月兔', '粉猪', '奶兔', '小熊', '橘猫', '豆花', '奶糖', '可可', '小桃']

const botsAllowed = room => room.gameId === 'sketch' ? !!room.sketchPractice : room.gameId !== 'spy' || room.spyPractice
const identity = player => player.uid || player.id
const plan = room => seating(room,games.get(room.gameId).max)
const defaultWords = () => ({ theme:'', packId:'', packName:'', custom:false, count:spy.WORD_PAIRS.length })

function wordSettings(room, owner, request) {
  const { theme, packId } = request
  requireValid(typeof theme === 'string' && typeof packId === 'string', '词库设置无效')
  const catalog = room.library.catalog(owner)
  if (packId) {
    requireValid(!room.spyPractice, '自定义词库仅限真人房间使用')
    requireValid(!theme, '自定义词库不使用内置主题')
    const pack = catalog.packs.find(p => p.id === packId)
    requireValid(pack, '找不到该词库，请重新选择')
    return { theme, packId, packName:pack.name, custom:true, count:pack.count }
  }
  if (!theme) return defaultWords()
  const selected = catalog.words.find(row => row.theme === theme)
  requireValid(selected, '没有匹配的词对，请换个主题')
  return { ...defaultWords(), theme, count:selected.count }
}

function botLimit(room) {
  const { practiceSize } = games.get(room.gameId)
  if (!practiceSize || !botsAllowed(room)) return 0
  // Count disconnected humans as reserved seats, even though they will not
  // participate in a new hand until they reconnect.
  return Math.min(plan(room).slots, room.gameId==='sketch'?1:MAX_PLAYERS)
}

function fitBots(room, count = botLimit(room)) {
  let kept = 0
  return room.players.filter(p => !p.bot || (!(room.gameId==='poker' && p.pokerOut) && ++kept <= count))
}

function setBots(room, count) {
  requireValid(botsAllowed(room), room.gameId==='sketch'?'你画我猜真人局请邀请朋友参加':'普通卧底房仅限真人参与，请从单人陪练测试机器人')
  requireValid(!room.game, '请回到等待区调整机器人')
  const limit = botLimit(room)
  requireValid(Number.isInteger(count) && count >= 0 && count <= limit, `机器人数量应为 0 至 ${limit} 的整数`)
  room.players = fitBots(room, count)
  let needed = count - room.players.filter(p => p.bot).length
  for (const [i, label] of BOT_NAMES.entries()) {
    if (!needed) break
    const name = BOT_PREFIX + label
    if (room.players.some(p => p.name === name)) continue
    // Keep faces distinct until every available portrait is already seated.
    if (room.players.some(p=>p.avatar===i%8) && room.players.length < 8 && i<8) continue
    room.players.push({ id: randomBytes(12).toString('base64url'), name, avatar: i % 8, bot: true, ready: true })
    needed--
  }
}

function sendViews(room, now, only) {
  const { code, hostId, gameId, players, game, seats, settingsVersion } = room
  const {seated,queue} = plan(room)
  const teams=gameId!=='fuse'?null:game?Object.fromEntries(game.players.map(p=>[p.id,p.team])):
    teamsFor(room,players.filter(p=>seated.has(p.id)&&isOnline(p)))
  const info = players.map(player => ({
    ...(teams ? {team:teams[player.id]??null}:{}),
    ...(player.flair ? {flair: player.flair} : {}),
    ...profile(player), online: isOnline(player), ready: player.ready, playing: seats.has(player.id),
    seated:seated.has(player.id), queue:queue.get(player.id)||0, invited:!!player.invited,
    score: 0, ...player.scores?.[gameId], ...pokerInfo(room,player),
  }))
  const next = nextPlan(room, games)
  const festival = festivalView(room, next)
  // Generate each view independently. Tokens, private cards and role assignments
  // must never be included in a shared snapshot.
  for (const player of players) {
    const { id, client } = player
    if (!client || only && only !== player) continue
    const view = game ? games.get(gameId).engine.view(game, id) : null
    if (view) {
      if (gameId === 'ddz') {
        view.modelPlays = game.modelPlays || 0
        view.rulePlays = game.rulePlays || 0
        view.finishPlays = game.finishPlays || 0
      }
      view.canExtend = canExtend(room, id, now)
      if (game.clockMs > 0 && game.deadline) view.clockMs = game.clockMs
      if (room.timeoutDecision === room.decision && room.decision > 0) view.expired = true
      view.handNumber = room.handNumber
      view.match = room.serial
      view.decision = room.decision
    }
    send(client, {
      type: 'state', now,
      room: { code, hostId, gameId, players: info, game: view, uno: room.uno, settingsVersion, festival,
        serial:room.serial, botLevel:room.botLevel, rotation:room.rotation, partyCount:room.party.count(room),
        ...(next ? {next:{...next, mine:room.nextVotes?.get(id) ?? null}} : {}),
        ...(settlementRetry.has(room)?{settling:true}:{}),
        ...(canWatchCheer(room,player)?{canCheer:true}:{}),
        prediction:predictionView(room,player),
        ...(gameId === 'sync' ? {syncSettings:syncSettingsView(room,id)} : {}),
        ...(gameId === 'spy' ? {spySettings: id === hostId ? room.spySettings :
          {...room.spySettings, packId:'', packName:''}} : {}),
        ...(room.sketchPractice ? {sketchPractice:true} : {}),
        ...(room.spyPractice ? {spyPractice:true} : {}),
        ...(gameId === 'ddz' ? { douzero: hasDouzero() } : {}),
        ...(gameId==='poker'?{smallBlind:room.smallBlind??10,loans:loanView(room,players.find(p=>p.id===id))}:{}),
        fullhouse: gameId==='poker' && hasFullhouse() },
    })
  }
  return next
}

function resetHostSettings(room) {
  if (room.syncSettings) {
    delete room.syncSettings
    if (room.gameId === 'sync') {
      room.settingsVersion++
      if (!room.game) resetLobby(room)
    }
  }
  // A custom word pack belongs to its creator. The dealt pair stays valid.
  if (!room.spySettings.custom) return
  room.spySettings = defaultWords()
  room.settingsVersion++
  if (!room.game) resetLobby(room)
}

function resetLobby(room) {
  clearPoll(room)
  room.game = null
  room.match = null
  room.scored = null
  room.botJobs = []
  room.seats.clear()
  room.players = fitBots(room)
  for (const player of room.players) player.ready = player.bot || (player.id === room.hostId && !!player.order)
}

// A smaller table keeps overflow in order. Only explicit spectators and
// players with an empty poker stack sit out of the next seating plan.
function changeGame(room, gameId) {
  if (room.gameId !== gameId) {
    if(room.gameId==='poker')clearPending(room)
    room.levels??={}
    room.levels[room.gameId]=room.botLevel
    room.botLevel=room.levels[gameId]??(gameId==='poker'?'hard':'normal')
    room.handNumber = 0
    room.spyPractice = false
    room.sketchPractice = false
    room.spySettings = defaultWords()
    room.settingsVersion++
    for (const p of room.players) p.invited=false
  }
  room.gameId = gameId
  if(gameId==='poker')for(const p of room.players)if(pokerInfo(room,p).busted)watch(p)
  resetLobby(room)
}

function checkVersion(room, request) {
  // A ready click can cross a host's rule change in transit. Never count an
  // acknowledgement for a previous version of the rules.
  const confirming = request.type === 'ready' && request.ready
  if ((confirming && (room.gameId === 'uno' || room.settingsVersion > 0)) ||
    (['start','seat'].includes(request.type) && room.settingsVersion > 0) || request.settingsVersion !== undefined) {
    requireValid(request.settingsVersion === room.settingsVersion, '规则已更新，请确认最新设置后重试')
  }
}

function updateSettings(room, request) {
  requireValid(room.gameId === 'uno' && !room.game, '仅可在 UNO 等待区修改规则')
  checkVersion(room, request)
  const config = request.uno
  requireValid(config && typeof config === 'object' && !Array.isArray(config) &&
    Object.keys(config).length === 3 && ['classic', 'party'].includes(config.mode) &&
    typeof config.challenge === 'boolean' && typeof config.timed === 'boolean', 'UNO 规则设置无效')
  const { mode, challenge, timed } = config
  if (mode === room.uno.mode && challenge === room.uno.challenge && timed === room.uno.timed) return
  room.uno = { mode, challenge, timed }
  room.settingsVersion++
  resetLobby(room)
}

function start(room, now) {
  checkStage(room)
  requireValid(!room.game || room.game.phase === 'ended', '当前游戏还没结束')
  const { min, max } = games.get(room.gameId)
  const players = fitBots(room)
  const lineup = plan(room).seated
  const seated = players.filter(p=>lineup.has(p.id) && isOnline(p))
  requireValid(seated.length >= min && seated.length <= max, `本游戏需要 ${min} 至 ${max} 人在线`)
  requireValid(seated.some(p=>!p.bot),'请至少安排一位真人上桌')
  requireValid(seated.every(p => p.ready), '还有玩家没有准备')
  const handNumber = room.handNumber + 1
  room.game=deal(room,seated,handNumber,now)
  clearPoll(room)
  room.game.clockMs = Math.max(0,room.game.deadline - now)
  room.timeoutDecision = null
  room.serial++
  room.decision = 0
  room.match = {
    id: randomBytes(16).toString('hex'),
    mode: seated.some(p => p.bot) ? 'practice' : 'friends',
    uids: new Map(seated.filter(p => !p.bot).map(p => [p.id,p.uid])),
  }
  room.extended = new Set()
  room.scored = null
  room.players = players
  room.seats = new Set(seated.map(p => p.id))
  games.get(room.gameId).started?.(room)
  room.handNumber = handNumber
  beginStage(room)
  room.party.start(room,now)
  planBots(room, now)
}

/** Attach a single in-memory room service. Return an explicit shutdown hook for upgraded sockets. */
export function attachRooms(httpServer, { games: gameIds = games.keys(), clock = Date.now, verifyClient, accounts, viewer,
  allowSpyPractice = true, library: providedLibrary, store, backupFile } = {}) {
  const enabled = new Set([...gameIds].filter(id => games.has(id)))
  const library = providedLibrary || (enabled.has('spy') ? openSpyLibrary(':memory:') : null)
  const rooms = new Map()
  const party = createPartyService({accounts,clock})
  const screens = createScreens(rooms, clock)
  const sessions = createRoomSessions({ rooms, accounts, createRoom, joinRoom, planBots,
    onHostChange(room) {
      screens.drop(room)
      resetHostSettings(room)
    },
  })
  const runtime = viewer && createRuntime({clock,backupFile})
  const meter = {modelPlays:0,rulePlays:0,finishPlays:0,aiFallbacks:0,startedAt:clock()}
  const ws = new WebSocketServer({ server: httpServer, path: '/ws', maxPayload: 16384,
    verifyClient:viewer ? viewer.gate(verifyClient) : verifyClient })

  function broadcast(room, now) {
    const { gameId, players, game } = room
    // A voluntary exit removes the seat immediately. A disconnected phone
    // retains its seat, clock and right to reconnect. All-ins reach showdown.
    if(gameId==='poker' && game && !room.restoreAt){
      while(game.turnId && game.phase!=='ended' && !players.some(p=>p.id===game.turnId)){
        if(!advance(room,now))applyAction(room,game.turnId,{type:'fold'},now)
      }
    }
    if (game) room.party.observe(room,now)
    settle(room, now)
    room.store?.mark(room)
    const next = sendViews(room, now)
    screens.publish(room, now, next)
  }

  function drop(room) {
    screens.drop(room)
    if (settlementRetry.has(room)) return
    rooms.delete(room.code)
    store?.remove(room.code)
  }
  for (const room of store?.load(clock(), RESUME_GRACE) || []) {
    if (!enabled.has(room.gameId) || (!allowSpyPractice && room.spyPractice)) {
      store.remove(room.code)
      continue
    }
    Object.assign(room,{meter,party,library,store,botJobs:[],nextIds:[...enabled]})
    // A newly restricted build may no longer offer every planned game.
    if (room.festival?.plan.some(id=>!enabled.has(id))) delete room.festival
    // Legacy two-pile deals cannot resume with a different roster and deck.
    if(room.gameId==='fuse'&&room.game?.piles)resetLobby(room)
    if(room.gameId==='tianji'&&room.game)games.get('tianji').engine.restore(room.game,room.restoreAt??clock())
    if (room.game?.phase==='ended') settle(room,clock())
    else if (room.game && party.recorded(room.match.id)) {
      // A legacy snapshot can predate a committed result. The old wallet
      // cannot be used again and private cards cannot reconstruct settlement.
      console.warn('跳过已记账但缺少终局快照的旧房间，保留原战绩')
      continue
    }
    restorePokerBots(room)
    rooms.set(room.code,room)
  }

  function requirePackFree(owner, packId, exceptRoom) {
    for (const room of rooms.values()) {
      if (room === exceptRoom || room.spySettings.packId !== packId) continue
      const host = room.players.find(p => p.id === room.hostId)
      requireValid(!host || identity(host) !== owner,
        !exceptRoom ? '词库正在使用，请先切换到其他词库' : '该词库正在其他房间使用，请先切换词库')
    }
  }

  function changeWords(room, settings) {
    room.spySettings = settings
    room.settingsVersion++
    resetLobby(room)
  }

  function libraryRequest(room, player, request, now) {
    requireValid(room.gameId === 'spy' && !room.game, '仅可在谁是卧底等待区设置词库')
    const owner = identity(player)
    const { type, packId } = request
    const { client } = player
    if (type === 'spySettings') {
      checkVersion(room, request)
      const next = wordSettings(room, owner, request)
      const prev = room.spySettings
      const changed = prev.theme !== next.theme || prev.packId !== next.packId
      if (changed) changeWords(room, next)
      send(client, { type:'spyApplied' })
      return broadcast(room, now)
    }
    if (type !== 'spyCatalog') requireValid(!room.spyPractice, '请在真人房间管理自定义词库')
    if (type === 'spyRead') {
      return send(client, { type:'spyPack', pack:library.readPack(owner, packId) })
    }
    const reply = { type:'spyCatalog' }
    if (type === 'spySave') {
      if (packId) requirePackFree(owner, packId, room)
      const saved = library.save(owner, request)
      reply.saved = saved.id
      if (saved.id === room.spySettings.packId) {
        changeWords(room, { ...room.spySettings, packName:saved.name, count:saved.count })
        reply.active = true
        broadcast(room, now)
      }
    } else if (type === 'spyRemove') {
      requireValid(typeof packId === 'string' && !!packId, '请选择要删除的词库')
      requirePackFree(owner, packId)
      library.remove(owner, packId)
      reply.removed = true
    }
    const catalog = library.catalog(owner)
    if (room.spyPractice) catalog.packs = []
    send(client, { ...reply, catalog })
  }

  function createRoom(player, request, now) {
    const { gameId } = request
    requireValid(enabled.has(gameId), '此游戏当前未开放')
    const { practiceSize } = games.get(gameId)
    const sketchPractice = gameId === 'sketch' && request.practice === true
    const spyPractice = gameId === 'spy' && request.practice === true
    requireValid(!spyPractice || allowSpyPractice, '当前版本仅限真人参与，未开放卧底陪练')
    let newCode
    do { newCode = String(randomInt(100000, 1000000)) } while (rooms.has(newCode) || screens.reserved(newCode))
    const room = {
      code: newCode, gameId, hostId: player.id, players: [player], seats: new Set(),
      nextIds: [...enabled],
      library, spySettings: defaultWords(),
      game: null, handNumber: 0, botJobs: [], party, meter, store, spyPractice, sketchPractice,
      tail:0, serial:0, decision:0, rotation:false, botLevel:gameId==='poker'?'hard':'normal',levels:{},smallBlind:10,
      uno: { mode: 'party', challenge: true, timed: false }, settingsVersion: 0, lastUnoHand: null,
    }
    enroll(room,player)
    player.ready = true
    if (request.practice === true) {
      if(request.botLevel!==undefined){
        requireValid(['easy','normal','hard'].includes(request.botLevel),'机器人难度无效')
        room.botLevel=request.botLevel
      }
      setBots(room, practiceSize - 1)
      start(room, now)
    }
    return room
  }

  function joinRoom(room, player) {
    const canMakeSpace = (!room.game || room.game.phase === 'ended') && room.players.some(p => p.bot)
    requireValid(room.players.length < MAX_PLAYERS || canMakeSpace, '房间已满')
    requireValid(!room.players.some(p => p.name === player.name), '昵称已被使用，请换一个')
    if (!room.game && !pokerInfo(room, player).busted &&
        room.players.filter(p => !p.bot && p.order).length < games.get(room.gameId).max) {
      enroll(room, player)
    }
    room.players.push(player)
    if (!room.game || room.players.length > MAX_PLAYERS) room.players = fitBots(room)
  }

  function handle(client, request, now) {
    const { type } = request
    if (request.practice !== undefined) {
      requireValid(type === 'create' && typeof request.practice === 'boolean', '仅限创建房间时设置单人陪练开关')
    }
    if (type === 'ping') return send(client, { type: 'pong', time: request.time, now })
    const session = sessions.get(client)
    if (['account','getAccount','updateProfile','issueKey','recoverAccount'].includes(type)) {
      return sessions.accountRequest(client, request, now)
    }
    if (['create', 'join', 'resume'].includes(type)) {
      const room = sessions.enter(client, request, now)
      if (room) broadcast(room, now)
      return
    }
    requireValid(session, '请先加入房间')
    const { room, player } = session
    if (type === 'screen') return screens.control(room, player, request.action, now, request.view)
    requireValid(room.restoreAt==null || ['party','recap','leave'].includes(type),'正在等待原玩家恢复对局')
    requireValid(!settlementRetry.has(room) || ['party','recap','leave'].includes(type),'请等待本局保存完成')
    if (type==='party') return send(client,{type,code:room.code,report:party.view(room)})
    if (type==='recap') {
      const recap=party.detail(room,request.matchId)
      requireValid(recap,'该局已超出回顾范围')
      return send(client,{type,code:room.code,recap})
    }
    if(type==='teamSignal'){
      const g=room.game
      requireValid(room.gameId==='fuse'&&g&&g.phase!=='ended'&&request.serial===room.serial,'当前无可用小队')
      const seat=g.players.find(p=>p.id===player.id)
      requireValid(seat&&['safe','danger','help','yes','wait','thanks'].includes(request.kind),'请选择队内信号')
      requireValid(player.lastSignal==null||now-player.lastSignal>=1500,'请稍后再发信号')
      player.lastSignal=now
      for(const p of g.players)if(p.team===seat.team)send(room.players.find(q=>q.id===p.id)?.client,
        {type,serial:room.serial,kind:request.kind,id:player.id})
      return
    }
    if(type==='showCard'){
      requireValid(room.gameId==='poker'&&room.game&&request.serial===room.serial&&room.seats.has(player.id),'本手未上桌或牌局已更新')
      try { poker.showCard(room.game,player.id,request.index) }
      catch(e){throw new RequestError(e.message)}
      const card=room.game.players.find(p=>p.id===player.id).shownCard
      broadcast(room,now)
      for(const p of room.players)send(p.client,{type:'warning',serial:room.serial,id:player.id,card,text:'警告一次'})
      return
    }
    if (type === 'react' || type === 'reactReply' || type === 'nudge') return handleReaction(room,player,request,now,screens)
    if (type === 'extend') {
      const g = room.game
      requireValid(canExtend(room, player.id, now) && request.deadline === g.deadline, '当前无法加时')
      room.extended.add(player.id)
      const before = g.deadline
      g.deadline = Math.min(before + 15000, g.roundEnd ?? Infinity)
      g.clockMs = (g.clockMs || before - now) + (g.deadline - before)
      return broadcast(room, now)
    }
    if (type === 'predict') {
      predict(room, player, request, now)
      if(room.festival){
        room.match.observers ??= new Map()
        room.match.observers.set(identity(player), {...profile(player),uid:player.uid})
      }
      room.store?.mark(room)
      return sendViews(room, now, player)
    }
    if (type === 'festival') {
      const target=festivalRequest(room,player,request)
      if (target) changeGame(room,target)
    } else if (type === 'next') {
      requireValid(!room.festival,'请通过聚会赛程安排下一轮')
      const candidate = nextRequest(room, player, request, games)
      if (candidate) {
        if (candidate.ready) start(room, now)
        else if (candidate.id !== room.gameId || room.game) changeGame(room, candidate.id)
        else clearPoll(room)
      }
    } else if (type === 'leave') {
      if(room.gameId==='poker')clearPending(room,identity(player))
      sessions.remove(room, player)
      if (!room.players.some(p => !p.bot)) return drop(room)
      if (room.restoreAt==null) sessions.checkHost(room, now)
    } else if(['borrow','loanReply','cancelLoan','repay'].includes(type)){
      requireValid(request.serial===room.serial&&request.settingsVersion===room.settingsVersion,'牌桌已更新')
      try{pokerLoan(room,player,request)}catch(e){throw new RequestError(e.message)}
      if(!room.game)room.players=fitBots(room)
    } else if(type==='rebuy'){
      requireValid(room.gameId==='poker' && request.serial===room.serial && request.settingsVersion===room.settingsVersion,'牌桌已更新')
      requireValid(pokerInfo(room,player).busted,'还有筹码，无需补码')
      requireValid(!room.game || room.game.phase==='ended' || !room.seats.has(player.id),'请在本手结束后补码')
      requireValid(pokerInfo(room,player).canRebuy,'每桌只能补码一次')
      buyIn(room,player)
      enroll(room,player)
      player.ready=true
      if(!room.game) room.players=fitBots(room)
    } else if (type==='seat') {
      checkVersion(room,request)
      requireValid(['play','watch'].includes(request.choice),'座位选择无效')
      requireValid(request.serial===room.serial,'牌局已更新，请确认下一局的座位')
      if (request.choice==='watch') watch(player)
      else {
        requireValid(!pokerInfo(room,player).busted,'请先补码再上桌')
        enroll(room,player)
        player.ready=true
        if (!room.game) room.players=fitBots(room)
      }
    } else if (type === 'ready') {
      requireValid(!room.game && typeof request.ready === 'boolean', '当前无法更改准备状态')
      requireValid(player.id !== room.hostId, '房主已自动准备')
      checkVersion(room, request)
      if (request.ready && !player.order) {
        requireValid(!pokerInfo(room,player).busted,'请先补码再上桌')
        enroll(room,player)
        room.players=fitBots(room)
      }
      player.ready = request.ready
    } else if (type === 'act') {
      requireValid(room.game && room.game.phase !== 'ended', '当前没有进行中的游戏')
      requireValid(room.seats.has(player.id), '观战中，请等待下一局')
      const { action } = request
      requireValid(typeof action?.type === 'string', '无效游戏操作')
      requireValid(request.match===room.serial && request.decision===room.decision,'牌局已更新，请按当前提示操作')
      if (advance(room, now)) {
        broadcast(room, now)
        throw new RequestError('本轮已超时，请查看最新进度')
      }
      try {
        applyAction(room, player.id, action, now)
        // Draft arrangements are private. Only a lock changes the table.
        if (room.gameId === 'tianji' && action.type === 'arrange') {
          room.store?.mark(room)
          return sendViews(room, now, player)
        }
        // The ordered socket stream carries only validated new strokes. A
        // join, reconnect, undo or clear still sends a complete canvas.
        if (room.gameId==='sketch' && action.type==='ink') {
          const {round,rev,lastChunk}=room.game
          const delta={type:'sketchInk',match:room.serial,round,rev,chunk:lastChunk}
          for(const p of room.players)send(p.client,delta)
          screens.ink(room,delta)
          if(now >= (room.saveInkAt??0)){
            room.store?.mark(room)
            room.saveInkAt=now+1000
          }
          return
        }
      } catch (error) {
        if (error.constructor === Error) throw new RequestError(error.message)
        throw error
      }
    } else {
      requireValid(player.id === room.hostId, '仅房主可以操作')
      if (type === 'start') {
        checkVersion(room, request)
        requireValid(request.serial==null || request.serial===room.serial,'牌局已更新')
        start(room, now)
      } else if(type==='blinds'){
        requireValid(!room.game&&room.gameId==='poker'&&request.settingsVersion===room.settingsVersion,'请在德州等待区设置盲注')
        requireValid(poker.SMALL_BLINDS.includes(request.smallBlind),'请选择可用的盲注')
        if((room.smallBlind??10)!==request.smallBlind){
          clearPending(room)
          room.smallBlind=request.smallBlind
          room.settingsVersion++
          resetLobby(room)
        }
      } else if(type==='teams'){
        requireValid(!room.game&&room.gameId==='fuse'&&request.settingsVersion===room.settingsVersion,'请在拆弹搭档等待区分组')
        const {seated}=plan(room)
        try{assignTeams(room,room.players.filter(p=>isOnline(p)&&seated.has(p.id)),request)}
        catch(e){throw new RequestError(e.message)}
        room.settingsVersion++
        resetLobby(room)
      } else if (type === 'inviteSeat') {
        checkVersion(room,request)
        const target=room.players.find(p=>p.id===request.id && p.client && !p.order && !p.bot)
        requireValid(target && target!==player,'请选择正在观战的朋友')
        target.invited=true
      } else if (type==='rotation') {
        checkVersion(room,request)
        requireValid(!room.game && typeof request.enabled==='boolean','请在等待区调整轮换')
        room.rotation=request.enabled
      } else if (type==='botLevel') {
        checkVersion(room,request)
        requireValid(!room.game && botsAllowed(room),'请在有陪练的等待区调整难度')
        requireValid(['easy','normal','hard'].includes(request.level),'机器人难度无效')
        if (room.botLevel!==request.level) {
          if(room.gameId==='poker')clearPending(room)
          room.botLevel=request.level
          room.settingsVersion++
          resetLobby(room)
        }
      } else if (['spyCatalog','spyRead','spySave','spyRemove','spySettings'].includes(type)) {
        return libraryRequest(room, player, request, now)
      } else if (type === 'settings') {
        updateSettings(room, request)
      } else if (type === 'syncSettings') {
        requireValid(!room.game&&room.gameId==='sync'&&request.settingsVersion===room.settingsVersion,'请在默契大考验等待区调整设置')
        applySyncSettings(room,request)
        room.settingsVersion++
        resetLobby(room)
      } else if (type === 'bots') {
        checkVersion(room,request)
        setBots(room, request.count)
      } else if (type === 'lobby') {
        resetLobby(room)
      } else if (type === 'switch') {
        requireValid(!room.festival,'请通过聚会赛程更换游戏')
        checkVersion(room,request)
        requireValid(!room.game, '请先返回大厅')
        requireValid(enabled.has(request.gameId), '此游戏当前未开放')
        changeGame(room, request.gameId)
      } else if (type === 'kick' || type === 'transfer') {
        requireValid(!room.game, '仅在大厅可执行此操作')
        const target = room.players.find(p => p.id === request.id)
        requireValid(target && target !== player, '请选择其他玩家')
        if (type === 'transfer') {
          requireValid(!target.bot, '不能将房主转让给机器人')
          requireValid(target.client, '该玩家不在线')
          sessions.setHost(room, target)
        } else {
          sessions.remove(room, target, 'kicked')
        }
      } else {
        throw new RequestError('不支持的操作')
      }
    }
    broadcast(room, now)
  }

  ws.on('connection', (client, req) => {
    if (client.protocol !== SCREEN_PROTOCOL && viewer?.owns(req)) {
      viewer.serve(client,accounts, {...meter,douzero:hasDouzero(),runtime:runtime.snapshot({
        sockets:ws.clients, rooms, settlementRetry, pendingResults:party.pending(), aiFallbacks:meter.aiFallbacks,
      })},req)
      return
    }
    runtime?.track(client)
    client.alive = true
    client.on('pong', () => { client.alive = true })
    client.on('error', () => client.terminate())
    if (client.protocol === SCREEN_PROTOCOL) return screens.serve(client, req)
    client.on('close', () => {
      const now = clock()
      const room = sessions.disconnect(client, now)
      if (room) broadcast(room, now)
    })
    let allowance = 30
    let previous = clock()
    client.on('message', (data, binary) => {
      const now = clock()
      allowance = Math.min(30, allowance + Math.max(0, now - previous) / 100) - 1
      previous = now
      if (allowance < 0) return client.close(1008, 'Rate limit')
      let request
      try {
        if (!binary) request = JSON.parse(data.toString())
      } catch {}
      if (typeof request?.type !== 'string') {
        return send(client, { type: 'error', message: '消息格式无效' })
      }
      try {
        requireValid(data.length <= 4096 || request.type === 'spySave', '消息过长')
        handle(client, request, now)
      } catch (error) {
        const expected = error instanceof RequestError || error instanceof LibraryError
        if (!expected) console.error('Room request failed', error)
        send(client, { type: 'error', message: expected ? error.message : '操作失败，请重试' })
      }
    })
  })

  const heartbeat = setInterval(() => {
    for (const client of ws.clients) {
      if (!client.alive) client.terminate()
      else if (client.readyState === WebSocket.OPEN) {
        client.alive = false
        client.ping()
      }
    }
  }, 15_000)
  let checkpoint=clock()
  const maintenance = setInterval(() => {
    runtime?.sample()
    const now = clock()
    party.tick(now)
    screens.tick(now)
    const saveAll=store && now-checkpoint>=30_000
    if (saveAll) checkpoint=now
    for (const room of rooms.values()) {
      flushReactions(room,now,screens)
      const reply=flushReply(room,now)
      if(reply)screens.react(room,reply.kind,reply.id,reply.targetId)
      if (settlementRetry.has(room)) {
        if (now>=settlementRetry.get(room)) broadcast(room,now)
        if (settlementRetry.has(room)) continue
      }
      const expired = sessions.expire(room, now)
      if (!room.players.some(p => !p.bot)) {
        drop(room)
        continue
      }
      if (room.restoreAt!=null) {
        if (room.players.some(p=>!p.bot && room.seats.has(p.id))) continue
        if (room.game && room.game.phase!=='ended') resetLobby(room)
        room.restoreAt=null
        sessions.checkHost(room, now)
        broadcast(room,now)
        continue
      }
      if (saveAll && room.players.some(p=>p.client)) store.mark(room)
      const changed = sessions.checkHost(room, now) || expired
      try {
        if (advance(room, now) || runBots(room, now, applyAction) || changed) broadcast(room, now)
      } catch (error) {
        console.error('Room timer failed', error)
        resetLobby(room)
        broadcast(room, now)
      }
    }
    store?.flush(now)
  }, MAINTENANCE_MS)

  function shutdown() {
    httpServer.off('close', shutdown)
    clearInterval(heartbeat)
    clearInterval(maintenance)
    for (const client of ws.clients) {
      sessions.forget(client)
      client.terminate()
    }
    ws.close()
    if (store) {
      for (const room of rooms.values()) store.mark(room)
      store.close(clock())
    }
    rooms.clear()
    if (!providedLibrary) library?.close()
  }
  httpServer.once('close', shutdown)
  return shutdown
}
