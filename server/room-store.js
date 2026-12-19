import {serialize,deserialize} from 'node:v8'
import {randomUUID} from 'node:crypto'
import {readFileSync,writeFileSync,renameSync,unlinkSync} from 'node:fs'
import {sqlite} from './sqlite.js'

// Server-only snapshots include hidden cards. Keep beside the accounts DB,
// never in a client bundle. V8 preserves Maps, Sets and scored===game.
export function roomStore(file) {
  const db=sqlite(file)
  db.exec(`
    CREATE TABLE IF NOT EXISTS snapshots(code TEXT PRIMARY KEY, saved INTEGER NOT NULL, payload TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS snapshot_version(id INTEGER PRIMARY KEY, value TEXT NOT NULL);
  `)
  const dirty=new Map(), retired=new Set()
  // Keep the fallback separate from the account retry queue. It contains
  // private room state, including the exact hand to settle and its roster.
  const backup=file===':memory:' ? null : file+'.pending'
  let version=db.get('SELECT value FROM snapshot_version WHERE id=1',[])?.value ?? ''
  let pending=new Map(), retry=0, backupRetry=0
  function clearBackup() {
    try { unlinkSync(backup) }
    catch (error) {
      if (error.code!=='ENOENT') console.warn('旧备用快照暂时无法清除',error.code)
    }
  }
  if (backup) {
    try {
      const saved=deserialize(readFileSync(backup))
      if (!(saved.rows instanceof Map)) throw Error('无效的备用房间快照')
      // The revision is committed with the rows. A crash between COMMIT
      // and unlink must never roll the database back, even on equal clocks.
      if (saved.version===version) pending=saved.rows
      else clearBackup()
    } catch(error) {
      if (error.code!=='ENOENT') { db.close(); throw error }
    }
  }

  // True means either storage route has the latest snapshot. A false result
  // prevents committing scores against a hand which cannot yet be replayed.
  function flush(now) {
    const changed=dirty.size || retired.size
    if (!changed && (!pending.size || now<retry)) return true
    if (now<retry && now<backupRetry) return false
    const rows=new Map(pending)
    for (const code of retired) rows.set(code,null)
    try {
      for (const [code,room] of dirty) {
        const {store,library,meter,party,botJobs,players,...data}=room
        data.players=players.map(({client,token,...p})=>({...p,offlineAt:client?now:p.offlineAt}))
        const payload=serialize({format:1,data}).toString('base64')
        rows.set(code,{code,saved:now,payload})
      }
    } catch (error) {
      console.warn('房间快照编码失败',error.message)
      return false
    }
    if (now>=retry) {
      try {
        const next=randomUUID()
        db.exec('BEGIN IMMEDIATE')
        for (const [code,row] of rows) {
          if (!row) db.run('DELETE FROM snapshots WHERE code=?',[code])
          else db.run('INSERT OR REPLACE INTO snapshots VALUES(?,?,?)',[code,row.saved,row.payload])
        }
        db.run('INSERT OR REPLACE INTO snapshot_version VALUES(1,?)',[next])
        db.exec('COMMIT')
        version=next
        if (pending.size) clearBackup()
        pending.clear()
        dirty.clear()
        retired.clear()
        return true
      } catch (error) {
        try {db.exec('ROLLBACK')} catch {}
        retry=now+1000
        console.warn('房间快照写库失败，将重试',error.message)
      }
    }
    if (!changed) return true
    if (!backup || now<backupRetry) return false
    try {
      writeFileSync(backup+'.tmp',serialize({version,rows}),{mode:0o600,flush:true})
      renameSync(backup+'.tmp',backup)
      pending=rows
      dirty.clear()
      retired.clear()
      return true
    } catch (error) {
      backupRetry=now+1000
      console.warn('备用快照写入失败，将暂缓结算',error.code)
      return false
    }
  }
  return {
    load(now,ttl) {
      const loaded=[]
      const rows=new Map(db.all('SELECT * FROM snapshots',[]).map(row=>[row.code,row]))
      for (const [code,row] of pending) {
        if (row) rows.set(code,row)
        else rows.delete(code)
      }
      for (const row of rows.values()) {
        if (row.saved<=now-ttl) { retired.add(row.code);continue }
        try {
          const {format,data}=deserialize(Buffer.from(row.payload,'base64'))
          if (format!==1 || data.code!==row.code) throw Error('版本不匹配')
          data.players=data.players.filter(p=>p.bot || now-p.offlineAt<ttl)
          if (!data.players.some(p=>!p.bot)) { retired.add(row.code);continue }
          data.restoreAt=data.restoreAt || row.saved
          loaded.push(data)
        } catch (error) {
          console.warn('跳过无法恢复的房间快照',error.message)
          retired.add(row.code)
        }
      }
      return loaded
    },
    mark(room) { retired.delete(room.code);dirty.set(room.code,room) },
    remove(code) { dirty.delete(code);retired.add(code) },
    flush,
    close(now) { retry=backupRetry=0;flush(now);db.close() }
  }
}
