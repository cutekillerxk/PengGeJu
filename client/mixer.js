import {ink,muted,white,yellow} from './draw.js'

const samples=[['发牌','deal'],['翻牌','flip'],['筹码','chip'],['颁奖','award'],
  typeof ENABLE_DICE!=='undefined'&&ENABLE_DICE&&['摇骰','rattle'],
  typeof ENABLE_SKETCH!=='undefined'&&ENABLE_SKETCH&&['画笔','pencil']].filter(Boolean)

export function soundPanel(ui,s,a,w){
  const {box,icon,button,hit,text}=ui
  const width=w-40,half=(width-10)/2
  const bottom=365+(samples.length>4?55:0)
  return {title:'音效设置',height:bottom+104,draw(){
    const on=s.sound
    box(20,66,width,112,17,'#292447',ink,2)
    icon(on?'sound':'mute',44,94,20,'#fcde74')
    text(on?'音量 '+Math.round(s.volume*100)+'%':'已静音',62,94,16,white,800)
    button(on?'关闭音效':'开启音效',w-119,78,86,32,a.toggleSound,on?white:yellow,{size:13})
    const step=(width-22)/10
    for(let i=1;i<=10;i++){
      const x=31+(i-1)*step, h=9+i*3
      const fill=!on?'#595471':i/10>s.volume?'#524771':i>8?'#ffe38a':'#80ead6'
      box(x+2,162-h,step-4,h,4,fill,null)
      if(on)hit('音量 '+i*10+'%',x,116,step,55,()=>a.setVolume(i/10))
    }
    text(on?'点击刻度调节音量':'开启音效后可调节音量和试听',w/2,199,13,muted,600,'center',width)
    text('试听',20,235,17,ink,900)
    samples.forEach(([name,key],i)=>{
      button('试听'+name,20+(half+10)*(i%2),256+55*(i>>1),half,44,
        ()=>ui.sound(key),i%3===0?'#dcd5ff':'#c6f4e6',{size:14,disabled:!on,icon:'sound'})
    })
    text('桌面音乐',20,bottom+21,16,ink,850)
    text('随主题切换，默认关闭',20,bottom+45,12,muted,600,'left',width-96)
    button(s.music?'关闭音乐':'开启音乐',w-111,bottom+10,91,40,a.toggleMusic,s.music?'#98efcb':white,{disabled:!on,size:14})
    text(s.offline?'设置仅对本次试玩有效':'音量和静音设置保存在本机',w/2,bottom+80,13,muted,600,'center',width)
  }}
}
