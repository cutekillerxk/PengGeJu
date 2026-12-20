import {ink,muted,white,yellow} from './draw.js'

// Targets are the actual painted controls. The same guide works on narrow,
// desktop and WeChat layouts, even when the selected games change at build time.
export function tourSteps(games) {
  const steps = [
    {target:'编辑个人资料',title:'先让朋友认出你',icon:'avatar',lines:['点右上角的头像，改昵称、看战绩。','换手机前，记得在这里备份恢复码。']},
    {target:'创建房间',title:'你来组局',icon:'plus',color:'#ffda69',lines:['选好游戏，把邀请或房号发给朋友。','想换游戏，大家留在原房间就行。']},
    {target:'加入房间',title:'朋友开好房了？',icon:'enter',color:'#cabaff',lines:['输入朋友发来的 6 位房号。','点邀请链接进来，房号会自动填好。']},
  ]
  if ((ENABLE_SPY_PRACTICE||ENABLE_UNO||ENABLE_POKER||ENABLE_DDZ||typeof ENABLE_FUSE!=='undefined'&&ENABLE_FUSE||typeof ENABLE_SYNC!=='undefined'&&ENABLE_SYNC) && games.some(g=>g.practiceSize)) {
    steps.push({target:'单人陪练',title:'一个人也能试一局',icon:'robot',color:'#93ebce',
      lines:['选好游戏，机器人会自动补位。',ENABLE_SPY_PRACTICE?'卧底测试局会显示文字线索。':ENABLE_SPY&&games.some(g=>!g.practiceSize)?'谁是卧底需要真人朋友一起玩。':'先练练手，熟悉出牌和操作。']})
  }
  steps.push({target:'tiles',title:'点封面，先看玩法',icon:'game',color:'#cebfff',
    lines:['每张卡片都标着人数和预计用时。','点开看规则，想玩再创建房间。']})
  return steps
}

const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n))
export function positionTour(ui, s, W, H, top, scroll, limit) {
  const step = s.tour.steps[s.tour.index]
  const tiny = H < 410
  const cardH = tiny ? 134 : 164
  const margin = 10, gap = tiny?14:19
  const tile = step.target==='tiles'
  const targets = ui.targets.filter(t=>tile ? s.games.some(g=>g.title===t.label) : t.label===step.target)
  if (!targets.length) return null
  const pad=step.icon==='avatar'?1:4
  const left = Math.max(4, Math.min(...targets.map(t=>t.x))-pad)
  const right = Math.min(W-4, Math.max(...targets.map(t=>t.x+t.w))+pad)
  const start = Math.min(...targets.map(t=>t.y))-top+scroll-pad
  const bottom = Math.max(...targets.map(t=>t.y+t.h))-top+scroll+pad
  const space=cardH+gap+margin
  // On short displays show the first row instead of covering the controls.
  const row = Math.min(bottom-start, targets[0].h+pad*2)
  const full = bottom-start
  const height = Math.min(full>H-space-10?row:full, Math.max(30,H-space-10))
  const above = start>=space && (bottom>H-space || tile)
  const offset = clamp(Math.ceil(start+height+(above?6:space)-H),0,limit)
  const y = Math.max(4,start-offset)
  const x = left, w = right-left
  const panelW = Math.min(W-24,365)
  const panelX = clamp(x+w/2-panelW/2,12,W-panelW-12)
  const panelY = clamp(above?y-gap-cardH:y+height+gap,margin,H-cardH-margin)
  return {x,y,w,h:height,step,scroll:offset,tiny,above,panelX,panelY,panelW,cardH}
}

export function drawTour(ui,s,a,W,H,layout) {
  const {x,y,w,h,step,tiny,above,panelX:px,panelY:py,panelW:pw,cardH:ph}=layout
  const {index,steps}=s.tour, count=steps.length
  const {ctx:c,box,text,button,icon,hit,line,path,dot}=ui
  // Opposite winding cuts out a rounded window without clearing the game
  // canvas or needing offscreen surfaces on WeChat.
  ui.targets=[]
  ui.drags=[]
  const radius=step.icon==='avatar'?24:17
  path(x,y,w,h,radius)
  c.rect(0,H,W,-H)
  c.fillStyle='rgba(11,15,38,.71)'
  c.fill()
  box(x,y,w,h,radius,null,'#141931',6)
  box(x,y,w,h,radius,null,yellow,3.5)
  const paper='#fffdf5'
  const cx=clamp(x+w/2,px+29,px+pw-29), edge=above?py+ph:py, sign=above?1:-1
  const point=edge+sign*(tiny?10:13)
  box(px,py,pw,ph,20,paper,ink,2.4,4)
  line([cx-11,edge,cx,point,cx+11,edge],ink,2.4,paper)
  line([cx-10,edge,cx+10,edge],paper,3.4)
  ui.within(px,py,()=>{
    const head=tiny?23:29
    const small=pw<315
    const iconX=small?28:32
    if (step.icon==='avatar') ui.logo(iconX,head,tiny?26:32)
    else {
      dot(iconX,head,tiny?13:16,step.color,ink,1.8)
      icon(step.icon,iconX,head,tiny?16:20,step.icon==='game'?white:ink)
    }
    const tx=small?50:57
    text(step.title,tx,head,small?16:18,ink,900,'left',pw-tx-57,.36)
    text('跳过',pw-31,head,14,muted,600,'center')
    hit('跳过引导',pw-57,3,55,44,a.finishTour)
    const font = small ? 13 : 14
    const bodyY=tiny?51:66
    step.lines.forEach((v,i)=>text(v,16,bodyY+i*(tiny?18:21),font,'#3d4059',500))
    const bh=tiny?36:41, by=ph-bh-(tiny?12:16)
    const cy=by+bh/2
    text((index+1)+' / '+count,17,cy-6,13,ink,800)
    for(let i=0;i<count;i++)box(17+i*11,cy+7,8,5,2.5,i<=index?'#f3ac00':'#dcdae3',null)
    const bw=small?95:109, bx=pw-bw-15
    if(index>0){
      text('上一步',bx-42,cy,14,muted,700,'center')
      hit('上一步',bx-80,by-3,76,bh+6,()=>a.tourMove(-1))
    }
    const end=index===count-1
    button(end?'开始玩':'下一步',bx,by,bw,bh,end?a.finishTour:()=>a.tourMove(1),yellow,{size:15,icon:end?'check':'arrow'})
  })
  return '新手引导，第 '+(index+1)+' 步，共 '+count+' 步。'+step.title+'。'+step.lines.join('')
}
