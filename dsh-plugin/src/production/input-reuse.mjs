import {autoDraftReadiness,dependencyData,changedInputs,dependencies,digest,scopedProject,sourceKey,shotId} from '../crew/workflow.mjs'
import {buildCrewContext,buildCrewPrompt,artCameraFields} from '../crew/roles.mjs'
import {artBrief} from '../crew/art-evidence.mjs'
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
    inputs.push(buildCrewPrompt(role,{project:local,outputs:upstream,context}),artBrief(role.id,{project:local,outputs:upstream,batch}))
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
  if(changedInputs(role,prior,s.outputs) && digest(prior.dependencies)===digest(deps))return
  const before={},after={}
  for(const dep of role.upstream){
    const row=s.outputs[dep],version=prior.dependencies[dep]
    if(!checked(s,row))return
    before[dep]=after[dep]={...row,version}
    if(version===row.version)continue
    if(['04','05'].includes(dep) && row.reused && row.inherited_from===version && row.version===version+1 &&
      prior.upstream_data===dependencyData(role,s.outputs) && s.trace.some(e=>e.kind==='holder_review' &&
        e.role_id===dep && e.run_id===row.run_id && e.source_key===row.source_key && e.output_hash===digest(row.data)))continue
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
  if(id==='09' && changedInputs(role,prior,{...s.outputs,...before}))return
  const art=artInput(role,project,after)
  if(!art || art!==artInput(role,base?.before||project,before))return
  const next={...prior,source_key:key,dependencies:deps,upstream_data:dependencyData(role,s.outputs),reused:true,inherited_from:prior.version}
  if(!autoDraftReadiness(project,{...s.outputs,[id]:next}).ready.has(id))return
  return {next,art}
}

// Only an evidenced release of one already registered prop is eligible.
// A changed script, new framing, assignment or human decision always falls
// back to the existing repair path. Never accept edits from this reader.
function placedReviewInput(s,project,role,base){
  const id=role.id,out=s.outputs[id]
  if(!['04','05','06'].includes(id) || !base || !checked(s,out) || s.partial[id] ||
    s.checkpoints[id] || s.revision || s.pendingRepair?.[id] || s.crewPrefixes?.[id] ||
    s.directorPrefix || out.source_key!==base.key || changedInputs(role,out,s.outputs) ||
    out.upstream_data!==dependencyData(role,s.outputs) || !base.changed.length ||
    base.changed.length>6 || out.error_code || out.coverage_issues?.length || out.missing?.length ||
    !s.trace.some(e=>e.role_id===id && e.kind==='delivery' && e.run_id===out.run_id &&
      e.model===out.model && e.source_key===base.key && e.status==='DRAFT' &&
      digest(e.dependencies)===digest(out.dependencies) && e.output_hash===digest(out.data)))return
  const key=sourceKey(project,role)
  for(const dep of role.upstream){
    const u=s.outputs[dep]
    if(!checked(s,u))return
    if(u.version===out.dependencies[dep])continue
    if(dep!=='04' || !u.reused || u.inherited_from!==out.dependencies[dep] ||
      !s.trace.some(e=>e.kind==='holder_review' && e.run_id===u.run_id && e.role_id===dep &&
        e.source_key===u.source_key && e.output_hash===digest(u.data)))return
  }
  const next={...out,source_key:key,dependencies:dependencies(role,s.outputs),reused:true,inherited_from:out.version}
  if(!autoDraftReadiness(project,{...s.outputs,[id]:next}).ready.has(id))return
  const evidence=s.preflight?.continuityBindings?.flatMap(r=>r.evidence?.filter(v=>v.release===true &&
    v.confirmation && v.holder && v.id).map(v=>({...v,clipId:r.clipId}))||[])||[]
  if(evidence.length!==1 || base.changed[0]!==evidence[0].clipId)return
  const release=evidence[0],d=s.outputs['04']?.data?.shots
  const affected=r=>base.changed.includes(r.shot_id)
  const rows=project.shots.filter(affected)
  if(!Array.isArray(d) || rows.length!==base.changed.length || new Set(rows.map(r=>r.shot_id)).size!==rows.length ||
    release.action!==rows[0].action || !rows.some(r=>r.action===release.confirmation))return
  let prop
  for(const r of rows){
    const before=base.before.shots.find(v=>v.shot_id===r.shot_id)
    const changes=r.visual_state.filter((v,i)=>digest(v)!==digest(before.visual_state[i]))
    const v=changes[0],direct=d.filter(x=>x.shot_id===r.shot_id)
    if(changes.length!==1 || v.id!==release.id || !v.name || v.holder!==null || v.holderId!==null ||
      before.visual_state.find(x=>x.id===v.id)?.holderId!==release.holder || direct.length!==1 ||
      !direct[0].prop_handoff?.includes(v.name) || direct[0].scene_id!==rows[0].scene_id ||
      (prop && prop!==v.name))return
    prop=v.name
  }
  const handoff=d.filter(affected)
  if(handoff[0]?.shot_id!==release.clipId || !/放手|松手|松开|收回手/u.test(handoff[0].prop_handoff) ||
    /未松|没松|不松|未放手|不放手|未收回|没有松|并未放/u.test(handoff[0].prop_handoff))return
  const field={'04':'shots','05':'shot_camera_specs','06':'shot_performances'}[id]
  const selected=out.data[field]?.filter(affected)
  if(!selected || rows.some(s=>!selected.some(r=>r.shot_id===s.shot_id)))return
  const units=handoff.map(r=>({id:r.shot_id,label:'核实交接和本镜持有状态',source:r.prop_handoff}))
  return {next,units,source:{release,shots:rows,...(id!=='04'?{director:handoff}:{})},draft:{[field]:selected}}
}

export async function reviewPlacedResult(s,project,role,base,bridge,signal){
  const input=placedReviewInput(s,project,role,base)
  if(!input || bridge.stageReview!==true)return
  const {units,source,draft,next}=input
  const result=await reviewStage({bridge,selection:s.selection,signal,stage:'crew_revision',role_id:role.id,project_id:s.runId,
    source,draft,allowPatch:()=>false,reviewTargets:()=>units,
    instructions:'仅复核持有人预排变更是否与原岗位交付一致。对照原动作、导演 prop_handoff、起幅与收幅。release 是结束持有的证据，visual_state 为收幅台账，不能据此提前放手。逐镜核对主体、动作、取景与持物。checks 逐镜引用本镜导演 prop_handoff 连续原句并说明当前岗位具体依据。缺证或矛盾必须退回。禁止改写。'})
  signal?.throwIfAborted()
  const {report}=result
  if(!report.checked || report.status!=='passed' || report.checks?.length!==units.length ||
    report.changes?.length || report.tickets?.length || digest(result.draft)!==digest(draft))
    throw inputError('持有人改动的逐镜独立复核未通过，不沿用旧稿')
  return {next,report}
}
