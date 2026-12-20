// Soft, short mallet notes. Both clients share the same generated PCM.
const tones = {
  welcome:[[698,0,.08],[1047,.067,.15]],
  pop:    [[0,0,.11],[196,0,.13],[92,.045,.24],[65,.09,.17]],
  tap:    [[620,0,.065]],
  deal:   [[0,0,.095],[0,.12,.088],[0,.24,.092],[0,.36,.09],[0,.48,.1]],
  flip:   [[440,0,.06],[660,.037,.08]],
  turn:   [[587,0,.18],[880,.095,.24]],
  urgent: [[784,0,.10],[784,.14,.10]],
  rescue: [[659,0,.13],[988,.13,.18],[1175,.29,.15]],
  tick:   [[820,0,.075]],
  expiry: [[494,0,.12],[330,.075,.18]],
  ready:  [[784,0,.11],[988,.052,.14]],
  chip:   [[1047,0,.085],[1319,.045,.13]],
  play:   [[440,0,.10],[330,.045,.105]],
  reveal: [[523,0,.12],[659,.069,.13],[784,.14,.18]],
  flower: [[659,0,.13],[831,.048,.15],[988,.09,.18]],
  tomato: [[0,0,.08],[185,.006,.11],[113,.035,.13]],
  egg:    [[0,0,.052],[0,.047,.088],[280,.046,.072],[139,.085,.08]],
  toast:  [[1245,0,.22],[1865,.023,.18],[1661,.08,.26]],
  highfive:[[0,0,.115],[0,.018,.09],[270,.007,.079]],
  coin:   [[1175,0,.12],[1568,.035,.115],[1976,.079,.16],[2349,.135,.16]],
  praise: [[659,0,.11],[988,.065,.16],[1319,.133,.16]],
  boom:   [[174,0,.23],[104,.04,.35],[65,.085,.32],[783,.155,.19]],
  finish: [[659,0,.16],[523,.10,.24]],
  won:    [[523,0,.20],[659,.083,.21],[784,.17,.23],[1047,.27,.35]],
}

function synth(ctx,notes){
  const rate=22050
  const end=Math.max(...notes.map(([,start,duration])=>start+duration))
  const audio=ctx.createBuffer(1,Math.ceil(rate*end),rate)
  const samples=audio.getChannelData(0)
  for(const [hz,start,duration] of notes){
    const offset=Math.round(start*rate)
    // A short, high-passed paper sound. It is generated locally and cached.
    let prior=0
    for(let i=0;i<duration*rate&&offset+i<samples.length;i++){
      const t=i/rate,phase=2*Math.PI*hz*t,rest=1-t/duration
      const envelope=Math.min(1,t*280)*rest*rest*rest
      if(!hz){
        const noise=Math.random()-.5
        samples[offset+i]+=.18*envelope*(noise-prior)
        prior=noise
        continue
      }
      samples[offset+i]+=.13*envelope*(Math.sin(phase)+.23*rest*Math.sin(phase*2.04))
    }
  }
  return audio
}

export function sounds(create,fallback){
  let ctx,unavailable=false,lastTap=0
  const cache=new Map()
  return function sound(kind='tap'){
    const now=Date.now()
    if(kind==='tap'&&now-lastTap<45)return
    if(kind==='tap')lastTap=now
    if(!unavailable)try{
      ctx=ctx||create()
      if(ctx.state==='suspended'){
        // Do not queue old turn alerts on a locked phone.
        if(kind!=='tap'&&kind!=='flip')return
        ctx.resume?.()?.catch?.(()=>{})
      }
      const notes=tones[kind]||tones.tap
      if(!cache.has(notes))cache.set(notes,synth(ctx,notes))
      const source=ctx.createBufferSource()
      source.buffer=cache.get(notes)
      source.connect(ctx.destination)
      source.start(0)
      return
    }catch{unavailable=true}
    fallback()
  }
}
