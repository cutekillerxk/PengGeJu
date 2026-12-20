import {renderSound,sampleRate} from './sound-bank.js'
import {arrangement,musicLoop} from './table-music.js'
import {soundScene} from './sound-scene.js'

const gestures={tap:45,lift:36,slide:54,drop:45,rattle:220,pencil:110}
const alerts=['turn','urgent','expiry','rescue','won','finish','award']

// One lazy graph per client. Scheduling is in sample time, never setTimeout:
// tab hiding, muting or leaving the table can stop an entire deal immediately.
export function sounds(create,fallback,stopFallback){
  let ctx,master,unavailable=false,volume=.7,lastFallback=-Infinity
  const cache=new Map(),live=new Map(),last=new Map()
  function open(){
    if(!ctx&&!unavailable){
      try{
        ctx=create()
        master=ctx.createGain?.()
        if(master){
          master.gain.value=volume
          master.connect(ctx.destination)
        }
      }catch{unavailable=true}
    }
    return !unavailable
  }
  let desired=null,track=null,lastLoop=null
  function stopMusic(){
    if(track)retire(track.source)
    track=null
  }
  function updateMusic(){
    if(track?.name===desired)return
    stopMusic()
    if(!desired||!volume||!ctx||!master||unavailable)return
    // The loop is independent of the five short-lived effects. A device
    // without looping audio can still play all the usual alerts.
    try{
      if(lastLoop?.name!==desired){
        const pcm=musicLoop(desired,sampleRate)
        const audio=ctx.createBuffer(1,pcm.length,sampleRate)
        audio.getChannelData(0).set(pcm)
        lastLoop={name:desired,audio}
      }
      const source=ctx.createBufferSource()
      source.buffer=lastLoop.audio
      source.loop=true
      source.connect(master)
      source.start(0)
      track={name:desired,source}
    }catch{desired=null}
  }
  play.music=theme=>{
    const name=theme==null?null:arrangement(theme)
    if(name===desired)return
    desired=name
    updateMusic()
  }
  function buffer(kind,hits){
    const stamp=hits?.map(Math.round).join(',')
    const entry=cache.get(kind)
    if(entry&&entry.stamp===stamp)return entry.audio
    const pcm=renderSound(kind,hits)
    const audio=ctx.createBuffer(1,pcm.length,sampleRate)
    if(!master)for(let i=0;i<pcm.length;i++)pcm[i]*=volume
    audio.getChannelData(0).set(pcm)
    // Replace the last timing per cue, rather than caching every deal.
    cache.set(kind,{stamp,audio})
    return audio
  }
  function retire(source){
    live.delete(source)
    try{source.stop?.()}catch{}
    try{source.disconnect?.()}catch{}
  }
  function play(kind='tap',hits){
    if(!volume)return
    const now=Date.now()
    if(gestures[kind]){
      if(now-last.get(kind)<gestures[kind])return
      last.set(kind,now)
    }
    if(open())try{
      if(ctx.state==='suspended'||ctx.state==='interrupted'){
        // Never replay an expired alert on a newly unlocked phone.
        if(!gestures[kind]&&kind!=='flip')return
        play.unlock()
      }
      const audio=buffer(kind,hits)
      const source=ctx.createBufferSource()
      source.buffer=audio
      source.connect(master||ctx.destination)
      // Replace long/repeated cues. At capacity, keep a turn warning
      // audible above a swipe or a burst of seat reactions.
      for(const [s,key] of live)if(kind===key&&kind!=='slide')retire(s)
      if(live.size>=5){
        const quiet=[...live].find(([,key])=>!alerts.includes(key))
        if(!quiet&&!alerts.includes(kind))return
        retire(quiet?.[0]||live.keys().next().value)
      }
      source.onended=()=>live.delete(source)
      source.start(0)
      live.set(source,kind)
      return
    }catch{unavailable=true}
    if(now-lastFallback>=80){
      lastFallback=now
      try{fallback?.(volume)}catch{}
    }
  }
  play.unlock=()=>{
    if(!volume||!open())return
    try{
      if(ctx.state!=='running')ctx.resume?.()?.catch?.(()=>{})
      updateMusic()
    }catch{}
  }
  play.stop=()=>{
    desired=null
    stopMusic()
    for(const source of live.keys())retire(source)
    last.clear()
    lastFallback=-Infinity
    try{stopFallback?.()}catch{}
  }
  play.setVolume=value=>{
    if(!Number.isFinite(value))return
    volume=Math.min(1,Math.max(0,value))
    if(master)master.gain.value=volume
    else cache.clear()
    if(!volume)play.stop()
  }
  play.scene=scene=>soundScene(play,scene)
  return play
}
