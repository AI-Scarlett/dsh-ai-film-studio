import {autoDraftReadiness,dependencies,digest,scopedProject,sourceKey,shotId} from '../crew/workflow.mjs'
import {buildCrewContext,buildCrewPrompt,artCameraFields} from '../crew/roles.mjs'
import {propWindows,propScope} from '../crew/prop-windows.mjs'
import {reviewStage} from '../stage-review.mjs'
import {inputError} from './run-store.mjs'

const protectedRow=r=>r?.human_decision || Object.values(r?.field_decisions||{}).some(d=>d.action==='lock') ||
  ['APPROVED','ARCHIVED','LOCKED','REJECTED'].includes(r?.status)
function checked(s,out){
  return out?.auto_draft && out.project_id===s.runId && out.mode==='draft' && out.status==='DRAFT' &&
    out.generation_status==='completed' && out.audit_status==='passed' && !out.scope_partial && !out.data?.partial_delivery &&
    !out.parse_error && out.stage_reviewed===true && out.review_policy===s.engine && !protectedRow(out) &&
    out.model===s.selection.provider+'/'+s.selection.model
}

// Recover the previous source only by restoring holder fields. All other
// inputs (including the asset order, visibility and timing) must hash exactly.
export function holderBase(s,project,role,previous){
  const prior=s.outputs[role.id]
  if(!checked(s,prior) || !Array.isArray(previous) || previous.length!==project.shots.length ||
    s.sourceProject || s.baseline || s.approvalMode!=='automatic' || Object.keys(s.edits||{}).length ||
    prior.source_key===sourceKey(project,role) || Object.values(s.outputs).some(protectedRow))return
  const changed=[],shots=[]
  for(const [i,row] of project.shots.entries()){
    const c=previous[i]
    if(c?.id!==row.shot_id || !Array.isArray(row.visual_state) || !Array.isArray(c.visualState) ||
      c.visualState.length!==row.visual_state.length)return
    const old=row.visual_state.map((v,j)=>({...v,holder:c.visualState[j]?.holder,holderId:c.visualState[j]?.holderId}))
    if(digest(old)!==digest(c.visualState))return
    if(digest(row.visual_state)!==digest(old)){
      if(c.spatial?.lock)return
      changed.push(c.id)
    }
    shots.push({...row,visual_state:old})
  }
  if(!changed.length || changed.length>12)return
  const before={...project,shots}
  if(sourceKey(before,role)===prior.source_key)return {key:prior.source_key,before,changed}
}

// If a pending field edit is unrelated to a corrected holder, validate the
// existing director rows against the new source before touching the field.
export async function reviewHolderChange(s,project,role,base,bridge,signal){
  const out=s.outputs[role.id]
  if(role.id!=='04' || !base || !checked(s,out) || !s.revision?.pending || s.revision.roleId!=='04' ||
    !s.revision.field || s.revision.savedToken || base.changed.includes(s.revision.shotId) ||
    digest(out.dependencies)!==digest(dependencies(role,s.outputs)))return
  const next={...out,source_key:sourceKey(project,role)}
  if(!autoDraftReadiness(project,{...s.outputs,'04':next}).ready.has('04'))return
  const affected=row=>base.changed.includes(row.shot_id)
  const shots=out.data.shots.filter(affected)
  if(shots.length!==base.changed.length)return
  const result=await reviewStage({bridge,selection:s.selection,signal,stage:'crew_revision',role_id:'04',project_id:s.runId,
    source:project.shots.filter(affected),draft:{shots},allowPatch:()=>false,
    instructions:'逐镜核验原动作、当前 visual_state 与已有导演调度的持物交接和位置。只复核，不改写。持有人为空表示未指定。若有实质矛盾或证据不足必须明确退回。'})
  signal?.throwIfAborted()
  const report=result.report
  if(!report.checked || !['passed','warning'].includes(report.status))throw inputError('更新持物证据后导演复核未通过')
  s.trace.push({kind:'holder_review',role_id:'04',previous:base.key,source_key:next.source_key,shot_ids:base.changed,
    output_hash:digest(shots),report,at:new Date().toISOString()})
  out.source_key=next.source_key
  out.stage_warnings=[...(out.stage_warnings||[]),...(report.tickets||[])]
}

function artInput(role,project,upstream){
  const scoped=scopedProject(project,upstream)
  scoped.shot_order=scoped.shots.map(shotId)
  delete scoped.final_segments
  const windows=role.id==='09'?propWindows(role,scoped,upstream):null
  const inputs=[]
  for(const batch of windows||[[]]){
    const part=windows?propScope(scoped,upstream,batch).project:scoped
    const local={...part,crew_batch:{role_id:role.id,shot_ids:batch.map(shotId),attempt:1}}
    const context=buildCrewContext(role,local,{outputs:upstream})
    if(context.status!=='complete')return
    inputs.push(buildCrewPrompt(role,{project:local,outputs:upstream,context}))
  }
  return digest(inputs)
}

// Only a verified host holder correction or one reviewed sound edit can
// use this path. A changed art prompt, any missing proof, or a different
// dependency falls through to generation.
export function unchangedArt(s,project,role,base){
  const id=role.id,prior=s.outputs[id]
  if(!['07','08','09'].includes(id) || !checked(s,prior) || s.partial[id] || s.checkpoints[id] ||
    s.pendingRepair?.[id] || Object.values(s.outputs).some(protectedRow))return
  const key=sourceKey(project,role),deps=dependencies(role,s.outputs)
  if(prior.source_key!==key && base?.key!==prior.source_key)return
  if(!s.trace.some(e=>e.role_id===id && e.run_id===prior.run_id && ['delivery','reuse'].includes(e.kind) &&
    e.model===prior.model && e.source_key===prior.source_key && e.status==='DRAFT' &&
    digest(e.dependencies)===digest(prior.dependencies) && e.output_hash===digest(prior.data)))return
  const before={},after={}
  for(const dep of role.upstream){
    const row=s.outputs[dep],version=prior.dependencies[dep]
    if(!checked(s,row))return
    before[dep]=after[dep]={...row,version}
    if(version===row.version)continue
    if(dep==='07' && row.reused && row.inherited_from===version && row.version===version+1 &&
      s.trace.some(e=>e.role_id===dep && e.run_id===row.run_id && e.kind==='reuse' && e.from_version===version &&
        e.output_hash===digest(row.data)))continue
    // The sound edit can advance 05's version without changing the camera.
    // Require both archived and current projections to agree before reusing 08.
    if(dep==='05' && id==='08' && s.revision?.field==='sfx'){
      if(row.version!==version+1 || s.revision.priorCameraHash!==digest(artCameraFields(row.data)))return
      continue
    }
    const r=s.revision
    if(dep!=='04' || r?.roleId!=='04' || r.pending || r.field!=='sfx' || !r.priorDirectorHash ||
       version!==r.roleVersion || row.version!==version+1 || !r.result || !r.previous)return
    const data=structuredClone(row.data),shots=data.shots.filter(v=>v.shot_id===r.shotId)
    if(shots.length!==1 || shots[0].sfx!==r.result)return
    shots[0].sfx=r.previous
    if(digest(data)!==r.priorDirectorHash)return
    before[dep]={...before[dep],data}
  }
  const art=artInput(role,project,after)
  if(!art || art!==artInput(role,base?.before||project,before))return
  const next={...prior,source_key:key,dependencies:deps,reused:true,inherited_from:prior.version}
  if(!autoDraftReadiness(project,{...s.outputs,[id]:next}).ready.has(id))return
  return {next,art}
}
