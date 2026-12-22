import {painter} from './draw.js'

const $ = id => document.getElementById(id)
const ticket = location.hash.slice(1) || sessionStorage.getItem('viewer')
if(ticket) sessionStorage.setItem('viewer',ticket)
history.replaceState(null,'','/')
const games={spy:'谁是卧底',uno:'UNO',ddz:'斗地主',poker:'德州扑克',fuse:'拆弹搭档',sync:'默契大考验',dice:'吹牛骰子',sketch:'你画我猜',tianji:'田忌赛马'}
const modes={friends:'无机器人局',practice:'陪练局'}
const labels={normal:'正常',suspect:'疑似测试',test:'测试'}
const labelFilters={all:'全部标签',...labels}
function fill(id,labels){
  for(const [value,name] of Object.entries(labels))$(id).add(new Option(name,value))
}
for(const id of ['game','dg'])fill(id,{all:'全部游戏',...games})
for(const id of ['mode','dm'])fill(id,{all:'全部对局',...modes})
fill('label',labelFilters)
fill('target-label',labels)

function el(tag,label,cls) {
  const node=document.createElement(tag)
  if(label!=null)node.textContent=label
  if(cls)node.className=cls
  return node
}
function action(text,fn,cls){
  const b=el('button',text,cls)
  b.onclick=fn
  return b
}
function portrait(index){
  const c=el('canvas')
  c.width=c.height=96
  painter(c.getContext('2d'),{}).avatar(index,48,48,92)
  return c
}
painter($('logo').getContext('2d'),{}).logo(48,48,86)
function row(parent,values,tag='td') {
  const tr=el('tr')
  for(const item of values){
    const cell=el(tag)
    cell.append(item)
    tr.append(cell)
  }
  parent.append(tr)
  return tr
}
const badge=id=>el('span',games[id],'game '+id)
const chip=id=>el('span',labels[id],'tag '+id)
const points=n=>el('span',n>0?'+'+n:n,n>0?'positive':n<0?'negative':'dim')
const rate=(won,played)=>played?Math.round(won/played*1000)/10+'%':'—'
const pad=value=>String(value).padStart(2,'0')
function date(ms){
  if(!ms)return '—'
  const d=new Date(ms)
  return d.getFullYear()+'/'+pad(d.getMonth()+1)+'/'+pad(d.getDate())+' '+pad(d.getHours())+':'+pad(d.getMinutes())
}
function pager(id,{total,page,pageSize},fn,unit){
  const pages=Math.max(1,Math.ceil(total/pageSize))
  const prev=action('上一页',()=>fn(page-1)),next=action('下一页',()=>fn(page+1))
  prev.disabled=page<=1
  next.disabled=page>=pages
  $(id).replaceChildren(el('span','共 '+total+' '+unit),prev,el('b',page+' / '+pages),next)
}

async function read(query){
  const response=await fetch('/report',{method:'POST',headers:{'Content-Type':'application/json','X-PGJ-View':ticket||''},body:JSON.stringify(query)})
  if(!response.ok)throw Error('连接失败')
  return response.json()
}
const errorText='未能读取数据，请检查网络。若窗口已过期，请重新打开「查看用户数据库」。'
let listSeq=0, detailSeq=0, uid, pageNow=1, debounce
const number = n=>Number.isFinite(n)&&n>=0
const amount = (n,unit='')=>number(n)?n.toLocaleString('zh-CN')+unit:'—'
const timestamp = n=>number(n)&&n>0&&n<=8640000000000000
const toggle=$('toggle-runtime')
let expanded=!matchMedia('(max-width:680px)').matches
function expandRuntime(){
  toggle.setAttribute('aria-expanded',String(expanded))
  toggle.querySelector('span').textContent=expanded?'收起详情':'展开详情'
  $('runtime-details').hidden=toggle.hidden||!expanded
}
toggle.onclick=()=>{ expanded=!expanded; expandRuntime() }
function flag(id,label,state=''){
  $(id).className='flag '+state
  $(id).textContent=label
}
function reading(id,value,unit){
  $(id).replaceChildren(amount(value))
  if(number(value)&&unit)$(id).append(el('span',unit))
}
function distribution(runtime){
  const list=$('tables')
  list.replaceChildren()
  for(const [id,title] of Object.entries(games)){
    const count=runtime.games?.[id]
    const item=el('li',null,'bar-'+id)
    const progress=el('progress')
    progress.max=Math.max(1,number(runtime.active)?runtime.active:0)
    progress.value=number(count)?count:0
    // The adjacent count is the accessible value, even when the total is zero.
    progress.setAttribute('aria-hidden','true')
    item.append(el('span',title),progress,el('b',amount(count)))
    list.append(item)
  }
}
function protection({now,pendingResults,pendingRooms,backupAt,backupFailedAt}){
  const success=timestamp(backupAt), failure=timestamp(backupFailedAt)
  const failed=failure&&(!success||backupFailedAt>backupAt)
  const late=success&&timestamp(now)&&now-backupAt>36*3600_000
  const queued=pendingResults>0||pendingRooms>0
  for(const [id,n,unit] of [['pending-results',pendingResults,' 局'],['pending-rooms',pendingRooms,' 桌']]){
    $(id).textContent=amount(n,unit)
    $(id).classList.toggle('negative',n>0)
  }
  $('backup-at').textContent=success?date(backupAt):'—'
  $('failure-row').hidden=!failed
  $('failed-at').textContent=failed?date(backupFailedAt):''
  if(failed)flag('backup-state','备份失败','alert')
  else if(late)flag('backup-state','备份已超 36 小时','alert')
  else if(success)flag('backup-state','已备份','ready')
  else flag('backup-state','暂无备份记录')
  return queued||failed||late
}
function runtimeStatus(meter){
  const r=meter?.runtime
  const hasModel=typeof meter?.douzero==='boolean'
  const started=meter?.startedAt
  $('runtime').classList.remove('stale')
  $('metrics').hidden=$('distribution').hidden=$('protection').hidden=$('fallback-row').hidden=!r
  $('decisions').hidden=!hasModel
  toggle.hidden=!r&&!hasModel
  $('runtime').classList.toggle('legacy',!r)
  $('since').textContent=timestamp(started)?'启动于 '+date(started):''
  $('runtime-note').hidden=!!r
  $('runtime-note').textContent=r?'':'当前服务未上报运行指标，仍可查看账号和战绩。'
  if(hasModel){
    const {rulePlays,finishPlays,modelPlays,douzero}=meter
    flag('model',douzero?'DouZero WP 就绪':'DouZero 未启用',douzero?'ready':'')
    $('model-plays').textContent=amount(modelPlays,' 次')
    $('finish-plays').textContent=amount(finishPlays,' 次')
    $('rule-plays').textContent=amount(number(rulePlays)&&number(finishPlays)?rulePlays-finishPlays:null,' 次')
    $('fallbacks').textContent=amount(r?.aiFallbacks,' 次')
  }
  if(r){
    reading('online',r.online)
    reading('rooms',r.rooms)
    $('playing').textContent=number(r.active)?amount(r.active,' 桌游戏中'):'游戏桌数待上报'
    reading('delay',number(r.loopP95Ms)?Math.round(r.loopP95Ms*10)/10:null,'ms')
    reading('memory',number(r.rssMiB)?Math.round(r.rssMiB*10)/10:null,'MiB')
    distribution(r)
    if(protection(r))flag('health','需关注','alert')
    else flag('health','已同步','ready')
  }else flag('health','指标未上报')
  expandRuntime()
}
let selectedDate,lastScope='live',denied=false
function activity(days){
  const chart=$('daily')
  const peak=Math.max(1,...days.map(d=>d.active))
  const today=days.at(-1)?.date
  const selected=days.find(d=>d.date===selectedDate)??days.at(-1)
  chart.replaceChildren()
  function choose(d){
    selectedDate=d.date===today?null:d.date
    for(const b of chart.children)b.setAttribute('aria-pressed',String(b.dataset.date===d.date))
    $('day').replaceChildren(el('b',d.date.slice(5).replace('-','/')),amount(d.active,' 个活跃账号')+' · '+amount(d.matches,' 局')+' · '+amount(d.participations,' 人次'))
  }
  for(const d of days){
    const b=action(null,()=>choose(d))
    b.dataset.date=d.date
    const bar=el('i')
    bar.style.height=(d.active/peak*88)+'px'
    b.append(el('b',amount(d.active)),bar,el('span',d.date===today?'今天':d.date.slice(5).replace('-','/')))
    b.setAttribute('aria-label',d.date+'，'+amount(d.active,' 个活跃账号'))
    chart.append(b)
  }
  if(selected)choose(selected)
  else $('day').textContent='暂无统计'
}
function heat(items,participations){
  $('participations').textContent='累计 · '+amount(participations,' 人次')
  const peak=Math.max(1,...items.map(r=>r.matches))
  $('heat').replaceChildren()
  for(const r of [...items].sort((a,b)=>b.matches-a.matches||b.participations-a.participations)){
    const total=el('div',null,'total')
    const bars=el('span')
    const friends=r.matches-r.practice
    for(const [type,count] of [['friends',friends],['practice',r.practice]]){
      const bar=el('i',null,type)
      bar.style.width=(count/peak*100)+'%'
      bars.append(bar)
    }
    total.append(bars,el('b',amount(r.matches)))
    row($('heat'),[badge(r.gameId),total,...[friends,r.practice,r.active,r.participations].map(n=>amount(n))])
  }
}
function analytics(data){
  $('analytics').hidden=$('scope-box').hidden=$('label').hidden=!data
  $('title').textContent=data?'运营概览':'全站概览'
  if(!data){
    $('label').value='all'
    $('scope').value=lastScope='live'
    return
  }
  const {scope,counts}=data
  $('scope').value=lastScope=scope
  $('scope-note').textContent=scope==='live'?'含 '+amount(counts.suspect,' 个疑似测试账号'):
    scope==='normal'?'已排除测试和疑似测试':'含测试和疑似测试'
  const totals={...counts,all:counts.normal+counts.test+counts.suspect}
  for(const o of $('label').options)o.text=labelFilters[o.value]+' · '+amount(totals[o.value])
  activity(data.daily)
  heat(data.games,data.participations)
}
function updateStatus({summary,analytics:data},meter,canLabel) {
  const {users,active,practice,matches}=summary
  for(const [id,n] of Object.entries({users,active,practice,friends:matches-practice}))$(id).textContent=n.toLocaleString()
  $('overview').classList.remove('stale')
  $('access').textContent=canLabel===true&&data&&!denied?'可修改账号标签':'云端只读'
  analytics(data)
  runtimeStatus(meter)
  const updated=new Date(timestamp(meter?.runtime?.now)?meter.runtime.now:Date.now())
  $('sync').textContent='更新于 '+updated.toLocaleTimeString('zh-CN',{hour12:false})
  $('sync').dateTime=updated.toISOString()
}
async function directory(page=1) {
  clearTimeout(debounce)
  const seq=++listSeq
  const gameId=$('game').value
  $('refresh').disabled=true
  $('notice').textContent='正在查询…'
  try {
    const {report,meter,canLabel}=await read({q:$('q').value,gameId,mode:$('mode').value,sort:$('sort').value,page,
      scope:$('scope').value,label:$('label').value})
    if(seq!==listSeq)return
    pageNow=report.page
    updateStatus(report,meter,canLabel)
    $('players').replaceChildren()
    $('head').replaceChildren()
    const columns=gameId==='all'?Object.keys(games):[gameId]
    row($('head'),['玩家 / UID','局数','胜场','胜率',...columns.map(id=>games[id]+'分'),'最近对局',''], 'th')
    for(const p of report.users){
      const name=el('div',null,'player')
      const text=el('div')
      const meta=el('small',p.uid)
      if(Object.hasOwn(labels,p.label))meta.append(chip(p.label))
      text.append(el('b',p.name),meta)
      name.append(portrait(p.avatar),text)
      const open=()=>showPlayer(p.uid)
      const link=action('详情 ›',e=>{e.stopPropagation();open()},'link')
      link.setAttribute('aria-label','查看 '+p.name+' 的战绩')
      row($('players'),[name,p.played,p.won,rate(p.won,p.played),...columns.map(id=>points(p.scores[id]??0)),
        el('span',date(p.lastAt),'dim'),link]).onclick=open
    }
    $('notice').textContent=report.total?'':'没有符合条件的玩家，试试重置筛选。'
    pager('pages',report,directory,'个账号')
  }catch{
    if(seq===listSeq){
      $('notice').textContent=errorText
      $('players').replaceChildren()
      $('pages').replaceChildren()
      const cached=$('sync').hasAttribute('datetime')
      if(!cached)$('sync').textContent='刷新失败'
      $('scope').value=lastScope
      $('overview').classList.add('stale')
      $('runtime').classList.add('stale')
      flag('health','刷新失败','alert')
      $('runtime-note').textContent=cached?'未能刷新，当前仍显示上次读取的数据。':errorText
      $('runtime-note').hidden=false
      if(!cached)toggle.hidden=true
    }
  }finally{if(seq===listSeq)$('refresh').disabled=false}
}
let target=null,saving=false,detailPage=1
function labelStatus(text,failed=false){
  $('label-status').textContent=text
  $('label-status').classList.toggle('failed',failed)
}
function editing(open){
  $('editor').hidden=!open
  $('personal').hidden=open
  $('edit-label').hidden=open||!target
}
function preview(){
  const label=$('target-label').value
  const same=label===target.label
  $('save-label').disabled=same||saving
  $('change-note').textContent=same?'请选择与当前不同的标签。':
    target.name+'（UID '+target.uid+'）将从「'+labels[target.label]+'」改为「'+labels[label]+'」。'
}
$('target-label').onchange=preview
$('edit-label').onclick=()=>{
  labelStatus('')
  editing(true)
  $('target-label').value=target.label
  preview()
  $('target-label').focus()
}
$('cancel-label').onclick=()=>{
  labelStatus('')
  editing(false)
  $('edit-label').focus()
}
$('detail').oncancel=e=>{
  if(saving||!$('editor').hidden){
    e.preventDefault()
    if(!saving)$('cancel-label').click()
  }
}
$('save-label').onclick=async()=>{
  const label=$('target-label').value
  if(!target||saving||label===target.label)return
  const {uid,version}=target
  saving=true
  const controls=['edit-label','save-label','cancel-label','target-label','close']
  for(const id of controls)$(id).disabled=true
  labelStatus('正在保存…')
  try{
    // A lost reply may mean the change was committed. Re-read before another attempt.
    const {report}=await read({action:'setLabel',uid,label,version}).catch(()=>({}))
    if(report?.reason==='busy'){
      labelStatus('服务繁忙，未能保存。请稍后重试。',true)
      return
    }
    const messages={
      conflict:'标签已在别处修改。请核对最新标签后再操作。',
      missing:'该账号已不存在，请关闭详情查看最新列表。',
      denied:'没有标签修改权限。本次访问已切换为只读。',
      invalid:'本次修改未被接受，请核对标签后重试。'
    }
    const ok=report?.ok===true&&report.uid===uid&&report.label===label
    if(report?.reason==='denied'){
      denied=true
      $('access').textContent='云端只读'
    }
    labelStatus(ok?'标签已更新为「'+labels[label]+'」。':messages[report?.reason]||'未能确认保存结果，请核对最新标签。',!ok)
    target=null
    editing(false)
    if(report?.reason==='missing'){
      $('label-line').hidden=$('personal').hidden=true
      await directory(pageNow)
    }else await Promise.all([directory(pageNow),details(detailPage)])
  }finally{
    saving=false
    for(const id of controls)$(id).disabled=false
    if($('editor').hidden)$('close').focus()
  }
}
function showPlayer(id){
  uid=id
  labelStatus('')
  editing(false)
  $('dg').value=$('game').value
  $('dm').value=$('mode').value
  $('identity').replaceChildren(el('b','玩家详情'))
  $('stats').replaceChildren()
  $('detail').showModal()
  $('detail').scrollTop=0
  details()
}
function scores(stats,mode){
  $('stats').replaceChildren()
  for(const id of Object.keys(games)){
    const r=stats.filter(item=>item.gameId===id&&(mode==='all'||mode===item.mode))
    const sum=field=>r.reduce((a,b)=>a+b[field],0)
    const played=sum('played'),won=sum('won')
    const box=el('div',null,'score-row')
    box.append(badge(id),el('span',played+' 局 · '+won+' 胜 · '+(id==='poker'?'正收益率 ':'胜率 ')+rate(won,played)))
    const score=el('strong')
    score.append(points(sum('score')))
    box.append(score)
    $('stats').append(box)
  }
}
async function details(page=1){
  const seq=++detailSeq
  const mode=$('dm').value
  target=null
  $('label-line').hidden=$('edit-label').hidden=true
  $('stats').replaceChildren()
  $('records').replaceChildren()
  $('history').replaceChildren()
  $('blank').textContent='正在加载…'
  try{
    const {report,canLabel}=await read({uid,page,mode,gameId:$('dg').value})
    if(seq!==detailSeq)return
    const u=report.user
    detailPage=report.page
    if(Object.hasOwn(labels,u.label)){
      $('label-line').hidden=false
      $('current-label').replaceChildren(chip(u.label))
      if(canLabel===true&&!denied&&uid===u.uid&&Number.isSafeInteger(u.version)&&u.version>=0){
        target=u
        $('edit-label').hidden=false
      }
    }
    const box=el('div')
    const name=el('h2',u.name)
    name.id='name'
    box.append(name,el('small','UID '+u.uid+'  ·  注册于 '+date(u.createdAt)))
    $('identity').replaceChildren(portrait(u.avatar),box)
    scores(report.stats,mode)
    for(const r of report.recent){
      const result=r.won?'胜':r.gameId==='poker'&&r.change===0?'平':
        r.gameId==='tianji'&&r.change===0?'未胜':'负'
      row($('records'),[date(r.at),badge(r.gameId),modes[r.mode],result,points(r.change)])
    }
    $('blank').textContent=report.total?'':'该筛选下还没有对局记录'
    pager('history',report,details,'局')
  }catch{if(seq===detailSeq)$('blank').textContent=errorText}
}

const filters=['label','game','mode','sort']
for(const id of filters)$(id).onchange=()=>directory()
$('scope').onchange=()=>directory(pageNow)
$('jump').onclick=()=>{$('directory').scrollIntoView();$('q').focus({preventScroll:true})}
for(const id of ['dm','dg'])$(id).onchange=()=>details()
$('q').oninput=()=>{clearTimeout(debounce);debounce=setTimeout(()=>directory(),250)}
$('q').onkeydown=e=>{if(e.key==='Enter')directory()}
$('clear').onclick=()=>{
  $('q').value=''
  for(const id of filters)$(id).selectedIndex=0
  directory()
}
$('refresh').onclick=()=>directory(pageNow)
$('close').onclick=()=>$('detail').close()
$('detail').onclose=()=>{detailSeq++}
directory()
