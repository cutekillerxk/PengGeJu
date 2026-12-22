import {run} from './app.js'
import {sounds} from './sound.js'
import qrcode from 'qrcode-generator'
import {standalone,connect,storage,discoverLan} from './socket.js'
const canvas=document.querySelector('canvas')
const overlay=document.querySelector('main')
const narration=document.createElement('div')
narration.id='tour-info'
narration.setAttribute('role','status')
Object.assign(narration.style,{position:'fixed',width:'1px',height:'1px',overflow:'hidden',clipPath:'inset(50%)'})
overlay.before(narration)
const dialog=document.querySelector('dialog')
let lan, previous='',currentTargets=[]
const sound = new Audio('assets/click.wav')
sound.preload='auto'
const cue=sounds(()=>new (window.AudioContext||window.webkitAudioContext)(),volume=>{
  sound.volume=volume
  sound.currentTime=0
  sound.play().catch(()=>{})
},()=>sound.pause())
discoverLan(ip=>lan=ip)
const getLink=code=>{
  const url=new URL('/',location.href)
  if(lan)url.hostname=lan
  url.searchParams.set('room',code)
  return url.href
}
const initialCode = standalone ? null : new URL(location.href).searchParams.get('room')
if (initialCode)history.replaceState(null,'','/')
const controller=run({
  reducedMotion:matchMedia('(prefers-reduced-motion: reduce)').matches,
  canvas,offline:standalone,homeOffline:()=>location.replace('../'),initialCode,
  storage:storage('localStorage'),session:storage('sessionStorage'),
  sound:cue,
  vibrate:typeof navigator.vibrate==='function'?pattern=>navigator.vibrate(pattern):null,
  metrics:()=>({width:innerWidth,height:innerHeight,dpr:devicePixelRatio,top:0,bottom:0}),
  image(id,fn){
    const img=new Image()
    img.onload=()=>fn(img)
    img.src=(standalone?'assets/':'/assets/')+id+(typeof WEBP_COVERS !== 'undefined' && WEBP_COVERS ? '.webp?v=0280' : '.png')
  },
  connect,
  dismissInput(){if(dialog.open)dialog.close()},
  input(opts,callback){
    const entry=dialog.querySelector('input'),multi=dialog.querySelector('textarea')
    const input=opts.multiline?multi:entry
    for(const field of [entry,multi])field.hidden=field.disabled=field!==input
    const label=dialog.querySelector('label')
    label.textContent=opts.title
    label.htmlFor=input.id
    entry.type=opts.secret?'password':'text'
    input.placeholder=opts.placeholder||''
    dialog.onclose=()=>{input.value=''}
    input.maxLength=opts.maxLength
    input.value=opts.value
    input.inputMode=opts.numeric?'numeric':'text'
    dialog.querySelector('button').onclick=()=>dialog.close()
    dialog.querySelector('form').onsubmit=e=>{
      e.preventDefault()
      const value=input.value
      dialog.close()
      callback(value)
    }
    dialog.showModal()
    input.focus()
    input.select()
  },
  screenURL:standalone?null:()=>new URL('screen.html',getLink('')).href,
  openScreen:standalone?null:()=>window.open('/screen.html','_blank','noopener'),
  getLink,qr(code){
    const qr=qrcode(0,'M')
    qr.addData(getLink(code));qr.make()
    return qr
  },
  copy(code){return this.copyText(getLink(code))},
  savePoster(width,height,render){
    const page=document.createElement('canvas')
    page.width=width;page.height=height
    render(page)
    const link=document.createElement('a')
    link.download='碰个局-聚会战报.png'
    link.href=page.toDataURL('image/png')
    if(/MicroMessenger/i.test(navigator.userAgent)){
      const preview=document.createElement('dialog')
      preview.style.cssText='width:min(90vw,420px);max-height:88vh;overflow:auto;padding:10px;border-radius:16px'
      const img=new Image()
      img.src=link.href
      img.style.width='100%'
      const done=document.createElement('button')
      done.textContent='长按图片保存   ·   关闭'
      done.style.cssText='position:sticky;top:0;width:100%;padding:12px;background:#ffda60;border-radius:12px'
      done.onclick=()=>preview.close()
      preview.onclose=()=>preview.remove()
      preview.append(done,img)
      document.body.append(preview)
      preview.showModal()
    }else link.click()
  },
  async copyText(link){
    try{await navigator.clipboard.writeText(link);return true}catch{
      const node=document.createElement('textarea')
      node.value=link;document.body.append(node);node.select()
      const ok=document.execCommand('copy');node.remove();return ok
    }
  },
  // Transparent native buttons add keyboard access and hit regions to the shared canvas.
  actions(targets,announcement){
    currentTargets=targets
    if(narration.textContent!==announcement)narration.textContent=announcement
    const sig=announcement+targets.map(t=>[t.label,t.x,t.y,t.w,t.h].join('_')).join('|')
    if(sig===previous)return
    previous=sig
    const focused=announcement&&overlay.contains(document.activeElement)&&document.activeElement.getAttribute('aria-label')
    // Card positions change every frame. Keep matching native buttons alive
    // so focus, presses and accessibility labels survive the movement.
    const available=new Map()
    for(const node of overlay.children){
      const label=node.getAttribute('aria-label')
      if(!available.has(label))available.set(label,[])
      available.get(label).push(node)
    }
    targets.forEach((t,i)=>{
      let b=available.get(t.label)?.shift()
      if(!b){
        b=document.createElement('button')
        b.setAttribute('aria-label',t.label)
        b.addEventListener('click',e=>{
          if(e.detail===0&&b.isConnected)controller.activate(currentTargets[b.actionIndex])
        })
      }
      b.actionIndex=i
      if(announcement)b.setAttribute('aria-describedby',narration.id)
      else b.removeAttribute('aria-describedby')
      Object.assign(b.style,{left:t.x+'px',top:t.y+'px',width:t.w+'px',height:t.h+'px'})
      if(overlay.children[i]!==b)overlay.insertBefore(b,overlay.children[i]||null)
    })
    while(overlay.children.length>targets.length)overlay.lastElementChild.remove()
    if(focused)([...overlay.children].find(b=>b.getAttribute('aria-label')===focused)||overlay.lastElementChild)?.focus({preventScroll:true})
  }
})
overlay.addEventListener('pointerdown',e=>{
  if(!e.isPrimary||e.button!==0)return
  overlay.setPointerCapture(e.pointerId)
  controller.down(e.clientX,e.clientY)
})
overlay.addEventListener('pointermove',e=>{
  if(!e.isPrimary)return
  if(e.buttons)controller.move(e.clientX,e.clientY)
  else if(e.pointerType==='mouse')controller.hover(e.clientX,e.clientY)
})
overlay.addEventListener('pointerup',e=>{if(e.isPrimary&&e.button===0)controller.up(e.clientX,e.clientY)})
overlay.addEventListener('pointercancel',controller.cancel)
overlay.addEventListener('wheel',e=>controller.scroll(e.deltaY),{passive:true})
window.addEventListener('keydown',e=>{
  if(dialog.open)return
  if(e.key==='Escape')controller.escape()
  if(['ArrowDown','ArrowUp','PageDown','PageUp'].includes(e.key))
    controller.scroll((e.key.includes('Up')?-1:1)*(e.key.startsWith('Page')?innerHeight*.7:50))
})
window.addEventListener('resize',controller.resize)
document.addEventListener('visibilitychange',()=>document.hidden?controller.hide():controller.show())
window.addEventListener('online',()=>{
  if(!document.hidden)controller.show()
})
