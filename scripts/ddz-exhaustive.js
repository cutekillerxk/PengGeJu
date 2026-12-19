// Run with node scripts/ddz-exhaustive.js. No live server or model is needed.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import { availableParallelism } from 'node:os'
import assert from 'node:assert/strict'
import { classify, beats } from '../server/games/ddz-combo.js'
import { legalHands, stronger, display, key } from './ddz-reference.js'

const allowed = legalHands()
function describe(cards) { return display(cards.map(c=>c.rank)) }

function scan(part, workers) {
  const sample = Array.from({length:18},(_,rank)=>({rank}))
  const selected = []
  const sizes = new Float64Array(21)
  let accepted = 0
  // Every nonempty multiset occurs exactly once, when its last card
  // is appended. Partition by the three smallest ranks for parallelism.
  function visit(minRank, copies) {
    const n = selected.length
    if (n) {
      sizes[n]++
      const c = classify(selected)
      if (c) {
        const expected = allowed.get(key(selected.map(v=>v.rank)))
        if (!expected || c.type!==expected.type || c.rank!==expected.rank || c.size!==expected.size)
          throw Error('Unexpected acceptance ' + describe(selected) + ' ' + JSON.stringify(c))
        accepted++
      }
    }
    if (n===20) return
    for (let rank=minRank; rank<=17; rank++) {
      const count = rank===minRank ? copies+1 : 1
      if (count > (rank<16 ? 4 : 1)) continue
      selected.push(sample[rank])
      visit(rank, count)
      selected.pop()
    }
  }
  for (let code=part; code<125; code+=workers) {
    selected.length = 0
    for (let r=3, x=code; r<=5; r++, x=Math.floor(x/5))
      for (let i=0;i<x%5;i++) selected.push(sample[r])
    visit(6,0)
  }
  return { sizes, accepted }
}

if (!isMainThread) {
  parentPort.postMessage(scan(workerData.part, workerData.workers))
} else {
  const strengths = new Map(), types = {}
  for (const entry of allowed.values()) {
    const { ranks,type,rank,size } = entry
    const actual = classify(ranks.map(rank=>({rank})).reverse())
    if (!actual || actual.type!==type || actual.rank!==rank || actual.size!==size)
      throw Error('Rejected or misclassified ' + display(ranks) + ' ' + JSON.stringify(actual))
    strengths.set([type,rank,size].join('/'), { actual, entry })
    types[type] = (types[type] || 0) + 1
  }
  for (const a of strengths.values()) {
    for (const b of strengths.values())
      assert.equal(beats(a.actual,b.actual), stronger(a.entry,b.entry), display(a.entry.ranks)+' vs '+display(b.entry.ranks))
  }
  console.log(JSON.stringify({ types, legal:allowed.size, strengths:strengths.size, comparisons:strengths.size**2 }))
  if (!process.argv.includes('--positive-only')) {
    const workers = Math.min(5, Math.max(1,availableParallelism()-2))
    const results = await Promise.all(Array.from({length:workers},(_,part)=>new Promise((resolve,reject)=>{
      const w = new Worker(new URL(import.meta.url), { workerData:{part,workers} })
      w.once('error',reject)
      w.once('message',resolve)
      w.once('exit', code=>{ if (code) reject(Error('Worker exited '+code)) })
    })))
    // Independent coefficient count of (1+x+...+x^4)^13 (1+x)^2.
    let counts = Array(21).fill(0)
    counts[0] = 1
    for (let r=3;r<=17;r++) counts = counts.map((_,i)=>counts.slice(Math.max(0,i-(r>15?1:4)),i+1).reduce((a,b)=>a+b,0))
    for (let n=1;n<=20;n++) assert.equal(results.reduce((s,r)=>s+r.sizes[n],0),counts[n])
    const total = counts.reduce((x,y)=>x+y,0)-1
    const accepted = results.reduce((s,r)=>s+r.accepted,0)
    assert.equal(accepted,allowed.size)
    console.log(JSON.stringify({ total, accepted, rejected:total-accepted, seconds:Math.round(process.uptime()) }))
  }
}
