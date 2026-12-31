import {DatabaseSync} from 'node:sqlite'
import {mkdirSync,statfsSync} from 'node:fs'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'

const leaseMs=120000
export const validRunId=id=>typeof id==='string' && /^[a-zA-Z0-9_-]{16,80}$/u.test(id)
export const inputError=message=>Object.assign(new Error(message),{code:'PRODUCTION_INPUT',status:400})
// The tool protocol rejects undefined properties, sparse arrays and -0. A round
// trip creates an independent transport value. Never silently drop non-finite numbers.
export function toolReceipt(value){
  const text=JSON.stringify(value,(_k,v)=>{
    if(typeof v==='number' && !Number.isFinite(v)) throw inputError('返回值包含非有限数字')
    return typeof v==='bigint'?String(v):v
  })
  return text===undefined?{}:JSON.parse(text)
}
export function createRunStore(dir,{storageStats=statfsSync}={}){
  // Leave room for SQLite rollback journals, sibling responses and the
  // host filesystem's own reserve. Check the actual store volume on each
  // dispatch, including transport retries. This is not a space reservation.
  function checkStorage(snapshotBytes){
    if(!dir || dir===':memory:')return
    let available
    try{
      const {bavail,bsize}=storageStats(dir)
      available=Number(bavail)*Number(bsize)
    }catch{ /* cannot establish that a paid response can be stored */ }
    const mib=1024*1024
    const reserve=Math.max(128*mib,4*snapshotBytes+32*mib)
    if(Number.isFinite(available) && available>=reserve)return
    const message=Number.isFinite(available)?
      '任务盘可用空间不足，需至少 '+Math.ceil(reserve/mib)+' MiB，当前 '+Math.floor(available/mib)+' MiB':
      '无法核实任务盘可用空间'
    throw Object.assign(new Error(message+'，未派发本次请求。恢复空间后按原编号继续。'),
      {code:'STORAGE_CAPACITY',not_dispatched:true,recoveryStop:true})
  }
  let db
  function open(){
    if(db)return db
    if(dir && dir!==':memory:')mkdirSync(dir,{recursive:true,mode:0o700})
    db=new DatabaseSync(!dir || dir===':memory:'?':memory:':join(dir,'draft-runs.sqlite'))
    db.exec(`PRAGMA busy_timeout=4000; CREATE TABLE IF NOT EXISTS runs(id TEXT PRIMARY KEY, snapshot TEXT NOT NULL, lease TEXT, heartbeat INTEGER);`)
    db.exec(`CREATE TABLE IF NOT EXISTS run_meter(id TEXT PRIMARY KEY, delta TEXT NOT NULL);
      CREATE TRIGGER IF NOT EXISTS absorb_run_meter AFTER UPDATE OF snapshot ON runs
      BEGIN DELETE FROM run_meter WHERE id=NEW.id; END;`)
    return db
  }
  // Read the lease and the snapshot in one statement. A second Host may
  // observe a reservation while the original worker is still serving it.
  const inspect=id=>{
    if(!validRunId(id))throw inputError('无效运行编号')
    const row=open().prepare('SELECT snapshot,delta,lease IS NOT NULL AS claimed,heartbeat FROM runs LEFT JOIN run_meter USING(id) WHERE id=?').get(id)
    const state=row?JSON.parse(row.snapshot):null
    if(state && row.delta){
      const {usage,requests,updatedAt}=JSON.parse(row.delta)
      Object.assign(state,{usage,updatedAt})
      state.trace.push(...requests)
    }
    return {state,active:!!row?.claimed && Number.isSafeInteger(row.heartbeat) && row.heartbeat>=Date.now()-leaseMs}
  }
  return {read:id=>inspect(id).state,inspect,
    // A meter delta may be a reservation whose provider outcome is unknown.
    // Return only metadata. A fresh claim must recheck the actual snapshot.
    restartCandidates(id=null){
      if(id!==null && !validRunId(id))throw inputError('无效运行编号')
      return open().prepare(`SELECT runs.id,
          CASE WHEN lease IS NULL THEN 0 ELSE heartbeat + ${leaseMs+1} END AS availableAt
        FROM runs LEFT JOIN run_meter USING(id)
        WHERE run_meter.id IS NULL AND (${id===null?'1':'runs.id=?'})
          AND json_valid(snapshot)
          AND json_extract(snapshot,'$.status')='running'
          AND json_type(snapshot,'$.unattended.enabled')='true'
          AND json_type(snapshot,'$.unattended.restartSafe')='true'`).all(...(id===null?[]:[id]))
    },
    close(){db?.close();db=null},claim(id){
    if(!validRunId(id))throw inputError('无效运行编号')
    const owner=randomUUID(),sql=open(),now=Date.now()
    sql.prepare('INSERT OR IGNORE INTO runs(id,snapshot) VALUES(?,?)').run(id,'null')
    const changed=sql.prepare('UPDATE runs SET lease=?,heartbeat=? WHERE id=? AND (lease IS NULL OR heartbeat<?)').run(owner,now,id,now-leaseMs).changes
    if(!changed)throw Object.assign(new Error('该运行正在执行，请按原编号读取状态'),{code:'RUN_BUSY',status:409})
    // A timer exception would terminate *other* runs in this host, including
    // jobs with paid requests in flight. Keep the fault local to this lease.
    const lost=()=>Object.assign(new Error('运行租约已失效'),{code:'RUN_LEASE_LOST',recoveryStop:true})
    let renewRequired=false
    function pulse(){
      try{
        if(sql.prepare('UPDATE runs SET heartbeat=? WHERE id=? AND lease=?').run(Date.now(),id,owner).changes){
          renewRequired=false
          return
        }
      }catch{
        renewRequired=true
        return Object.assign(new Error('任务心跳写入失败，未派发新请求。请检查任务盘后按原编号继续。'),
          {code:'RUN_HEARTBEAT_FAILED',recoveryStop:true})
      }
      renewRequired=true
      clearInterval(timer)
      return lost()
    }
    const timer=setInterval(pulse,30000)
    timer.unref?.()
    function beforeDispatch(){
      checkStorage(snapshotBytes)
      // On healthy runs the reservation itself performs an owner-checked
      // write. After a missed heartbeat insist on a successful renewal too.
      if(renewRequired){
        const error=pulse()
        if(error)throw Object.assign(error,{not_dispatched:true})
      }
    }
    // The small delta shares the run lease. A full checkpoint atomically
    // absorbs the pending receipts, including after a crash and resume.
    let requests=[],snapshotBytes=0
    return {checkStorage:beforeDispatch,saveMeter(usage,event){
      if(event)requests.push(event)
      const delta=JSON.stringify({usage,requests,updatedAt:new Date().toISOString()})
      if(!sql.prepare('INSERT OR REPLACE INTO run_meter(id,delta) SELECT id,? FROM runs WHERE id=? AND lease=?').run(delta,id,owner).changes)throw lost()
    },save(v){
      const snapshot=JSON.stringify(v)
      snapshotBytes=Buffer.byteLength(snapshot)
      if(!sql.prepare('UPDATE runs SET snapshot=?, heartbeat=? WHERE id=? AND lease=?').run(snapshot,Date.now(),id,owner).changes)throw lost()
      requests=[]
    },release(){clearInterval(timer);sql.prepare('UPDATE runs SET lease=NULL WHERE id=? AND lease=?').run(id,owner)}}
  }}
}
export function crewSnapshot(state,persist){
  const recordCrewEvent=(_pid,id,event)=>{state.trace.push({...event,role_id:id,at:new Date().toISOString()})}
  return {
    snapshot:()=>structuredClone(state.outputs), get:(_pid,id)=>structuredClone(state.outputs[id]),
    recordCrewEvent,
    save:async(pid,id,out,prior,event)=>{
      if((state.outputs[id]?.version || 0)!==prior)throw inputError('岗位版本已变化')
      const saved=toolReceipt({...out,review_policy:out.stage_reviewed?state.engine:undefined,version:prior+1,project_id:pid})
      state.outputs[id]=saved;state.history.push(saved);delete state.partial[id]
      recordCrewEvent(pid,id,event);persist();return structuredClone(saved)
    },
    loadCheckpoint:(_pid,id,f)=>state.checkpoints[id]?.fingerprint===f?state.checkpoints[id]:undefined,
    loadCrewPrefix:id=>state.crewPrefixes?.[id] || state.checkpoints[id],
    loadDirectorPrefix:()=>state.directorPrefix || state.checkpoints['04'],
    deliveryEvents:(id,run)=>state.trace.filter(e=>e.role_id===id && e.run_id===run),
    // Older interrupted runs lack per-batch reuse hashes. A binding-only
    // migration can still prove the exact input and raw response from the log.
    directorEvents:()=>['production-auto/8','production-auto/9','production-auto/10','production-auto/11','production-auto/12'].includes(state.engine) && state.preflight?.continuityBindings?.length?
      state.trace.filter(e=>e.role_id==='04' && e.mode==='draft' && e.status==='returned'):[],
    saveCheckpoint(_pid,id,f,value){state.checkpoints[id]=structuredClone({...value,fingerprint:f});persist()},
    clearCheckpoint(_pid,id,f){if(state.crewPrefixes)delete state.crewPrefixes[id];if(id==='04')delete state.directorPrefix;if(state.checkpoints[id]?.fingerprint===f){delete state.checkpoints[id];persist()}},
  }
}
