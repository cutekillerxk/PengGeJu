// The lobby keeps public summaries in memory only. The server issues a new
// seat token on a successful account-based join, never in the list itself.
export function availableRooms(rows, games, now){
  const rooms=[]
  if(!Array.isArray(rows))return rooms
  for(const row of rows){
    if(!row||typeof row.code!=='string'||!/^\d{6}$/.test(row.code)||
      !games.some(game=>game.id===row.gameId)||rooms.some(r=>r.code===row.code)||
      !Number.isFinite(row.expiresAt)||row.expiresAt<=now)continue
    const {code,gameId,expiresAt,playing,handNumber}=row
    rooms.push({code,gameId,expiresAt,playing:playing===true,
      handNumber:Number.isSafeInteger(handNumber)&&handNumber>0?handNumber:0})
    if(rooms.length===3)break
  }
  return rooms
}

export function acceptSeat(s,{code,token,id},session){
  // On reconnect the seat arrives before the new table. Do not dismiss the
  // invitation in the frame in between, even if the host has started a hand.
  const sharing=s.modal?.type==='invite'&&s.room?.code===code&&s.session?.id===id
  if(!sharing)s.modal=null
  s.session={code,token,id}
  session.set('seat',JSON.stringify(s.session))
  s.code=''
  s.returning=''
  s.resumeRooms=s.resumeRooms.filter(row=>row.code!==code)
}

export function coverCards(s){
  if(typeof ENABLE_TIANJI!=='undefined'&&ENABLE_TIANJI&&s.room?.gameId==='tianji')s.local.hideTianji=true
  if(typeof ENABLE_SKETCH!=='undefined'&&ENABLE_SKETCH&&s.room?.gameId==='sketch')s.local.hideSketch=true
  s.local.peek=false
  s.local.peel=0
  s.local.voteTarget=null
  if(ENABLE_POKER&&s.room?.gameId==='poker')s.local.hidePoker=true
  if(ENABLE_DDZ&&s.room?.gameId==='ddz')s.local.hideDdz=true
  if(typeof ENABLE_FUSE!=='undefined'&&ENABLE_FUSE&&s.room?.gameId==='fuse')s.local.hideFuse=true
  if(ENABLE_UNO&&s.room?.gameId==='uno')s.local.hideUno=true
}
