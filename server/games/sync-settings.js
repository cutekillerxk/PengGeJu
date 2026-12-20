// The editor and server validate precisely the same small, room-local format.
export const rounds=5
export const defaults={mode:'poll',anonymous:true,custom:''}

export function readQuestions({mode,custom,anonymous}){
  if(!['poll','people'].includes(mode)||typeof anonymous!=='boolean'||typeof custom!=='string'||custom.length>880)
    throw Error('题目设置无效')
  const lines=custom.split(/\r?\n/).map(s=>s.trim()).filter(Boolean)
  if(lines.length>rounds)throw Error('每局最多自定义 5 道题')
  const seen=new Set()
  return lines.map((line,i)=>{
    const [question,...options]=line.split(/[|｜]/).map(s=>s.trim())
    const prefix='第 '+(i+1)+' 题'
    if(/[<>\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(line))throw Error(prefix+'有不支持的字符')
    if(!question||[...question].length>30)throw Error(prefix+'题干应为 1–30 字')
    if(seen.has(question.normalize('NFKC').toLowerCase()))throw Error(prefix+'题干重复了')
    seen.add(question.normalize('NFKC').toLowerCase())
    if(mode==='people'){
      if(options.length)throw Error('选人题只需填写题干')
    }else{
      if(options.length<2||options.length>4)throw Error(prefix+'需用 | 隔开 2–4 个选项')
      if(options.some(s=>!s||[...s].length>10))throw Error(prefix+'选项应为 1–10 字')
      if(new Set(options.map(s=>s.normalize('NFKC').toLowerCase())).size!==options.length)throw Error(prefix+'选项重复了')
    }
    return {question,options}
  })
}
