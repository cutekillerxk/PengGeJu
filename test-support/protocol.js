// Keep an independent, current receipt per simulated phone, just like table.js.
export function sender(ws) {
  let last
  ws.on('message',data=>{
    const message=JSON.parse(data.toString())
    if(message.type==='state')last=message.room
  })
  return data=>{
    const meta=data.type==='act'?{match:last?.game?.match,decision:last?.game?.decision}:
      data.type==='seat'?{settingsVersion:last?.settingsVersion,serial:last?.serial}:
      data.type==='start'?{settingsVersion:last?.settingsVersion}: {}
    ws.send(JSON.stringify({...meta,...data}))
  }
}
