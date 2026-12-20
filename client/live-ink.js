// WebSocket frames arrive in order. A full snapshot rebases this stream
// after reconnect, erasing, or switching to a different drawing.
export function appendInk(room,msg){
  const g=room?.game
  if(room?.gameId!=='sketch'||g?.phase!=='draw'||room.serial!==msg.match||
    g.round!==msg.round||msg.rev!==g.rev+1||typeof msg.chunk!=='string')return false
  g.ink+=msg.chunk
  g.rev=msg.rev
  return true
}
