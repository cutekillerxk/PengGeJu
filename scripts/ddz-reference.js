// Test-only house-rule grammar. Build the set of permitted rank multisets
// constructively, without calling the game classifier, hint logic or bots.
export const faces = '3456789TJQKA2xy'
export const key = ranks => ranks.reduce((n,r) => n + 5 ** (r-3), 0)
export const display = ranks => ranks.map(r => faces[r-3]).join('')

export function legalHands() {
  const allowed = new Map()
  function put(type, rank, group) {
    if (group.length > 20) return
    const k = key(group)
    if (allowed.has(k)) throw Error('Ambiguous shape ' + display(group))
    allowed.set(k, { type, rank, size:group.length, ranks:group.slice().sort((a,b)=>a-b) })
  }
  // Choose exactly N outside single cards or N distinct pairs. Singles
  // may form a pair. Neither both jokers nor three identical wings are allowed.
  function wings(body, n, single, paired) {
    const outside = Array.from({length:15}, (_,i)=>3+i).filter(r=>!body.includes(r))
    for (const pair of [false,true]) {
      const wing = []
      function pick(index) {
        if (wing.length === n) {
          const extra = pair ? wing.flatMap(r=>[r,r]) : wing
          put(pair?paired:single, body.at(-1), body.concat(extra))
          return
        }
        for (let i=index; i<outside.length; i++) {
          const r = outside[i]
          if (r>15 && (pair || wing.at(-1)===16)) break
          if (r===wing.at(-2)) continue
          wing.push(r)
          pick(i + Number(pair || r>15))
          wing.pop()
        }
      }
      if (body.length + n * (pair?2:1) <= 20) pick(0)
    }
  }
  for (let rank=3; rank<=17; rank++) {
    put('single', rank, [rank])
    if (rank>15) continue
    put('pair', rank, [rank,rank])
    put('triple', rank, [rank,rank,rank])
    put('bomb', rank, [rank,rank,rank,rank])
    wings([rank,rank,rank], 1, 'tripleSingle', 'triplePair')
    wings([rank,rank,rank,rank], 2, 'fourSingles', 'fourPairs')
  }
  put('rocket', 17, [16,17])
  for (let lo=3; lo<=14; lo++) {
    const run = []
    for (let hi=lo; hi<=14; hi++) {
      run.push(hi)
      if (run.length>=5) put('straight', hi, run)
      if (run.length>=3) put('pairs', hi, run.flatMap(r=>[r,r]))
      if (run.length>=2 && run.length<=6) {
        const body = run.flatMap(r=>[r,r,r])
        put('plane', hi, body)
        wings(body, run.length, 'planeSingle', 'planePair')
      }
    }
  }
  return allowed
}

// Suit and wings are irrelevant after classification.
export function stronger(current, previous) {
  const tier = c => c.type==='rocket' ? 2 : c.type==='bomb' ? 1 : 0
  if (!previous) return true
  if (tier(current)!==tier(previous)) return tier(current)>tier(previous)
  return current.type===previous.type && current.size===previous.size && current.rank>previous.rank
}
