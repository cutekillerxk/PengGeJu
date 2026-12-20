// Sample only consecutive moving frames, never the waiting time between turns.
// Hysteresis prevents a single GC pause from changing the look of the table.
export function frameBudget(){
  let previous,slow=0,healthy=0,limited=false
  return (now,moving)=>{
    const gap=now-previous
    previous=moving?now:undefined
    if(!(gap>0&&gap<160))return limited
    if(gap>29){
      healthy=0
      slow=Math.min(6,slow+1)
      if(slow>=5)limited=true
    }else{
      slow=Math.max(0,slow-1)
      if(++healthy>=40)limited=false
    }
    return limited
  }
}
