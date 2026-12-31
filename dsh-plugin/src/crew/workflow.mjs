import {wardrobeMap} from '../production/costume-scope.mjs'
import {craftErrors} from '../craft.mjs'
import {firstCameras,missingScenes,sceneLightErrors,lightContinuity,frameLightErrors} from '../production/lighting.mjs'
import {opticsErrors,cameraAnchorError,cameraFacingError} from '../production/optics.mjs'
import { createHash } from "node:crypto"
import { auditGate } from "../audit-status.mjs"
import { validateIntentSlots } from "../storyboard/intent-rules.mjs"
import { validateCameraMotion } from "../storyboard/shot-contract.mjs"
import { validateActionPhasesByDuration } from "../storyboard/validate-shot.mjs"
import { ROLES } from "./roles.mjs"
import { spatialFindings } from './spatial.mjs'
import { writerIssues } from './writer-contract.mjs'

export const digest = value => createHash("sha256").update(JSON.stringify(value ?? null)).digest("hex")
export const shotId = row => String(row?.shot_id || row?.id || "")
const array=v=>Array.isArray(v)?v:[]
const actorId=v=>String(typeof v==='string'?v:v?.character_id || v?.id || '').trim().replace(/^@/u,'')

// Only an unambiguous explicit director decision can remove a source performer.
// A plate, costume or other reference is not a casting decision. Never promote
// missing/duplicated/malformed positions to offscreen to make a batch pass.
export function performanceTargets(shot,director,characters=[]) {
  const cast=new Set([...array(shot.character_ids),...array(director?.character_ids)].map(actorId).filter(Boolean))
  const positions=new Map()
  for(const p of array((director || shot).spatial_lock?.positions)) {
    const id=actorId(p?.character_id)
    if(!id)continue
    positions.set(id,positions.has(id)?null:p?.screen_side)
    if(p.screen_side!=='offscreen')cast.add(id)
  }
  const hasLine=Boolean(String(shot.dialogue?.line ?? shot.dialogue?.text ?? shot.dialogue ?? director?.dialogue ?? '').trim())
  const explicit=actorId(shot.dialogue_character_id || shot.dialogue?.character_id || director?.dialogue_character_id)
  const name=actorId(shot.dialogue_speaker || shot.dialogue?.speaker || director?.dialogue_speaker || director?.dialogue?.speaker)
  const candidates=new Set(array(characters).filter(c=>name && [actorId(c),c?.name,...array(c?.aliases)].includes(name)).map(actorId).filter(Boolean))
  const speaker=hasLine ? explicit || (cast.has(name) || positions.has(name) || /^C\d+$/u.test(name) ? name : candidates.size===1 ? [...candidates][0] : '') : ''
  const voiceOnly=hasLine && ['voice_over','offscreen','narration','inner_monologue'].includes(shot.dialogue_mode || shot.dialogue?.mode || director?.dialogue_mode)
  // A purely acoustic role needs a voice performance, but no screen
  // position. Keep missing, ambiguous or invalid visual positions unresolved.
  const soundOnly=voiceOnly && speaker && !cast.has(speaker) && !positions.has(speaker)
  if(speaker)cast.add(speaker)
  if(hasLine && !speaker)for(const candidate of candidates)cast.add(candidate)
  const required=[],visible=[],offscreen=[],unresolved=[]
  for(const id of cast) {
    const side=positions.get(id)
    if(['left','center','right'].includes(side))visible.push(id)
    else if(side==='offscreen')offscreen.push(id)
    else if(!soundOnly || speaker!==id)unresolved.push(id)
    if(side!=='offscreen' || speaker===id || (hasLine && !speaker))required.push(id)
  }
  return {required,visible,offscreen,unresolved,speaker,voiceOnly}
}
export const dependencies = (role, outputs) => Object.fromEntries(role.upstream.map(id => [id, outputs[id]?.version ?? null]))
// Same version numbers can survive a restored project or a manually
// replaced file. Bind only the actual inputs, not transient trace/status.
export function dependencyData(role,outputs){
  const inputs=role.upstream.map(id=>[id,outputs[id]?.data??null])
  // The costume join is derived from 01 even when the full script is
  // intentionally excluded from the downstream role's context.
  if(['09','10','11','12'].includes(role.id))inputs.push(['wardrobe',wardrobeMap(outputs['01']?.data?.scene_blocks)])
  return digest(inputs)
}
export const changedInputs=(role,out,outputs)=>out?.upstream_data!=null && out.upstream_data!==dependencyData(role,outputs)
export function sourceKey(project, role) {
  const { brief, genre, story_development, narrative_design, world_defaults, storyboard_settings, characters, locations } = project
  const script = project.screenplays?.at(-1)
  const report = project.analysis_reports?.at(-1)
  return digest({ brief, genre, story_development, narrative_design, world_defaults, storyboard_settings,
    ...(role.id==='07' && project.auto_draft && project.story_handoff?.story?{appearanceStory:project.story_handoff.story}:{}),
    script: [script?.version, script?.body], report: Number(role.id) >= 4 ? report : null,
    cast: Number(role.id) >= 3 ? [characters, locations] : null,
    shots: Number(role.id) >= 4 ? project.shots?.map(s => [shotId(s), s.scene_id, s.duration_seconds, s.parameters?.storyboard || Object.fromEntries(Object.entries(s).filter(([k])=> !["review_status","review_issue","review_repair_hint","updated_at"].includes(k)))]) : null,
    assets: Number(role.id) >= 8 ? project.assets : null })
}
export function currentRoles(project, outputs) {
  const ready = new Set()
  for (const role of ROLES) {
    const record = outputs[role.id]
    if (record?.mode !== "formal" || !["APPROVED", "LOCKED"].includes(record.status) ||
        !record.human_decision || !auditGate(record.data?.production_constraint_audit).may_formal_deliver ||
        record.source_key !== sourceKey(project, role)) continue
    if(role.id==='03' && (Array.isArray(record.data?.characters) || array(project.characters).length) &&
      coverageIssues('03',record.data,[],project.characters).length)continue
    if (!changedInputs(role,record,outputs) && role.upstream.every(id => ready.has(id) && record.dependencies?.[id] === outputs[id].version)) ready.add(role.id)
  }
  return ready
}

export function visualRoster(project){
  return [...new Set(array(project.characters).map(c=>c?.character_id || c?.id).filter(Boolean))]
}
export function missingVisuals(project,data){
  const rows=array(data?.character_visual_assets)
  return visualRoster(project).filter(id=>rows.filter(r=>r?.character_id===id).length!==1)
}

// The literary C1, C2 … addresses are row numbers, not cast IDs. Match
// against the project before assigning those addresses or reusing a draft.
export function characterRosterIssues(data,cast){
  if(!Array.isArray(data?.characters))return ['缺少 characters 数组']
  const expected=new Map(),seen=new Set(),issues=[]
  const name=v=>typeof v==='string'?v.trim():''
  for(const person of array(cast)){
    const id=person?.character_id || person?.id
    if(!id || expected.has(id))issues.push('项目登记缺少或重复角色编号 '+(id||''))
    else expected.set(id,name(person.name))
  }
  for(const [i,row] of data.characters.entries()){
    const field='characters['+i+']',id=row?.character_id
    if(!row || typeof row!=='object' || Array.isArray(row)){
      issues.push(field+' 须为人物档案')
      continue
    }
    if(Array.isArray(cast) || id!=null){
      if(!name(id))issues.push(field+' 缺少 character_id')
      else if(seen.has(id))issues.push(field+' 重复角色编号 '+id)
      else if(Array.isArray(cast) && !expected.has(id))issues.push(field+' 未登记角色编号 '+id)
      else if(expected.get(id) && name(row.name)!==expected.get(id))issues.push(field+' 的姓名与 '+id+' 登记不符')
      seen.add(id)
    }
    if(['relation_id','source_character','target_character','actual_relation','knowledge_boundary','power_balance','public_goals','unspoken_concerns','change_trigger'].some(k=>Object.hasOwn(row,k)) &&
      !['identity','behavior','distinctive_details','psychology','voice_profile'].some(k=>row[k]))
      issues.push(field+' 是关系记录，不可代替人物档案。双方关系仅填入顶层 relations。')
  }
  for(const id of expected.keys())if(!seen.has(id))issues.push('缺少登记角色 '+id)
  if(Array.isArray(cast) && expected.size<2 && data.relations?.length)issues.push('没有双方角色，relations 应为 []')
  return issues
}
// Compact drafts omit inherited lock copies. Gate concrete contradictions,
// not absent duplicate fields. Group by shot: the repair queue keys by shot ID.
const handoffCodes=new Set(['scene_geometry','axis_flip','position_flip','view_flip','door_geometry','door_move','door_still','door_jump','door_flip','door_topology',
  'speaker_visibility','contact_onset','offscreen_reference','camera_landmark','prop_visibility','prop_custody_gap'])
function checkHandoff(id,data,project,outputs,ready,add){
  if(id==='12')for(const row of array(data.reviews))for(const msg of craftErrors(id,row))add('review_evidence',msg,id,shotId(row))
  if(id==='10'){
    const cameras=new Map(array(outputs['05']?.data?.shot_camera_specs).map(c=>[shotId(c),c]))
    for(const row of array(data.image_tasks))if(row.task_type==='I2V_KEYFRAME')
      for(const msg of frameLightErrors(row.prompt,cameras.get(shotId(row))))add('frame_light',msg,id,shotId(row))
  }
  if(!['04','05','08','09'].includes(id))return
  if(id==='08'){
    const cameras=firstCameras(outputs['04']?.data?.shots,outputs['05']?.data?.shot_camera_specs)
    for(const key of missingScenes(data.scenes,cameras))add('scene_light',key+' 缺失或重复的场景灯光方案',id)
    for(const scene of array(data.scenes))for(const msg of sceneLightErrors(scene,cameras.get(scene.scene_id)))add('scene_light',scene.scene_id+' '+msg,id)
  }
  const context=id==='08'?{'04':outputs['04'],'05':ready.has('05')?outputs['05']:null}:{}
  const assigned=new Set(array(project.shots).filter(s=>s.spatial_task).map(shotId))
  if(id==='05'){
    for(const f of lightContinuity(array(outputs['04']?.data?.shots),array(data.shot_camera_specs)))add('optics',f.message,id,f.id)
    const sizes=new Map(array(outputs['04']?.data?.shots).map(r=>[shotId(r),r.shot_size_intent]))
    for(const row of array(data.shot_camera_specs)){
      for(const issue of opticsErrors(row,{checkAnchor:false,shotSize:sizes.get(shotId(row))}))add('optics',issue,id,shotId(row))
    }
    return
  }
  if(id==='04')for(const row of array(data.shots)){
    for(const msg of craftErrors(id,row))add('direction',msg,id,shotId(row))
    if(!assigned.has(shotId(row)) && row?.spatial_lock?.camera_anchor==null && !array(project.shots).some(s=>shotId(s)===shotId(row) && s.staging))continue
    const error=cameraAnchorError({spatial_lock:row?.spatial_lock})
    if(error)add('camera_anchor',error,id,shotId(row))
    const facing=cameraFacingError({spatial_lock:row?.spatial_lock})
    if(facing)add('camera_facing',facing,id,shotId(row))
  }
  const grouped=new Map()
  const transitions=new Set(array(data.shots).filter(row=>['reframe','reestablish'].includes(row?.spatial_lock?.cut_type)).map(shotId))
  for(const f of spatialFindings(id,data,project.shots,context,project.characters)){
    const task=assigned.has(f.shot_id) && id==='04' && !['event_loss','dialogue_loss'].includes(f.code)
    if(!task && !handoffCodes.has(f.code) && !(f.code==='missing_transition' && transitions.has(f.shot_id)))continue
    const row=grouped.get(f.shot_id)
    if(row)row.message+='；'+f.message
    else grouped.set(f.shot_id,{...f})
  }
  for(const f of grouped.values())add(f.code,f.message,id,f.shot_id)
}

// A draft dependency is not a human approval. Only callers explicitly opting
// into the draft pipeline can use this view; formal consumers use currentRoles.
export function autoDraftReadiness(project,outputs={}) {
  const ready=new Set(), problems={}
  for (const role of ROLES) {
    const id=role.id, out=outputs[id], data=out?.data, issues=[]
    const add=(code,message,responsible_agent=id,shot_id='')=>issues.push({code,message,responsible_agent,shot_id})
    if (!data || typeof data!=='object' || !Object.keys(data).length) add('MISSING_OUTPUT','岗位没有可用产物')
    else {
      if (out.source_key!==sourceKey(project,role) || out.project_id && out.project_id!==project.project_id) add('STALE_SOURCE','岗位产物来源已变化')
      if (out.generation_status!=='completed' || data.partial_delivery || out.parse_error || out.scope_partial) add('INCOMPLETE_OUTPUT','岗位缺少完整快照')
      if (['ARCHIVED','PARSE_ERROR','REJECTED'].includes(out.status) || ['reject','rework'].includes(out.human_decision?.action)) add('REJECTED_OUTPUT','岗位已退回或失效')
      if(out.auto_draft && ['04','05','06','08','09','10','11'].includes(id) && out.status==='REVISION_REQUIRED'){
        add('REVISION_REQUIRED',String(data.unresolved_issues?.[0]?.evidence || '该岗明确要求修订，须返修后重审').slice(0,500))
      }
      if (out.audit_status==='blocked' || data.production_constraint_audit?.status==='blocked') add('BLOCKED_AUDIT','岗位审校存在硬性阻断')
      if (id==='12' && Array.isArray(project.final_segments) && out.final_digest!==digest(project.final_segments)) add('STALE_FINAL_TEXT','正文变化，需重做末端复核')
      if (id==='01' && !(Array.isArray(data.scene_blocks) && data.scene_blocks.length) && !String(data.screenplay_text || '').trim()) add('MISSING_FIELD','缺少剧本或分场正文')
      if (id==='01' && out.auto_draft)for(const message of writerIssues(project,data))add('WRITER_CONTRACT',message)
      if (id==='02' && (data.overall_score==null || !Number.isFinite(Number(data.overall_score)))) add('MISSING_FIELD','缺少剧本核对评分')
      const arrays={'03':['characters'],'07':['character_visual_assets'],'08':['scenes'],'09':['costumes','props']}[id] || []
      if(id==='03' && Array.isArray(data.characters))for(const message of characterRosterIssues(data,out.auto_draft?project.characters:undefined))add('CHARACTER_ROSTER',message)
      if(id==='07' && out.auto_draft)for(const actor of missingVisuals(project,data))add('MISSING_VISUAL',`角色造型缺失或重复：${actor}`)
      for(const field of arrays) {
        if(!Array.isArray(data[field])) add('MISSING_FIELD',`缺少 ${field}，本片无该项也须给出空数组`)
      }
      for(const dep of role.upstream) {
        if(!ready.has(dep) || out.dependencies?.[dep]!==outputs[dep]?.version) add('STALE_DEPENDENCY',`上游 ${dep} 不可用或版本已变化`,dep)
      }
      if(changedInputs(role,out,outputs) && !issues.some(i=>i.code==='STALE_DEPENDENCY'))
        add('STALE_DEPENDENCY','上游内容与交付时不一致，需重新核对引用和输入')
      if(out.auto_draft && !issues.length)checkHandoff(id,data,project,outputs,ready,add)
      const key=shotLists[id]
      if (key) {
        const ids=new Set((Array.isArray(data[key])?data[key]:[]).map(shotId))
        for(const shot of project.shots || []) if(!ids.has(shotId(shot))) add('MISSING_SHOT',`缺少 ${shotId(shot)}`,id,shotId(shot))
        if(id==='06' && out.auto_draft){
          const directors=new Map(array(outputs['04']?.data?.shots).map(s=>[shotId(s),s]))
          const delivered=new Set(array(data[key]).map(r=>JSON.stringify([shotId(r),actorId(r?.character_id)])))
          for(const shot of project.shots || []){
            const sid=shotId(shot),targets=performanceTargets({...shot,...shot.parameters?.storyboard},directors.get(sid),[...array(project.characters),...array(outputs['03']?.data?.characters)])
            for(const actor of targets.required)if(!delivered.has(JSON.stringify([sid,actor])))add('MISSING_PERFORMER',`${sid} 缺表演 ${actor}`,id,sid)
          }
        }
      }
      const findings=[data.production_constraint_findings,data.unresolved_issues,data.issues].filter(Array.isArray).flat()
      for(const f of findings) {
        if(f?.severity==='blocker') add('BLOCKER',f.claim || f.issue || f.problem || '未解决阻断',f.responsible_agent || id,f.shot_id || '')
      }
    }
    if (!issues.length) ready.add(id)
    else problems[id]=issues
  }
  return {ready,problems}
}
export function crewProgress(store,project,outputs=store.snapshot(project.project_id)) {
  const ready=currentRoles(project,outputs)
  const calls=store.crewCallCounts?.(project.project_id) || []
  return ROLES.map(role=>{
    const out=outputs[role.id], run=calls.find(r=>r.role_id===role.id)
    const issues=out?[...new Set([...(out.coverage_issues || []),...spatialFindings(role.id,out.data,project.shots,outputs,project.characters).map(f=>f.message)])]:[]
    return {role_id:role.id,role_name:role.name,status:out?.status || (run?'NO_OUTPUT':'NOT_RUN'),
      version:out?.version ?? null,current:ready.has(role.id),missing_upstream:role.upstream.filter(id=>!ready.has(id)),
      coverage_issues:issues,call_count:run?.call_count || 0,audit_call_count:run?.audit_call_count || 0,
      latest_run_id:run?.latest_run_id || null,logged:Boolean(run),output_run_id:out?.run_id || null}
  })
}
export function scopedProject(project, outputs) {
  const assets = Array.isArray(project.assets) ? { uploads: project.assets } : { ...project.assets }
  assets.characters = outputs["07"]?.data?.character_visual_assets || assets.characters || project.characters || []
  assets.props = outputs["09"]?.data?.props || assets.props || []
  assets.scenes = outputs["08"]?.data?.scenes || assets.scenes || project.locations || []
  return { ...project, assets, camera_plan: outputs["05"]?.data || project.camera_plan,
    performance_plan: outputs["06"]?.data || project.performance_plan,
    shots: project.shots?.map(s => {
      const shot = {...s,...s.parameters?.storyboard,shot_id:shotId(s)}
      for (const key of ["versions","parameters","compiled_prompts","prompts","compilation_reports","retry_plan","negative_prompts","raw","review"]) delete shot[key]
      return shot
    }) || [] }
}
export function batchScope(project, outputs, batch) {
  if (!batch?.length) return { project, outputs }
  const ids = new Set(batch.map(shotId))
  const director = outputs["04"]?.data?.shots?.filter(row => ids.has(shotId(row))) || []
  const rows = [...batch, ...director]
  const references=outputs['10']?.data?.image_tasks?.filter?.(r=>ids.has(shotId(r))).flatMap(r=>Array.isArray(r.reference_slots)?r.reference_slots:[]) || []
  const first = project.shots.findIndex(s => shotId(s) === shotId(batch[0]))
  const prev = first > 0 ? project.shots[first-1] : null
  const last=project.shots.findIndex(s=>shotId(s)===shotId(batch.at(-1)))
  const next=last>=0 ? project.shots[last+1] || null : null
  const refs = new Set(rows.flatMap(s => [s.scene_id, s.scene_block_id, s.beat_id,s.event_id,s.dialogue_speaker,
    ...[s.refs,s.asset_refs,s.asset_ids,s.character_ids,s.prop_ids,s.subjects,s.reference_images,s.reference_assets,s.spatial_lock?.reference_ids,s.beat_ids,s.event_ids].flatMap(list => Array.isArray(list) ? list : list == null ? [] : [list])
      .map(value => typeof value === "string" ? value : value?.asset_id || value?.character_id || value?.scene_id || value?.id)]
    .filter(Boolean).map(v => String(v).replace(/^@/, ""))))
  for(const r of references)if(r?.asset_id)refs.add(String(r.asset_id).replace(/^@/,''))
  for(const row of rows)for(const visual of Array.isArray(row.visual_specs)?row.visual_specs:[]){
    for (const ref of [visual?.id,visual?.parentId,...(Array.isArray(visual?.componentIds)?visual.componentIds:[])])if(ref) refs.add(String(ref).replace(/^@/,''))
  }
  function filter(data) {
    if (!data) return data
    const copy = { ...data }
    for (const [key, value] of Object.entries(copy)) {
      if (key.startsWith("production_constraint_") || ['raw','raw_batches','delivery_progress','history','final_segments'].includes(key)) { delete copy[key]; continue }
      if (!Array.isArray(value)) continue
      copy[key] = value.filter(row => {
        if (key==='shots' || Object.values(shotLists).includes(key)) return ids.has(shotId(row))
        if (row?.shot_id) return ids.has(shotId(row))
        if (!["characters","scenes","props","costumes","character_visual_assets","scene_env_locks","beats","locations","uploads","scene_blocks"].includes(key)) return true
        // 09 can create a design after the shot's reference slots were
        // frozen. Only retain an actual in-batch state; roleSlice then
        // bounds prior state and marks unbound designs read-only.
        if (key==='props' && project.auto_draft===true && data===outputs['09']?.data &&
            Array.isArray(row?.state_timeline) &&
            row.state_timeline.some(t=>ids.has(t?.shot_id || t?.clip_id)))return true
        if (key==='beats' && !rows.some(r=>r.beat_id || r.beat_ids?.length)) return true
        if (key==='scene_blocks' && !rows.some(r=>r.scene_block_id)) return true
        const ref = row?.character_id || row?.prop_id || row?.scene_id || row?.scene_block_id || row?.beat_id || row?.asset_id || row?.id
        return !ref || !refs.size || refs.has(row.name) || refs.has(String(ref).replace(/^@/, ""))
      })
    }
    return copy
  }
  const report=filter(project.analysis_reports?.at(-1))
  if(report?.analysis) report.analysis=filter(report.analysis)
  const segments=Array.isArray(project.final_segments) ? project.final_segments.filter(s=>ids.has(shotId(s)) || ids.has(s.clip_id)) : undefined
  // Project only the immutable per-cut line IDs for beats straddling
  // a batch. Keep the other cut's script and payload outside this scope.
  const shared=new Set()
  const beats=report?.beats || report?.analysis?.beats || project.beats
  for(const b of Array.isArray(beats)?beats:[]){
    if(Array.isArray(b?.shot_ids) && b.shot_ids.length>1 && b.shot_ids.some(id=>ids.has(id)) &&
       Array.isArray(b.dialogue_ids) && b.dialogue_ids.length)for(const id of b.shot_ids)shared.add(id)
  }
  const splitLines=project.shots.filter(s=>shared.has(shotId(s))).map(s=>({shot_id:shotId(s),dialogue_ids:s.dialogue_ids}))
  return { project: { ...filter(project), ...(splitLines.length?{split_lines:splitLines}:{}), previous_shot:prev, next_shot:next, shots:batch, assets:filter(project.assets), camera_plan:filter(project.camera_plan),
    ...(segments && {final_segments:segments}), performance_plan:filter(project.performance_plan), analysis_reports:[report].filter(Boolean) },
    outputs: Object.fromEntries(Object.entries(outputs).map(([id,out]) => [id,{role_id:id,version:out.version,status:out.status,...(id==='10' && out.stage_reviewed===true?{stage_reviewed:true}:{}),data:filter(out.data)}])) }
}
export const shotLists = { "04":"shots", "05":"shot_camera_specs", "06":"shot_performances", "10":"image_tasks", "11":"shots", "12":"reviews" }
function reviewIssues(row, label) {
  const errors = []
  const present = value => typeof value === 'string' && value.trim().length > 0
  let rejected = row?.status === 'REVISION_REQUIRED' || (label !== '全片' && row?.verdict !== 'APPROVED')
  let count = 0
  for (const field of ['issues','rework_tasks']) {
    const items = row?.[field] ?? []
    if (!Array.isArray(items)) { errors.push(`${label} ${field} 必须为数组`); continue }
    for (const item of items) {
      if (field === 'rework_tasks' && ['RESOLVED','COMPLETED','CLOSED'].includes(item?.status)) continue
      if (['A','B'].includes(item?.severity)) rejected = true
      count++
      if (!['A','B','C','D'].includes(item?.severity) || !present(item?.responsible_agent) || !/^(?:0[1-9]|1[01])$/.test(item.responsible_agent)
        || !present(item.location || item.shot_id || (label === '全片' ? '' : label))
        || !present(item.problem || item.description) || !present(item.suggestion || item.revision_instruction)) {
        errors.push(`${label} ${field} 需明确等级、位置、问题、唯一责任岗（01–11）和修正指令`)
      }
    }
  }
  if (rejected && !count && label !== '全片') errors.push(`${label} 退回缺少具体问题或返工单`)
  if (rejected) errors.push(`${label} 终审未通过`)
  return errors
}
export function coverageIssues(id, data, shots, characters) {
  const key = shotLists[id]
  if (!key) {
    const fields = { "01":["screenplay_text"],"02":["overall_score"],"03":["characters"],"07":["character_visual_assets"],"08":["scenes"],"09":["costumes","props"] }[id] || []
    if (id === "02" && data?.issues?.some?.(issue => ["A","B"].includes(issue?.severity))) return ["剧本存在待处理的 A/B 问题"]
    if(id==='03' && data?.characters?.length){
      // In manual authoring 03 can be the first role to assign cast IDs.
      const known=array(characters).length && characters.every(c=>c?.character_id || c?.id)
      return characterRosterIssues(data,known?characters:undefined)
    }
    return fields.filter(field => data?.[field] == null || (["characters","character_visual_assets","scenes"].includes(field) && !data[field]?.length)).map(field => "缺少 "+field)
  }
  const list = Array.isArray(data?.[key]) ? data[key] : []
  const issues = []
  if (id === '12') issues.push(...reviewIssues(data, '全片'))
  const seen = new Set()
  for (const row of list) {
    const identity = shotId(row) + (id === "06" ? "/"+row?.character_id : "")
    if (!shotId(row) || seen.has(identity) || !shots.some(s => shotId(s) === shotId(row))) issues.push("镜头缺失、重复或越界 "+identity)
    seen.add(identity)
    const required = { "04":["action","actions","subjects","shot_size_intent","narrative_purpose","beat_id","scene_id","start_state","end_state","duration_sec"],
      "05":["camera_motion","composition","lighting"],"06":["character_id","micro_timeline"],"10":["prompt","target_model","aspect_ratio"],"11":["action_sequence"],"12":["verdict"] }
    for (const field of required[id] || []) if (!row?.[field] || typeof row[field] === "object" && !Object.keys(row[field]).length) issues.push(shotId(row)+" 缺少 "+field)
    if (id === "04" && row) {
      const director = {...row,shot_size:row.shot_size_intent,dialogue_speaker:row.dialogue?.speaker || row.dialogue_speaker}
      const validation = validateIntentSlots(director,{durationSec:row.duration_sec,audioMode:"silent_for_dubbing"})
      issues.push(...[...validation.errors,...validateActionPhasesByDuration(row.action_phases,row.duration_sec,row)].map(e=>shotId(row)+" "+e))
    }
    if (id === "05" && row) issues.push(...validateCameraMotion(row).map(e=>shotId(row)+" "+e))
    if (id === '10' && row?.task_type === 'VARIANT' && !['09.state_timeline','04.start_state','04.end_state'].includes(row.state_source)) issues.push(shotId(row)+' 变体缺少 09 状态时间线或 04 起止态来源')
    if (id === '12') issues.push(...reviewIssues(row, shotId(row)))
    if(row)for(const msg of craftErrors(id,row))issues.push(shotId(row)+' '+msg)
  }
  for (const s of shots) {
    if (!list.some(row => shotId(row) === shotId(s))) issues.push("漏镜 "+shotId(s))
    if (id === "06") for (const char of Array.isArray(s.character_ids) ? s.character_ids : []) if (!seen.has(shotId(s)+"/"+char)) issues.push("漏表演 "+shotId(s)+"/"+char)
  }
  return issues
}
export function reviewFields(data) {
  const fields = []
  for (const [key,value] of Object.entries(data || {})) {
    if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(key) || ["constructor","prototype"].includes(key)) continue
    if (/^(production_constraint_|audit_status|gate_reason|status|version|updated_at|source_ids|project_id)/.test(key)) continue
    if (Array.isArray(value) && value.length && value.every(row => row && typeof row === "object"))
      value.forEach((row,i) => Object.keys(row).filter(field => /^[A-Za-z][A-Za-z0-9_]*$/.test(field) && !["shot_id","character_id","constructor","prototype"].includes(field)).forEach(field => fields.push(key+"."+i+"."+field)))
    else fields.push(key)
  }
  return fields
}
export async function decideRole(store, project, {role_id:id,version,action,field,reason}) {
  const role = ROLES.find(r => r.id === id)
  const outputs = store.snapshot(project.project_id)
  const out = outputs[id]
  const reject = message => { throw Object.assign(new Error(message),{status:409,code:"REVIEW_BLOCKED"}) }
  if (!role || !out || out.version !== version) reject("版本已变化，请刷新")
  if (!["approve","lock","reject","rework"].includes(action)) reject("未知审批操作")
  const negative = ["reject","rework"].includes(action)
  if (negative && !String(reason || "").trim()) reject("请填写退回原因")
  const fields = reviewFields(out.data)
  if (field && !fields.includes(field)) reject("字段不存在")
  if (!negative) {
    if(id==='03'){
      const issues=coverageIssues(id,out.data,[],project.characters)
      if(issues.length)reject(issues.slice(0,5).join('；'))
    }
    const spatial=spatialFindings(id,out.data,project.shots,outputs,project.characters)
    if(spatial.length) reject(spatial.map(f=>f.message).slice(0,5).join('；'))
    const audit=out.data?.production_constraint_audit
    if (audit?.status==="needs_review" || audit?.status==="passed_with_warnings" && !audit.human_approval) {
      if (field || !String(reason || "").trim() || audit.errors?.length || audit.findings?.some(f=>f.severity==="blocker")) reject("请核实待确认项，填写依据后批准整个岗位")
      if (!audit.fingerprint) reject("审核缺少版本指纹，请重新审核")
      out.data.production_constraint_audit={...audit,
        human_approval:{version,fingerprint:audit.fingerprint,reason:String(reason).trim(),at:new Date().toISOString()}}
      out.data.gate_reason=null
    }
    if (out.mode !== "formal" || out.source_key !== sourceKey(project,role) || !["REVIEW","APPROVED"].includes(out.status) ||
        !auditGate(out.data?.production_constraint_audit).may_formal_deliver || out.coverage_issues?.length) reject("草稿、过期、退回或未通过审核的交付无法批准")
    const ready = currentRoles(project,outputs)
    if (changedInputs(role,out,outputs) || !role.upstream.every(k => ready.has(k) && out.dependencies[k] === outputs[k].version)) reject("上游版本已变更")
    if (action === "lock" && !field && out.status !== "APPROVED") reject("请先批准再锁定")
  }
  const decision = { action, field: field || "*", reason: String(reason || "").trim(), at: new Date().toISOString(), version }
  const decisions = { ...out.field_decisions }
  if (field && decisions[field]?.action === "lock" && !negative) reject("锁定字段须先说明退回原因")
  if (field) decisions[field] = decision
  if (!field && negative) for (const key of Object.keys(decisions)) delete decisions[key]
  const status = negative ? "REVISION_REQUIRED" : field ? out.status : action === "lock" ? "LOCKED" : "APPROVED"
  return store.save(project.project_id,id,{ ...out, status, field_decisions:decisions, updated_at: decision.at,
    data:{...out.data,status}, human_decision: field && !negative ? out.human_decision : decision,
    history:[...(out.history || []),decision] },version,{kind:'decision',status:action,field:decision.field,
      reason:decision.reason.slice(0,500),run_id:out.run_id || null,source_key:out.source_key,dependencies:out.dependencies})
}
