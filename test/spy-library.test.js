import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openSpyLibrary, LibraryError } from '../server/spy-library.js'
import { builtinWords } from '../server/spy-words.js'
import { sqlite } from '../server/sqlite.js'

const a = ['苹果派', '蓝莓派']
const b = ['雪糕棒', '棒棒糖']
const c = ['滑板车', '独轮车']
const host = 'host'

function fixture(t, pickIndex) {
  const library = openSpyLibrary(':memory:', { pickIndex })
  t.after(() => library.close())
  let number = 0
  const pack = (pairs, owner = host) => library.save(owner, { name: '词库' + ++number, pairs }).id
  const draw = (packId, owner = host) => library.draw({ owner, settings: { packId } })
  return { library, pack, draw }
}

test('目录按主题合并计数，只列本人私人库，逐个随机位置覆盖全部 400 对内置词', t => {
  let pos, size
  const { library, pack } = fixture(t, total => {
    assert.equal(total, size)
    return pos
  })
  const id = pack([a, b])
  const catalog = library.catalog(host)
  assert.equal(builtinWords.length, 400)
  assert.deepEqual(catalog.themes, [...new Set(builtinWords.map(w => w.theme))])
  assert.deepEqual(catalog.words.map(row => row.theme), catalog.themes)
  assert.deepEqual(catalog.packs.map(p => ({ ...p })), [{ id, name: '词库1', count: 2 }])
  assert.deepEqual(library.catalog('guest').packs, [])
  assert.equal(catalog.words.reduce((sum, row) => sum + row.count, 0), builtinWords.length)
  assert.doesNotMatch(JSON.stringify(catalog), /苹果派|蓝莓派|雪糕棒|棒棒糖|西瓜|哈密瓜/)
  for (const row of catalog.words) {
    const { theme, count } = row
    const matches = builtinWords.filter(w => w.theme === theme)
    assert.deepEqual({ ...row }, { theme, count: matches.length })
    const expected = new Set(matches.map(w => JSON.stringify([w.a, w.b])))
    size = count
    for (pos = 0; pos < count; pos++) {
      const pair = library.draw({ owner: host, settings: { theme } })
      assert.ok(expected.delete(JSON.stringify(pair)), '抽到错误分类或重复词对')
    }
    assert.equal(expected.size, 0)
  }
})

test('选择私人库只使用该库，非本人或已删除的库不可读写，错误不泄露词对', t => {
  const { library, draw } = fixture(t)
  const input = { name: '同名词库', pairs: [a] }
  const own = library.save(host, input)
  const other = library.save('other', input)
  assert.notEqual(own.id, other.id)
  assert.deepEqual(own, { id: own.id, name: input.name, count: 1 })
  assert.deepEqual(library.draw({
    owner: host,
    settings: { packId: own.id, theme: builtinWords[0].theme },
  }), a)
  const denied = e => e instanceof LibraryError && !/苹果派|蓝莓派|同名词库/.test(e.message)
  assert.throws(() => draw(own.id, 'other'), denied)
  assert.throws(() => library.remove('other', own.id), denied)
  assert.deepEqual(draw(own.id), a)
  assert.equal(library.remove(host, own.id), true)
  assert.throws(() => draw(own.id), denied)
  assert.throws(() => library.remove(host, own.id), denied)
  assert.throws(() => library.remove(host, ''), denied)
  assert.equal(library.catalog(host).packs.length, 0)
  assert.deepEqual(draw(other.id, 'other'), a)
  assert.ok(library.save(host, input).id)
})

test('拒绝空白、超长、控制字符、正反序重复、同词和无效参数，失败时不写入', t => {
  const { library } = fixture(t)
  const invalid = fn => assert.throws(fn, e =>
    e instanceof LibraryError && !/苹果派|蓝莓派|机密/.test(e.message))
  for (const name of ['', '  ', '机密'.repeat(9), '<b>', '机密\u202e', '机密\n', 1]) {
    invalid(() => library.save(host, { name, pairs: [a] }))
  }
  for (const pairs of [
    [], Array(101).fill(a), [a, a], [a, [...a].reverse()], [a, [' 蓝莓派 ', '苹果派']],
    [['机密', '机密']], [['Ｋ', 'k']], [['é', 'e\u0301']], [['机密', '  ']],
    [['机密\u0000', '甲']], [['机密\u200b', '甲']], [['机密', '甲'.repeat(11)]],
    ['机密'], [['单个词']], [['过多', '三个', '词']], [null], [[true, 42]], null,
  ]) invalid(() => library.save(host, { name: '机密', pairs }))
  const params = { owner: host }
  for (const settings of [
    null, [], { theme: null }, { theme: 1 },
    { theme: '未收录主题' }, { packId: null }, { packId: "' OR 1=1 --" },
  ]) invalid(() => library.draw({ ...params, settings }))
  invalid(() => library.draw({ owner: '' }))
  assert.deepEqual(library.catalog(host).packs, [])
})

test('保存按 Unicode 字符计数，库名限本人唯一，库容量 100 对且每人最多 10 库', t => {
  const { library, draw } = fixture(t)
  const name = '🍉'.repeat(16)
  const pairs = Array.from({ length: 100 }, (_, i) => ['词甲' + i, '词乙' + i])
  const large = library.save(host, { name, pairs })
  assert.equal(large.count, 100)
  assert.throws(() => library.save(host, { name: ' ' + name + ' ', pairs: [a] }), /同名/)
  const literal = ["O'Brien", '🍎'.repeat(10)]
  const saved = library.save(host, { name: "Li's", pairs: [literal] })
  assert.deepEqual(draw(saved.id), literal)
  assert.throws(() => library.save(host, { name: "ＬＩ'S", pairs: [b] }), /同名/)
  for (let i = 2; i < 10; i++) library.save(host, { name: '第' + i, pairs: [a] })
  assert.throws(() => library.save(host, { name: '再来', pairs: [a] }), /10/)
  assert.equal(library.catalog(host).packs.length, 10)
  const edit = library.readPack(host, large.id)
  assert.deepEqual(edit.pairs, pairs)
  assert.throws(() => library.save(host, { ...edit, packId: large.id, name: saved.name }), /同名/)
  assert.deepEqual(library.save(host, { ...edit, packId: large.id, pairs: [a] }), { id: large.id, name, count: 1 })
  assert.equal(library.save('other', { name, pairs: [a] }).count, 1)
  library.remove(host, large.id)
  assert.equal(library.save(host, { name, pairs }).count, 100)
})

test('仅主人可按原序读取自定义词对，修改及追加保留库号，旧版本不能覆盖新内容', t => {
  const { library, pack, draw } = fixture(t)
  const id = pack([b, a])
  const first = library.readPack(host, id)
  assert.match(first.revision, /^[0-9a-f]{32}$/)
  assert.deepEqual(first, { id, name: '词库1', pairs: [b, a], revision: first.revision })
  assert.deepEqual(library.readPack(host, id), first)
  assert.ok(!JSON.stringify(library.catalog(host)).includes(first.revision))
  const update = { packId: id, name: '补充版', pairs: [c, [...a].reverse(), b], revision: first.revision }
  const denied = e => e instanceof LibraryError && !/苹果派|蓝莓派|雪糕棒|滑板车/.test(e.message)
  assert.throws(() => library.readPack('guest', id), denied)
  assert.throws(() => library.save('guest', update), denied)
  for (const key of ['', 'builtin', null, true]) assert.throws(() => library.readPack(host, key), denied)
  for (const revision of [undefined, null, 1, id, '0'.repeat(32)]) {
    assert.throws(() => library.save(host, { ...update, revision }), denied)
  }
  assert.throws(() => library.save(host, { ...update, pairs: [a, [...a].reverse()] }), denied)
  assert.deepEqual(library.readPack(host, id), first)
  const saved = library.save(host, update)
  assert.deepEqual(saved, { id, name: update.name, count: 3 })
  assert.ok(update.pairs.map(p => p.join('/')).includes(draw(id).join('/')))
  const second = library.readPack(host, id)
  assert.deepEqual(second.pairs, update.pairs)
  assert.equal(second.name, update.name)
  assert.notEqual(second.revision, first.revision)
  assert.throws(() => library.save(host, { ...update, pairs: [b] }), /版本/)
  assert.deepEqual(library.readPack(host, id), second)
  // Reverting to old contents must not revive an old editor's write token.
  library.save(host, { ...first, packId: id, revision: second.revision })
  assert.notEqual(library.readPack(host, id).revision, first.revision)
  assert.throws(() => library.save(host, update), /版本/)
  library.remove(host, id)
  assert.throws(() => library.readPack(host, id), denied)
  assert.throws(() => library.save(host, update), denied)
  assert.deepEqual(library.catalog(host).packs, [])
})

test('无版本的旧词库在主人读取时生成版本，重开后继续生效', t => {
  const dir = mkdtempSync(join(tmpdir(), 'pgj-spy-legacy-'))
  const file = join(dir, 'words.sqlite')
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 3 }))
  const initial = openSpyLibrary(file)
  const { id } = initial.save(host, { name: '旧库', pairs: [c, b, a] })
  initial.close()
  const db = sqlite(file)
  try {
    db.run('UPDATE spy_packs SET revision=NULL WHERE id=?', [id])
  } finally {
    db.close()
  }
  const update = { name: '旧库', packId: id, pairs: [a] }
  const old = openSpyLibrary(file)
  let edit
  try {
    assert.throws(() => old.save(host, { ...update, revision: null }), /版本/)
    assert.throws(() => old.readPack('guest', id), LibraryError)
    edit = old.readPack(host, id)
    assert.deepEqual(edit.pairs, [c, b, a])
    assert.match(edit.revision, /^[0-9a-f]{32}$/)
  } finally {
    old.close()
  }
  const reopened = openSpyLibrary(file)
  try {
    assert.deepEqual(reopened.readPack(host, id), edit)
    assert.equal(reopened.save(host, { ...update, revision: edit.revision }).id, id)
    assert.deepEqual(reopened.readPack(host, id).pairs, [a])
  } finally {
    reopened.close()
  }
})

test('全库、主题和自定义库均忽略旧版 level 字段，连续开局允许重复', t => {
  let expected, index
  const { library, pack } = fixture(t, total => {
    assert.equal(total, expected.length)
    return index
  })
  const packId = pack([a, b])
  for (const filter of [{}, { theme:'城市出行' }, { packId }]) {
    expected = filter.packId ? [a, b] : builtinWords
      .filter(w => !filter.theme || w.theme === filter.theme)
      .map(w => [w.a, w.b])
    for (const level of [undefined, 0, 1, 2, 3, 4, 1.5, '2', false, null, [], { theme: '其他' }]) {
      for (index of [0, 0, expected.length - 1, Math.floor(expected.length / 2)]) {
        assert.deepEqual(library.draw({ owner: host, settings: { ...filter, level } }), expected[index])
      }
    }
  }
  assert.throws(() => library.draw({ owner: 'guest', settings: { packId, level: 2 } }), LibraryError)
})

test('自定义词库同样可以连续抽取同一对，追加、换序后按新范围抽取', t => {
  const positions = [1,1,1,0,2,2]
  const sizes = []
  const { library, draw, pack } = fixture(t, total => {
    sizes.push(total)
    return positions.shift()
  })
  const packId = pack([a,b])
  assert.deepEqual([draw(packId), draw(packId), draw(packId), draw(packId)], [b,b,b,a])
  const loaded = library.readPack(host, packId)
  library.save(host, { ...loaded, packId, pairs:[b,a,c] })
  assert.deepEqual([draw(packId), draw(packId)], [c,c])
  assert.deepEqual(sizes, [2,2,2,2,3,3])
})

test('升级内置库不影响已有的自定义词对和修订版本，旧历史既不影响抽词也不再写入', t => {
  const dir = mkdtempSync(join(tmpdir(), 'pgj-spy-upgrade-'))
  const file = join(dir, 'words.sqlite')
  t.after(() => rmSync(dir, { recursive:true, force:true, maxRetries:3 }))
  const old = openSpyLibrary(file)
  const { id } = old.save(host, {name:'常用组合', pairs:[a,b]})
  const before = old.readPack(host, id)
  old.close()
  const db = sqlite(file)
  try {
    db.exec(`UPDATE spy_packs SET revision='legacy' WHERE id='';
      DELETE FROM spy_words WHERE pack_id='';
      CREATE TABLE spy_seen(seq INTEGER PRIMARY KEY AUTOINCREMENT, pair_key TEXT, scope TEXT);
      CREATE TABLE spy_rooms(scope TEXT PRIMARY KEY, active_at INTEGER);
      INSERT INTO spy_rooms VALUES('old',100);
      INSERT INTO spy_seen(pair_key, scope)
        SELECT w.pair_key,p.owner FROM spy_words w JOIN spy_packs p ON p.id=w.pack_id ORDER BY w.rowid LIMIT 1;`)
  } finally { db.close() }
  const library = openSpyLibrary(file, { pickIndex: () => 0 })
  try {
    assert.equal(library.catalog(host).words.reduce((n,w) => n+w.count, 0), builtinWords.length)
    assert.deepEqual(library.readPack(host,id), before)
    for (let n=0; n<3; n++) assert.deepEqual(library.draw({owner:host, settings:{packId:id}}), a)
  } finally { library.close() }
  const verified = sqlite(file)
  try {
    assert.equal(verified.get('SELECT count(*) AS n FROM spy_seen', []).n, 1)
    assert.equal(verified.get('SELECT active_at FROM spy_rooms', []).active_at, 100)
  } finally { verified.close() }
})
