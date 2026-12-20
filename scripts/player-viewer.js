import {execFileSync, spawn} from 'node:child_process'
import {createServer} from 'node:http'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {once} from 'node:events'
import {randomBytes} from 'node:crypto'
import {pathToFileURL} from 'node:url'
import WebSocket from 'ws'

const files = {
  '/':['admin/index.html','text/html'], '/ui.js':['admin/ui.js','text/javascript'],
  '/characters.js':['client/characters.js','text/javascript'],
  '/character-art.js':['client/character-art.js','text/javascript'],
  '/style.css':['admin/style.css','text/css'], '/draw.js':['client/draw.js','text/javascript'],
}

// The cloud credential is unsealed by the current Windows user only. It is
// never sent to the browser, passed as a URL parameter, or saved in the repo.
function credential(kind) {
  let secret
  try {
    const ps = [
      "$ErrorActionPreference='Stop'",
      'Add-Type -AssemblyName System.Security',
      "$file=Join-Path $env:LOCALAPPDATA 'PengGeJu/"+kind+".dpapi'",
      '$plain=[Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($file),$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)',
      '[Console]::Write([Text.Encoding]::ASCII.GetString($plain))',
    ].join(';')
    secret = execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',ps],
      {encoding:'utf8',windowsHide:true,stdio:['ignore','pipe','ignore']})
  } catch {}
  return /^[\w-]{43}$/.test(secret??'') ? secret : null
}

export function cloudReports({allowLabels=false}={}) {
  let url
  try {
    url=new URL(readFileSync(join(process.env.LOCALAPPDATA,'PengGeJu','viewer-url.txt'),'utf8').trim())
    if(url.protocol!=='wss:'||url.username||url.password||url.pathname!=='/ws'||url.search||url.hash)throw Error()
  }catch{ throw Error('请先在本机 PengGeJu 目录的 viewer-url.txt 配置管理服务地址（wss://主机/ws）。') }
  const reader=credential('viewer')
  if (!reader) throw Error('本机未配置只读凭据，请在已授权的 Windows 账号下打开。')
  const writer=allowLabels ? credential('labels') : null
  return query => new Promise((resolve,reject) => {
    const writing=query?.action==='setLabel'
    if(writing && !writer)return resolve({report:{ok:false,reason:'denied'}})
    const secret=writing ? writer : reader
    const ws = new WebSocket(url,{
      headers: {Authorization:'Bearer '+secret},handshakeTimeout:6000,
      followRedirects:false,perMessageDeflate:false,maxPayload:65536,
    })
    const timeout = setTimeout(()=>ws.terminate(),10000)
    ws.once('open',()=>ws.send(JSON.stringify(query)))
    ws.once('message',data=>{
      try {
        const result=JSON.parse(data.toString())
        // Older game servers can return an account report without telemetry.
        if (!result.report) throw Error()
        resolve({...result,canLabel:!!writer && result.canLabel===true})
      } catch { reject(Error('报告格式错误')) }
      ws.close()
    })
    ws.on('error',()=>reject(Error('未能连接管理服务')))
    ws.once('close',()=>{clearTimeout(timeout);reject(Error('未能完成管理请求'))})
  })
}

export async function launchViewer(report) {
  const assets=new Map(Object.entries(files).map(([url,[file,mime]])=>[
    url, [readFileSync(new URL('../'+file,import.meta.url)),mime+'; charset=utf-8']
  ]))
  const ticket=randomBytes(24).toString('hex')
  let origin, timer, pending=0
  const touch=()=>{
    clearTimeout(timer)
    timer=setTimeout(()=>server.close(),15*60000)
    timer.unref()
  }
  const server=createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
    if ('http://'+req.headers.host!==origin) return res.writeHead(403).end()
    if(req.method==='GET' && assets.has(req.url)){
      const [body,type]=assets.get(req.url)
      return res.writeHead(200,{'Content-Type':type}).end(body)
    }
    if(req.url!=='/report'||req.method!=='POST')return res.writeHead(404).end()
    if(req.headers.origin!==origin||req.headers['x-pgj-view']!==ticket)return res.writeHead(403).end()
    if(pending>=5)return res.writeHead(429).end()
    if(!req.headers['content-length']||Number(req.headers['content-length'])>1024)return res.writeHead(400).end()
    touch()
    pending++
    try{
      const chunks=[]
      for await(const part of req)chunks.push(part)
      const query=JSON.parse(Buffer.concat(chunks).toString())
      const result=await report(query)
      res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(result))
    }catch{res.writeHead(502).end()}
    finally{pending--}
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  origin='http://127.0.0.1:'+server.address().port
  touch()
  server.once('close',()=>clearTimeout(timer))
  return {url:origin+'/#'+ticket,close:()=>{server.close();server.closeAllConnections()}}
}

if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  try {
    const {url}=await launchViewer(cloudReports({allowLabels:true}))
    const app=spawn('powershell.exe',['-NoProfile','-NonInteractive','-Command',"Start-Process -FilePath '"+url+"'"],{windowsHide:true,stdio:'ignore'})
    app.on('error',()=>console.error('未能打开默认浏览器'))
    console.log('浏览器已打开用户管理。按 Ctrl+C 退出，15 分钟无查询会自动退出。')
  }catch(err){console.error(err.message);process.exitCode=1}
}
