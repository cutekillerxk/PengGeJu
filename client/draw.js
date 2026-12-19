export const ink='#151933', yellow='#ffce42', muted='#626479', white='#ffffff'
export function painter(ctx,images) {
  // Render ellipses using basic arcs on older Canvas2D implementations.
  if (!ctx.ellipse) ctx.ellipse=(x,y,a,b,rotation,start,end)=>{
    ctx.save()
    ctx.translate(x,y)
    ctx.rotate(rotation)
    ctx.scale(a,b)
    ctx.arc(0,0,1,start,end)
    ctx.restore()
  }
  const ui={ctx,width:0,targets:[],ox:0,oy:0,hot:'',down:''}
  function path(x,y,w,h,r) {
    r=Math.max(0,Math.min(r,w/2,h/2))
    ctx.beginPath()
    ctx.moveTo(x+r,y)
    ctx.arcTo(x+w,y,x+w,y+h,r)
    ctx.arcTo(x+w,y+h,x,y+h,r)
    ctx.arcTo(x,y+h,x,y,r)
    ctx.arcTo(x,y,x+w,y,r)
    ctx.closePath()
  }
  function box(x,y,w,h,r,fill,outline=ink,lw=2,shadow=0) {
    if(shadow) box(x+shadow*.67,y+shadow,w,h,r,ink,null)
    path(x,y,w,h,r)
    if(fill){ctx.fillStyle=fill;ctx.fill()}
    if(outline){ctx.lineWidth=lw;ctx.strokeStyle=outline;ctx.stroke()}
  }
  function dot(x,y,r,color,outline=null,lw=2) {
    ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2)
    if(color){ctx.fillStyle=color;ctx.fill()}
    if(outline){ctx.strokeStyle=outline;ctx.lineWidth=lw;ctx.stroke()}
  }
  function line(points,color=ink,lw=2,fill=null) {
    ctx.beginPath()
    for(let i=0;i<points.length;i+=2){
      if(i===0)ctx.moveTo(points[i],points[i+1])
      else ctx.lineTo(points[i],points[i+1])
    }
    if(fill){ctx.closePath();ctx.fillStyle=fill;ctx.fill()}
    if(color){ctx.strokeStyle=color;ctx.lineWidth=lw;ctx.stroke()}
  }
  function text(str,x,y,size,color=ink,weight=700,align='left',maxWidth,bold=0) {
    str=String(str)
    ctx.font=(weight>=600?'bold ':'')+size+'px "PingFang SC", "Microsoft YaHei", sans-serif'
    ctx.textAlign=align
    ctx.textBaseline='middle'
    if(maxWidth && ctx.measureText(str).width>maxWidth) {
      let arr=[...str]
      while(arr.length && ctx.measureText(arr.join('')+'…').width>maxWidth) arr.pop()
      str=arr.join('')+'…'
    }
    if(bold){ctx.strokeStyle=color;ctx.lineWidth=bold;ctx.strokeText(str,x,y+.5)}
    ctx.fillStyle=color;ctx.fillText(str,x,y+.5)
  }
  function within(x,y,fn){
    ctx.save();ctx.translate(x,y)
    ui.ox+=x;ui.oy+=y
    fn()
    ui.ox-=x;ui.oy-=y
    ctx.restore()
  }
  function hit(label,x,y,w,h,fn) {
    ui.targets.push({label,x:x+ui.ox,y:y+ui.oy,w,h,fn})
  }
  function button(label,x,y,w,h,onClick,fill=yellow,opts={}){
    const {color=ink,size=16,disabled=false,icon:pic}=opts
    const active=ui.down===label&&!disabled, hover=ui.hot===label&&!disabled
    if(!disabled) hit(label,x,y,w,h,onClick)
    const dy=active?2:hover?-1:0
    const fg=disabled?'#828395':color
    box(x,y+dy,w,h,Math.min(14,h*.32),disabled?'#edecf1':fill,disabled?'#b4b4c1':ink,2,disabled||active?0:3)
    const off=pic?(size+9)*.5:0
      if(pic){
        ctx.font='bold '+size+'px "PingFang SC", "Microsoft YaHei", sans-serif'
        icon(pic,x+w/2-(Math.min(ctx.measureText(label).width,w-8-2*off)+9)/2,y+h/2+dy,size+3,fg)
      }
    text(label,x+w/2+off,y+h/2+dy,size,fg,700,'center',w-8-2*off,.3)
  }
  function art(id,x,y,w,h,r=0,focus=.5) {
    const img=images[id]
    if(!img)return
    const ratio=Math.max(w/img.width,h/img.height)
    const sw=w/ratio,sh=h/ratio
    ctx.save();path(x,y,w,h,r);ctx.clip()
    ctx.drawImage(img,(img.width-sw)*.5,(img.height-sh)*focus,sw,sh,x,y,w,h)
    ctx.restore()
  }
  function icon(name,x,y,size,color=ink) {
    ctx.save();ctx.translate(x,y);ctx.scale(size/24,size/24)
    const l=(points,width=2.3)=>line(points,color,width)
    const d=(a,b,r)=>dot(a,b,r,color)
    if (name==='plus'){l([-7,0,7,0],3);l([0,-7,0,7],3)}
    if (name==='close'){l([-6,-6,6,6]);l([-6,6,6,-6])}
    if (name==='back'){l([5,-8,-4,0,5,8])}
    if (name==='arrow'||name==='enter'){l([-9,0,6,0],2.7);l([0,-6,6,0,0,6],2.7);if(name==='enter')l([4,-10,11,-10,11,10,4,10])}
    if (name==='time'){dot(0,0,9,null,color,2);l([0,-5,0,0,4,3],2)}
      if (name==='robot'){
        l([0,-7,0,-10]);d(0,-10,1.8)
        box(-9,-6,18,15,5,null,color,2.1)
        d(-3.6,.2,1.6);d(3.6,.2,1.6);l([-2,5,2,5],1.5)
        l([-11,0,-11,3]);l([11,0,11,3])
      }
    if (name==='people'){
      dot(-3,-4,3.5,null,color,2)
      l([-10,8,-10,6,-8,3,-5,2,-1,2,2,3,4,6,4,8],2)
      l([4,-7,6,-6,7,-4,6,-2,4,-1],2);l([7,3,9,4,10,7,10,8],2)
    }
    if (name==='dice'){
      ctx.rotate(-.21)
      box(-9,-9,18,18,4,null,color,2.3)
      for(let i=-1;i<=1;i++)d(i*4,i*4,1.7)
    }
    if(name==='pencil'){l([-8,8,-7,3,5,-9,9,-5,-3,7,-8,8]);l([2,-6,6,-2])}
    if(name==='signal'){for(let i=0;i<4;i++)box(-10+i*5.5,4-i*4,3.4,5+i*4,1,color,null)}
    if(name==='spark'){line([0,-11,3,-3,10,0,3,3,0,11,-3,3,-10,0,-3,-3],ink,1.8,color)}
    if(name==='game'){
      ctx.rotate(-.12)
      ctx.beginPath();ctx.moveTo(-6,-7);ctx.lineTo(6,-7);ctx.quadraticCurveTo(10,-7,11,5)
      ctx.quadraticCurveTo(11,12,4,5);ctx.lineTo(-4,5)
      ctx.quadraticCurveTo(-11,12,-11,5);ctx.quadraticCurveTo(-10,-7,-6,-7)
      ctx.fillStyle=color;ctx.fill();ctx.lineWidth=1.8;ctx.strokeStyle=ink;ctx.stroke()
      line([-7,-1,-2,-1],ink,1.8);line([-4.5,-3.5,-4.5,1.5],ink,1.8)
      dot(4,0,1.3,ink);dot(7,-2.5,1.3,ink)
    }
    if(name==='check')l([-8,0,-2,6,8,-6],3)
    if(name==='help'){
      dot(0,0,9.5,null,color,2.1)
      text('?',0,.4,15,color,700,'center')
    }
    if(name==='switch'){l([-9,-4,9,-4,5,-8]);l([9,4,-9,4,-5,8])}
    if(name==='share'){
      l([-6,-1,6,-7]);l([-6,1,6,7]);d(-7,0,3.5);d(7,-7,3.5);d(7,7,3.5)
    }
    if(name==='sound'||name==='mute'){
      line([-10,-3,-6,-3,0,-8,0,8,-6,3,-10,3],color,2,color)
      if(name==='sound'){
        for(const r of [5,9]){ctx.beginPath();ctx.arc(1,0,r,-.85,.85);ctx.strokeStyle=color;ctx.lineWidth=2;ctx.stroke()}
      }else{l([5,-3,11,3]);l([11,-3,5,3])}
    }
    ctx.restore()
  }
  function avatar(index,x,y,size,mood){
    const face=['#fffaf0','#f7a64b','#31374f','#fdf7ed','#ffb7bc','#fff9ed','#fff2d2','#ffc263'][index]
    const bg=['#ffcf41','#93dfcd','#cca6ff','#8bd6fb','#fff090','#ff957e','#abedb7','#ffc6df'][index]
    ctx.save();ctx.translate(x,y);ctx.scale(size/48,size/48)
    dot(0,0,23,bg,ink,2)
    ctx.clip()
    const rabbit=index===3||index===5
    for(const s of [-1,1]){
      if (rabbit){
        box(s*8-4.5,-21,9,22,5,face,ink,1.6)
        box(s*8-1.5,-17,3,13,1.5,'#f3a2a0',null)
      }else if(index===0||index===2||index===7){
        line([s*15,1,s*14,-15,s*4,-8],ink,1.8,face)
        line([s*12,-3,s*12,-11,s*6,-6],null,0,'#ffaeaa')
      }else dot(s*12,-6,6.5,index===1?'#ad592e':face,ink,1.6)
    }
    box(-16,-9,32,30,14,face,ink,1.7)
    box(-14,-8,28,12,6,face,null)
    const dark=index===2?'#ffe669':ink
    if(index===7)for(let j=-1;j<=1;j++)line([j*6,-7,j*5,j===0?-2:-4],'#d66b27',2.8)
    if(index===6||index===1)box(-7,3,14,11,6,'#fffbed',null)
    if(index===3)box(-2,-19,4,13,2,bg,null)
    if(index===4){
      box(-7,4,14,9,5,'#ff888f',ink,1.2)
      for(const s of [-1,1])dot(s*2.6,8.5,1.2,ink)
    }
    for(const s of [-1,1]){
      if(mood==='flower'){
        const cx=s*7
        dot(cx-1.75,1,2.6,'#ff4367');dot(cx+1.75,1,2.6,'#ff4367')
        line([cx-4.2,2,cx,6.6,cx+4.2,2],null,0,'#ff4367')
      }else if(mood==='coin'){
        icon('spark',s*7,2,12,'#ee9710')
      }else if(mood==='tomato'||mood==='egg'){
        line([s*10,-1,s*4,2,s*10,5],dark,2.4)
      }else if(mood==='toast'||mood==='highfive'){
        line([s*7-3,3,s*7,.5,s*7+3,3],dark,2.3)
      }else if(index===5){
        box(s*7-6,-3,12,10,4,ink,null)
        line([s*7-2,3,s*7+1,-1],white,1.7)
      }else if(index===0||index===1||index===7&&s>0){
        line([s*7-2.7,3,s*7,1,s*7+2.7,3],dark,1.8)
      }else{
        dot(s*7,2,2.7,dark)
        dot(s*7-.5,1,.8,index===2?ink:white)
      }
      dot(s*11,7,2.3,index===2?'#c77788':'#ff908b')
      if(index===0||index===7)line([s*14,6,s*19,5],ink,1.4)
    }
    if(index===5&&!mood)line([-5,1,5,1],ink,2)
    if(index===1||index===6)dot(0,6,2.2,ink)
    if(mood==='tomato'||mood==='egg'){
      if(index!==4)dot(0,10,2.5,ink)
    }else if(index===0||index===7){
      line([-4,7,4,7,2,12,-2,12],ink,1.6,'#f47d82')
    }else if(index!==4)line([-3,8,0,10,3,8],dark,1.6)
    ctx.restore();dot(x,y,size*23/48,null,ink,Math.max(1.6,size/24))
  }
  function logo(x,y,size){
    ctx.save();ctx.translate(x,y);ctx.scale(size/48,size/48)
    ctx.rotate(-.2)
    box(-18,-16,36,34,10,yellow,ink,2.7,3.3)
    for(const s of [-1,1])dot(8*s,-4,3.3,ink)
    ctx.beginPath();ctx.arc(0,-2,10,.66,Math.PI-.66)
    ctx.lineWidth=2.8;ctx.strokeStyle=ink;ctx.stroke()
    ctx.rotate(.2)
    icon('spark',17,-15,17,'#b797ff')
    ctx.restore()
  }
  return Object.assign(ui,{box,path,text,line,dot,art,icon,hit,button,avatar,within,logo})
}
