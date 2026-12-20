import {appearances,appearance} from '../server/look-catalog.js'
import {ink,white,muted,yellow} from './draw.js'
import {banner} from './theme-art.js'

const sets = appearances.theme.slice(0,3)
const tints = appearances.theme.slice(3)
const tag = {'':'彩旗 · 笑脸','night':'星轨 · 弯月','arcade':'霓虹 · 像素心'}

export function currentTheme(s) {
  return appearance('theme',s.offline?s.localTheme:s.account?.growth?.look?.theme)
}

export function themePanel(ui,s,a,w) {
  const {ctx,box,text,hit}=ui
  const current=currentTheme(s)
  const {level=1}=s.account?.growth || {}
  const width=w-36
  function choose(item) {
    if (current===item) return a.close()
    if (s.offline) s.localTheme=item.id
    else {
      if (item.level>level) return a.toast('Lv.'+item.level+' 解锁'+item.label)
      if (!s.online) return a.toast('正在恢复连接，请稍后再试')
      if (!s.account?.growth) return a.toast('正在同步账号，请稍后再试')
      a.profile({look:{theme:item.id}})
    }
    a.close()
  }
  return {title:'桌面主题',height:s.offline?395:479,draw() {
    text(s.offline?'点按即可切换，本次试玩有效':'点按即可切换，仅自己可见',20,66,13,muted,600,'left',w-40)
    sets.forEach((item,i)=>{
      const label='切换至'+item.label
      const active=item===current
      const y=86+101*i+(ui.down===label?2:ui.hot===label?-1:0)
      box(18,y+3,width,88,14,ink,null)
      banner(ui,item,18,y,width,88)
      // Keep copy legible against the bright parts even on narrow screens.
      const fade=ctx.createLinearGradient(18,y,18+width*.56,y)
      fade.addColorStop(0,'#10132af2')
      fade.addColorStop(.61,'#10132aaa')
      fade.addColorStop(1,'#10132a00')
      box(18,y,width,88,14,fade,ink,1.7)
      if(active) box(20.5,y+2.5,width-5,83,12,null,yellow,2.2)
      text(item.label,35,y+32,20,white,850)
      if(active) {
        box(35,y+50,71,21,11,yellow,null)
        ui.line([46,y+60,49,y+63,54,y+57],ink,1.8)
        text('使用中',60,y+60,12,ink,800)
      } else text(tag[item.id],36,y+60,13,'#fbefcf',700)
      hit(label,18,y,width,90,()=>choose(item))
    })
    if (s.offline) return
    text('更多桌面',20,401,14,ink,800)
    const cw=(width-16)/3
    tints.forEach((item,i)=>{
      const active=item===current,locked=item.level>level
      const x=18+i*(cw+8),cx=x+cw*.33,y=418
      banner(ui,item,x,y,cw,43)
      const scrim=ctx.createLinearGradient(x,0,x+cw*.7,0)
      scrim.addColorStop(0,'#161432e8')
      scrim.addColorStop(.7,'#161432b8')
      scrim.addColorStop(1,'#16143200')
      box(x,y,cw,43,9,scrim,ink,1.5)
      if(active)box(x+2,y+2,cw-4,39,8,null,yellow,2)
      text(item.label,cx,y+(active||locked?13:21),14,white,800,'center')
      if (locked||active) text(locked?'Lv.'+item.level:'使用中',cx,y+30,11,locked?white:yellow,700,'center')
      hit('切换至'+item.label,x,y,cw,43,()=>choose(item))
    })
  }}
}
