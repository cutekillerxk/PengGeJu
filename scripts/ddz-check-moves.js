// Target every legal multiset in a full 20-card hand. Then check mixed
// hand sizes and responses against a reference built solely from the rules.
import assert from 'node:assert/strict'
import { act, botView, create } from '../server/games/ddz.js'
import { display, key, legalHands, stronger } from './ddz-reference.js'

const reference = legalHands()
const entries = Array.from(reference.values())
const players = ['a','b','c'].map(id=>({ id, name:id }))
const template = create(players, {}, 0)
const pack = [...template.bottom, ...template.players.flatMap(p=>p.hand)].sort((a,b)=>a.id-b.id)
let seed = 4142
function random(n) {
  seed = (Math.imul(seed,1664525)+1013904223) >>> 0
  return Math.floor(seed/2**32*n)
}
const strength = c => [c.type,c.rank,c.size].join('/')
const mask = ranks => ranks.reduce((m,r)=>m | (1<<(r-3)),0)
for (const c of entries) c.mask = mask(c.ranks)
function available(cards) {
  const counts = Array(18).fill(0)
  const ranks = cards.map(c=>c.rank)
  const have = mask(ranks)
  for (const r of ranks) counts[r]++
  return entries.filter(c=>{
    if ((have & c.mask)!==c.mask || c.size>cards.length) return false
    let run = 0, previous
    for (const r of c.ranks) {
      run = previous===r ? run+1 : 1
      if (run>counts[r]) return false
      previous = r
    }
    return true
  })
}
function table(required, n=20) {
  const deck = pack.slice()
  const picked = required.map(r=>{
    const indices = []
    deck.forEach((card,i)=>{if(card.rank===r)indices.push(i)})
    return deck.splice(indices[random(indices.length)],1)[0]
  })
  for (let j=deck.length-1;j>0;j--) {
    const i = random(j+1)
    ;[deck[i],deck[j]] = [deck[j],deck[i]]
  }
  const hand = picked.concat(deck.splice(0,20-picked.length)).sort((a,b)=>b.rank-a.rank || a.id-b.id)
  const seats = template.players.map(p=>({...p}))
  seats[0].hand = hand.slice(0,n)
  seats[1].hand = deck.slice(0,17)
  seats[2].hand = deck.slice(17)
  return { game:{ ...template, players:seats, history:[], bottom:hand.slice(0,3), phase:'play',
    turnId:'a', landlordId:'a', seq:10, deadline:45000 }, ids:picked.map(c=>c.id).reverse() }
}
let hints=0, options=0, manual=0, checked=0, follow=0
function validate(game, expected) {
  const v = botView(game,'a')
  const byId = new Map(v.hand.map(c=>[c.id,c.rank]))
  const all = new Set(), suggested = new Set(), shapes = new Set()
  function lookup(ids) {
    if (!ids.length || new Set(ids).size!==ids.length || !ids.every(i=>byId.has(i))) throw Error('Bad card IDs')
    const ranks = ids.map(id=>byId.get(id))
    const k = key(ranks), c = reference.get(k)
    if (!c || !stronger(c,game.lead)) throw Error('Bad choice '+display(ranks))
    return [k,strength(c)]
  }
  for (const ids of v.options) {
    const [k,shape] = lookup(ids)
    if (all.has(k)) throw Error('Equivalent suit choices must be deduplicated')
    all.add(k)
    shapes.add(shape)
    options++
  }
  for (const ids of v.hints) {
    const [k,shape] = lookup(ids)
    if (!all.has(k)) throw Error('Hint omitted from candidate choices')
    suggested.add(k)
    shapes.delete(shape)
    hints++
  }
  assert.equal(shapes.size,0,'Missing playable body in hints '+[...shapes])
  if (expected) assert.deepEqual(all,new Set(expected.map(c=>key(c.ranks))))
  checked++
  return { all,suggested }
}
for (const [k,c] of reference) {
  const { game,ids } = table(c.ranks)
  const { all,suggested } = validate(game)
  assert.ok(all.has(k),display(c.ranks))
  if (!suggested.has(k)) manual++
  act(game,'a',{ type:'play',ids,seq:10 },1)
  assert.equal(strength(game.lead),strength(c))
  assert.equal(game.players[0].hand.length,20-ids.length)
  assert.deepEqual(game.lead.cards.map(v=>v.id).sort(),ids.slice().sort())
}
// Independent complete candidate comparison on random subsets. For responses
// the previous play comes from a different seat's disjoint cards.
for (let i=0;i<1000;i++) {
  const { game } = table([])
  const hand = game.players[0].hand
  while (hand.length>1 && random(5)!==0) hand.splice(random(hand.length),1)
  const playable = available(hand)
  validate(game, playable)
  const leads = available(game.players[2].hand)
  for (let j=0;j<4;j++) {
    game.lead = { ...leads[random(leads.length)], id:'c' }
    validate(game,playable.filter(c=>stronger(c,game.lead)))
    follow++
  }
}
console.log(JSON.stringify({ legalThroughAct:reference.size, manualBeyondHint:manual, checked, follow, options, hints }))
