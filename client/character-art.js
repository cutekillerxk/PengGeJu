// Portraits use a 48-unit disc. Ears, brows, eyes, muzzle and paws are
// separate layers. Keep motion inside the same clipped hit area as the seat.
const ink='#181933',white='#fffdf4',pink='#ff969b'
const fur=[white,'#fda14c','#343553','#fffaff','#ffb6bb',white,'#fff1ca','#ffb94d']
const bg=['#ffc536','#64d9c2','#ba92ff','#7ecaff','#ffda4e','#ff8767','#8ce0ae','#ffb6d7']
const accent=['#a675ee','#ff4762','#69dfcd','#ff88ae','#68b4ff','#36d8ee','#48c091','#ec5847']
const sides=[-1,1]
const tau=Math.PI*2
const cat=i=>i===0||i===2||i===7

function fill(c,color,edge=ink,w=1.65){
  if(color){c.fillStyle=color;c.fill()}
  if(edge){c.lineWidth=w;c.strokeStyle=edge;c.stroke()}
}
function arc(c,x,y,w,h,color,edge=null,lw){
  c.beginPath();c.ellipse(x,y,w,h,0,0,tau)
  fill(c,color,edge,lw)
}
function curve(c,x,y,cx,cy,ex,ey,color,width){
  c.beginPath();c.moveTo(x,y);c.quadraticCurveTo(cx,cy,ex,ey)
  fill(c,null,color,width)
}

// Silhouettes and colours stay consistent as the character nods or waves.
// Leave the eyes, brows and mouth free for the live expressions.
function collar(ui,i){
  const {ctx:c,box,dot,line}=ui
  if(i===1||i===6){
    line([-10,14,10,14,1,22,-10,14],ink,1.4,accent[i])
    line([-4,16,.5,19,3,17],white,1)
  }else if(i===2||i===7){
    box(-10,14,20,4.5,2,accent[i],ink,1.2)
    dot(0,19,3.2,'#ffd64d',ink,1.3)
    line([-1.45,19,1.45,19],ink,1)
    dot(-1,17.6,.56,white)
  }else{
    c.beginPath()
    c.moveTo(0,16)
    c.bezierCurveTo(9,10,9,25,0,19)
    c.bezierCurveTo(-9,25,-9,10,0,16)
    fill(c,accent[i],ink,1.3)
    dot(0,17.6,1.9,accent[i],ink,1.15)
  }
}

function ears(ui,i,color,ear){
  const {ctx:c,box,dot,line}=ui
  for(const s of sides){
    c.save()
    c.scale(s,1)
    c.translate(9,-6)
    c.rotate(ear)
    if(i===3||i===5){
      c.rotate(i===3?.18:-.14)
      box(-6,-16,9,20,5,color,ink,1.7)
      box(-3.5,-13,4,15,2,pink,null)
    }else if(i===6){
      dot(2,-4,7,color,ink,1.8)
      dot(2,-4,3.7,'#e79872')
    }else if(i===4){
      c.beginPath();c.moveTo(-4,-2);c.quadraticCurveTo(2,-14,11,-3)
      c.quadraticCurveTo(14,1,6,4);c.closePath();fill(c,'#fa858c')
    }else{
      const width=i===1?2:0
      c.beginPath();c.moveTo(-7,-2)
      c.quadraticCurveTo(3,-12-width,6,-10-width)
      c.quadraticCurveTo(9,-8-width,6,5)
      c.closePath();fill(c,color)
      line([-1,-4,4.6,-8-width,4.4,0],null,0,i===1?'#b7552c':pink)
    }
    c.restore()
  }
}

function head(ui,i,p,color,detail){
  const {ctx:c,dot,box,line}=ui
  ears(ui,i,color,p.ear||0)
  // Single broad head silhouette with shaded lower cheeks.
  c.beginPath();c.moveTo(-16,0)
  c.bezierCurveTo(-14,-15,14,-15,16,0)
  c.bezierCurveTo(22,22,-22,22,-16,0)
  c.closePath()
  fill(c,color)
  c.save();c.clip()
  c.beginPath();c.moveTo(-17,3);c.bezierCurveTo(-13,17,13,17,17,3)
  c.lineTo(17,20);c.lineTo(-17,20);c.closePath()
  fill(c,'#702d591d',null)
  if(i===1){
    c.beginPath();c.moveTo(-.5,-12);c.lineTo(1,-12)
    c.bezierCurveTo(4,-10,0,0,8,3)
    c.bezierCurveTo(18,11,4,18,0,18)
    c.bezierCurveTo(-4,18,-18,11,-8,3)
    c.bezierCurveTo(0,0,-4,-10,-.5,-12)
    fill(c,white,null)
  }
  if(i===7)for(let j=-1;j<=1;j++)line([j*5,-11,j*4,j===0?-5:-6.5],'#cf6027',2.9)
  if(i===2)arc(c,-.5,-8,4,1.2,'#5b5a79')
  if(i===6||i===7)box(-7,2,14,11,6,white,null)
  if(detail){
    curve(c,-13,-4.1,-10,-8.6,-6,-8.8,'#ffffff75',1.35)
    if(i===4)line([-2,-8,.5,-6,3.5,-8],'#f0798b',1.35)
    if(i===6)for(const side of sides)dot(10*side,-4,1.4,'#cf8946')
  }
  if(p.burnt){
    for(const s of sides){
      dot(s*14,-4,8,'#29213247');dot(s*13,10,6,'#29213232')
      line([s*13,3,s*11,8],'#2921329a',1.6)
    }
  }
  c.restore()
  if(detail&&!p.burnt&&i===3)ui.icon('spark',-11,-10,9,'#ffcd45')
}

function eye(ui,s,i,mood,blink,small){
  const {ctx:c,dot,line,icon}=ui
  const x=s*7,y=.8,dark=i===2?'#ffeb89':ink
  if(mood==='flower'){
    dot(x-1.9,-.3,2.75,'#fd3660');dot(x+1.9,-.3,2.75,'#fd3660')
    line([x-4.5,.65,x,5.1,x+4.5,.65],null,0,'#fd3660')
  }else if(mood==='coin')icon('spark',x,y,12,'#ffb222')
  else if(mood==='egg'||mood==='tomato')line([s*10,-2,s*4,1,s*10,4],dark,2.35)
  else if(mood==='happy')curve(c,x-3,2,x,-3,x+3,2,dark,2.4)
  else if(mood==='blank')line([x-3,y,x+3,y],dark,2.2)
  else if(mood==='down'||blink){
    curve(c,x-3,.3,x,3,x+3,.3,dark,2.1)
    if(mood==='down')line([x-s*3,-3,x+s*2,-1],dark,1.45)
  }else if(mood==='cry'){
    ui.box(x-2,1,4,11,2,'#50c5ff',null)
    curve(c,x-3,1,x,-2,x+3,1,dark,2.2)
    line([x-s*3,-4.4,x+s*2,-2],dark,1.6)
  }else if(mood==='shock'){
    dot(x,y,4.6,white,ink,1.4)
    dot(x-.7*s,y,2.3,ink)
  }else if(mood==='smirk'&&s===1){
    curve(c,x-3,1,x,-1.8,x+3,1,dark,2.25)
    line([x-2,-4,x+2,-5],dark,1.45)
  }else{
    const pupil=i===2||mood==='sweat'
    if(pupil)dot(x,y,3.9,i===2?dark:white,ink,1.25)
    const dx=mood==='think'?1.1:0,dy=mood==='think'?-1:0
    dot(x+dx,y+dy,small?2.95:2.7,ink)
    if(!small)dot(x+dx-.75,y+dy-1,.93,white)
    if(mood==='focus')line([x-3*s,-2.7,x+2*s,-5],dark,2.1)
    else if(mood==='sweat'||mood==='think')curve(c,x-2.5*s,-5.6,x,-4,x+2*s,-4.2,dark,1.5)
  }
}

function face(ui,i,p,small){
  const {ctx:c,dot,box,line}=ui
  const {mood,blink}=p
  const cheeks=i===2?'#eb91a8':i===4?'#f87582':'#ff9287'
  const sunglasses=mood==='shades'||i===5&&(!mood||mood==='focus')
  for(const s of sides){
    arc(c,11*s,5,2.9,1.8,cheeks)
    if(cat(i)&&!small){
      line([s*14,5,s*19,4],ink,1.45)
      line([s*14,7.5,s*18,9],ink,1.4)
    }
    if(!sunglasses)eye(ui,s,i,mood,blink,small)
  }
  if(sunglasses){
    line([-16,-1,16,-1],ink,2.6)
    for(const s of sides){
      const x=s*7.4
      box(x-6.8,-3,13.6,9,4,'#302b57',ink,1.6)
      line([x-4,3,x,-1],white,1.8)
      if(!small)line([x,3,x+4,-1],'#88eefa',1.4)
    }
  }
  const dark=i===2?'#ffeb89':ink
  if(i===4){
    box(-7,4,14,8.5,5,'#ff848d',ink,1.5)
    for(const s of sides)arc(c,s*2.65,8.25,1.18,1.85,ink)
  }else{
    if(i===1||i===6)arc(c,0,4.9,2.65,1.9,ink)
    else if(!small)line([-1.6,4,0,5.5,1.6,4],null,0,i===2?pink:ink)
    if(mood==='cry'||mood==='shock'||mood==='tomato'||mood==='egg'){
      arc(c,0,9.5,mood==='cry'?4.2:2.5,3.4,'#a74465',dark,1.6)
    }else if(mood==='blank'||mood==='think')line([-3,9,3,9],dark,1.8)
    else if(mood==='down'||mood==='sweat')curve(c,-3,10,0,6.5,3,10,dark,1.9)
    else if(mood==='smirk')curve(c,-3,8,0,11,5,6,dark,2)
    else if(['happy','flower','coin'].includes(mood)||!mood&&cat(i)){
      c.beginPath();c.moveTo(-4,7.2);c.lineTo(4,7.2)
      c.bezierCurveTo(3,14.1,-3,14.1,-4,7.2)
      fill(c,'#ff7481',dark,1.5)
    }else curve(c,-3.5,8,0,12,3.5,8,dark,1.8)
  }
  if(mood==='sweat'||mood==='egg'||mood==='shock'){
    c.beginPath();c.moveTo(13,-11)
    c.bezierCurveTo(22,-2,7,0,13,-11)
    fill(c,'#5adeff',ink,1.4)
    dot(13,-6,.8,white)
  }
  if(p.burnt){
    c.save();c.rotate(-.4)
    box(-5,-11,10,4.5,2,white,ink,1.1)
    line([0,-10,0,-7.5],'#ff766b',1.5);line([-1.3,-8.8,1.3,-8.8],'#ff766b',1.5)
    c.restore()
  }
}

export function portrait(ui,index,x,y,size,p){
  const {ctx:c,dot,line}=ui
  const i=fur[index]?index:0
  const color=fur[i],small=size<30||ui.lowFx
  const detail=!small&&size>=42
  const {mood,bob=0,tilt=0,wave=0}=p
  c.save()
  c.lineCap='round';c.lineJoin='round'
  c.translate(x,y);c.scale(size/48,size/48)
  dot(0,0,23,p.hot?'#ff996b':p.active?'#ffdb60':bg[i])
  c.clip()
  if(!small){
    dot(7,-14,20,'#ffffff34')
    if(p.active)for(const s of sides)line([s*19,-7,s*20,-4],white,2)
    if(detail)dot(0,0,21.5,null,'#ffffff80',1.4)
  }
  c.translate(0,bob)
  arc(c,0,20,12,10,color,ink)
  if(!small){
    arc(c,0,21,7,6,i===2?'#8180a5':'#fff6de')
    collar(ui,i)
  }
  c.save();c.rotate(tilt)
  head(ui,i,p,color,detail)
  face(ui,i,p,small)
  c.restore()
  if(!small||mood==='salute'||mood==='happy'){
    for(const s of sides){
      const rise=mood==='salute'&&s===1?17:
        mood==='think'&&s===1?8:mood==='happy'||mood==='flower'?6+wave*s:p.active?3:0
      const px=s*(rise>9?14:rise?11:9)
      c.save();c.translate(px,17.5-rise);c.rotate(s*(rise>9?-.9:rise?.22:-.34))
      arc(c,0,0,4.5,5,color,ink,1.6)
      if(!small&&rise>5)arc(c,0,.5,2.45,2,pink)
      c.restore()
    }
  }
  c.restore()
  dot(x,y,size*23/48,null,ink,Math.max(1.45,size/24))
}
