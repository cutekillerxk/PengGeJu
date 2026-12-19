import { createHash } from 'node:crypto'

// Separate from login profiles. Existing and newly registered accounts are
// normal until explicitly reviewed. Keep version history even after undo.
export const labelSchema = `
  CREATE TABLE IF NOT EXISTS account_labels(
    uid TEXT PRIMARY KEY NOT NULL REFERENCES users(uid),
    label TEXT NOT NULL CHECK(label IN ('normal','test','suspect')),
    version INTEGER NOT NULL CHECK(version>0), updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS account_label_history(
    uid TEXT NOT NULL REFERENCES users(uid), version INTEGER NOT NULL,
    previous TEXT NOT NULL, label TEXT NOT NULL, source TEXT NOT NULL,
    changed_at INTEGER NOT NULL, PRIMARY KEY(uid,version)
  );
  CREATE TABLE IF NOT EXISTS account_label_batches(
    batch TEXT PRIMARY KEY NOT NULL, fingerprint TEXT NOT NULL,
    total INTEGER NOT NULL, applied_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS result_dates ON results(at);
`

const validUid = uid => typeof uid === 'string' && /^[1-9][0-9]{7}$/.test(uid)
const validLabel = label => ['normal','suspect','test'].includes(label)
function exactKeys(item, keys) {
  return !!item && typeof item === 'object' && !Array.isArray(item) &&
    Object.keys(item).length === keys.length && keys.every(key=>Object.hasOwn(item,key))
}
export function validChange(item) {
  return exactKeys(item,['uid','label','version']) && validUid(item.uid) && validLabel(item.label) &&
    Number.isSafeInteger(item.version) && item.version>=0 && item.version<Number.MAX_SAFE_INTEGER
}

function get(db, uid) {
  return db.get(`SELECT u.created_at AS createdAt, COALESCE(l.label,'normal') AS label,
    COALESCE(l.version,0) AS version FROM users u LEFT JOIN account_labels l ON l.uid=u.uid
    WHERE u.uid=?`, [uid])
}

function write(db, uid, before, label, source, now) {
  const version = before.version+1
  db.run(`INSERT INTO account_labels(uid,label,version,updated_at) VALUES(?,?,?,?)
    ON CONFLICT(uid) DO UPDATE SET label=excluded.label,version=excluded.version,updated_at=excluded.updated_at`,
    [uid,label,version,now])
  db.run(`INSERT INTO account_label_history(uid,version,previous,label,source,changed_at)
    VALUES(?,?,?,?,?,?)`, [uid,version,before.label,label,source,now])
  return version
}

// Called only inside BEGIN IMMEDIATE. Stale windows must re-read before editing.
export function setLabel(db, change) {
  if (!validChange(change)) return {ok:false,reason:'invalid'}
  const {uid,label,version}=change
  const current=get(db,uid)
  if (!current) return {ok:false,reason:'missing'}
  if (current.version!==version) return {ok:false,reason:'conflict'}
  const next=current.label===label ? version : write(db,uid,current,label,'admin',Date.now())
  return {ok:true,uid,label,version:next}
}

// Offline import only. No web or game endpoint accepts a list of users.
// Pin both UID and registration timestamp. Never replace a manual decision,
// even when rerunning an already successful rollout after a later edit.
export function importLabels(db, plan) {
  if (!exactKeys(plan,['batch','rows']) || typeof plan.batch!=='string' ||
      !/^[a-z][a-z0-9_-]{1,63}$/.test(plan.batch) || plan.batch==='admin' ||
      !Array.isArray(plan.rows) || !plan.rows.length || plan.rows.length>1000)
    throw Error('无效的分类批次')
  const seen=new Set()
  const rows=plan.rows.map(row=>{
    if (!exactKeys(row,['uid','label','createdAt']) || !validUid(row.uid) ||
        !['test','suspect'].includes(row.label) || !Number.isSafeInteger(row.createdAt) ||
        row.createdAt<0 || seen.has(row.uid)) throw Error('分类名单无效或 UID 重复')
    seen.add(row.uid)
    return {uid:row.uid,label:row.label,createdAt:row.createdAt}
  }).sort((a,b)=>a.uid.localeCompare(b.uid))
  const fingerprint=createHash('sha256').update(JSON.stringify(rows)).digest('hex')
  const prior=db.get('SELECT fingerprint FROM account_label_batches WHERE batch=?',[plan.batch])
  if (prior) {
    if (prior.fingerprint!==fingerprint) throw Error('同一批次的名单已改变')
    return {applied:0,alreadyApplied:true}
  }
  const now=Date.now()
  for (const {uid,createdAt,label} of rows) {
    const before=get(db,uid)
    if (!before || before.createdAt!==createdAt || before.version!==0) throw Error('注册记录或分类已变化，批次取消')
    write(db,uid,before,label,plan.batch,now)
  }
  db.run('INSERT INTO account_label_batches(batch,fingerprint,total,applied_at) VALUES(?,?,?,?)',
    [plan.batch,fingerprint,rows.length,now])
  return {applied:rows.length,alreadyApplied:false}
}
