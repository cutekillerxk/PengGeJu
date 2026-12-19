import {ink, muted, white, yellow} from './draw.js'

// The key exists only in the current dialog. Never put it into storage,
// accessibility labels, share links or the room state.
export function identityPanel(ui,s,a,w,platform) {
  const m=s.modal
  const {box,text,button,avatar}=ui
  const wide=(label,y,fn,color=yellow)=>button(label,20,y,w-40,44,fn,color,{size:16})
  const lines=(copy,y)=>copy.forEach((line,i)=>text(line,21,y+24*i,14,muted,500,'left',w-42))
  const identity=s.account
  if(m.type==='account')return {title:'账号管理',height:375,draw(){
    box(20,65,w-40,66,14,'#ede7ff',ink,1.6)
    avatar(s.profile.avatar,55,98,44)
    text(identity?.name||'待登录',89,87,17,ink,800,'left',w-123)
    text(identity?'UID  '+identity.uid:'请恢复或新建账号',89,110,13,muted,600)
    if(s.loginNotSaved){
      text('设备无法保存登录',21,157,15,'#a7192b',800)
      lines(['退出后可能无法回到这个账号。','请立即生成恢复码并妥善保存。'],181)
    }else lines(['本设备会自动登录。换手机或清缓存前，','请生成恢复码，保存在只有你能看的地方。','知道恢复码的人可以登录你的账号。'],157)
    if(identity)wide('生成恢复码',235,()=>a.open('issueKey',null,m))
    else wide('新建账号',235,()=>a.open('newAccount',null,m))
    wide('恢复账号',294,()=>a.open('recover',null,m),white)
  }}
  if(m.type==='issueKey')return {title:'生成恢复码',height:285,draw(){
    lines(['生成后，之前的恢复码会立即失效。','新码只显示一次，使用后失效。','请勿将它发给朋友或放在群聊里。'],83)
    wide('确认生成',159,()=>{
      if(m.sent||!s.online)return a.toast('请稍后重试')
      m.sent=true
      a.send({type:'issueKey'})
    })
    wide('取消',219,a.close,white)
  }}
  if(m.type==='showKey')return {title:'一次性恢复码',height:338,draw(){
    const key=m.arg
    box(20,65,w-40,80,12,'#ffebac',ink,1.6)
    const groups=key.match(/.{4}/g)
    for(let i=0;i<2;i++)text(groups.slice(i*4,i*4+4).join('  '),w/2,91+i*28,18,ink,800,'center',w-60)
    lines(['请立即保存，关闭页面后无法再查看。','此码可以登录账号，请妥善保管。'],171)
    wide('复制恢复码',218,async()=>{
      const ok=await platform.copyText(key).catch(()=>false)
      a.toast(ok?'已复制，请妥善保管':'复制失败，请手动保存')
    })
    wide('我已保存',275,a.close,white)
  }}
  if(m.type==='recover')return {title:'恢复账号',height:310,draw(){
    lines(['请用原设备上生成的恢复码登录。','当前设备会切换账号，两份战绩不会合并。','如需保留当前账号，请先备份它的恢复码。','原设备仍可登录，恢复后请生成新码备用。'],83)
    wide('输入恢复码',182,a.recover)
    wide('取消',241,a.close,white)
  }}
  if(m.type==='newAccount')return {title:'新建账号',height:255,draw(){
    lines(['新账号会分配新的 UID，战绩从零开始。','如有之前的恢复码，可以返回恢复账号。'],81)
    wide('确认新建',128,()=>a.send({type:'account',...s.profile}))
    wide('取消',186,a.close,white)
  }}
  return null
}
