// Offline only. The reviewed UID list comes through stdin, never in source
// control, process arguments or logs. Run on a restored copy before rollout.
import { readFileSync, statSync } from 'node:fs'
import { openAccounts } from '../../server/accounts.js'
import { sqlite } from '../../server/sqlite.js'

const path=process.argv[2]
if(process.argv.length!==3 || !statSync(path).isFile()) throw Error('需要现有账号库')
const input=JSON.parse(readFileSync(0,'utf8'))
const before=sqlite(path,{readOnly:true})
try {
  if(![1,2,3].includes(before.get('PRAGMA user_version',[]).user_version)) throw Error('不支持的数据库版本')
  for (const table of ['users','devices','results']) {
    if(!before.get("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?",[table])) throw Error('不是账号库')
  }
} finally { before.close() }
const accounts=openAccounts(path)
try {
  const result=accounts.importLabels(input)
  const {analytics,summary}=accounts.report()
  console.log(JSON.stringify({...result,counts:analytics.counts,summary}))
} finally { accounts.close() }
