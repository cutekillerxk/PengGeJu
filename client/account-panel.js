import { ink, muted, white, yellow } from './draw.js'
import { growthPanel } from './wardrobe.js'

const pageSize = 4
const green = '#08735b'
const berry = '#b0354e'
const signed = n => n > 0 ? '+' + n : String(n)
const scoreColor = n => n > 0 ? green : n < 0 ? berry : muted
const digits = value => String(value).padStart(2, '0')
const rate = (played, won) => played ? Math.round(won * 1000 / played) / 10 + '%' : '—'

// These flags also remove the corresponding copy from single-game releases.
const modes = (typeof ENABLE_PRACTICE==='undefined'||ENABLE_PRACTICE) ? [
  { label: '真人局', icon: 'people', note: '这里只统计全部由真人参与的对局' },
  { label: '陪练局', icon: 'robot', note: '有机器人参与的对局都计入陪练局' },
] : []
const netScore = typeof ENABLE_POKER === 'undefined' || ENABLE_POKER
  ? { id: 'poker', metric: '正收益率', note: '单局净收益大于 0 才计为胜场' } : null
const practiceGame = game => game.practiceSize ?? game.id !== 'spy'
const positiveWins = game => game.id === netScore?.id

function dateLabel(at) {
  const d = new Date(at)
  return d.getFullYear() + '/' + digits(d.getMonth() + 1) + '/' + digits(d.getDate()) +
    '  ' + digits(d.getHours()) + ':' + digits(d.getMinutes())
}

function trophy(ui, x, y) {
  const { box, line, icon } = ui
  for (const side of [-1, 1]) {
    line([x + side * 11, y - 9, x + side * 19, y - 9,
      x + side * 17, y, x + side * 9, y + 3], ink, 2.5)
  }
  box(x - 3, y + 5, 6, 11, 2, '#ffb62f', ink, 1.8)
  box(x - 11, y + 13, 22, 6, 3, '#fc9351', ink, 1.8)
  line([x - 14, y - 12, x + 14, y - 12, x + 11, y + 2, x + 6, y + 8,
    x - 6, y + 8, x - 11, y + 2], ink, 2, yellow)
  box(x - 16, y - 16, 32, 6, 3, '#fff9cb', ink, 1.8)
  icon('spark', x, y - 2, 12, white)
  icon('spark', x - 24, y + 11, 10, white)
  icon('spark', x + 24, y - 16, 12, '#ff9aa4')
}

function overview(ui, w, top, account, played, won) {
  const { box, line, text, avatar } = ui
  box(17, top, w - 34, 101, 16, '#ffdf84', ink, 1.8, 2)
  avatar(account.avatar, 51, top + 31, 44)
  const nameSize = Math.min(17, Math.floor((w - 164) / [...account.name].length))
  text(account.name, 82, top + 21, nameSize, ink, 800, 'left', w - 162)
  text('UID  ' + account.uid, 82, top + 42, 12, '#65502e', 600)
  trophy(ui, w - 52, top + 31)
  line([29, top + 61, w - 29, top + 61], '#e5bd5a', 1)
  line([w / 2, top + 70, w / 2, top + 92], '#deb451', 1.3)
  for (const [i, n] of [played, won].entries()) {
    const x = i ? w / 2 + 13 : 31
    const end = i ? w - 31 : w / 2 - 13
    text(i ? '胜场' : '总局数', x, top + 81, 13, '#604821', 700)
    const space = end - x - (i ? 31 : 44)
    text(n, end, top + 81, Math.min(22, space * 1.7 / String(n).length), ink, 900, 'right')
  }
}

function gameRow(ui, w, y, { game, played, won, score }) {
  const { box, text, art } = ui
  const x = 65
  box(19, y - 18, 36, 36, 10, game.tagColor || game.color, null)
  art(game.id, 19, y - 18, 36, 36, 10)
  box(19, y - 18, 36, 36, 10, null, '#1519331f', 1)
  text(game.title, x, y - 9, 15, ink, 800)
  const amount = signed(score)
  text(amount, w - 20, y - 9, Math.min(17, (w - 165) * 1.65 / amount.length),
    scoreColor(score), 800, 'right')
  const metric = positiveWins(game) ? netScore.metric : '胜率'
  const summary = played + ' 局  ·  ' + won + ' 胜  ·  ' + metric + ' ' + rate(played, won)
  text(summary, x, y + 11, w < 320 ? 12 : 13, muted, 500, 'left', w - x - 16)
}

function recentRow(ui, w, y, game, entry) {
  const { box, text, dot } = ui
  const narrow = w < 325
  const { change } = entry
  const won = positiveWins(game) ? change > 0 : entry.won
  const draw = positiveWins(game) && change === 0
  // A zero win credit includes both a loss and an all-table tie.
  const noWin = (typeof ENABLE_TIANJI === 'undefined' || ENABLE_TIANJI) && game.id === 'tianji' && change === 0
  const neutral = draw || noWin
  const badge = narrow ? 88 : 100
  dot(23, y, 4, game.color)
  text(game.title, 33, y, narrow ? 12 : 13, ink, 700)
  box(badge, y - 10, 23, 20, 7, won ? '#c6f3db' : neutral ? '#e3e8f1' : '#ffe0da', null)
  text(won ? '胜' : draw ? '平' : noWin ? '未胜' : '负', badge + 11.5, y, noWin ? 10 : 12,
    won ? green : neutral ? muted : berry, 800, 'center')
  const amount = signed(change)
  const compact = narrow || amount.length > 6
  text(dateLabel(entry.at), badge + 30, y, compact ? 10 : 11, muted, 500)
  const space = w - badge - (compact ? 136 : 147)
  text(amount, w - 19, y, Math.min(15, space * 1.65 / amount.length), scoreColor(change), 800, 'right')
}

function recentHeader(ui, w, y, pages, page, s, a, clipTop) {
  ui.text('最近对局', 19, y, 16, ink, 800)
  if (pages < 2) return
  ui.text((page + 1) + ' / ' + pages, w - 82, y, 12, muted, 700, 'center')
  for (const offset of [-1, 1]) {
    const x = w - 82 + 46 * offset
    const next = page + offset
    const enabled = next >= 0 && next < pages
    ui.box(x - 16, y - 14, 32, 28, 10, enabled ? white : '#f2eee4', '#dedacf', 1)
    ui.icon(offset > 0 ? 'arrow' : 'back', x, y, 16, enabled ? ink : '#ada99e')
    // The dialog clips scrolled pixels, but a Canvas hit target needs the same
    // treatment or an off-screen page arrow can intercept a pinned mode tab.
    const top = Math.max(y - 19, clipTop)
    if (enabled && top < y + 19) ui.hit(offset > 0 ? '下一页' : '上一页', x - 20, top, 40, y + 19 - top, () => {
      s.modal.page = next
      a.refresh()
    })
  }
}

export function accountPanel(ui, s, a, w) {
  if (s.modal?.type === 'growth') return growthPanel(ui,s,a,w)
  if (s.modal?.type !== 'stats') return null
  const { account, modal } = s
  const { text, box, hit, line, button } = ui
  const title = '我的战绩'
  if (!account) return { title, height: 205, draw() {
    text('战绩暂未同步，请稍后再查看', w / 2, 94, 14, muted, 500, 'center')
    button('返回资料', 18, 141, w - 36, 42, a.close)
  }}
  const split = modes.length > 0 && s.games.some(practiceGame)
  const practice = split && modal.mode === 'practice'
  const mode = practice ? 'practice' : 'friends'
  const games = practice ? s.games.filter(practiceGame) : s.games
  const enabled = new Map(games.map(game => [game.id, game]))
  const rows = games.map(game => {
    const record = account.stats?.find(row => row.mode === mode && row.gameId === game.id)
    return { game, played: record?.played ?? 0, won: record?.won ?? 0, score: record?.score ?? 0 }
  })
  const played = rows.reduce((n, row) => n + row.played, 0)
  const won = rows.reduce((n, row) => n + row.won, 0)
  const recent = (account.recent || []).filter(row => row.mode === mode && enabled.has(row.gameId))
    .sort((p, q) => q.at - p.at)
  const pages = Math.ceil(recent.length / pageSize)
  const page = Math.max(0, Math.min(modal.page || 0, pages - 1))
  const top = split ? 112 : 62
  const table = top + (split ? 151 : 127)
  const end = table + 15 + rows.length * 52
  const explain = games.find(positiveWins)
  const latest = end + (explain ? 45 : 22)
  const height = latest + 94 + (pages ? Math.min(recent.length, pageSize) * 36 : 68)
  return { title, height, tabs: split ? () => {
    const half = (w - 36) / 2
    box(18, 61, w - 36, 40, 13, '#ebe8df', null)
    for (const [i, { label, icon }] of modes.entries()) {
      const x = 18 + half * i
      const chosen = practice === !!i
      if (chosen) box(x + 2, 63, half - 4, 36, 11, ink, null)
      ui.icon(icon, x + half / 2 - 28, 81, 17, chosen ? yellow : muted)
      text(label, x + half / 2 + 10, 81, 15, chosen ? white : ink, 800, 'center')
      hit(label, x, 59, half, 44, () => {
        modal.mode = i ? 'practice' : 'friends'
        modal.page = 0
        s.modalScroll = 0
        a.refresh()
      })
    }
  } : null, draw() {
    overview(ui, w, top, account, played, won)
    if (split) text(modes[Number(practice)].note, w / 2, top + 123, 12, muted, 500, 'center')
    text('各游戏战绩', 19, table, 16, ink, 800)
    text('累计分', w - 20, table, 12, muted, 600, 'right')
    rows.forEach((row, i) => {
      const y = table + 41 + i * 52
      gameRow(ui, w, y, row)
      if (i < rows.length - 1) line([65, y + 26, w - 18, y + 26], '#e7e3da', 1)
    })
    if (explain) text(explain.title + netScore.note, 19, end + 11, 12, muted, 500)
    recentHeader(ui, w, latest, pages, page, s, a, split ? (s.modalScroll || 0) + 106 : 0)
    if (pages) {
      recent.slice(page * pageSize, (page + 1) * pageSize).forEach((entry, i) => {
        const y = latest + 38 + i * 36
        recentRow(ui, w, y, enabled.get(entry.gameId), entry)
      })
    } else {
      box(18, latest + 20, w - 36, 59, 13, '#f1eee6', null)
      text(played ? '最近没有对局记录' : '还没有战绩', w / 2, latest + 39, 14, ink, 700, 'center')
      text('完成一局后，就能在这里回顾成绩', w / 2, latest + 60, 12, muted, 500, 'center')
    }
    button('返回资料', 18, height - 63, w - 36, 42, a.close, yellow)
  }}
}
