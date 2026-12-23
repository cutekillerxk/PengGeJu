import assert from 'node:assert/strict'
import test from 'node:test'
import {create,act,view,tick} from '../server/games/sketch.js'
import {examples,sketchAction} from '../server/bots/sketch.js'
import {prompts,normalizeGuess} from '../server/games/sketch-words.js'
import {point,pen,visitInk,canAppend,maxChunk,maxInk,maxStrokes} from '../server/games/sketch-ink.js'
import {selectMoments} from '../server/moments.js'

const roster=Array.from({length:12},(_,i)=>({id:String(i),avatar:i%8,name:'测试'+i}))
const sheet=pen(3,2)+point(0,0)
const game=(n=3)=>create(roster.slice(0,n),{},0)
const play=(g,id,type,values={},now=1)=>act(g,id,{type,round:g.round,...values},now)
const guess=(g,id)=>play(g,id,'guess',{text:g.word})
const start=g=>{
  play(g,g.turnId,'choose',{index:0})
  play(g,g.turnId,'ink',{base:0,chunk:sheet})
}

test('仅画手落笔后可发固定提示，过滤文本、限频且不改变画板与计时',()=>{
  const g=game()
  g.choices[0].word='保密样例'
  play(g,'0','choose',{index:0})
  assert.throws(()=>play(g,'0','hint',{index:0}))
  play(g,'0','ink',{base:0,chunk:sheet})
  const due=g.deadline
  assert.throws(()=>play(g,'1','hint',{index:1}))
  for(const index of [-1,2,'0',0.5,'constructor'])assert.throws(()=>play(g,'0','hint',{index}))
  play(g,'0','hint',{index:0,text:g.word})
  const audience=view(g,'1')
  assert.deepEqual(audience.hint,{index:0,until:4501})
  assert.ok(!JSON.stringify(audience).includes(g.word))
  assert.throws(()=>play(g,'0','hint',{index:1},4500))
  play(g,'0','hint',{index:1},4501)
  assert.equal(g.deadline,due)
  assert.equal(g.rev,1)
  tick(g,due)
  assert.ok(!view(g,'1').hint)
  tick(g,g.deadline)
  assert.ok(!g.hint)
})

test('作品评选每人一枚、不投自己、不加时，猜中顺序和人气作品仅按阶段公开',()=>{
  const g=game()
  start(g)
  guess(g,'2')
  assert.ok(!view(g,'1').players.some(p=>p.order))
  assert.throws(()=>play(g,'1','badge',{index:0}))
  guess(g,'1')
  const due=g.deadline
  assert.deepEqual(view(g,'0').players.map(p=>p.order),[undefined,2,1])
  assert.throws(()=>play(g,'0','badge',{index:0}))
  assert.throws(()=>play(g,'1','badge',{index:3}))
  play(g,'1','badge',{index:0})
  assert.throws(()=>play(g,'1','badge',{index:1}))
  play(g,'2','badge',{index:0})
  assert.equal(view(g,'1').myBadge,0)
  assert.equal(view(g,'0').myBadge,null)
  assert.ok(!view(g,'0').players.some(p=>'badge'in p))
  assert.deepEqual(view(g,'0').badges,[2,0,0])
  assert.equal(g.deadline,due)
  assert.deepEqual(g.players.map(p=>p.score),[2,2,3])
  for(const {id} of g.players)play(g,id,'result')
  assert.equal(g.phase,'choose')
  assert.ok(!view(g,'0').featured)
  assert.ok(!JSON.stringify(g).includes(sheet))
  while(g.phase!=='ended')tick(g,g.deadline)
  assert.equal(view(g,'2').featured.ink,sheet)
  assert.ok(!view(g,'guest').featured)
  const hand={gameId:'sketch',seats:new Map(g.players.map(p=>[p.id,{...p,honors:new Set()}]))}
  const moments=selectMoments(hand,g,g.players)
  assert.equal(moments[0].title,'神来之笔')
  assert.ok(!JSON.stringify(moments).includes(sheet))
})

test('画板以每点三个字符编码，保留边界、笔触和跨帧的连续性',()=>{
  const lines=sheet+point(254,183)+pen(0,0)+point(515,400)+point(-1,-1)
  const points=[]
  assert.equal(visitInk(lines,(...p)=>points.push(p)),true)
  assert.deepEqual(points,[[0,0,19],[254,183,-1],[511,383,0],[0,0,-1]])
  assert.ok(canAppend('',sheet))
  assert.ok(canAppend(sheet,point(128,128)))
  for(const chunk of ['',undefined,null,42,[],{},'~','~A','~AAA','~AAAAx','~ZAAA','~A_AA','~A&&&',point(3,4)]){
    assert.equal(canAppend('',chunk),false)
  }
  assert.equal(canAppend(sheet,'A'.repeat(maxChunk+3)),false)
  assert.equal(canAppend(sheet.repeat(maxStrokes),sheet),false)
  assert.equal(canAppend(sheet+'A'.repeat(maxInk-sheet.length),'AAA'),false)
})

test('2–12 人逐人选词，每次三选一，同一局不重复，选项和谜底不在公共投影中',()=>{
  assert.throws(()=>game(1))
  assert.throws(()=>create([...roster,roster[0]]))
  const g=game(12),seen=new Set()
  for(const p of roster){
    const mine=view(g,p.id)
    assert.equal(mine.turnId,p.id)
    assert.equal(mine.phase,'choose')
    assert.equal(mine.choices.length,3)
    for(const q of mine.choices){
      assert.ok(!seen.has(q.word))
      seen.add(q.word)
    }
    const q=roster.find(player=>player.id!==p.id)
    for(const id of [q.id,'guest',undefined]){
      const v=view(g,id)
      for(const field of ['choices','word','used'])assert.ok(!(field in v))
    }
    play(g,p.id,'choose',{index:2})
    assert.equal(view(g,p.id).word,mine.choices[2].word)
    assert.ok(!('word' in view(g,q.id)))
    assert.equal(view(g,q.id).length,[...g.word].length)
    assert.ok(tick(g,g.deadline))
    assert.equal(view(g,'guest').word,g.word)
    assert.ok(tick(g,g.deadline))
  }
  assert.equal(g.phase,'ended')
  assert.equal(g.deadline,null)
  assert.equal(g.voided,true)
  assert.equal(tick(g,1e9),false)
})

test('拒绝伪造画手、过期轮次、不符合版本或格式的笔迹、重放与越权修改',()=>{
  const g=game()
  assert.throws(()=>play(g,'1','choose',{index:0}))
  for(const index of [null,3,1.5,-1,'0'])assert.throws(()=>play(g,'0','choose',{index}))
  start(g)
  const before=structuredClone(g)
  for(const id of ['1','guest']){
    for(const type of ['ink','clear','undo','finish'])assert.throws(()=>play(g,id,type,{base:1,chunk:sheet}))
  }
  for(const change of [{base:0},{base:2},{base:null},{chunk:sheet+'**'},{chunk:['FAKE']},{round:2}]){
    assert.throws(()=>play(g,'0','ink',{base:1,chunk:sheet,...change}))
  }
  assert.throws(()=>play(g,'0','finish'))
  assert.throws(()=>guess(g,'0'))
  assert.throws(()=>play(g,'0','ink',{base:1,chunk:sheet},g.deadline))
  assert.deepEqual(g,before)
  play(g,'0','ink',{base:1,chunk:'AAA'+sheet})
  assert.equal(g.lastChunk,'AAA'+sheet)
  play(g,'0','undo',{base:2})
  assert.equal(g.ink,sheet+'AAA')
  play(g,'0','clear',{base:3})
  assert.equal(g.rev,4)
  assert.equal(g.ink,'')
  assert.throws(()=>play(g,'0','undo',{base:4}))
  assert.throws(()=>guess(g,'1'))
})

test('错误答案私下提示，不写入快照，防止连续枚举，首答、后答和画手各自计分',()=>{
  const g=game()
  start(g)
  assert.throws(()=>play(g,'1','guess',{text:'私人错误内容'}),/还没猜中/)
  assert.ok(!JSON.stringify(g).includes('私人错误内容'))
  assert.throws(()=>guess(g,'1'),/太快/)
  play(g,'1','guess',{text:'  '+g.word+'！ '},765)
  assert.equal(g.phase,'draw')
  assert.equal(view(g,'2').players[1].solved,true)
  assert.ok(!('word' in view(g,'2')))
  assert.ok(!('word' in view(g,'1')))
  assert.throws(()=>guess(g,'1'))
  assert.throws(()=>play(g,'1','pass'))
  play(g,'2','guess',{text:g.word},770)
  assert.equal(g.phase,'result')
  assert.deepEqual(g.players.map(p=>p.score),[2,3,2])
  play(g,'0','result')
  assert.throws(()=>play(g,'0','result'))
  play(g,'1','result')
  play(g,'2','result')
  assert.equal(g.round,2)
  assert.equal(g.rev,0)
  assert.equal(g.ink,'')
  start(g)
  play(g,'0','pass')
  guess(g,'2')
  assert.deepEqual(g.players.map(p=>p.score),[2,4,5])
  tick(g,g.deadline)
  start(g)
  play(g,'0','pass')
  play(g,'1','pass')
  tick(g,g.deadline)
  assert.equal(g.phase,'ended')
  assert.equal(g.voided,false)
  assert.deepEqual(g.winnerIds,['2'])
  assert.deepEqual(g.players.map(p=>p.hits),[0,1,2])
})

test('选词超时默认第一项，全体确认可提前推进，两人交替猜对可以并列',()=>{
  const g=game(2)
  assert.equal(tick(g,11999),false)
  assert.equal(tick(g,12000),true)
  assert.equal(g.word,g.choices[0].word)
  assert.equal(g.deadline,72000)
  play(g,'0','ink',{base:0,chunk:sheet},13000)
  play(g,'1','guess',{text:g.word},14000)
  assert.equal(g.deadline,22000)
  tick(g,22000)
  start(g)
  guess(g,'0')
  tick(g,g.deadline)
  assert.deepEqual(g.winnerIds,['0','1'])
})

test('示例与词库一致，所有分步笔迹都可传输，常用别名不跨词条冲突',()=>{
  assert.ok(prompts.length>=270)
  const words=new Set()
  for(const {word,aliases} of prompts){
    for(const name of [word,...aliases]){
      const normalized=normalizeGuess(name)
      assert.ok(!words.has(normalized),name)
      words.add(normalized)
    }
  }
  assert.ok(Object.keys(examples).length>=16)
  for(const [word,steps] of Object.entries(examples)){
    assert.ok(prompts.some(p=>p.word===word))
    let ink=''
    for(const chunk of steps){
      assert.ok(canAppend(ink,chunk))
      ink+=chunk
    }
  }
})

test('单人练习先猜预绘示例再画，机器人不猜、不代交，真人画作不计分',()=>{
  const bot={id:'bot',name:'示范',bot:true}
  assert.throws(()=>create([...roster.slice(0,1),bot,bot]))
  const g=create([roster[0],bot])
  assert.equal(g.solo,true)
  const next=()=>sketchAction(view(g,'bot'),'bot')
  act(g,'bot',next())
  const steps=examples[g.word]
  for(let i=0;i<steps.length;i++)act(g,'bot',next())
  assert.equal(g.ink,steps.join(''))
  assert.equal(next(),null)
  const prompt=prompts.find(p=>p.word===g.word)
  play(g,'0','guess',{text:prompt.aliases[0]||g.word})
  play(g,'0','result')
  assert.equal(g.turnId,'0')
  start(g)
  assert.equal(next(),null)
  assert.throws(()=>guess(g,'bot'))
  play(g,'0','finish')
  play(g,'0','result')
  assert.equal(g.phase,'ended')
  assert.deepEqual(g.players.map(p=>p.score),[0,3])
})
