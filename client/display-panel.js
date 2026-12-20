import {ink,muted,white,yellow} from './draw.js'

export function screenPanel(ui,s,a,w,platform){
  const {text,box,button,icon}=ui
  const state=s.display, mode=state?.status
  const left=Math.max(0,Math.ceil(((state?.expiresAt||0)-Date.now()-s.skew)/1000))
  const live=mode==='live'||mode==='reconnecting'
  const pairing=mode==='pairing'&&left>0
  const canReview=!s.room.game||s.room.game.phase==='ended'
  const send=action=>a.send({type:'screen',action})
  const copy=async()=>{
    const ok=await platform.copyText(platform.screenURL())
    a.toast(ok?'已复制大屏网址，不含配对码':'复制失败，可从首页打开聚会大屏')
  }
  const mid=w/2, inner=w-40
  const f=s.room.festival
  if(live&&f&&f.phase!=='free'){
    const remote=[
      ['table','实时牌桌'],['scores','聚会积分榜'],
      ['recap','精彩回顾'],['awards','颁奖典礼'],
    ]
    return {title:'聚会大屏',height:406,draw(){
      box(20,63,inner,72,16,mode==='live'?'#baf2dd':'#e3dcff',ink,1.8)
      text(mode==='live'?'大屏已连接':'等待大屏重新连接',mid,86,17,ink,900,'center')
      const view=remote.find(([id])=>state.view===id)?.[1]||'实时牌桌'
      text('正在播放 · '+view,mid,112,13,ink,600,'center')
      text('遥控播放',21,164,15,ink,800)
      const bw=(inner-12)/2
      for(const [i,[id,name]] of remote.entries()){
        const available=id==='table'||canReview&&(id!=='awards'||f.phase==='awards')
        button(name,20+i%2*(bw+12),187+Math.floor(i/2)*57,bw,44,()=>{
          a.send({type:'screen',action:'view',view:id})
        },state.view===id?yellow:white,{size:w<320?13:15,disabled:!available})
      }
      text(canReview?'开始新一局会自动切回牌桌':'对局中保持实时牌桌，结算后可切换',mid,315,13,muted,600,'center',inner)
      button('断开大屏',20,344,inner,42,()=>send('close'),'#ffb4a9')
    }}
  }
  return {title:'聚会大屏',height:410,draw(){
    box(20,65,inner,119,17,live?'#baf2dd':'#e3dcff',ink,2)
    const line=(label,y,size=14,c=muted)=>text(label,mid,y,size,c,700,'center',inner-12)
    if(pairing){
      line('一次性配对码',87,14,ink)
      line(state.code.slice(0,3)+' '+state.code.slice(3),124,39,ink)
      line(Math.floor(left/60)+':'+String(left%60).padStart(2,'0')+' 后失效 · 只在大屏上输入',162,13)
    }else{
      box(mid-26,83,52,36,7,ink,ink,2)
      icon(live?'spark':'game',mid,101,25,yellow)
      ui.line([mid-11,125,mid+11,125],ink,3)
      line(live?(mode==='live'?'大屏已连接':'等待大屏重新连接'):
        !state?'正在同步…':mode==='pairing'?'配对码已过期':'让大家一起看牌桌',153,19,ink)
    }
    line(live?'仅展示公开信息，换游戏会自动跟随。':'在电视或电脑上打开碰个局首页',209,15,ink)
    line(live?(canReview?'可以在大屏上回顾今晚的对局。':'本局结束后可以播放精彩回顾。'):
      '进入「聚会大屏」，输入上方配对码。',234)
    line('不占玩家座位，手牌和身份留在手机上',261,13)
    button(live?(state.recap?'返回实时桌面':'播放精彩回顾'):pairing?'刷新配对码':'生成配对码',
      20,288,inner,46,()=>send(live?'recap':'open'),yellow,{disabled:!state||live&&!canReview})
    if(live)button('断开大屏',20,348,inner,42,()=>send('close'),'#ffb4a9')
    else{
      const bw=pairing&&platform.screenURL?(inner-10)/2:inner
      if(platform.screenURL)button('复制大屏网址',20,348,bw,42,copy,white,{size:14})
      if(pairing)button('取消配对',w-20-bw,348,bw,42,()=>send('close'),white,{size:14})
    }
  }}
}
