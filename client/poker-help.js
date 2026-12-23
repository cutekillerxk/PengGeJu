import { ink, muted, white, yellow } from './draw.js'
import { pokerCard } from './poker.js'

const felt = '#105d50'
const mint = '#abebd4'
const gold = '#ffdf78'
const tabs = ['玩法说明', '牌型大小']
const fullHouse = ['8c', '8d', '8s', '4h', '4c']

// Keep examples in the same rank/suit notation as the dealer and evaluator.
export const pokerHands = [
  ['皇家同花顺', '同花色的 10 到 A', ['As', 'Ks', 'Qs', 'Js', 'Ts']],
  ['同花顺', '同花色的五张连号', ['9h', '8h', '7h', '6h', '5h']],
  ['四条', '四张点数相同', ['Qc', 'Qd', 'Qs', 'Qh', '4c']],
  ['葫芦', '三条加一对，先比三条', fullHouse],
  ['同花', '五张花色相同', ['Ad', 'Jd', '9d', '6d', '3d']],
  ['顺子', '五张连号，比最高点', ['Ac', '2d', '3h', '4s', '5d']],
  ['三条', '三张点数相同', ['7s', '7h', '7d', 'Kc', '3h']],
  ['两对', '先比大对，再比小对', ['Kd', 'Ks', '4c', '4h', '8d']],
  ['一对', '两张点数相同', ['Tc', 'Th', 'Ad', '8s', '6d']],
  ['高牌', '没凑成以上牌型', ['As', 'Jh', '8s', '7d', '3h']],
]

const guide = [
  ['筹码', '首次上桌有 1000 娱乐分，每手输赢带到下一手。本桌输光后可补 1000 分，仅限一次。机器人首次输光自动补码，再输光就观战。'],
  ['借入', '输光后，可在两手之间向在线好友申请借筹码。对方同意才到账，出借人至少留 1 分。每次只能借一笔，筹码够时可手动还清。借还不计输赢，补码也不抵消亏损。'],
  ['盲注', '庄家轮换。房主可在等待区设置小盲和大盲，默认 10/20，也可选 50/100 或 100/200。筹码不足时只投剩余筹码。'],
  ['发牌', '每人拿 2 张手牌。公共牌分三次发，翻牌 3 张、转牌和河牌各 1 张。每次发牌后行动一轮。'],
  ['行动', '无需补分时可过牌，跟注就是补齐差额。下注或加注时选本轮总额。全下押上剩余筹码，弃牌退出本局。'],
  ['亮牌', '点头像下方的「亮牌」，可公开自己的一张底牌，每手限一次，弃牌后和结算时也可以。亮牌会播报「警告一次」，不扣分。亮出的牌全桌可见，不能收回。盖住手牌只影响自己的屏幕。'],
  ['全下', '只争自己投入能覆盖的部分，多出的筹码另算边池。跟注 100 分后可争 400 分，保本约需 25% 胜率。这是跟注成本，不预测你的牌力。'],
  ['开牌', '全下且无人需要再下注时，可先摊开自己的两张底牌。留在局中的人都能开下一轮公共牌，首次开牌时全员摊牌。河牌可点开或向上拖开。点「一键开完」直接结算，没人点也会自动开。'],
  ['胜负', '其他人都弃牌，你就赢了。摊牌时从 7 张里选最佳五张，可用 0、1 或 2 张手牌。牌最大的人赢得底池，平手平分。'],
  ['计时', '每次 30 秒，每局可加时一次。超时能过牌就过牌，否则弃牌。看规则不暂停。'],
]

function switcher(ui, s, a, w, active) {
  const half = (w - 36) / 2
  ui.box(18, 61, w - 36, 40, 13, '#ebe8df', null)
  tabs.forEach((label, i) => {
    const x = 18 + i * half
    if (i === active) ui.box(x + 2, 63, half - 4, 36, 11, felt, null)
    ui.text(label, x + half / 2, 81, 15, i === active ? white : ink, 800, 'center')
    ui.hit(label, x, 59, half, 44, () => {
      s.modal.section = label
      s.modalScroll = 0
      a.refresh()
    })
  })
}

// Only the eight of clubs is needed from the player's two cards.
export const exampleDeal = [fullHouse[0], '2d', ...fullHouse.slice(1), 'Jh']

function deal(ui, w) {
  const cw = Math.min(34, Math.floor((w - 96) / 7))
  const ch = Math.round(cw * 1.35)
  const step = cw + 4
  const start = (w - (7 * step - 4 + 15)) / 2
  ui.box(18, 112, w - 36, 109, 15, felt, null)
  ui.text('你的手牌', start + cw + 2, 129, 12, white, 700, 'center')
  ui.text('公共牌', start + 4.5 * step + 13, 129, 12, white, 700, 'center')
  exampleDeal.forEach((code, i) => {
    const x = start + i * step + (i < 2 ? 0 : 15)
    const y = 164 - ch / 2
    pokerCard(ui, code, x, y, cw, ch)
    if (fullHouse.includes(code)) ui.box(x + 2, y + ch + 4, cw - 4, 3, 2, gold, null)
  })
  ui.text('黄线标出最佳五张，三张 8 加一对 4 组成葫芦', w / 2, 207,
    w < 322 ? 11 : 12, gold, 700, 'center')
}

function howToPlay(ui, w, info, wrap, offline) {
  const pages = offline ? guide.filter(([name]) => name !== '借入') : guide
  const rows = pages.map(([name, copy]) => {
    if (offline && name === '盲注') copy = '庄家轮换。可在对局设置中调整盲注，默认 10/20，也可选 50/100 或 100/200。筹码不足时只投剩余筹码。'
    return [name, wrap(ui, copy, w - 91, 14)]
  })
  const height = 340 + rows.reduce((h, [, lines]) => h + 14 + lines.length * 20, 0)
  return { height, draw() {
    deal(ui, w)
    let y = 247
    for (const [name, lines] of rows) {
      ui.box(18, y - 12, 44, 25, 9, mint, null)
      ui.text(name, 40, y, 13, felt, 800, 'center')
      for (const line of lines) {
        ui.text(line, 70, y, 14, ink, 500)
        y += 20
      }
      y += 14
    }
    ui.text(info.range + ' 人  ·  手数不限，可随时退出  ·  积分不兑现',
      w / 2, height - 86, w < 318 ? 11 : 12, muted, 500, 'center')
  }}
}

function rankings(ui, w, wrap) {
  const compact = w < 320
  const gap = compact ? 2 : 3
  const cw = Math.min(31, Math.floor((w - (compact ? 169 : 186) - gap * 4) / 5))
  const ch = Math.round(cw * 1.35)
  const step = Math.max(48, ch + 12)
  const top = 137
  const end = top + pokerHands.length * step
  const notes = [
    'A2345 是最小顺子，10JQKA 最大。',
    '只比最佳五张。同牌型先比主体，再从大到小逐张比余牌。五张点数都相同就平分该池。',
  ].flatMap(copy => wrap(ui, copy, w - 43, 13))
  const height = end + 80 + notes.length * 19
  return { height, draw() {
    ui.text('从强到弱', 19, 119, 14, felt, 800)
    ui.text('花色不分高低', w - 19, 119, 13, muted, 600, 'right')
    for (const [i, [name, hint, cards]] of pokerHands.entries()) {
      const y = top + step * i
      const mid = y + (step - 4) / 2
      const first = !i
      ui.box(16, y, w - 32, step - 4, 10, first ? felt : '#e2f2e9', null)
      ui.dot(35, mid - 9, 9, first ? gold : white)
      ui.text(i + 1, 35, mid - 9, 11, felt, 800, 'center')
      ui.text(name, 50, mid - 9, compact ? 14 : 15, first ? gold : ink, 800)
      ui.text(hint, 26, mid + 10, compact ? 11 : 12, first ? white : '#365751', 500)
      cards.forEach((code, j) => {
        const x = w - 24 - cw - (4 - j) * (cw + gap)
        pokerCard(ui, code, x, mid - ch / 2 - 1, cw, ch)
      })
    }
    notes.forEach((line, i) => ui.text(line, 21, end + 16 + i * 19, 13, ink, 500))
  }}
}

export function pokerHelp(ui, s, a, w, info, wrap) {
  const active = s.modal.section === tabs[1] ? 1 : 0
  const page = active ? rankings(ui, w, wrap) : howToPlay(ui, w, info, wrap, s.offline)
  return { title: info.title, height: page.height, tabs() {
    switcher(ui, s, a, w, active)
    const g=s.room?.game
    if (!ui.clock && g?.deadline && g.turnId===s.session?.id) {
      const seconds=Math.max(0,Math.ceil((g.deadline-ui.now)/1000))
      const urgent=seconds<=10
      ui.box(w-153,19,96,29,14,urgent?'#ffd4c9':'#ffebaf',null)
      ui.text('轮到你 '+seconds+' 秒',w-105,33,13,urgent?'#ac2e29':ink,800,'center')
    }
  }, draw() {
    page.draw()
    ui.button(s.room || s.offline ? '知道了' : '创建房间', 18, page.height - 63, w - 36, 43,
      s.room || s.offline ? a.close : () => a.send({ type: 'create', gameId: info.id, ...s.profile }), yellow)
  }}
}
