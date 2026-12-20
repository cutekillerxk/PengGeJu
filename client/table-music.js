// Original eight-bar loops. Render once per change, never poll the wall
// clock to place notes. A small wavetable keeps the first tap inexpensive.
const tau=2*Math.PI
const wave=Float32Array.from({length:2048},(_,i)=>Math.sin(i*tau/2048))
const progressions={
  party:[ [48,64,67,71,74], [45,64,67,72,76], [41,60,64,69,72], [43,62,65,69,71] ],
  night:[ [45,60,64,67,71], [50,60,65,69,72], [43,59,62,66,69], [40,59,62,67,71] ],
  arcade:[ [41,60,65,69,72], [43,62,67,71,74], [45,64,69,72,76], [48,64,67,72,79] ],
}
export const arrangement=id=>id==='night'||id==='arcade'?id:'party'
export function musicLoop(style,rate=22050){
  const night=style==='night',arcade=style==='arcade'
  const beat=60/(night?74:arcade?110:94)
  const data=new Float32Array(Math.round(32*beat*rate))
  const chords=progressions[style]
  function note(at,pitch,length,level,soft=false){
    const start=Math.round(at*beat*rate)
    const n=Math.min(data.length-start,Math.round(length*beat*rate))
    const hz=440*2**((pitch-69)/12),step=hz*wave.length/rate
    const attack=1/(rate*(soft?.029:arcade?.006:.012))
    for(let i=0;i<n;i++){
      const k=i*step,tail=1-i/n
      const shape=Math.min(1,i*attack)*tail*tail
      const color=arcade?.25*wave[(k*3)&2047]+.12*wave[(k*5)&2047]:.16*wave[(k*2.003)&2047]
      data[start+i]+=level*shape*(wave[k&2047]+color*tail)
    }
  }
  for(let bar=0;bar<8;bar++){
    const chord=chords[bar%4],b=bar*4
    note(b,chord[0],2.5,.045,true)
    if(!night)note(b+2.5,chord[0]+7,1.25,.025)
    for(let i=1;i<=3;i++)note(b+.25+i*.0625,chord[i],night?3.4:1.85,.015,true)
    if(bar%2===0){
      note(b+1,chord[3],1.18,.029)
      note(b+1.75,chord[4],1,.029)
      note(b+3,chord[bar===4?1:2],.92,.033)
    }else{
      note(b+.5,chord[bar===3?2:3],1.5,.028)
      if(bar!==7)note(b+2,chord[bar===1?1:4],1.36,.023)
    }
  }
  return data
}
