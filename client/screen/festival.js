import {draw,el,portrait} from './draw.js'

const ink='#141432', gold='#ffd046', shade='#df771e', cream='#fff7d3'
export const modeName=f=>f.mode==='random'?'随机派对':f.mode==='league'?'聚会锦标赛':'自由娱乐'
export const stageText=f=>f.phase==='awards'?'共完成 '+f.completed+' 轮':'第 '+f.round+' / '+f.plan.length+' 轮'
export const planned=f=>!!(f&&f.mode!=='free'&&f.plan?.length)
export const stepText=(f,titles)=>{
  if(f.phase==='awards')return '比赛结束'
  const next=f.plan[f.round]
  const current=f.plan[f.round-1]
  if(f.phase==='between')return next?'下一轮　'+titles[next]:'准备颁奖'
  return (f.phase==='ready'?'准备开始　':'正在进行　')+titles[current]
}
const grade=rank=>rank===1?'gold':rank===2?'silver':rank===3?'bronze':'plain'

function cup(){
  return draw(document.createElement('canvas'),84,84,({ctx:c,box,line,icon})=>{
    c.lineCap=c.lineJoin='round'
    for(const side of [-1,1]){
      c.save()
      c.translate(42,0);c.scale(side,1)
      const handle=()=>{c.beginPath();c.moveTo(16,16);c.lineTo(33,16);c.quadraticCurveTo(35,39,13,40);c.stroke()}
      c.strokeStyle=ink;c.lineWidth=11;handle()
      c.strokeStyle=gold;c.lineWidth=5;handle()
      c.restore()
    }
    box(36,40,12,25,2,gold,ink,3)
    c.beginPath();c.moveTo(21,11);c.lineTo(63,11);c.bezierCurveTo(63,65,21,65,21,11)
    c.fillStyle=gold;c.fill();c.strokeStyle=ink;c.lineWidth=3.5;c.stroke()
    box(18,6,48,9,4,cream,ink,3)
    line([28,20,30,29],cream,3.5)
    icon('spark',42,30,23,cream)
    box(26,59,32,9,3,shade,ink,3)
    box(20,66,44,11,3,gold,ink,3)
  })
}

function scoreRow(p,all,index){
  const previous=p.points-p.last
  const oldRank=previous>0?1+all.filter(q=>q.points-q.last>previous).length:0
  const change=oldRank?oldRank-p.rank:0
  const trend=change?el('trend '+(change>0?'rise':'fall'),(change>0?'↑':'↓')+Math.abs(change)):null
  const progress=el('score-track',el('past'),el('gain'))
  const max=Math.max(1,all[0].points)
  progress.style.setProperty('--past',Math.max(0,previous)/max*100+'%')
  progress.style.setProperty('--gain',p.last/max*100+'%')
  const row=el('score-row '+grade(p.rank),el('place',p.rank),portrait(p),el('name',p.name),
    el('trend-box',trend),progress,el('latest',p.last>0?'+'+p.last:''),el('score-total',p.points,' 分'))
  row.dataset.seat=p.id
  row.style.setProperty('--order',index)
  return row
}

export function standings(f,index){
  const rows=f.ranking.slice(index*6,index*6+6)
  const head=el('score-heading',cup(),el('score-label','聚会积分榜'),
    el('score-sub',modeName(f)+'　·　'+stageText(f)))
  const body=el('score-list',...rows.map((p,i)=>scoreRow(p,f.ranking,i)))
  if(!rows.length)body.append(el('no-scores','首轮结算后，真人玩家将在这里上榜。'))
  return el('festival-scores',head,body)
}

// Draw a symmetric laurel wreath around the same portraits as the table.
// All the lighting, arcs and leaves use CSS / canvas, with no asset requests.
function wreath(){
  const canvas=draw(document.createElement('canvas'),230,166,({ctx:c,line,icon})=>{
    c.lineJoin=c.lineCap='round'
    c.translate(115,80)
    for(const side of [-1,1]){
      c.save();c.scale(side,1)
      c.beginPath();c.moveTo(25,66);c.quadraticCurveTo(99,61,95,-30)
      c.lineWidth=4;c.strokeStyle=gold;c.stroke()
      const leaf=(x,y,a,w)=>{
        c.save();c.translate(x,y);c.rotate(a);c.scale(w,w)
        c.beginPath();c.moveTo(0,0);c.quadraticCurveTo(-12,-8,1,-25);c.quadraticCurveTo(10,-12,0,0)
        c.fillStyle=gold;c.fill()
        line([1,-5,1,-13],cream,1.8)
        c.restore()
      }
      const stems=[[48,61],[65,53],[79,39],[88,22],[93,3],[95,-15]]
      stems.forEach(([x,y],i)=>{
        leaf(x,y,1.91-i*.26,1-i*.028)
        leaf(x,y,.40-i*.23,.72)
      })
      leaf(95,-25,-.17,1.16)
      icon('spark',79,-57,23,cream)
      icon('spark',103,-66,11,gold)
      c.restore()
    }
  })
  canvas.className='wreath'
  return canvas
}

function winner(p){
  const node=el('winner',el('award-picture',wreath(),el('award-ring',portrait(p)),el('award-star','★')),el('award-name',p.name))
  node.dataset.seat=p.id
  return node
}

export function ceremonyPages(f){
  const pages=[]
  for(const award of f.awards){
    for(let i=0;i<award.players.length;i+=3){
      pages.push({award,winners:award.players.slice(i,i+3),offset:i})
    }
  }
  return pages
}

export function ceremony(f,frames,index){
  const frame=frames[index]
  const {award,winners,offset}=frame??{}
  const count=winners?.length||0
  const subject=el('award-ribbon',el('award-title',award?.title||'举杯庆祝'))
  const row=el('winners winners-'+count,...(winners||[]).map(winner))
  if(!count)row.append(cup())
  const tie=award?.players.length>3?'　·　共同获奖 '+(offset+1)+'–'+(offset+count)+' / '+award.players.length:''
  const reason=el('award-reason',award?.reason||'本场暂无个人奖项，感谢大家一起参与。',tie)
  const label=el('stage-label','✦　颁奖典礼　✦')
  // Light beams and border bulbs remain fixed as names change.
  return el('ceremony',el('beam beam-left'),el('beam beam-right'),el('bulbs'),el('stage-floor'),
    el('award-content',label,subject,row,reason),el('stage-note',modeName(f)+'　·　'+f.completed+' 轮'))
}
