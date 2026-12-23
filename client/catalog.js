import {spySpec, unoSpec, ddzSpec, pokerSpec, fuseSpec, syncSpec, diceSpec, sketchSpec, tianjiSpec} from '../server/game-specs.js'
import {spy} from './spy.js'
import {poker} from './poker.js'
import {uno} from './uno.js'
import {fuse} from './fuse.js'
import {ddz} from './ddz.js'
import {dice,diceRules} from './dice.js'
import {sketch,sketchRules,sketchSoloRules} from './sketch.js'
import {tianji} from './tianji.js'
import {sync} from './sync.js'

function fuseRules(solo){
  return [
    '每两人一队，搭档坐对面。顺时针从同一堆抽牌。最后一支有队员在场的小队获胜，两人都记 1 分。',
    (solo?'搭档共享手牌和查看结果。':'搭档共享手牌、查看结果和队内信号。')+'每次抽牌前最多用两张技能。查看能看顶上三张，洗牌打乱顺序，抽底改从底部抽一张。',
    '跳过免抽一次，反转改变方向并免抽一次。连抽让下一位抽两张。赠送可给搭档一张手牌。',
    '遇到炸弹自动用拆弹牌，秘密选位置放回。没有拆弹时，搭档有 6 秒可以帮你。无人救援就出局，搭档可继续为小队争胜。'
  ]
}

export const games=[
  ENABLE_SPY && {
    ...spySpec, practiceSize:ENABLE_SPY_PRACTICE?spySpec.practiceSize:0,render:spy,time:'10',tag:'推理派对',color:'#7855ca',tagColor:'#d3bdff',
    soloRules:ENABLE_SPY_PRACTICE&&[
      '点开词卡，记住你的词。卧底拿到的词和平民相似。每局从所选主题随机抽取一对。',
      '机器人用文字给线索。轮到你时，想一句不含原词的描述，再点「下一位」。无需录音或输入。',
      '根据线索投票。最高票并列时加赛，重投仍平票则抽签。连续两次无人投票，本局作废。',
      '找出全部卧底，平民胜。卧底人数达到平民人数，卧底胜。'],
    rules:['每个人偷偷看词。卧底的词和其他人相似，但没人知道自己的身份。',
      '轮流用一句话描述，不能说出原词。说完后把机会交给下一位。',
      '匿名投票淘汰一人。最高票并列的玩家再描述一次，重投仍平票则抽签。',
      '无人投票时再给 20 秒重投。连续两次无人投票，本局作废，不计战绩。',
      '找出全部卧底，平民胜。卧底人数达到平民人数，卧底胜。',
      '默认从全库随机抽一对。房主也可以选择一个主题或自建词库。每局独立抽取，可能重复。']
  },
  ENABLE_UNO && {
    ...unoSpec,coverFocus:.34,render:uno,time:'5–10',tag:'欢乐卡牌',color:'#ff5055',tagColor:'#ffafa1',
    soloRules:['每人 7 张。接同色、同数字或同符号的牌，先出完获胜。',
      '没牌可出时摸 1 张。剩一张牌前记得点「报 UNO」。',
      '在对局设置中选择经典局或欢乐局，也可以更改 +4 质疑和整局时限。'],
    rules:['每人 7 张。接同色、同数字或同符号的牌，先出完获胜。',
      '想留牌或无牌可出时摸 1 张。这回合只能再出刚摸到的牌。',
      '还剩一张时记得报 UNO。漏报被抓到，要多摸 2 张。',
      '建房后可选经典局或好友欢乐局，单独设置 +4 质疑和整局时限。']
  },
  ENABLE_DDZ && {
    ...ddzSpec,render:ddz,time:'3–6',tag:'三人对战',color:'#d84d28',tagColor:'#ffd7a1',
    rules:['只能叫更高分，3 分直接当地主。',
      '飞机、四带二可用对子当两单。',
      '炸弹、王炸、春天、反春各翻倍。']
  },
  ENABLE_POKER && {
    ...pokerSpec,coverFocus:.26,render:poker,time:'5',tag:'策略棋牌',color:'#188f74',tagColor:'#99edd0',
    rules:['同房首次带入 1000，手数不限。输光可补 1000 一次，或向朋友借筹码。房主可调盲注。',
      '依次过牌、跟注、加注或弃牌。公共牌分三次翻开，依次为 3、1、1 张。',
      '用七张牌里的最佳五张比大小。其他人都弃牌时，剩下的人直接获胜。',
      '每次限时 30 秒，每局可加时一次，超时过牌或弃牌。仅供娱乐，积分不兑现、不转让。']
  },
  typeof ENABLE_FUSE!=='undefined'&&ENABLE_FUSE && {
    ...fuseSpec,render:fuse,time:'5–10',tag:'双人组队',color:'#443285',tagColor:'#ffa59e',
    rules:fuseRules(false),soloRules:fuseRules(true)
  },
  typeof ENABLE_SYNC!=='undefined'&&ENABLE_SYNC && {
    ...syncSpec,coverFocus:.79,render:sync,time:'3–5',tag:'全员同猜',color:'#bd3563',tagColor:'#ffbbcd',
    rules:[
      '一局 5 题。大家同时答题，25 秒内选出自己的答案，点「锁定答案」。选人题可以选自己。',
      '接下来有 15 秒，猜包括自己在内的全桌哪项得票最多。猜中任一并列第一都算对。未作答不能预测，少于两人作答就跳过本题。',
      '每题结束显示票数，10 秒后继续。全桌都确认可提前进入下一题。默认匿名，房主可在等待区切换公开答案或自编题目。',
      '累计猜中最多的玩家各记 1 分，可以并列。无人猜中不加分。整局无人有效预测则不记战绩。',
      '默契度是所有有效题中，每两人选择相同的比例。'
    ]
  },
  typeof ENABLE_DICE!=='undefined'&&ENABLE_DICE && {
    ...diceSpec,render:dice,time:'3–6',tag:'察言观色',color:'#2459ba',tagColor:'#9bceff',rules:diceRules
  },
  typeof ENABLE_SKETCH!=='undefined'&&ENABLE_SKETCH && {
    ...sketchSpec,render:sketch,time:'3–12',tag:'脑洞画室',color:'#0e888c',tagColor:'#99f4e2',
    rules:sketchRules,soloRules:sketchSoloRules
  },
  typeof ENABLE_TIANJI!=='undefined'&&ENABLE_TIANJI && {
    ...tianjiSpec,render:tianji,time:'1',tag:'六张排阵',color:'#e9582f',tagColor:'#ffda83',
    rules:[
      '一副牌去掉大小王，每人 6 张。45 秒内点两张牌或拖动换位。锁定后不可更改，超时按最后的排法锁定。',
      '全员锁定后，每道自己点「开！」亮牌，10 秒没开会自动亮牌。开完可催还没开的朋友。全员亮牌就计分，接着开下一道。',
      '前道 1 分，放 1 张，比高牌。A 最大，2 最小。三道都不比花色。',
      '中道 2 分，放 2 张，比十点半。A 算 1 点，J、Q、K 各算半点，其他按牌面。超过 10 点半就爆，没爆的点数越大越好。',
      '后道 3 分，放 3 张，比炸金花。豹子 ＞ 同花顺 ＞ 同花 ＞ 顺子 ＞ 对子 ＞ 散牌。顺子 QKA 最大，A23 最小。235 没有特例。',
      '每道最大者拿到该道全部分数，并列最高各拿全分。全桌一样大或全爆，这道都不得分。三道总分最高者各记 1 胜，全桌同分算平局。'
    ]
  }
].filter(Boolean).map(game=>({...game,range:game.min===game.max?String(game.min):game.min+'–'+game.max}))
export const gameById=games.reduce((map,g)=>{map[g.id]=g;return map},Object.create(null))
export const animalNames=['小白猫','柯基','小黑猫','月兔','小粉猪','酷兔','奶油熊','橘猫']
export function randomName(index){
  return animalNames[index]+(10+Math.floor(Math.random()*90))
}
