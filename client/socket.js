export const standalone=false
export const storage=type=>({
  get(key){try{return window[type].getItem(key)}catch{return null}},
  set(key,value){try{window[type].setItem(key,value)}catch{}}
})
export function discoverLan(onAddress){
  fetch('/lan').then(r=>r.json()).then(x=>onAddress(x.ip)).catch(()=>{})
}

export function connect({open,message,close}){
  const ws=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/ws')
  ws.onopen=open
  ws.onmessage=e=>message(e.data)
  ws.onclose=close
  ws.onerror=()=>ws.close()
  return {send:data=>ws.send(data),close:()=>ws.close()}
}
