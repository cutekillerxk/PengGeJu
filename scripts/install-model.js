// One-time optional download. Only the pinned numerical model files are saved.
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {modelDir,assets,revision,validAsset,loadFullhouse} from '../server/bots/fullhouse.js'

async function install(asset){
  const path=new URL(asset.name,modelDir)
  const present=await readFile(path).catch(()=>null)
  if(present&&validAsset(present,asset))return
  const repo='advitrocks9/fullhouse-bot'
  const raw='https://raw.githubusercontent.com/'+repo+'/'+revision+'/data/'+asset.name
  const blob='https://api.github.com/repos/'+repo+'/git/blobs/'+asset.blob
  for(const url of [raw,blob]){
    try{
      const res=await fetch(url,{signal:AbortSignal.timeout(45000)})
      if(!res.ok)throw Error('HTTP '+res.status)
      const data=url===blob?Buffer.from((await res.json()).content,'base64'):Buffer.from(await res.arrayBuffer())
      if(!validAsset(data,asset))throw Error('SHA-256 不匹配')
      await writeFile(path,data)
      return
    }catch(error){console.warn(asset.name,error.message)}
  }
  throw Error('模型下载失败，仍可用离线规则机器人试玩。')
}

await mkdir(modelDir,{recursive:true})
await Promise.all(assets.map(install))
loadFullhouse()
console.log('Deep CFR 权重和胜率表均通过校验。下次启动服务时自动启用六人桌模型。')
