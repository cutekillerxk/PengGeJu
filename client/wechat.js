import { run } from './app.js'
import { sounds } from './sound.js'

const canvas = wx.createCanvas()

// A platform capability may be absent on older clients or while backgrounded.
function attempt(fn) {
  try { return fn() } catch { return undefined }
}

function roomCode(options) {
  const code = String(options?.query?.room ?? '')
  return /^\d{6}$/.test(code) ? code : ''
}

function metrics() {
  const info = attempt(() => wx.getWindowInfo()) || attempt(() => wx.getSystemInfoSync()) || {}
  const menu = attempt(() => wx.getMenuButtonBoundingClientRect())
  const width = info.windowWidth || info.screenWidth || 375
  const height = info.windowHeight || info.screenHeight || 667
  const inset = Math.max(info.safeArea?.top || 0, info.statusBarHeight || 0)
  return {
    width, height, dpr: info.pixelRatio || 1,
    top: Math.max(inset, menu?.bottom || inset + 38) + 4,
    bottom: Math.max(0, height - (info.safeArea?.bottom ?? height)),
  }
}

function image(id, onload) {
  const img = attempt(() => wx.createImage())
  if (!img) return
  img.onload = () => onload(img)
  img.onerror = () => console.warn('图片加载失败', id)
  img.src = 'assets/' + id + '.png'
}

function localStore(prefix) {
  return {
    get(key) {
      // Login checks read back the persisted value. An in-memory copy would
      // incorrectly confirm a failed or silently dropped storage write.
      const value = attempt(() => wx.getStorageSync(prefix + key))
      return typeof value === 'string' ? value : ''
    },
    set(key, value) {
      attempt(() => wx.setStorageSync(prefix + key, String(value ?? '')))
    },
  }
}

function connect({ open, message, close }) {
  let socket
  let closed = false
  // A failed connection can emit fail, onError and onClose for the same task.
  function finish() {
    if (closed) return
    closed = true
    setTimeout(close, 0)
  }
  function disconnect() {
    if (closed) return
    finish()
    attempt(() => socket.close({ code: 1000 }))
  }
  try {
    socket = wx.connectSocket({ url: WX_SOCKET, tcpNoDelay: true, timeout: 10_000, fail: finish })
    socket.onOpen(() => {
      if (closed) attempt(() => socket.close({ code: 1000 }))
      else open()
    })
    socket.onMessage(({ data }) => {
      if (!closed && typeof data === 'string') message(data)
    })
    socket.onError(disconnect)
    socket.onClose(finish)
  } catch {
    disconnect()
  }
  return {
    send(raw) {
      if (closed) return
      try { socket.send({ data: raw, fail: disconnect }) } catch { disconnect() }
    },
    close: disconnect,
  }
}

let keyboard = null

function completeInput(event) {
  if (!keyboard) return
  const { callback, value, numeric, maxLength } = keyboard
  keyboard = null
  const text = String(event?.value ?? value)
  const result = numeric ? text.replace(/\D/g, '') : text
  callback([...result].slice(0, maxLength).join(''))
}

function input({ title, value = '', maxLength, numeric, multiline = false }, callback) {
  if (keyboard) return
  const edit = { value: String(value), maxLength, numeric, callback }
  keyboard = edit
  function failed() {
    if (keyboard !== edit) return
    keyboard = null
    attempt(() => wx.showToast({ title: title + '失败，请重试', icon: 'none' }))
  }
  try {
    wx.showKeyboard({
      defaultValue: edit.value, maxLength, multiple: multiline,
      keyboardType: numeric ? 'number' : 'text', confirmType: 'done', confirmHold: false,
      fail: failed,
    })
  } catch {
    failed()
  }
}

wx.onKeyboardInput?.(({ value }) => {
  if (keyboard) keyboard.value = value
})
wx.onKeyboardConfirm?.(completeInput)
wx.onKeyboardComplete?.(completeInput)

let click
const sound = sounds(() => wx.createWebAudioContext(), volume => {
  attempt(() => {
    if (!click) {
      click = wx.createInnerAudioContext()
      click.src = 'assets/click.wav'
    }
    if (!click.paused) click.stop()
    click.volume = volume
    click.play()
  })
}, () => attempt(() => click?.stop()))

// A fixed cover prevents private cards and secret words appearing in previews.
function shareCard({ title, query }) {
  return { title, query, imageUrl: 'assets/party.png' }
}

const controller = run({
  wechat: true, canvas, metrics, image, connect, input, sound,
  dismissInput(){
    if(!keyboard)return
    keyboard=null
    attempt(()=>wx.hideKeyboard({}))
  },
  vibrate:typeof wx.vibrateShort==='function'?pattern=>{
    const pulse=()=>attempt(()=>wx.vibrateShort({type:'light',fail:()=>{}}))
    pulse()
    if(Array.isArray(pattern))setTimeout(pulse,pattern[0]+pattern[1])
  }:null,
  savePoster(width,height,render){
    return new Promise((resolve,reject)=>{
      const poster=wx.createCanvas()
      poster.width=width;poster.height=height
      render(poster)
      if(!wx.saveImageToPhotosAlbum || !poster.toTempFilePath)return reject()
      poster.toTempFilePath({fileType:'png',fail:reject,success({tempFilePath}){
        wx.saveImageToPhotosAlbum({filePath:tempFilePath,success:resolve,fail:reject})
      }})
    })
  },
  copyText(data) {
    return new Promise(resolve => {
      if (!wx.setClipboardData) return resolve(false)
      wx.setClipboardData({ data, success: () => resolve(true), fail: () => resolve(false) })
    })
  },
  storage: localStore('pg:'), session: localStore('pg:session:'),
  initialCode: roomCode(attempt(() => wx.getLaunchOptionsSync())),
  share(data) {
    try { wx.shareAppMessage(shareCard(data)) } catch {
      attempt(() => wx.showToast({ title: '请使用右上角菜单分享', icon: 'none' }))
    }
  },
})

attempt(() => wx.showShareMenu({ menus: ['shareAppMessage'] }))
wx.onShareAppMessage?.(() => shareCard(controller.shareData()))

// Follow a single finger in logical pixels, regardless of device pixel ratio.
let finger = null
function cancel() {
  finger = null
  controller.cancel()
}
wx.onTouchStart(event => {
  if (finger !== null || keyboard) return
  const touch = event.changedTouches?.[0] || event.touches?.[0]
  if (!touch) return
  finger = touch.identifier
  controller.down(touch.clientX, touch.clientY)
})
wx.onTouchMove(event => {
  if (finger === null) return
  const touch = (event.changedTouches || event.touches).find(t => t.identifier === finger)
  if (touch) controller.move(touch.clientX, touch.clientY)
})
wx.onTouchEnd(event => {
  if (finger === null) return
  const touch = event.changedTouches?.find(t => t.identifier === finger)
  if (!touch) {
    if (!event.touches?.length) cancel()
    return
  }
  finger = null
  controller.up(touch.clientX, touch.clientY)
})
wx.onTouchCancel(cancel)
wx.onWindowResize?.(() => {
  cancel()
  controller.resize()
})
wx.onHide(() => {
  cancel()
  if (keyboard) {
    keyboard = null
    attempt(() => wx.hideKeyboard({}))
  }
  controller.hide()
})
wx.onShow(options => {
  controller.resize()
  controller.show(roomCode(options))
})
