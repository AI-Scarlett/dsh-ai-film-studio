import { createHash } from "node:crypto"
import { auditGate } from "../audit-status.mjs"
import { validateIntentSlots } from "../storyboard/intent-rules.mjs"
import { validateCameraMotion } from "../storyboard/shot-contract.mjs"
import { validateActionPhasesByDuration } from "../storyboard/validate-shot.mjs"
import { ROLES } from "./roles.mjs"
import { spatialFindings } from './spatial.mjs'

export const digest = value => createHash("sha256").update(JSON.stringify(value ?? null)).digest("hex")
export const shotId = row => String(row?.shot_id || row?.id || "")
export const dependencies = (role, outputs) => Object.fromEntries(role.upstream.map(id => [id, outputs[id]?.version ?? null]))
export function sourceKey(project, role) {
  const { brief, genre, story_development, narrative_design, world_defaults, storyboard_settings, characters, locations } = project
  const script = project.screenplays?.at(-1)
  const report = project.analysis_reports?.at(-1)
  return digest({ brief, genre, story_development, narrative_design, world_defaults, storyboard_settings,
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
    if (role.upstream.every(id => ready.has(id) && record.dependencies?.[id] === outputs[id].version)) ready.add(role.id)
  }
  return ready
}
export function crewProgress(store,project,outputs=store.snapshot(project.project_id)) {
  const ready=currentRoles(project,outputs)
  const calls=store.crewCallCounts?.(project.project_id) || []
  return ROLES.map(role=>{
    const out=outputs[role.id], run=calls.find(r=>r.role_id===role.id)
    const issues=out?[...new Set([...(out.coverage_issues || []),...spatialFindings(role.id,out.data,project.shots,outputs).map(f=>f.message)])]:[]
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
  const first = project.shots.findIndex(s => shotId(s) === shotId(batch[0]))
  const prev = first > 0 ? project.shots[first-1] : null
  const refs = new Set(rows.flatMap(s => [s.scene_id, s.scene_block_id, s.beat_id,
    ...[s.refs,s.asset_refs,s.asset_ids,s.character_ids,s.prop_ids,s.subjects,s.reference_images,s.reference_assets].flatMap(list => Array.isArray(list) ? list : list == null ? [] : [list])
      .map(value => typeof value === "string" ? value : value?.asset_id || value?.character_id || value?.scene_id || value?.id)]
    .filter(Boolean).map(v => String(v).replace(/^@/, ""))))
  function filter(data) {
    if (!data) return data
    const copy = { ...data }
    for (const [key, value] of Object.entries(copy)) {
      if (key.startsWith("production_constraint_")) { delete copy[key]; continue }
      if (!Array.isArray(value)) continue
      copy[key] = value.filter(row => {
        if (row?.shot_id) return ids.has(shotId(row))
        if (!["characters","scenes","props","costumes","character_visual_assets","scene_env_locks","beats","locations","uploads"].includes(key)) return true
        const ref = row?.character_id || row?.prop_id || row?.scene_id || row?.scene_block_id || row?.beat_id || row?.asset_id || row?.id
        return !ref || !refs.size || refs.has(String(ref).replace(/^@/, ""))
      })
    }
    return copy
  }
  return { project: { ...filter(project), previous_shot:prev, shots: batch, assets: filter(project.assets), camera_plan: filter(project.camera_plan),
    performance_plan: filter(project.performance_plan), analysis_reports: [filter(project.analysis_reports?.at(-1))].filter(Boolean) },
    outputs: Object.fromEntries(Object.entries(outputs).map(([id,out]) => [id,{...out,data:filter(out.data)}])) }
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
export function coverageIssues(id, data, shots) {
  const key = shotLists[id]
  if (!key) {
    const fields = { "01":["screenplay_text"],"02":["overall_score"],"03":["characters"],"07":["character_visual_assets"],"08":["scenes"],"09":["costumes","props"] }[id] || []
    if (id === "02" && data?.issues?.some?.(issue => ["A","B"].includes(issue?.severity))) return ["剧本存在待处理的 A/B 问题"]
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
    const spatial=spatialFindings(id,out.data,project.shots,outputs)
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
    if (!role.upstream.every(k => ready.has(k) && out.dependencies[k] === outputs[k].version)) reject("上游版本已变更")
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
