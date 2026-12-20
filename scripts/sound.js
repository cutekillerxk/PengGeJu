import {renderSound, sampleRate as rate} from '../client/sound-bank.js'

// Devices without WebAudio get the same tap as a small PCM asset.
export function clickTone(){
  const pcm=renderSound('tap'),n=pcm.length
  const out=Buffer.alloc(44+2*n)
  out.write('RIFF');out.writeUInt32LE(out.length-8,4);out.write('WAVEfmt ',8)
  out.writeUInt32LE(16,16);out.writeUInt16LE(1,20);out.writeUInt16LE(1,22)
  out.writeUInt32LE(rate,24);out.writeUInt32LE(rate*2,28)
  out.writeUInt16LE(2,32);out.writeUInt16LE(16,34)
  out.write('data',36);out.writeUInt32LE(n*2,40)
  for(let i=0;i<n;i++)out.writeInt16LE(Math.round(pcm[i]*32767),44+i*2)
  return out
}
