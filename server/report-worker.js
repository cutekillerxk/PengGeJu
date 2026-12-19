import { parentPort, workerData } from 'node:worker_threads'
import { sqlite } from './sqlite.js'
import { accountReport } from './account-reports.js'

// One read-only snapshot keeps the totals, page and details coherent while
// the game process continues settling hands. No login or write API here.
const { filename, query } = workerData
const db = sqlite(filename, {readOnly:true})
try {
  db.exec('BEGIN')
  const report = accountReport(db, query)
  db.exec('COMMIT')
  parentPort.postMessage(report)
} finally {
  db.close()
}
