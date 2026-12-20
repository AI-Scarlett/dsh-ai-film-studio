import {DatabaseSync} from 'node:sqlite'
import {mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'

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
export function createRunStore(dir){
  let db
  function open(){
    if(db)return db
    if(dir && dir!==':memory:')mkdirSync(dir,{recursive:true,mode:0o700})
    db=new DatabaseSync(!dir || dir===':memory:'?':memory:':join(dir,'draft-runs.sqlite'))
    db.exec(`PRAGMA busy_timeout=4000; CREATE TABLE IF NOT EXISTS runs(id TEXT PRIMARY KEY, snapshot TEXT NOT NULL, lease TEXT, heartbeat INTEGER);`)
    return db
  }
  const read=id=>{
    if(!validRunId(id))throw inputError('无效运行编号')
    const row=open().prepare('SELECT snapshot FROM runs WHERE id=?').get(id)
    return row?JSON.parse(row.snapshot):null
  }
  return {read,close(){db?.close();db=null},claim(id){
    if(!validRunId(id))throw inputError('无效运行编号')
    const owner=randomUUID(),sql=open(),now=Date.now()
    sql.prepare('INSERT OR IGNORE INTO runs(id,snapshot) VALUES(?,?)').run(id,'null')
    const changed=sql.prepare('UPDATE runs SET lease=?,heartbeat=? WHERE id=? AND (lease IS NULL OR heartbeat<?)').run(owner,now,id,now-120000).changes
    if(!changed)throw Object.assign(new Error('该运行正在执行，请按原编号读取状态'),{code:'RUN_BUSY',status:409})
    const timer=setInterval(()=>{sql.prepare('UPDATE runs SET heartbeat=? WHERE id=? AND lease=?').run(Date.now(),id,owner)},30000);timer.unref?.()
    return {save(v){
      if(!sql.prepare('UPDATE runs SET snapshot=?, heartbeat=? WHERE id=? AND lease=?').run(JSON.stringify(v),Date.now(),id,owner).changes)throw new Error('运行租约已失效')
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
    saveCheckpoint(_pid,id,f,value){state.checkpoints[id]=structuredClone({...value,fingerprint:f});persist()},
    clearCheckpoint(_pid,id,f){if(state.checkpoints[id]?.fingerprint===f){delete state.checkpoints[id];persist()}},
  }
}
