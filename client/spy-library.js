import { ink, muted, white, yellow } from './draw.js'

const violet = '#51358f'
const lilac = '#ede7ff'
const red = '#ac3549'
const mint = '#c7f4e1'
const perPage = 4
const canonical = text => text.normalize('NFKC').toLowerCase()
const invalid = /[<>\p{Cc}\p{Cs}\p{Cf}\p{Zl}\p{Zp}]/u

// dialogs.js clips the scrolled canvas below its pinned tabs. Match the hit
// rectangles to that clip so a hidden option cannot intercept a tab press.
function bodyHit(ui, s, label, x, y, w, h, fn) {
  const top = Math.max(y, 106 + (s.modalScroll || 0))
  if (top < y + h) ui.hit(label, x, top, w, y + h - top, fn)
}

function changePage(s, a, page) {
  s.modal.page = page
  s.modalScroll = 0
  a.refresh()
}

function tabs(ui, s, a, w, draft, practice) {
  const { box, text, hit, icon } = ui
  if (s.offline) {
    box(18, 61, w - 36, 40, 12, lilac, null)
    text('单机词库 · 内置主题', w / 2, 81, 14, violet, 700, 'center')
    return
  }
  if ((typeof ENABLE_SPY_PRACTICE === 'undefined' || ENABLE_SPY_PRACTICE) && practice) {
    box(18, 61, w - 36, 40, 12, lilac, null)
    text('自定义词库没有机器人线索，仅限真人房', w / 2, 81, w < 330 ? 12 : 13, violet, 700, 'center')
    return
  }
  const half = (w - 36) / 2
  box(18, 61, w - 36, 40, 13, '#ebe8df', null)
  for (const [i, label] of ['内置词库', '我的词库'].entries()) {
    const x = 18 + i * half
    const selected = draft.custom === !!i
    if (selected) box(x + 2, 63, half - 4, 36, 11, violet, null)
    icon(i ? 'pencil' : 'spark', x + half / 2 - 34, 81, 17, selected ? yellow : ink)
    text(label, x + half / 2 + 11, 81, 15, selected ? white : ink, 800, 'center')
    hit(label, x, 59, half, 44, () => {
      draft.custom = !!i
      changePage(s, a, null)
    })
  }
}

function apply(ui, a, w, height, selection, enabled) {
  ui.button('应用词库', 18, height - 63, w - 36, 43,
    () => a.send({ type: 'spySettings', ...selection }), yellow, { disabled: !enabled })
}

function builtin(ui, s, a, w, draft) {
  const { themes, words } = s.library
  const { theme } = draft
  const count = topic => words.reduce((sum, row) =>
    !topic || row.theme === topic ? sum + row.count : sum, 0)
  const available = count(theme)
  const width = (w - 52) / 3
  const end = 146 + Math.ceil((themes.length + 1) / 3) * 64
  const height = end + 126
  const { text, box } = ui
  return { height, draw() {
    text('选择主题', 19, 125, 16, ink, 800)
    text('每局随机抽一对', w - 19, 125, 12, muted, 500, 'right')
    for (const [i, t] of ['', ...themes].entries()) {
      const x = 18 + i % 3 * (width + 8)
      const y = 146 + Math.floor(i / 3) * 64
      const selected = theme === t
      const label = t || '全部主题'
      box(x, y, width, 56, 13, selected ? violet : white, selected ? violet : '#ded9d0', 1.4)
      text(label, x + width / 2, y + 18, 15, selected ? white : ink, 800, 'center', width - 8)
      text(count(t) + ' 对', x + width / 2, y + 39, 12, selected ? '#e5dcff' : muted, 600, 'center')
      bodyHit(ui, s, label, x, y, width, 56, () => { draft.theme = t; a.refresh() })
    }
    box(18, end + 3, w - 36, 46, 13, available ? mint : '#ffe2db', null)
    text(theme || '全库随机', 31, end + 26, 14, ink, 700, 'left', w - 155)
    text(available ? '可用 ' + available + ' 对' : '暂无词对', w - 30, end + 26, 15,
      available ? '#09624b' : red, 900, 'right')
    apply(ui, a, w, height, { theme, packId: '' }, available > 0)
  }}
}

function empty(ui, w) {
  const { box, text, icon } = ui
  const cx = w / 2
  box(18, 168, w - 36, 179, 17, lilac, null)
  box(cx - 35, 196, 47, 57, 8, yellow, ink, 1.7, 2)
  text('词', cx - 16, 224, 17, ink, 800, 'center')
  box(cx - 5, 187, 43, 58, 8, white, ink, 1.7, 2)
  text('库', cx + 16, 216, 21, violet, 900, 'center')
  icon('spark', cx - 54, 205, 19, white)
  icon('spark', cx + 57, 235, 15, yellow)
  text('还没有自己的词库', cx, 281, 17, ink, 800, 'center')
  text('把朋友间熟悉的梗写成词对吧', cx, 311, 13, violet, 600, 'center')
}

function packsPanel(ui, s, a, w, draft) {
  const { packs } = s.library
  const { text, box, dot, icon } = ui
  const chosen = packs.find(p => p.id === draft.packId)
  const pages = Math.ceil(packs.length / perPage)
  const page = Math.max(0, Math.min(draft.index, pages - 1))
  const rows = packs.slice(page * perPage, (page + 1) * perPage)
  const bottom = 166 + (pages > 1 ? perPage : rows.length) * 59
  const height = !packs.length ? 372 : bottom + (pages > 1 ? 143 : 104)
  return { height, draw() {
    text('已保存 ' + packs.length + ' / 10', 19, 134, 14, ink, 800)
    const full = packs.length >= 10
    box(w - 128, 115, 110, 38, 12, full ? '#e8e5dd' : yellow, full ? null : ink, 1.6, full ? 0 : 2)
    if (!full) {
      icon('plus', w - 111, 134, 17)
      bodyHit(ui, s, '新建词库', w - 128, 112, 110, 44, () => {
        s.modal.form ??= { name: '', text: '' }
        changePage(s, a, 'editor')
      })
    }
    text(full ? '词库已满' : '新建词库', w - (full ? 73 : 64), 134, 14, full ? muted : ink, 800, 'center')
    if (!packs.length) return empty(ui, w)
    for (const [i, pack] of rows.entries()) {
      const y = 166 + i * 59
      const active = s.room.spySettings.packId === pack.id
      const selected = pack.id === draft.packId
      box(18, y, w - 36, 52, 12, selected ? lilac : white, selected ? violet : '#ded9d0', 1.5)
      dot(37, y + 26, 9, selected ? violet : white, selected ? violet : '#bcb7ca', 1.5)
      if (selected) icon('check', 37, y + 26, 14, white)
      text(pack.name, 55, y + 16, 15, ink, 800, 'left', w - 136)
      text(pack.count + ' 对', 55, y + 36, 12, muted, 600)
      bodyHit(ui, s, '选择词库 ' + pack.name, 18, y, w - 36 - 58, 52, () => {
        draft.packId = pack.id
        a.refresh()
      })
      text(active ? '使用中' : '删除', w - 47, y + 26, 13, active ? violet : red, 700, 'center')
      if (!active) bodyHit(ui, s, '删除词库 ' + pack.name, w - 76, y, 58, 52, () => {
        s.modal.deleting = pack.id
        changePage(s, a, 'delete')
      })
    }
    if (pages > 1) {
      text((page + 1) + ' / ' + pages, w / 2, bottom + 17, 13, muted, 700, 'center')
      for (const step of [-1, 1]) {
        const x = w / 2 + step * 60
        const enabled = page + step >= 0 && page + step < pages
        box(x - 17, bottom + 2, 34, 30, 9, enabled ? lilac : '#f0eee8', null)
        icon(step < 0 ? 'back' : 'arrow', x, bottom + 17, 17, enabled ? violet : '#aba6b1')
        if (enabled) bodyHit(ui, s, step < 0 ? '上一页词库' : '下一页词库', x - 22, bottom - 3, 44, 40, () => {
          draft.index = page + step
          changePage(s, a, null)
        })
      }
    }
    if (chosen) {
      const y = height - 87
      text('已选 · ' + chosen.name, 19, y, 13, violet, 700, 'left', w - 138)
      box(w - 117, y - 17, 99, 34, 11, lilac, null)
      icon('pencil', w - 100, y, 16, violet)
      text('编辑词库', w - 58, y, 14, violet, 800, 'center')
      bodyHit(ui, s, '编辑词库', w - 117, y - 18, 99, 39,
        () => a.send({ type: 'spyRead', packId: chosen.id }))
    } else text('请选择要使用的词库', w / 2, height - 87, 13, muted, 700, 'center')
    apply(ui, a, w, height, { theme: '', packId: draft.packId }, chosen?.count > 0)
  }}
}

function parseWords(source) {
  const pairs = [], seen = new Map()
  const lines = source.split(/\r\n?|\n/)
  for (const [i, line] of lines.entries()) {
    const row = line.trim()
    if (!row) continue
    const pair = row.normalize().split(/\s*[,，/／]\s*|\s+/u)
    const prefix = '第 ' + (i + 1) + ' 行'
    if (pair.length !== 2 || pair.some(word => !word)) return { error: prefix + '请填写两个词' }
    if (pair.some(word => [...word].length > 10)) return { error: prefix + '每个词最多 10 字' }
    if (pair.some(word => invalid.test(word))) return { error: prefix + '含有无效字符' }
    const keys = pair.map(canonical).sort()
    if (keys[0] === keys[1]) return { error: prefix + '两个词不能一样' }
    const key = JSON.stringify(keys)
    if (seen.has(key)) return { error: prefix + '与第 ' + seen.get(key) + ' 行重复' }
    seen.set(key, i + 1)
    pairs.push(pair)
    if (pairs.length > 100) return { error: '每个词库最多 100 对' }
  }
  return { pairs }
}

function editorPanel(ui, s, a, w, platform) {
  const m = s.modal
  const form = m.form
  const name = form.name.trim().normalize()
  const { pairs, error } = parseWords(form.text)
  const warning = [...name].length > 16 ? '库名最多 16 字' : invalid.test(name) ? '库名含有无效字符' :
    s.library.packs.some(p => p.id !== form.packId && canonical(p.name) === canonical(name)) ? '库名重复，请换一个' : error
  const valid = !!name && !warning && !!pairs?.length
  const { text, box, button, icon, hit } = ui
  function edit(field, opts) {
    platform.input({ ...opts, value: form[field] }, value => {
      if (s.modal !== m || m.page !== 'editor' || m.form !== form) return
      form[field] = value
      a.refresh()
    })
  }
  return { title: form.packId ? '编辑词库' : '新建词库', height: 467, draw() {
    text('词库名', 19, 73, 15, ink, 800)
    text('1–16 字', w - 19, 73, 12, muted, 500, 'right')
    box(18, 90, w - 36, 45, 12, white, '#c8c2d6', 1.5)
    text(name || '输入词库名', 29, 112, 15, name ? ink : muted, 600, 'left', w - 90)
    icon('pencil', w - 39, 112, 17, violet)
    hit('输入词库名', 18, 90, w - 36, 45,
      () => edit('name', { title: '输入词库名', maxLength: 16, placeholder: '例如 周末聚会' }))
    text('词对', 19, 161, 15, ink, 800)
    text((pairs?.length || 0) + ' / 100 对', w - 19, 161, 12, muted, 600, 'right')
    text('每行一对，用空格、逗号或斜杠分隔', 19, 185, 13, muted, 500)
    text('每个词 1–10 字，可一次粘贴多行', 19, 205, 13, muted, 500)
    box(18, 224, w - 36, 129, 13, white, error ? red : '#c8c2d6', 1.5)
    const preview = form.text.trim().split(/\r\n?|\n/).filter(row => row.trim())
    const rows = preview.length ? preview : ['西瓜 哈密瓜', '电影，电视剧', '公交车 / 地铁']
    for (const [i, row] of rows.slice(0, 3).entries()) {
      text(row, 31, 243 + i * 24, 14, preview.length ? ink : muted, 500, 'left', w - 62)
    }
    box(22, 310, w - 44, 39, 10, lilac, null)
    icon('pencil', 41, 330, 16, violet)
    text(preview.length ? '点此编辑全部词对' : '点此输入或粘贴词对', 56, 330, 14, violet, 700)
    hit('输入词对', 18, 224, w - 36, 129, () => edit('text', {
      title: '输入词对', multiline: true, maxLength: 4096, placeholder: '西瓜 哈密瓜\n电影，电视剧\n公交车 / 地铁',
    }))
    const active = form.packId && form.packId === s.room.spySettings.packId
    const hint = warning || (!name ? '请填写词库名' : !pairs?.length ? '请至少填写一对词' :
      active ? '保存会更新本房词库，玩家需重新准备' : '保存后可在「我的词库」中选用')
    text(hint, w / 2, 379, 13, warning ? red : muted, 700, 'center', w - 36)
    const bw = (w - 48) / 2
    button('返回词库', 18, 404, bw, 42, () => {
      if (form.packId) m.form = null
      changePage(s, a, null)
    }, white, { size: 15 })
    button('保存词库', 30 + bw, 404, bw, 42, () => {
      if (!valid) return
      const update = form.packId ? { packId: form.packId, revision: form.revision } : {}
      a.send({ type: 'spySave', name, pairs, ...update })
    }, yellow, { disabled: !valid, size: 15 })
  }}
}

function removePanel(ui, s, a, w) {
  const pack = s.library.packs.find(p => p.id === s.modal.deleting)
  const allowed = pack && pack.id !== s.room.spySettings.packId
  const bw = (w - 48) / 2
  return { title: '删除词库？', height: 253, draw() {
    ui.box(18, 67, w - 36, 67, 13, '#ffe6de', null)
    ui.text(pack?.name || '词库已不存在', w / 2, 88, w < 315 ? 14 : 16, ink, 800, 'center', w - 51)
    if (pack) ui.text(pack.count + ' 对', w / 2, 113, 13, muted, 700, 'center')
    ui.text(allowed ? '删除后无法恢复' : '请返回词库列表', w / 2, 158, 14, red, 700, 'center')
    ui.button('取消', 18, 190, bw, 42, () => changePage(s, a, null), white, { size: 15 })
    ui.button('确认删除', 30 + bw, 190, bw, 42, () => {
      if (allowed) a.send({ type: 'spyRemove', packId: pack.id })
    }, '#ffb5a8', { disabled: !allowed, size: 15 })
  }}
}

export function spyLibraryPanel(ui, s, a, w, platform) {
  const { modal, room, library } = s
  if (modal?.type !== 'spyLibrary') return null
  const title = '词库设置'
  const host = room?.gameId === 'spy' && !room.game && !!s.session && room.hostId === s.session.id
  if (!host || !library) return { title, height: 192, draw() {
    ui.text(host ? '正在读取词库…' : '请由房主在等待区设置词库', w / 2, 88, 14, muted, 600, 'center')
    ui.button(host ? '重新加载' : '返回房间', 18, 128, w - 36, 43,
      host ? () => a.send({ type: 'spyCatalog' }) : a.close)
  }}
  const practice = s.offline || (typeof ENABLE_SPY_PRACTICE === 'undefined' || ENABLE_SPY_PRACTICE) && room.spyPractice
  if (!modal.draft) {
    const { theme, packId } = room.spySettings
    const edit = !practice && modal.arg?.edit
    const chosen = edit?.id || modal.arg?.saved || packId
    const index = practice ? -1 : library.packs.findIndex(p => p.id === chosen)
    modal.draft = { theme, packId: chosen, custom: !practice && (index >= 0 || !!modal.arg?.removed),
      index: Math.max(0, Math.floor(index / perPage)) }
    if (edit) {
      modal.page = 'editor'
      modal.form = { packId: edit.id, revision: edit.revision, name: edit.name,
        text: edit.pairs.map(pair => pair.join(' ')).join('\n') }
      modal.arg = null
    }
  }
  const draft = modal.draft
  if (!practice && modal.page === 'editor') return editorPanel(ui, s, a, w, platform)
  if (!practice && modal.page === 'delete') return removePanel(ui, s, a, w)
  const body = draft.custom && !practice ? packsPanel(ui, s, a, w, draft) : builtin(ui, s, a, w, draft)
  return { title, ...body, tabs: () => tabs(ui, s, a, w, draft, practice) }
}
