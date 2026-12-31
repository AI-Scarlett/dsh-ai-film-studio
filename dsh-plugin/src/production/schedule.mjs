// Shared dependency graph; launch a successor immediately when its own inputs
// settle. Waiting on all running work before returning keeps the lease valid.
export async function scheduleRoles(roles,execute,{limit=2,signal,onFatal,priority=()=>0}={}){
  // Validate the entire graph before spending a single request. A ready
  // unrelated job must not hide a missing dependency or a cycle.
  const table=new Map(roles.map(r=>[r.id,r])),checked=new Set(),visiting=new Set()
  function visit(id){
    if(checked.has(id))return
    const node=table.get(id)
    if(!id || !node || !Array.isArray(node.upstream) || visiting.has(id) || table.size!==roles.length)
      throw new Error('岗位依赖无法排序，禁止启动重复任务 '+String(id))
    visiting.add(id)
    for(const key of node.upstream)visit(key)
    visiting.delete(id)
    checked.add(id)
  }
  for(const role of roles)visit(role.id)
  const waiting=new Set(roles),done=new Set(),active=new Map()
  const bound=Math.max(1,Math.min(3,Math.floor(Number(limit)||2)))
  let fatal=null,paused=false
  while(waiting.size || active.size){
    if(signal?.aborted)fatal ||= signal.reason || new Error('任务已取消')
    if(!fatal && !paused)for(const role of [...waiting].sort((a,b)=>priority(b)-priority(a))){
      if(active.size>=bound)break
      if(!role.upstream.every(key=>done.has(key)))continue
      waiting.delete(role)
      const action=Promise.resolve().then(()=>execute(role)).then(result=>{
        if(result==='pause')paused=true
        done.add(role.id)
      },error=>{if(!fatal){fatal=error;onFatal?.(error)}}).finally(()=>active.delete(role.id))
      active.set(role.id,action)
    }
    if(active.size)await Promise.race(active.values())
    else if(fatal || paused)break
    else if(waiting.size)throw new Error('岗位依赖无法排序，禁止启动重复任务')
  }
  if(fatal)throw fatal
  return paused
}
const fields={'04':'shots','05':'shot_camera_specs','06':'shot_performances','10':'image_tasks','11':'shots','12':'reviews'}
// Only used after the upstream roles have settled. Process batches from one
// scene in order; a second scene can advance while the first awaits its model.
export async function runSceneBatches(batches,execute,{limit,signal}={}){
  const lanes=new Map()
  for(const [index,rows] of batches.entries()){
    const id=rows[0]?.scene_id || '_'
    if(!lanes.has(id))lanes.set(id,[])
    lanes.get(id).push({index,rows})
  }
  let failure
  const queue=[...lanes.values()]
  async function worker(){
    while(queue.length && !failure){
      const lane=queue.shift()
      for(const entry of lane){
        if(failure || signal?.aborted)return
        try {await execute(entry.rows,entry.index)}catch(e){failure ||= {index:entry.index,error:e};return}
      }
    }
  }
  await Promise.all(Array.from({length:Math.min(queue.length,Math.max(1,Math.min(3,Math.floor(Number(limit)||2))))},worker))
  signal?.throwIfAborted()
  if(failure)throw Object.assign(failure.error,{sceneBatchIndex:failure.index})
}
// Final readers compare already compiled segments. A local defect in one
// segment must not discard (or indefinitely postpone) independent reads.
// Keep every rejection and defer only verified, shot-scoped upstream tickets.
// Transport, approval, budget and ambiguous errors still stop scheduling.
export async function runFinalReviewBatches(batches,execute,options){
  const blocked=[]
  await runSceneBatches(batches,async(rows,index)=>{
    try{await execute(rows,index)}
    catch(error){
      const tickets=error.report?.tickets
      if(error.code!=='STAGE_REVIEW_BLOCKED' || !error.report?.checked ||
        !Array.isArray(tickets) || !tickets.length || error.report.ticket_errors?.length ||
        !tickets.every(t=>t?.severity==='error' && /^(?:0[1-9]|1[01])$/u.test(t.owner) &&
          Array.isArray(t.shot_ids) && t.shot_ids.length && !t.scene_block_id &&
          t.shot_ids.every(k=>rows.some(r=>r.shot_id===k))))throw error
      blocked.push({index,error,tickets})
      if(blocked.reduce((n,v)=>n+v.tickets.length,0)>24)throw new Error('本次终审工单超过24条，停止调度并保留已审镜头')
    }
  },options)
  if(!blocked.length)return
  blocked.sort((a,b)=>a.index-b.index)
  const {error,index}=blocked[0]
  const tickets=blocked.flatMap(item=>item.tickets)
  const report={...error.report,tickets}
  const advisories=blocked.flatMap(({error})=>error.report.advisories||[])
  if(advisories.length)report.advisories=advisories
  error.report=report
  error.details={...error.details,review:report}
  error.sceneBatchIndex=index
  throw error
}
export function sceneProgress(s){
  if(!s.preflight?.shots)return []
  const scenes=new Map(), progress=new Map(s.progress.map(p=>[p.id,p.status]))
  for(const c of s.preflight.shots){
    const scene=c.spatial?.sceneId || c.bindings?.find(b=>b.kind==='scene')?.id || `scene_${c.act||1}`
    if(!scenes.has(scene))scenes.set(scene,{scene,total:0,done:{},readyForReview:0,needsWork:0})
    scenes.get(scene).total++
  }
  const sceneById=new Map(s.preflight.shots.map(c=>[c.id,c.spatial?.sceneId || c.bindings?.find(b=>b.kind==='scene')?.id || `scene_${c.act||1}`]))
  for(const [id,key] of Object.entries(fields)){
    const ids=new Set(progress.get(id)==='draft'?(s.outputs[id]?.data?.[key]||[]).map(x=>x.shot_id):s.checkpoints[id]?.completed_ids||[])
    for(const sid of ids){const row=scenes.get(sceneById.get(sid));if(row)row.done[id]=(row.done[id]||0)+1}
  }
  for(const clip of s.clips||[]){const row=scenes.get(sceneById.get(clip.id));if(!row)continue
    if(clip.draftState==='draft' && clip.reviewState==='model_reviewed')row.readyForReview++
    else if(clip.draftState==='blocked')row.needsWork++
  }
  return [...scenes.values()]
}
