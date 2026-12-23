const unit=x=>Math.max(0,Math.min(1,x))

// Rebuild an anonymous tally from the published totals, never from which
// person voted. Late viewers, replayed snapshots and reduced motion skip it.
export function revealTime(ui,previous){
  const motion=ui.motion
  if(!motion||motion.old?.phase!==previous||ui.reducedMotion)return 1
  return unit(motion.elapsed/810)
}

export function ballot(ui,p,cx,cy,size){
  const prior=ui.motion?.old
  if(prior?.phase!=='vote'||!p.votes||!prior.players?.some(q=>q.id===p.id&&q.alive))return
  const t=revealTime(ui,'vote')
  if(t>=1)return
  const x=cx+size*.37,y=cy-size*.29
  const step=t*(p.votes+.8)
  const progress=step%1
  const scale=ui.lowFx?0:Math.sin(progress*Math.PI)
  const r=Math.min(11,size*.32)
  if(t>.46&&ui.ballotTop===p.votes){
    const pulse=Math.sin((t-.46)*Math.PI/.54)
    ui.dot(cx,cy,size/2+1.5+pulse*3,null,'#ed9d15',2+pulse*1.8)
  }
  if(step<p.votes&&!ui.lowFx){
    const dy=y-(1-progress)*Math.min(18,size*.44)
    ui.box(x-6,dy-8,12,14,2,'#fffaf0','#201c3b',1.2)
    ui.icon('check',x,dy,9,'#6541ad')
  }
  ui.dot(x,y,r+scale*1.6,'#512b8a','#fff5d7',1.4)
  ui.text(Math.min(p.votes,Math.floor(step)),x,y,11,'#ffffff',900,'center',r*1.75)
}

export function unanimous(g){
  const {votes,counts}=g.result||{}
  return votes>=2&&votes===g.players.length&&counts.includes(votes)
}

export function streamers(ui,w,y,h,t){
  if(ui.reducedMotion||t>=1)return
  const {ctx}=ui
  ctx.save()
  ctx.beginPath();ctx.rect(0,y,w,h);ctx.clip()
  ctx.globalAlpha*=Math.min(1,(1-t)*4)
  for(const side of [-1,1]){
    for(let i=0;i<(ui.lowFx?4:15);i++){
      const u=unit((t-i%4*.04)/.84)
      const arc=4*u*(1-u)
      const x=(side===1?w:0)-side*(u*(14+(i*37%80))+arc*4)
      const cy=y+h*.85-arc*(21+i*17%h)+u*15
      ctx.save()
      ctx.translate(x,cy);ctx.rotate(side*(u*7+i))
      ui.box(-2,-4,4,8,1,['#7141cf','#e64073','#027d73','#ffffff'][i%4],null)
      ctx.restore()
    }
  }
  ctx.restore()
}
