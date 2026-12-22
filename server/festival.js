import { randomInt } from 'node:crypto'
import { requireValid } from './room-protocol.js'
import { clearPoll, nextPlan } from './next-round.js'
import { games } from './game-registry.js'
import { festivalScores, scoreFestival } from './festival-score.js'

const flow=['sync','dice','spy','sketch','tianji','uno','fuse','ddz','poker']
const active=room=>room.game && room.game.phase!=='ended'
const revision=room=>room.festivalRevision??0
const touch=room=>{ room.festivalRevision=revision(room)+1 }

// Respect explicit spectators, reserved seats, odd-sized teams and zero stacks.
// The plan is a recommendation. The host can still select a different game
// and invite more friends before starting a stage.
function pool(room,next){
  const choices=next?.choices??[]
  const all=choices.filter(c=>c.all)
  const feasible=all.length?all:choices.filter(c=>c.viable)
  const ids=feasible.length?feasible.map(c=>c.id):room.nextIds
  return flow.filter(id=>ids.includes(id))
}
function suggest(room,next){
  const ids=pool(room,next)
  if(ids.includes(room.gameId)){
    ids.splice(ids.indexOf(room.gameId),1)
    ids.unshift(room.gameId)
  }
  return Array.from({length:7},(_,i)=>ids[i%ids.length])
}
function randomPlan(room,length){
  const ids=pool(room,nextPlan(room,games))
  const plan=[]
  let bag=[]
  while(plan.length<length){
    if(!bag.length)bag=ids.slice()
    const options=bag.length>1?bag.filter(id=>id!==plan.at(-1)):bag
    const pick=options[randomInt(options.length)]
    plan.push(pick)
    bag.splice(bag.indexOf(pick),1)
  }
  return plan
}

export function festivalView(room,next,screenId){
  if(!room.nextIds||room.nextIds.length<2)return
  const f=room.festival
  if(!f){
    if(screenId)return
    return {phase:'free',mode:'free',revision:revision(room),round:0,completed:0,
      suggested:suggest(room,next),plan:[],skipped:[],ranking:[],awards:[]}
  }
  const phase=active(room)?'live':f.phase
  const {ranking,awards}=festivalScores(f,room,screenId?{screen:true,id:screenId}:undefined)
  return {phase,mode:f.mode,round:f.round,plan:[...f.plan],completed:f.completed,skipped:[...f.skipped],
    ranking:screenId?ranking.map(({breakdown,...row})=>row):ranking,awards:phase==='awards'?awards:[],
    ...(!screenId?{revision:revision(room),suggested:suggest(room,next)}:{})}
}

export function checkStage(room){
  const f=room.festival
  if(!f)return
  requireValid(f.phase==='ready'&&room.gameId===f.plan[f.round-1],
    f.phase==='awards'?'本场已颁奖，请先回到自由娱乐':'请从聚会赛程进入下一轮')
}

// The exact started deal is the only one eligible to score. A cancelled,
// voided, or superseded deal cannot consume a stage. This data is saved
// inside the same V8 room snapshot as the hand and the account result.
export function beginStage(room){
  if(room.festival)room.festival.match=room.match.id
}
export function completeStage(room,hand,players){
  const f=room.festival
  if(!f||f.match!==hand.id||f.phase!=='ready'||hand.gameId!==f.plan[f.round-1])return
  if(!scoreFestival(f,room,hand,players))return
  f.completed++
  delete f.match
  f.phase=f.round===f.plan.length?'awards':'between'
  touch(room)
}

// The caller applies the returned game through the normal table change path.
// Never switch, consume a revision or clear a poll on a rejected request.
export function festivalRequest(room,player,req){
  requireValid(player.id===room.hostId,'仅房主可以安排聚会赛程')
  requireValid(room.nextIds.length>1,'当前房间不支持多游戏赛程')
  requireValid(!active(room),'请等待本局结束')
  requireValid(req.serial===room.serial && req.settingsVersion===room.settingsVersion &&
    req.revision===revision(room),'聚会赛程已更新，请重新确认')
  const f=room.festival
  const {action,gameId,mode,length,plan}=req
  const enabled=id=>room.nextIds.includes(id)
  let target
  if(action==='begin'){
    requireValid(!f,'已有聚会赛程，请先回到自由娱乐')
    requireValid(['league','random'].includes(mode)&&[3,5,7].includes(length),'请选择聚会模式与轮数')
    let lineup
    if(mode==='random')lineup=randomPlan(room,length)
    else if(plan===undefined)lineup=suggest(room,nextPlan(room,games)).slice(0,length)
    else {
      requireValid(Array.isArray(plan)&&plan.length===length&&plan.every(enabled),'请选择已开放的游戏')
      lineup=plan.slice()
    }
    room.festival={mode,phase:'ready',round:1,completed:0,plan:lineup,skipped:[]}
    target=lineup[0]
    room.nextMode='free'
  }else{
    requireValid(f,'请先开启聚会')
    if(action==='free'){
      delete room.festival
      target=room.gameId
    }else{
      requireValid(f.phase!=='awards','本场已经颁奖')
      if(action==='finish'){
        requireValid(f.completed>0,'完成一轮后才能颁奖')
        f.phase='awards'
      }else if(action==='add'){
        requireValid(f.plan.length<9&&enabled(gameId),'每场最多 9 轮，请选已开放的游戏')
        f.plan.push(gameId)
      }else if(action==='advance'||action==='skip'){
        const skip=action==='skip'
        requireValid(f.phase===(skip?'ready':'between'),skip?'只能跳过待开局的轮次':'请先完成本轮')
        if(f.round===f.plan.length){
          requireValid(f.completed>0,'还未完成任何一轮，可回到自由娱乐')
          f.phase='awards'
        }else{
          target=f.plan[f.round++]
          f.phase='ready'
        }
        if(skip)f.skipped.push(target?f.round-1:f.round)
      }else{
        requireValid(f.phase==='ready','请先从赛程进入下一轮')
        if(action==='replace'){
          requireValid(enabled(gameId),'此游戏当前未开放')
          target=gameId
        }else if(action==='shuffle'){
          requireValid(f.mode==='random','只能在随机派对中重抽')
          const options=pool(room,nextPlan(room,games)).filter(id=>id!==room.gameId)
          requireValid(options.length,'当前人数只有这一款能全员参与，可手动更换')
          target=options[randomInt(options.length)]
        }else requireValid(false,'未知的赛程操作')
        f.plan[f.round-1]=target
      }
    }
  }
  touch(room)
  room.settingsVersion++
  if(!target)clearPoll(room)
  return target
}
