// A 512 x 384 logical sheet. One point takes 3 printable characters, with a
// two-character marker only at the start of a stroke. Any chunk ends on a
// complete point. No raw drawing commands, HTML or binary payloads are sent.
const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
export const colors=['#23243c','#eb3b4e','#ff9e21','#fbd034','#15a276','#3389ed','#9454db','#ffffff']
export const widths=[4,9,20]
export const maxInk=8192, maxChunk=768, maxStrokes=160
export const marker='~'
export const pen=(color,size)=>marker+alphabet[size*colors.length+color]

export function point(x,y){
  const n=Math.max(0,Math.min(511,Math.round(x)))+512*Math.max(0,Math.min(383,Math.round(y)))
  return alphabet[n>>>12]+alphabet[n>>>6&63]+alphabet[n&63]
}

// Also used to validate a continuation before updating the authoritative sheet.
// Visit points without allocating an object per sample in the render loop.
export function visitInk(chunk,visit){
  let style=-1
  for(let i=0;i<chunk.length;){
    if(chunk[i]===marker){
      style=alphabet.indexOf(chunk[++i])
      if(style<0||style>=widths.length*colors.length)return false
      i++
    }
    if(i+3>chunk.length)return false
    const a=alphabet.indexOf(chunk[i++]),b=alphabet.indexOf(chunk[i++]),c=alphabet.indexOf(chunk[i++])
    if(a<0||a>=48||b<0||c<0)return false
    const n=a*4096+b*64+c
    visit?.(n&511,n>>>9,style)
    style=-1
  }
  return true
}

export function canAppend(ink,chunk){
  if(typeof chunk!=='string'||!chunk.length||chunk.length>maxChunk||ink.length+chunk.length>maxInk)return false
  if(!ink&&chunk[0]!==marker)return false
  if(chunk.includes(marker)&&(ink+chunk).split(marker).length>maxStrokes+1)return false
  return visitInk(chunk)
}

export const undoInk=ink=>ink.slice(0,Math.max(0,ink.lastIndexOf(marker)))
