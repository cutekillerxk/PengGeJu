import test from 'node:test'
import assert from 'node:assert/strict'
import {musicLoop} from '../client/table-music.js'
import {sounds} from '../client/sound.js'
import {renderSound,sampleRate} from '../client/sound-bank.js'
import {soundScene} from '../client/sound-scene.js'
import {TOUCHDOWN} from '../client/physical.js'
import {updateMotion,POCKET_FLIGHT} from '../client/card-motion.js'
import {clickTone} from '../scripts/sound.js'

const peak=pcm=>pcm.reduce((max,v)=>Math.max(Math.abs(v),max),0)
const cues=scene=>{
  const log=[]
  soundScene((...args)=>log.push(args),scene)
  return log
}

function rig(){
  const played=[],fallback=[]
  const master={gain:{},connect(){}}
  const ctx={
    state:'running',
    createGain:()=>master,
    createBuffer(_,n,rate){
      const pcm=new Float32Array(n)
      return {rate,pcm,getChannelData:()=>pcm}
    },
    createBufferSource(){
      return {
        connect(node){this.output=node},
        start(){played.push(this)},
        stop(){this.stopped=true},
      }
    }
  }
  let opens=0
  const sound=sounds(()=>{opens++;return ctx},v=>fallback.push(v))
  return {ctx,played,sound,master,opens:()=>opens,fallback}
}

test('音色短促、可复现，单声道采样不溢出，降级点击音与主音色一致',()=>{
  const voices=['deal','draw','shuffle','play','chip','lift','slide','drop','flip','reveal','award','turn','won']
  const printed=new Set()
  for(const name of voices){
    const pcm=renderSound(name)
    assert.deepEqual(pcm,renderSound(name))
    assert.ok(pcm.length<=sampleRate)
    assert.ok(peak(pcm)>.05&&peak(pcm)<.65)
    printed.add(Buffer.from(pcm.buffer).toString('base64'))
  }
  assert.equal(printed.size,voices.length)
  const wav=clickTone(),tap=renderSound('tap')
  assert.equal(wav.toString('ascii',0,4),'RIFF')
  assert.equal(wav.readUInt32LE(24),sampleRate)
  assert.equal(wav.length,44+2*tap.length)
  assert.ok(tap.every((x,i)=>Math.round(x*32767)===wav.readInt16LE(44+2*i)))
})

test('开局按实际飞行时间落牌，整桌 51 张牌只使用一个音源，行动提示仍可听见',()=>{
  const {played,sound}=rig()
  const players=[0,1,2].map(id=>({id,count:17}))
  const g={players,redeals:0,phase:'bid'},ui={}
  updateMotion(ui,null,g,100,false)
  const motion=ui.motion,scene={g,motion,event:{deal:true},tone:'turn'}
  sound.scene(scene)
  assert.equal(played.length,2)
  const pcm=played[0].buffer.pcm
  const hits=[...motion.starts.values()].flat().map(t=>t+TOUCHDOWN*motion.flight).sort((a,b)=>a-b)
  assert.equal(hits.length,51)
  for(const t of hits){
    const i=Math.round(sampleRate*t/1000)
    assert.ok(peak(pcm.subarray(i,i+220))>.06)
  }
  assert.ok(peak(pcm)<.65)
  assert.equal(pcm.length,Math.round(sampleRate*(hits.at(-1)/1000+.1)))
  sound.scene({...scene,tone:'reveal'})
  assert.equal(played.length,3)
  assert.equal(played[2].buffer,played[0].buffer)
  assert.equal(played[0].stopped,true)
})

test('玩家抽牌、连出、洗牌和下注的提示只依据公开变化，扩时不重放',()=>{
  const old={seq:1,players:[{id:'p',count:3}],top:{id:1}}
  const g={...old,seq:2,players:[{id:'p',count:5}],lastEvent:{type:'draw'}}
  const scene={old,g,motion:{old,duration:900},event:{drawId:'p'},tone:'flip'}
  assert.deepEqual(cues(scene),[['draw',[395*TOUCHDOWN,56+395*TOUCHDOWN]]])
  assert.deepEqual(cues({old:g,g:{...g,deadline:120}}),[])
  const fan={...g,players:[{id:'p',count:1}],top:{id:2,value:'fan'},lastEvent:{type:'play',id:'p'}}
  assert.deepEqual(cues({...scene,g:fan,tone:'turn'}),[['play',[365*TOUCHDOWN,56+365*TOUCHDOWN]],['turn']])
  const shuffle={...g,lastEvent:{type:'shuffle'}}
  assert.deepEqual(cues({...scene,g:shuffle}),[['shuffle']])
  const before={board:[],players:[{id:'a',total:20}]}
  const bet={board:[],players:[{id:'a',total:60}]}
  assert.deepEqual(cues({old:before,g:bet,tone:'chip'}),[['chip']])
  assert.deepEqual(cues({old:bet,g:{...bet,board:['a','b','c']}}),[['flip']])
  assert.deepEqual(cues({old:bet,g:{...bet,deadline:1234}}),[])
})

test('音量、解锁及退后台互相独立，静音不会启动音频设备或重播过时的倒计时',()=>{
  const {sound,ctx,played,master,opens,fallback}=rig()
  sound.setVolume(0)
  sound.unlock()
  sound('deal')
  assert.equal(opens(),0)
  sound.setVolume(.42)
  ctx.state='suspended'
  ctx.resume=()=>{ctx.state='running'}
  sound('urgent')
  assert.equal(played.length,0)
  sound.unlock()
  sound('deal')
  assert.equal(opens(),1)
  assert.equal(played[0].output,master)
  assert.equal(master.gain.value,.42)
  sound.setVolume(.25)
  assert.equal(master.gain.value,.25)
  sound.stop()
  assert.equal(played[0].stopped,true)
  assert.equal(master.gain.value,.25)
  sound('chip')
  sound.setVolume(0)
  assert.equal(played[1].stopped,true)
  sound('turn')
  assert.equal(played.length,2)
  assert.deepEqual(fallback,[])
})

test('快速手势限频，密集表情不能淹没行动提示',()=>{
  const {sound,played}=rig()
  sound('turn')
  for(let i=0;i<20;i++)sound('slide')
  assert.equal(played.length,2)
  for(const kind of ['flower','tomato','egg','toast','highfive','coin'])sound(kind)
  assert.equal(played.filter(v=>!v.stopped).length,5)
  assert.ok(!played[0].stopped)
  sound.stop()
  assert.ok(played.every(v=>v.stopped))
})

test('旧设备未提供音量节点时按采样缩放，缺失 WebAudio 时单击降级并支持静音',()=>{
  const {sound,ctx,played}=rig()
  delete ctx.createGain
  sound.setVolume(.25)
  sound('chip')
  sound.setVolume(.5)
  sound('chip')
  assert.equal(peak(played[1].buffer.pcm),2*peak(played[0].buffer.pcm))
  const fallback=[]
  const simple=sounds(()=>undefined,v=>fallback.push(v),()=>fallback.push('stop'))
  simple.setVolume(.35)
  simple('deal')
  simple('turn')
  simple.setVolume(0)
  simple('flip')
  assert.deepEqual(fallback,[.35,'stop'])
})

test('底牌音效对齐飞行触桌时刻，不把翻面时间计入飞行',()=>{
  const g={players:[{id:'a'},{id:'b'}],board:[]},ui={}
  updateMotion(ui,null,g,100,false)
  const hits=cues({g,motion:ui.motion,event:{deal:true}})[0][1]
  assert.equal(hits.length,4)
  assert.equal(hits[0],ui.motion.flight*POCKET_FLIGHT*TOUCHDOWN)
})

test('三段桌面音乐轻声循环，用户开启才发声，换主题中止旧曲，关音或切后台释放音源',()=>{
  const {sound,played,opens}=rig()
  sound.music(null)
  assert.equal(opens(),0)
  sound.unlock()
  assert.equal(played.length,0)
  for(const [i,name] of ['party','night','arcade'].entries()){
    const pcm=musicLoop(name)
    assert.ok(peak(pcm)>.025&&peak(pcm)<.17)
    assert.ok(Math.abs(pcm[0])+Math.abs(pcm.at(-1))<.00001)
    sound.music(name)
    sound.music(name)
    sound.unlock()
    assert.equal(played.length,i+1)
    assert.ok(played[i].loop)
    if(i)assert.ok(played[i-1].stopped)
  }
  sound('turn')
  assert.ok(!played[2].stopped)
  sound.setVolume(0)
  assert.ok(played.every(v=>v.stopped))
  sound.setVolume(.6)
  sound.music('')
  sound.stop()
  assert.ok(played.at(-1).stopped)
  for(const kind of ['rattle','cup','pencil']){
    const pcm=renderSound(kind)
    assert.notDeepEqual(pcm,renderSound('tap'))
    assert.ok(peak(pcm)>.03&&peak(pcm)<1)
  }
})
