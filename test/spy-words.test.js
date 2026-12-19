import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { builtinWords, groups } from '../server/spy-words.js'
import { WORD_PAIRS } from '../server/games/spy.js'
import { spyClues } from '../server/bots/spy-clues.js'

test('扩容后保留原 135 对及分类，全部词语唯一且有对应的陪练线索', () => {
  const pairs = builtinWords.map(({ a, b }) => [a, b])
  assert.ok(pairs.length >= 400)
  const original = JSON.stringify(builtinWords.slice(0,135))
  assert.equal(createHash('sha256').update(original).digest('hex'),
    '8f134b422af946c941451e53bd4f8d86b701c11bff226a2bde4cc9cd940710a6')
  assert.deepEqual(WORD_PAIRS, pairs)
  assert.equal(new Set(pairs.flat().map(w=>w.normalize('NFKC').toLowerCase())).size, 2*pairs.length)
  for (const row of groups) {
    assert.equal(row.length, 6)
    assert.equal(row[2].split(' ').length, 2)
    assert.ok(row[2].split(' ').every(word => word && [...word].length<=10))
  }
  assert.deepEqual(pairs.flat(), [...spyClues.keys()])
  for (const [a, b] of pairs) {
    const left = spyClues.get(a), right = spyClues.get(b)
    assert.deepEqual(left.shared, right.shared, a + ' / ' + b)
    assert.notDeepEqual(left.details, right.details, a + ' / ' + b)
  }
})

test('内置词覆盖八个主题，各主题总数与词库清单一致', () => {
  const counts = new Map()
  for (const { theme } of builtinWords) {
    assert.match(theme, /^[\p{Script=Han}]{2,4}$/u)
    counts.set(theme, (counts.get(theme) ?? 0) + 1)
  }
  assert.deepEqual(Object.fromEntries(counts), {
    蔬菜瓜果:45, 美食饮品:70, 日常用品:59, 家居数码:53,
    文体娱乐:36, 城市出行:34, 自然万象:49, 动物世界:54,
  })
})
