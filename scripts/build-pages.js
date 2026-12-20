import {build} from 'esbuild'
import {copyFile,mkdir,readFile,rm,writeFile} from 'node:fs/promises'
import {gameSpecs} from '../server/game-specs.js'
import {offlinePlugin} from '../offline/bundle.js'

const out='dist/pages'
const version=JSON.parse(await readFile('package.json','utf8')).version
const csp=`<meta http-equiv="Content-Security-Policy" content="default-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'; img-src 'self' data:; style-src 'self' 'unsafe-inline'">`
async function html(source,dest){
  const template=await readFile(source,'utf8')
  await writeFile(out+'/'+dest,template.replace('<head>', '<head>\n'+csp)
    .replace('碰个局 · 聚会游戏厅','碰个局 · 单机试玩').replaceAll('{{version}}',version))
}
// Create a static artifact from an explicit list. Never copy the normal web
// directory wholesale, even if there happens to be a local build in it.
await rm(out,{recursive:true,force:true})
await mkdir(out+'/play/assets',{recursive:true})
await mkdir(out+'/screen',{recursive:true})
await html('client/screen/screen.html','screen/index.html')
await copyFile('client/screen/screen.css',out+'/screen/screen.css')
await html('client/index.html','play/index.html')
await html('showcase/index.html','index.html')
await copyFile('showcase/style.css',out+'/style.css')
for(const asset of ['click.wav','party.png',...gameSpecs.map(g=>g.id+'.png')]){
  await copyFile('web/assets/'+asset,out+'/play/assets/'+asset)
}
const options={bundle:true,platform:'browser',target:'es2020',minify:true,charset:'utf8',format:'iife'}
await build({...options,entryPoints:['showcase/screen.js'],outfile:out+'/screen/screen.js'})
await build({...options,entryPoints:['showcase/site.js'],outfile:out+'/site.js'})
const result=await build({...options,entryPoints:['client/web.js'],outfile:out+'/play/app.js',
  metafile:true,plugins:[offlinePlugin],
  define:{WEBP_COVERS:'false',ENABLE_SPY_PRACTICE:'true',
    ...Object.fromEntries(gameSpecs.map(g=>['ENABLE_'+g.id.toUpperCase(),'true']))}
})
for(const input of Object.keys(result.metafile.inputs)){
  if(input==='client/socket.js'||/^(admin|deploy|node_modules\/ws)\/|^server\/(room-sessions|accounts|runtime|settlements|spy-library|bots\/(fullhouse|douzero))\.js$/.test(input))
    throw Error('单机版本引用了服务端组件 '+input)
}
console.log('单机游戏厅 v'+version+' → '+out)
