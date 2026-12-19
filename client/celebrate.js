// Short paper burst from the two sides of the results panel. Purely decorative.
export function celebrate(ui,width,height,t){
  const ctx=ui.ctx
  const colors=['#ffc724','#ff867c','#54d4ac','#ad91ff']
  ctx.save()
  ctx.globalAlpha=Math.min(1,(1-t)*3)
  for(let i=0;i<24;i++){
    const side=i%2===0?1:-1
    const v=((i*37)%19)/19
    const x=width/2+side*(Math.min(245,width/2)-t*(42+v*width*.45))
    const y=height*.31-t*(300+v*350)+(height*.78+260)*t*t
    ctx.save()
    ctx.translate(x,y);ctx.rotate(i+t*(i%6+5))
    ctx.scale(.82+Math.sin(i+t*12)*.4,1)
    ui.box(-4,-7,8,14,2,colors[i%4],'#151933',1)
    ctx.restore()
  }
  ctx.restore()
}
