// A short, softly damped two-tone button click. Mono PCM, generated at build time.
export function clickTone(){
  const rate=22050,n=2500
  const out=Buffer.alloc(44+2*n)
  out.write('RIFF');out.writeUInt32LE(out.length-8,4);out.write('WAVEfmt ',8)
  out.writeUInt32LE(16,16);out.writeUInt16LE(1,20);out.writeUInt16LE(1,22)
  out.writeUInt32LE(rate,24);out.writeUInt32LE(rate*2,28)
  out.writeUInt16LE(2,32);out.writeUInt16LE(16,34)
  out.write('data',36);out.writeUInt32LE(n*2,40)
  for(let i=0;i<n;i++){
    const t=i/rate
    const env=Math.min(1,i/50)*Math.exp(-47*t)
    const a=Math.sin(6.283*t*(620+1300*t))+.35*Math.sin(6.283*t*940)
    out.writeInt16LE(Math.round(env*a*4200),44+i*2)
  }
  return out
}
