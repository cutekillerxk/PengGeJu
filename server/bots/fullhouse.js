// Offline JS inference for advitrocks9/fullhouse-bot, based on the MIT-licensed
// bot/deep_cfr_lookup.py. See fullhouse-LICENSE.txt and docs/bots.md.
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {inflateRawSync} from 'node:zlib'

export const modelDir=new URL('../../.models/',import.meta.url)
export const revision='e504793d480b1b975f25258d25939b45c6dbd5a4'
export const assets=[
  {name:'deep_cfr_model.npz', blob:'eb5efe1e7396f14bf2ce9f9ae00e73c18a5a5099',sha:'1102326b68da95564de147106612df71cb891b42f0726ba0212d3b9a5bcae295'},
  {name:'preflop_equity.npz',blob:'db42fec2332636e8d9462628de2ab57dc682b90d',sha:'6b3b74778854fcebcd3179753c0252392e5f4118e6b623375c98fafa372863b3'}
]
export function validAsset(bytes,asset){
  return createHash('sha256').update(bytes).digest('hex')===asset.sha
}

// Only the two pinned SHA-256 files enter this reader. All their entries are
// little-endian float32, row-major .npy v1 arrays. No Python runtime or pickle.
function readArrays(bytes,asset){
  if(!validAsset(bytes,asset))throw Error('权重校验失败 '+asset.name)
  const values=Object.create(null)
  let pos=bytes.readUInt32LE(bytes.length-6)
  while(bytes.readUInt32LE(pos)===0x02014b50){
    const local=bytes.readUInt32LE(pos+42)
    const nameLength=bytes.readUInt16LE(pos+28)
    const key=bytes.toString('ascii',pos+46,pos+46+nameLength-4)
    const start=local+30+bytes.readUInt16LE(local+26)+bytes.readUInt16LE(local+28)
    const payload=bytes.subarray(start,start+bytes.readUInt32LE(pos+20))
    const arr=bytes.readUInt16LE(pos+10)===8?inflateRawSync(payload):payload
    const offset=10+arr.readUInt16LE(8)
    const data=new Float32Array((arr.length-offset)/4)
    for(let j=0;j<data.length;j++)data[j]=arr.readFloatLE(offset+j*4)
    values[key]=data
    pos+=46+nameLength+bytes.readUInt16LE(pos+30)+bytes.readUInt16LE(pos+32)
  }
  return values
}

export function loadFullhouse(dir=modelDir){
  const [weights,tables]=assets.map(asset=>readArrays(readFileSync(new URL(asset.name,dir)),asset))
  if(weights.trunk_w0?.length!==51*256||weights.adv_b1?.length!==5||
    tables.paired?.length!==13||tables.offsuit?.length!==169||tables.suited?.length!==169)
    throw Error('模型维度不匹配')
  return {weights,tables}
}

function linear(x,w,b){
  const y=new Float32Array(b.length)
  let idx=0
  for(let i=0;i<y.length;i++){
    let sum=b[i]
    for(let j=0;j<x.length;j++)sum+=w[idx++]*x[j]
    y[i]=sum
  }
  return y
}
const activate=v=>v>0?v:v*.01
function trunk(x,m,i){
  const y=linear(x,m['trunk_w'+i],m['trunk_b'+i])
  const g=m['trunk_ln'+i+'_g'],b=m['trunk_ln'+i+'_b']
  let mean=0,variance=0
  for(const v of y)mean+=v
  mean/=y.length
  for(const v of y)variance+=(v-mean)**2
  const scale=1/Math.sqrt(variance/y.length+1e-5)
  for(let j=0;j<y.length;j++)y[j]=activate((y[j]-mean)*scale*g[j]+b[j])
  return y
}
function head(h,m,name){
  const x=linear(h,m[name+'_w0'],m[name+'_b0'])
  for(let i=0;i<x.length;i++)x[i]=activate(x[i])
  return linear(x,m[name+'_w1'],m[name+'_b1'])
}
export function policy(features,m){
  const mask=Array.from(features.slice(46))
  const count=mask.reduce((n,v)=>n+v,0)
  if(mask.length!==5||!count||!features.every(Number.isFinite))throw Error('无效模型输入')
  const h=trunk(trunk(features,m,0),m,1)
  const value=head(h,m,'val')[0],adv=head(h,m,'adv')
  const mean=adv.reduce((s,r,i)=>s+r*mask[i],0)/count
  const regrets=mask.map((v,i)=>v*Math.max(0,value+adv[i]-mean))
  const sum=regrets.reduce((a,b)=>a+b,0)
  if(!Number.isFinite(sum))throw Error('模型输出异常')
  return sum>0?regrets.map(v=>v/sum):mask.map(v=>v/count)
}
