import assert from 'node:assert/strict'
import test from 'node:test'
import { buildSync } from 'esbuild'

const noop=()=>{}
const gradient=()=>({addColorStop:noop})

// Run the real platform entry point against an isolated, synchronous device.
// No browser storage, timers, platform account or network is accessed.
function boot(name,device){
  const {outputFiles}=buildSync({
    entryPoints:['client/'+name+'.js'],bundle:true,write:false,platform:'browser',
    define:{ENABLE_FUSE:'true',ENABLE_DDZ:'true',ENABLE_POKER:'true',ENABLE_SPY:'true',
      ENABLE_SPY_PRACTICE:'true',ENABLE_UNO:'true',WX_SOCKET:'"mock"'},
  })
  let frame
  const env={setInterval:noop,setTimeout:noop,clearTimeout:noop,
    requestAnimationFrame:fn=>{frame=fn;return 1},...device}
  new Function(...Object.keys(env),outputFiles[0].text)(...Object.values(env))
  return ()=>frame()
}

function canvas(labels=[]){
  const ctx=new Proxy({
    createLinearGradient:gradient,createRadialGradient:gradient,
    fillText:t=>labels.push(String(t)),measureText:t=>({width:String(t).length*10}),
  },{get:(obj,key)=>obj[key]??noop})
  return {getContext:()=>ctx,style:{}}
}

test('微信客户端以实际落盘结果确认账号，拒写和静默丢弃均提示备份',()=>{
  for(const mode of ['throw','drop','ok']){
    const labels=[],store=new Map([['pg:lobbyTourV1','done']])
    let open,message
    const socket={onOpen:fn=>{open=fn},onMessage:fn=>{message=fn},onError:noop,onClose:noop,send:noop}
    const wx={
      createCanvas:()=>canvas(labels),connectSocket:()=>socket,
      getWindowInfo:()=>({windowWidth:390,windowHeight:844}),
      getStorageSync:key=>store.get(key),
      setStorageSync(key,value){
        if(key==='pg:accountTokenV1'){
          if(mode==='throw')throw Error('设备存储空间不足')
          if(mode==='drop')return
        }
        store.set(key,value)
      },
      onTouchStart:noop,onTouchMove:noop,onTouchEnd:noop,onTouchCancel:noop,onHide:noop,onShow:noop,
    }
    const paint=boot('wechat',{wx})
    open()
    message({data:JSON.stringify({type:'account',account:{uid:'mock',name:'甲',avatar:1},token:'test-only'})})
    paint()
    assert.equal(store.has('pg:accountTokenV1'),mode==='ok')
    assert.equal(labels.some(t=>t.includes('设备无法保存登录')),mode!=='ok')
  }
})

test('网页后台恢复网络不触发前台逻辑，页面可见后才继续连接',()=>{
  const sent=[],events={},screen=canvas()
  const listen=(name,fn)=>{events[name]=fn}
  const document={
    hidden:false,addEventListener:listen,
    querySelector:tag=>tag==='canvas'?screen:{before:noop,addEventListener:noop},
    createElement:()=>({style:{},setAttribute:noop}),
  }
  let socket
  boot('web',{
    window:{addEventListener:listen},document,navigator:{},
    innerWidth:390,innerHeight:844,devicePixelRatio:2,
    location:new URL('https://example.invalid'),matchMedia:()=>({matches:false}),
    fetch:async()=>({json:async()=>({})}),Audio:class {},Image:class {},
    WebSocket:class {
      constructor(){socket=this}
      send(raw){sent.push(JSON.parse(raw).type)}
    },
  })
  socket.onopen()
  assert.deepEqual(sent,['ping','account'])
  document.hidden=true
  events.visibilitychange()
  events.online()
  assert.deepEqual(sent,['ping','account'])
  document.hidden=false
  events.visibilitychange()
  assert.deepEqual(sent,['ping','account','ping'])
})
