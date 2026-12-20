// Soft, short mallet notes. Both clients share the same generated PCM.
const tones = {
  tap:    [[620,0,.055],[940,.003,.039]],
  reveal: [[523,.08,.18],[659,.145,.21],[784,.21,.28]],
  award:  [[392,0,.26],[523,.087,.23],[659,.174,.24],[784,.278,.32],[523,.46,.42],[1047,.46,.54],[1319,.48,.42]],
  welcome:[[698,0,.08],[1047,.067,.15]],
  pop:    [[0,0,.11],[196,0,.13],[92,.045,.24],[65,.09,.17]],
  turn:   [[587,0,.18],[880,.095,.24]],
  urgent: [[784,0,.10],[784,.14,.10]],
  rescue: [[659,0,.13],[988,.13,.18],[1175,.29,.15]],
  tick:   [[820,0,.075]],
  expiry: [[494,0,.12],[330,.075,.18]],
  ready:  [[784,0,.11],[988,.052,.14]],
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

export const sampleRate=22050
const frame=seconds=>Math.round(seconds*sampleRate)
const tau=2*Math.PI

// A decaying mode or a band of friction noise. Use a local deterministic
// noise source: hearing a sound must never advance the game's random stream.
function layer(pcm,start,length,hz,level,attack=.002,bend=0,band=1){
  const offset=frame(start),n=frame(length)
  let seed=(offset+length*sampleRate+1)|0,fast=0,slow=0
  for(let i=0;i<n&&offset+i<pcm.length;i++){
    const t=i/sampleRate,rest=1-i/n
    const env=level*Math.min(1,t/attack)*rest*rest
    if(hz){
      pcm[offset+i]+=env*Math.sin(tau*t*(hz+bend*t))
    }else{
      seed=(Math.imul(seed,1664525)+1013904223)|0
      fast+=.71*band*(seed/2147483648-fast)
      slow+=.23*band*(fast-slow)
      pcm[offset+i]+=env*(fast-slow)
    }
  }
}

// The edge touches first, then the card flexes against the cloth. Vary
// stiffness a little across adjacent cards so a run isn't a metronome.
// Cache five short strikes. A crowded opening then costs mostly additions.
const strikes=[]
function land(pcm,at,force,i){
  const key=i%5
  if(!strikes[key]){
    const pitch=[1,1.08,.87,1.14,.94][key]
    const sound=strikes[key]=new Float32Array(frame(.09))
    layer(sound,0,.034*pitch,0,.41,.0007)
    layer(sound,.004,.079*pitch,0,.88,.0013,0,.18)
    layer(sound,.004,.087,0,.15,.009)
    layer(sound,.005,.024,433*pitch,.112,.001)
    layer(sound,.002,.021,1791*pitch,.074,.0004)
    layer(sound,0,.024,985*pitch,.076,.0005,-1950)
    layer(sound,.006,.055,205*pitch,.105,.002,-360)
    layer(sound,.023,.059*pitch,0,.28,.001,0,.51)
  }
  const start=frame(at),strike=strikes[key]
  const n=Math.min(strike.length,pcm.length-start)
  for(let j=0;j<n;j++)pcm[start+j]+=strike[j]*force
}

function shuffle(pcm){
  layer(pcm,0,.25,0,.23,.057,0,.75)
  layer(pcm,0,.25,0,.37,.057,0,.22)
  for(let i=0;i<13;i++){
    const t=.026+.011*i+.00083*i*i
    layer(pcm,t,.029,0,.29,.0007)
    layer(pcm,t+.003,.041,0,.24,.003,0,.37)
    layer(pcm,t,.019,465+(i*73)%240,.067,.001,-1830)
  }
}

// contacts contains only public landing times in milliseconds. Render the
// whole flight into one short sample, even for a table dealt 50+ cards.
export function renderSound(kind,contacts){
  if(kind==='deal'||kind==='play'||kind==='draw'){
    const opening=kind==='deal'
    const hits=contacts?.length?contacts:opening?[300,393,486,579,672,765]:[kind==='draw'?108:76]
    const pcm=new Float32Array(frame(Math.max(opening?.32:0,hits[hits.length-1]/1000)+.1))
    if(opening)shuffle(pcm)
    else {
      layer(pcm,0,.145,0,kind==='draw'?.32:.23,.035,0,.82)
      layer(pcm,0,.158,0,.29,.042,0,.27)
    }
    hits.forEach((ms,i)=>{
      const dense=i>0&&ms-hits[i-1]<42
      const force=(dense?.52:opening?.76:1)*(i%3===0?1:.84)
      land(pcm,ms/1000,force,i)
    })
    return pcm
  }
  if(kind==='rattle'||kind==='cup'||kind==='pencil'){
    const pcm=new Float32Array(frame(kind==='rattle'?.48:kind==='cup'?.34:.14))
    if(kind==='pencil'){
      for(const t of [0,.039,.054])layer(pcm,t,.082,0,.145,.013,0,.92)
    }else{
      // Short impacts against wood, then a decaying hollow resonance.
      const taps=kind==='cup'?[0,.057,.082,.109]:[0,.019,.057,.086,.152,.178,.206,.238,.305,.327,.366]
      taps.forEach((t,i)=>{
        const hz=kind==='cup'?362:610+(i*179)%510
        const k=kind==='cup'&&i===0?1:kind==='cup'?.42:i%2?.58:.8
        layer(pcm,t,.028,0,k*.52,.0006)
        layer(pcm,t,.055,hz,k*.19,.0005,-480)
        layer(pcm,t,.04,hz*2.33,k*.11,.0003)
        layer(pcm,t,.078,hz*.445,k*.14,.001,130)
      })
      if(kind==='cup')layer(pcm,.115,.205,988,.115,.002)
    }
    return pcm
  }
  const duration={lift:.096,slide:.094,drop:.10,flip:.20,shuffle:.31,chip:.23}[kind]
  if(duration){
    const pcm=new Float32Array(frame(duration))
    if(kind==='shuffle')shuffle(pcm)
    if(kind==='drop')land(pcm,0,.84,0)
    if(kind==='slide'||kind==='lift'||kind==='flip'){
      layer(pcm,0,duration,0,kind==='slide'?.226:.34,.019,0,.8)
      layer(pcm,.002,duration*.92,0,.33,.019,0,.31)
      layer(pcm,.031,.05,0,.118,.003)
      if(kind!=='slide')layer(pcm,.008,.045,420,.082,.003,3700)
      if(kind==='flip')land(pcm,.096,.87,2)
    }
    if(kind==='chip'){
      // Ceramic clacks at irregular intervals, then one softer rebound.
      for(const [t,force,hz] of [[0,1,1130],[.033,.9,1226],[.079,.7,1205],[.146,.58,1140],[.161,.36,1390]]){
        layer(pcm,t,.022,0,.36*force,.0003)
        layer(pcm,t+.006,.035,0,.42*force,.001,0,.38)
        layer(pcm,t+.003,.032,hz*1.61,.116*force,.0003)
        layer(pcm,t+.004,.016,hz*.72,.142*force,.0004)
        layer(pcm,t,.063,hz,.133*force,.0005)
        layer(pcm,t,.047,hz*2.42,.13*force,.0005)
        layer(pcm,t,.052,343,.124*force)
      }
    }
    return pcm
  }
  const notes=Array.isArray(tones[kind])?tones[kind]:tones.tap
  const pcm=new Float32Array(frame(Math.max(...notes.map(([,t,d])=>t+d))))
  if(kind==='reveal')land(pcm,0,.8,1)
  for(const [hz,t,d] of notes){
    const level=kind==='award'?.127:kind==='tap'?.095:.165
    layer(pcm,t,d,hz,hz?level:.41,.003)
    if(hz)layer(pcm,t,d*.65,hz*2.04,.24*level)
  }
  return pcm
}
