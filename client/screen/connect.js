import {$,start} from './board.js'

const show=start()
const form=document.querySelector('form')
const input=$('digits'), submit=form.querySelector('button')
const key='pgj-display-ticket'
let token='',ws,timeout,retry,delay=700
try{token=sessionStorage.getItem(key)||''}catch{}

function save(value){
  token=value
  try{if(value)sessionStorage.setItem(key,value);else sessionStorage.removeItem(key)}catch{}
}
function stop(message){
  clearTimeout(timeout)
  clearTimeout(retry)
  const prev=ws
  ws=null
  prev?.close()
  save('')
  show({room:null,now:Date.now()})
  $('exit').hidden=true
  $('status').textContent='等待配对'
  $('pair').hidden=false
  $('tip').textContent=message||''
  submit.disabled=false
  input.value=''
  input.focus()
}
function connect(code){
  clearTimeout(retry)
  const link=new URL('/ws',location.href)
  link.protocol=location.protocol==='https:'?'wss:':'ws:'
  $('status').textContent=token?'正在重连':'正在配对'
  $('tip').textContent=''
  submit.disabled=true
  $('exit').hidden=!token
  const socket=ws=new WebSocket(link,'pgj-screen-v1')
  timeout=setTimeout(()=>socket.close(),10000)
  socket.onopen=()=>{
    if(socket!==ws)return
    socket.send(JSON.stringify(token?{type:'resume',token}:{type:'pair',code}))
  }
  socket.onmessage=e=>{
    if(socket!==ws)return
    const msg=JSON.parse(e.data)
    if(msg.type==='paired'){
      save(msg.token)
      input.value=''
    }else if(msg.type==='screenState'){
      clearTimeout(timeout)
      $('status').textContent='已连接'
      $('exit').hidden=false
      $('pair').hidden=true
      show(msg)
      delay=700
    }else if(msg.type==='screenReact'||msg.type==='sketchInk')show(msg)
    else if(msg.type==='error'||msg.type==='screenClosed')stop(msg.message)
  }
  socket.onclose=()=>{
    if(ws!==socket)return
    clearTimeout(timeout)
    if(!token)return stop('连接失败，请检查网络后重试')
    show({room:null,now:Date.now()})
    $('status').textContent='正在重连'
    $('ticker').textContent='网络中断，正在恢复牌桌…'
    $('exit').hidden=false
    retry=setTimeout(()=>connect(),delay)
    delay=Math.min(delay*1.75,8500)
  }
}
$('exit').onclick=()=>{
  if(ws?.readyState===WebSocket.OPEN)ws.send(JSON.stringify({type:'unpair'}))
  stop('已退出大屏')
}
form.onsubmit=e=>{
  e.preventDefault()
  if(!submit.disabled&&/^[0-9]{6}$/.test(input.value))connect(input.value)
}
input.oninput=()=>{input.value=input.value.replace(/\D/g,'').slice(0,6)}
if(token)connect()
else stop()
