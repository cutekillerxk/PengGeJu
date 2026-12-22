import { build } from 'esbuild'
import { gameSpecs } from '../server/game-specs.js'
import { clickTone } from './sound.js'
import { PNG } from 'pngjs'
import { mkdir, writeFile, readFile, copyFile, rm } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'

const release = process.argv.includes('--release')
const friends = process.argv.includes('--friends')
if (friends && (release || process.argv.includes('--check'))) throw Error('好友版需要单独构建')
const root = fileURLToPath(new URL(friends ? '../dist/friends/' : process.argv.includes('--check') ? '../.artifacts/check/' : release ? '../dist/release/' : '../', import.meta.url))
const wxUrl = process.env.WX_SOCKET || 'ws://127.0.0.1:8788/ws'
const appid = process.env.WX_APPID || 'touristappid'
const supported = gameSpecs.map(game=>game.id)
const ids = (process.env.GAMES || (release ? 'spy' : supported.join(','))).split(',')
if (!ids.length || new Set(ids).size !== ids.length || ids.some(id => !supported.includes(id))) {
  throw new Error('GAMES 需要用逗号分隔，支持 '+supported.join(','))
}
if (release && (!/^wx[0-9a-f]{16}$/i.test(appid) || !/^wss:\/\/[\w.-]+\.[a-z]+\/ws$/i.test(wxUrl))) {
  throw new Error('请设置真实的 WX_APPID 和 WX_SOCKET，例如 wss://play.example.com/ws')
}
const atlas = PNG.sync.read(await readFile('client/assets/party.png'))
const parts = ['party','spy','poker']
// Store one 768px-wide version of the 2x source in each client package.
function packCover(source) {
  const image = new PNG({width:source.width/2,height:source.height/2})
  const stride = source.width*4
  for (let y=0;y<image.height;y++) for (let x=0;x<image.width;x++){
    const dest=(y*image.width+x)*4
    for(let c=0;c<4;c++){
      const i=2*y*stride+8*x+c
      image.data[dest+c]=Math.round((source.data[i]+source.data[i+4]+source.data[i+stride]+source.data[i+stride+4])/4)
    }
  }
  return PNG.sync.write(image,{colorType:2})
}
const cover=ids.includes('uno')?packCover(PNG.sync.read(await readFile('client/assets/uno.png'))):null
for (const target of friends ? ['web'] : ['web','wechat']) {
  const dir = join(root, target)
  const wx = target === 'wechat'
  await mkdir(join(dir, 'assets'), {recursive:true})
  await rm(join(dir,'assets','flux.png'), {force:true})
  const coverPath=join(dir,'assets','uno.png')
  async function writeCover(path, bytes) {
    if (!friends) return writeFile(path, bytes)
    const compressed = execFileSync('ffmpeg', [
      '-v', 'error', '-i', 'pipe:0', '-c:v', 'libwebp', '-quality', '86',
      '-compression_level', '6', '-f', 'webp', 'pipe:1'
    ], { input: bytes, windowsHide: true })
    await writeFile(path.replace(/\.png$/, '.webp'), compressed)
  }
  if(cover)await writeCover(coverPath,cover)
  else await rm(coverPath.replace(/\.png$/,friends?'.webp':'.png'),{force:true})
  for (const id of ['fuse','ddz','sync','dice','sketch','tianji']) {
    const file=join(dir,'assets',id+'.png')
    if(ids.includes(id))await writeCover(file,await readFile('client/assets/'+id+'.png'))
    else await rm(file.replace(/\.png$/,friends?'.webp':'.png'),{force:true})
  }
  await writeFile(join(dir, 'assets','click.wav'),clickTone())
  // Pack only the selected frames from the original 2x2 game sprite sheet.
  for (const [i, id] of parts.entries()) {
    const path = join(dir, 'assets', id+'.png')
    if (i && !ids.includes(id)) {
      await rm(path.replace(/\.png$/,friends?'.webp':'.png'), {force:true})
      continue
    }
    const img = new PNG({width:atlas.width/2-6, height:atlas.height/2-6})
    PNG.bitblt(atlas,img, i%2*atlas.width/2+3, Math.floor(i/2)*atlas.height/2+3, img.width,img.height,0,0)
    await writeCover(path, PNG.sync.write(img,{colorType:2}))
  }
  await build({
    entryPoints:['client/'+target+'.js'], bundle:true, platform:'browser',
    format:'iife', target:'es2018', minify:release || friends, charset:'utf8',
    outfile:join(dir,wx?'game.js':'app.js'),
    define:{
      WEBP_COVERS:String(friends), WX_SOCKET:JSON.stringify(wxUrl), ENABLE_SPY:String(ids.includes('spy')),
      ENABLE_SPY_PRACTICE:String(ids.includes('spy')&&!release),
      ENABLE_PRACTICE:String(gameSpecs.some(g=>ids.includes(g.id)&&g.practiceSize&&(!release||g.id!=='spy'))),
      ...Object.fromEntries(supported.map(id=>['ENABLE_'+id.toUpperCase(),String(ids.includes(id))]))
    }
  })
  if (wx) {
    await writeFile(join(dir,'project.config.json'),JSON.stringify({
      appid, projectname:'penggeju', compileType:'game',
      setting:{urlCheck:release, es6:true, minified:release, postcss:false}
    },null,2))
    await writeFile(join(dir, 'game.json'), JSON.stringify({deviceOrientation:'portrait'}))
  } else {
    await build({entryPoints:['client/screen/connect.js'], bundle:true, platform:'browser',
      target:'es2018', minify:friends || release, charset:'utf8', outfile:join(dir,'screen.js')})
    for(const file of ['screen.html','screen.css'])await copyFile('client/screen/'+file,join(dir,file))
    await copyFile('client/index.html',join(dir,'index.html'))
    await writeFile(join(dir,'games.json'),JSON.stringify(ids))
  }
}
console.log('已构建', root, '·', ids.join(' / '), friends ? '· 好友内测网页' : '· 微信连接 '+wxUrl)
