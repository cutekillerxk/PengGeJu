// Read the same public actions on every device. A seat stores no player,
// room, card, answer or vote target. Two people may have the same avatar.
const expressions={
  clap:'happy',nice:'coin',laugh:'happy',think:'think',wow:'shock',cheer:'happy',
  legend:'shades',monster:'smirk',sweat:'sweat',lucky:'coin',mercy:'cry',brave:'focus',
  shock:'shock',smirk:'smirk',cry:'cry',blank:'blank',
}
const presents={
  flower:'flower',coin:'coin',tomato:'tomato',egg:'egg',highfive:'happy',toast:'happy',
  salute:'salute',confetti:'happy',roundToast:'happy',joinedToast:'happy',
  pairedToast:'happy',pairedFive:'happy',
}

function reactions(frame,s,hit){
  const {now,seats}=frame
  for(const e of s.bubbles||[]){
    const age=now-e.at
    if(age<0||age>=1900||s.quiet&&e.id!==s.session?.id)continue
    const sender=seats.get(e.id)
    const target=seats.get(e.targetId)
    if(!sender&&!target)continue
    const mood=presents[e.kind]
    if(!mood){
      if(sender&&expressions[e.kind])sender.emote={mood:expressions[e.kind],age}
      if(target&&e.chorus&&expressions[e.kind])target.emote={mood:'happy',age}
      continue
    }
    const together=e.kind==='pairedFive'||e.kind==='pairedToast'||e.kind==='joinedToast'
    const fling=mood==='tomato'||mood==='egg'
    if(sender)sender.emote={mood:fling?'smirk':mood==='salute'?'salute':'happy',age}
    if(target&&age>=hit&&e.kind!=='roundToast'){
      target.emote={mood:together?'happy':mood,age:age-hit}
    }
  }
}

function publicEvent(frame,old,g,feedback){
  const {seats,now}=frame
  function react(id,mood){
    const seat=seats.get(id)
    if(seat)seat.pulse={at:now,mood}
  }
  const type=g.lastEvent?.type
  if(feedback.boom){
    const actor=g.lastAction?.id
    for(const id of seats.keys())react(id,id===actor?'smirk':'shock')
  }
  if(g.lastEvent?.alarm)react(g.lastEvent.id,'shock')
  if(type==='rescue')react(g.lastEvent.id,'salute')
  if(frame.gameId==='poker'&&g.phase!=='ended'&&['allIn','raise','call'].includes(type)&&
      g.players.some(p=>p.id===g.lastEvent.id&&p.allIn)){
    for(const p of g.players)if(!p.folded)react(p.id,p.allIn?'shades':'shock')
  }
  if(feedback.ready)react(feedback.actor,'happy')
  // A forced draw can happen in the very same update as the throw.
  if(g.top&&['draw','play','catch','challenge','accept'].includes(type)&&
      !(type==='play'&&['7','0'].includes(g.top.value))){
    for(const [id,seat] of seats){
      const extra=seat.count-old.seats.get(id)?.count
      if(extra>1)react(id,extra>=4?'cry':'sweat')
    }
  }
  for(const id of feedback.winners||[])react(id,'happy')
}

export function characterFrame(ui,s,now){
  const room=s.room
  if(!room||s.modal||s.online===false){ui.characters=null;return}
  const g=room.game,ended=g?.phase==='ended'
  const prior=ui.characters
  const old=prior?.code===room.code&&prior?.serial===room.serial&&prior?.gameId===room.gameId&&
    prior?.hand===g?.handNumber&&prior?.playing===!!g?prior:null
  const animated=!ui.reducedMotion&&!ui.lowFx
  const frame=ui.characters={
    code:room.code,serial:room.serial,gameId:room.gameId,hand:g?.handNumber,playing:!!g,
    now,animated,next:Infinity,seats:new Map(),feedback:ui.feedback
  }
  const actor=g?.phase==='rescue'?g.rescuerId:g?.turnId
  const winners=ended&&!g.voided?(g.winnerIds||g.winners?.map(w=>w.id)||[]):[]
  for(const [i,p] of (g?.players||room.players).entries()){
    const out=p.alive===false
    const waiting=!out&&(g?.phase==='vote'?!p.voted:g?.phase==='reveal'?!p.confirmed:
      g?.phase==='answer'||g?.phase==='predict'?!p.done:false)
    const active=!ended&&(actor!=null?p.id===actor:waiting&&s.session?.id===p.id)
    const hot=!!(active&&ui.clock?.hot)
    const burnt=out&&g?.danger!=null
    const winner=winners.includes(p.id)
    const urgent=hot||active&&['penalty','rescue','route'].includes(g.phase)
    const mood=winner?'happy':out||p.folded?'down':!ended&&p.allIn?'shades':
      urgent||waiting&&ui.clock?.hot?'sweat':active?'focus':
      g?.phase==='rescue'&&g.drawId===p.id?'shock':waiting?'think':null
    const before=old?.seats.get(p.id)?.pulse
    const pulse=before&&now>=before.at&&now-before.at<1400&&!ui.feedback?.deal&&
      (!ended||winner&&before.mood==='happy')?before:null
    const seed=i*977+(p.avatar||0)*223
    frame.seats.set(p.id,{seed,mood,active,hot,burnt,winner,pulse,count:p.count})
  }
  if(g&&old&&ui.feedback&&!ui.feedback.deal&&ui.feedback!==old.feedback&&
      (ui.tween<1||ui.reducedMotion))publicEvent(frame,old,g,ui.feedback)
  // Light effects still travel to the seat. Only reduced motion skips the flight.
  reactions(frame,s,ui.reducedMotion?0:560)
}

// The app already samples its clock every 80 ms. Reuse that tick for small
// changes and sleep completely when there are no portraits on screen.
export function characterTick(ui,s,now){
  return !s.modal&&!s.reducedMotion&&!ui.lowFx&&!!s.room&&now>=ui.characters?.next
}

export function characterPose(ui,id,fallback){
  const frame=ui.characters,seat=frame?.seats.get(id)
  if(!seat)return {mood:presents[fallback]||expressions[fallback]||fallback}
  const {now,animated}=frame
  const {seed,active,hot,burnt,winner,pulse,emote}=seat
  const age=emote?.age??(pulse?now-pulse.at:Infinity)
  const mood=emote?.mood||(winner?'happy':burnt?'down':pulse?.mood||fallback||seat.mood)
  const pose={active,hot,mood,burnt}
  if(!animated)return pose
  // Stagger blinks by seat, with no random calls or per-avatar timers.
  const cycle=3400+seed%1949
  const phase=(now+seed)%cycle
  const idle=!mood||mood==='focus'
  const blink=idle&&phase<174
  const t=now+seed
  const lift=Math.min(1,Math.max(0,1-age/550))
  const hop=lift*Math.abs(Math.sin(lift*2*Math.PI))
  const jolt=mood==='egg'||mood==='tomato'||mood==='shock'
  const breath=Math.sin(t/(active?380:572))
  pose.blink=blink
  pose.bob=(mood==='down'?2.6:active?-1.2:0)+breath*.72-hop*3.8
  pose.tilt=(active?.016:.035)*Math.sin(t/757)+(jolt?.24:mood==='smirk'?-.18:.08)*hop
  pose.wave=mood==='happy'||mood==='flower'?Math.sin(t/128)*1.1+hop*2:0
  pose.ear=breath*.045+hop*.17
  if(lift>0)ui.animating=true
  frame.next=Math.min(frame.next,now+(blink||phase>cycle-250||age<1300?80:240))
  return pose
}
