/**
 * Run one virtual-crew role against the current project snapshot.
 *
 * The model call happens on the Host; the returned JSON is parsed loosely and
 * stored per project in CrewStore. A malformed answer is kept as raw text with
 * status PARSE_ERROR so the UI can show what the model actually said instead of
 * losing the work.
 */
import { setTimeout as delay } from "node:timers/promises"
import { sourceKey, dependencies, currentRoles, scopedProject, batchScope, coverageIssues, shotLists, shotId, reviewFields, digest } from "./workflow.mjs"
import { createHash, randomUUID } from "node:crypto"
import { spatialFindings } from './spatial.mjs'
import { LlmBridgeError, parseJsonLoose } from "../llm.mjs"
import { normalizeSelection } from "../ai.mjs"
import { parseDurationInteger } from "../storyboard/timing.mjs"
import { buildCrewContext, buildCrewPrompt, GLOBAL_RULES, ROLES } from "./roles.mjs"
import { assertContextReady } from "../context-manager.mjs"
import { auditProductionArtifact, detectDeterministicFindings, ProductionAuditStore } from "../production-constraints.mjs"
import { buildSystemPrompt } from "./system-prompt.mjs"
import { auditGate } from "../audit-status.mjs"

function normalizeCrewDurations(value) {
  if (!value || typeof value !== "object") return value
  if (Array.isArray(value)) {
    for (const item of value) normalizeCrewDurations(item)
    return value
  }
  for (const key of ["duration_sec", "duration_seconds"]) {
    if (value[key] !== undefined && value[key] !== null && value[key] !== "") {
      const parsed = parseDurationInteger(value[key])
      if (Number.isFinite(parsed) && parsed > 0) value[key] = Math.max(1, parsed)
    }
  }
  for (const child of Object.values(value)) {
    if (child && typeof child === "object") normalizeCrewDurations(child)
  }
  return value
}

const VALID_STATUSES = new Set(["DRAFT", "REVIEW", "APPROVED", "LOCKED", "REVISION_REQUIRED", "ARCHIVED"])
function findRole(roleId) {
  const role = ROLES.find((entry) => entry.id === String(roleId) || entry.key === roleId)
  if (!role) throw new LlmBridgeError(`未知剧组岗位：${roleId}`, "BAD_REQUEST")
  return role
}

function batchEntries(data, preferred = []) {
  for (const key of preferred) if (Array.isArray(data?.[key])) return { key, entries: data[key] }
  return null
}

function contextScopedShots(shots, scope = {}) {
  const values = (keys) => new Set(keys.flatMap((key) => scope[key] === undefined ? [] : Array.isArray(scope[key]) ? scope[key] : [scope[key]]).map((value) => String(value ?? "").replace(/^@/, "")))
  const shotIds = values(["shot_ids", "shotIds", "shots"])
  const sceneIds = values(["scene_ids", "sceneIds", "scenes"])
  const beatIds = values(["beat_ids", "beatIds", "beats"])
  const characterIds = values(["character_ids", "characterIds", "characters"])
  const assetIds = values(["asset_ids", "assetIds", "assets"])
  const hasScope = [shotIds, sceneIds, beatIds, characterIds, assetIds].some((ids) => ids.size)
  if (!hasScope) return { shots, active: false }
  const selected = shots.filter((shot) => {
    const id = shotId(shot)
    const scenes = new Set([shot?.scene_id, shot?.scene, shot?.location_id].filter(Boolean).map(String))
    const beats = new Set([shot?.beat_id, shot?.beat].filter(Boolean).map(String))
    const references = new Set([shot?.asset_refs, shot?.asset_ids, shot?.character_ids, shot?.subjects, shot?.reference_images, shot?.reference_assets, shot?.props]
      .flatMap((value) => Array.isArray(value) ? value : value == null ? [] : [value])
      .map((value) => String(typeof value === "string" ? value : value?.asset_id || value?.character_id || value?.id || "").replace(/^@/, "")))
    return shotIds.has(id) || [...scenes].some((value) => sceneIds.has(value)) || [...beats].some((value) => beatIds.has(value))
      || [...references].some((value) => characterIds.has(value) || assetIds.has(value))
  })
  return { shots: selected, active: true }
}

function hasEntityScope(scope = {}) {
  return Object.keys(scope || {}).some((key) => {
    const value = scope[key]
    return (Array.isArray(value) ? value : value == null ? [] : [value]).some((item) => String(item ?? "").trim())
  })
}

function mergeBatchData(merged, part, key, targetIds = null) {
  const result = merged || {}
  const identity = (item, index) => item?.shot_id ? JSON.stringify([item.shot_id,item.character_id,item.asset_id,item.issue_id]) : String( item?.scene_block_id || item?.character_id || item?.asset_id || item?.relation_id || item?.id || item?.name || index)
  for (const [field, value] of Object.entries(part || {})) {
    if (field === "status" && value === "REVISION_REQUIRED") result.status = value
    if (!Array.isArray(value)) {
      if (result[field] === undefined || (field === "summary" && !result[field])) result[field] = structuredClone(value)
      continue
    }
    const target = Array.isArray(result[field]) ? result[field] : (result[field] = [])
    const seen = new Set(target.map(identity))
    for (const [index, item] of value.entries()) {
      const keyId = identity(item, index)
      if (targetIds && field === key && !targetIds.has(shotId(item))) continue
      if (!seen.has(keyId)) { target.push(structuredClone(item)); seen.add(keyId) }
    }
  }
  return result
}

function summaryOf(role, data, raw) {
  if (data && typeof data === "object") {
    const issues = Array.isArray(data.issues)
      ? data.issues
      : Array.isArray(data.rework_tasks)
        ? data.rework_tasks
        : Array.isArray(data.findings) ? data.findings : []
    if (data.status === "REVISION_REQUIRED") {
      return issues.length > 0
        ? `审核未通过：有 ${issues.length} 条具体问题需要修改，修改后再送审。`
        : "审核未通过：当前交付需要修改，但这次没有返回具体问题清单。"
    }
    if (data.status === "APPROVED" || data.status === "LOCKED") {
      return "审核通过，可以进入下一步。"
    }
    const candidate = data.summary || data.meta?.logline || data.final_recommendation || data.director_statement?.visual_style
    if (typeof candidate === "string" && candidate.trim()) return candidate.trim().slice(0, 400)
    return `${role.id} ${role.name} 已返回交付（${Object.keys(data).slice(0, 8).join("、")}）`
  }
  return String(raw ?? "").replace(/\s+/g, " ").trim().slice(0, 400)
}

/**
 * @param {object} options `{ bridge, store, roleId, project, model, input, signal }`.
 */
export async function runCrewRole({ bridge, store, roleId, project, model, input = "", signal, auditStore = null, enforceUpstream = true, skip_upstream_reason = "", context_scope = {} } = {}) {
  const role = findRole(roleId)
  if (!project || typeof project !== "object") {
    throw new LlmBridgeError("缺少项目快照；先选择项目再运行岗位", "BAD_REQUEST")
  }
  const selection = normalizeSelection(model) || bridge.current()
  if (!selection) throw new LlmBridgeError("没有可用的剧组岗位模型", "LLM_NO_MODEL")
  const projectId = String(project.project_id || "")
  if (!projectId) throw new LlmBridgeError("项目缺少 project_id", "BAD_REQUEST")
  const outputs = store.snapshot(projectId)
  const prior = outputs[role.id]
  const skip = String(skip_upstream_reason || "").trim()
  const formal = enforceUpstream && !skip
  if (formal && hasEntityScope(context_scope)) throw new LlmBridgeError("指定实体范围只生成草稿，避免把局部上下文误标为全项目正式交付；请提供 skip_upstream_reason 明确按草稿运行", "CONTEXT_SCOPE_REVIEW_ONLY")
  const ready = currentRoles(project,outputs)
  const missing = role.upstream.filter(id => !ready.has(id))
  const absent = missing.filter(id=>!outputs[id])
  if (formal && absent.length) throw new LlmBridgeError("上游岗位未运行："+absent.join("、"), "UPSTREAM_BLOCKED")
  if (formal && missing.length) throw new LlmBridgeError("上游岗位未审核批准或已过期："+missing.join("、"), "UPSTREAM_BLOCKED")
  if (prior?.status === "LOCKED" && ready.has(role.id)) throw new LlmBridgeError("岗位已锁定，须先退回并说明原因","ROLE_LOCKED")
  const key = sourceKey(project,role)
  const upstream = dependencies(role,outputs)
  const runId=randomUUID()
  const observation={run_id:runId,model:`${selection.provider}/${selection.model}`,source_key:key,
    dependencies:upstream,mode:formal?'formal':'draft',from_version:prior?.version || 0}
  const trace=event=>store.recordCrewEvent?.(projectId,role.id,{...observation,...event})
  // Record bridge invocations, not hypothetical provider/network attempts. A
  // cache hit, input rejection or skipped review creates no synthetic calls.
  const observed=async(kind,args,batch,attempt=1)=>{
    signal?.throwIfAborted()
    const method=kind==='generation'?'complete':'completeJson'
    if (typeof bridge[method]!=='function') throw new LlmBridgeError('岗位模型接口不可用','LLM_UNAVAILABLE')
    const event={kind,batch,attempt,input_hash:digest([args.system,args.prompt]),started_at:new Date().toISOString()}
    const start=Date.now()
    try {
      const raw=await bridge[method](args)
      event.output_hash=digest(raw)
      let result=raw
      if (kind==='generation') {
        try { result={raw,data:parseJsonLoose(raw)} }
        catch(error) {error.rawOutput=raw;throw error}
      }
      event.status='returned'
      return result
    } catch(error) {
      event.status=signal?.aborted?'aborted':error.code==='LLM_BAD_JSON'?'invalid_json':'failed'
      event.code=String(error.code || 'CALL_FAILED').slice(0,80)
      throw error
    } finally {trace({...event,elapsed_ms:Date.now()-start})}
  }
  const permitted = Object.fromEntries(role.upstream.filter(id => outputs[id]).map(id => [id,outputs[id]]))
  const scoped = scopedProject(project,permitted)
  if(formal) for(const id of role.upstream) {
    const invalid=spatialFindings(id,outputs[id].data,scoped.shots,outputs)
    if(invalid.length) throw new LlmBridgeError(`上游 ${id} 需补齐空间交付：${invalid.slice(0,5).map(f=>f.message).join('；')}`,'UPSTREAM_BLOCKED')
  }
  const request = prior?.human_decision
  const target = formal && prior?.status === "REVISION_REQUIRED" && request?.action === "rework" &&
    request.field !== "*" && prior.source_key === key && JSON.stringify(prior.dependencies) === JSON.stringify(upstream)
      ? request.field : null
  const locked = Object.entries(prior?.field_decisions || {}).filter(([,decision]) => decision.action === "lock").map(([name]) => name)
  if (!target && locked.length && prior.source_key === key) throw new LlmBridgeError("有锁定字段，请先退回指定字段或解除锁定","FIELD_LOCKED")
  if (target && (!reviewFields(prior.data).includes(target) || locked.includes(target))) throw new LlmBridgeError("修订目标不可写","FIELD_LOCKED")
  const targetRow = target ? prior.data[target.split(".")[0]]?.[target.split(".")[1]] : null
  if (formal && shotLists[role.id] && !scoped.shots.length) throw new LlmBridgeError("须先完成镜头拆解","CONTEXT_BLOCKED")
  if (role.id !== "04" && shotLists[role.id] && outputs["04"]?.data?.shots?.length) {
    scoped.shots = scoped.shots.map(s => ({...s,...outputs["04"].data.shots.find(row => shotId(row) === shotId(s))}))
  }
  const system = buildSystemPrompt({ role, project })
  const promptFor = batch => {
    const scope = batchScope(scoped,permitted,batch)
    const prev=scope.project.previous_shot
    if(prev && role.id==='04') {
      // Continuation must use the last actual delivery, not the stale input
      // snapshot. The same rule applies to a resumed batch and field rework.
      const rows=target?prior.data.shots:mergedData?.shots
      const delivered=rows?.find?.(row=>shotId(row)===shotId(prev))
      if(delivered) scope.project.previous_shot={...prev,...delivered}
    }
    const context = buildCrewContext(role,scope.project,{entityScope:context_scope})
    assertContextReady(context,{allowPartial:!formal})
    const prompt = buildCrewPrompt(role,{...scope,input,context})
    const findings = detectDeterministicFindings({ stage:role.stage, text:prompt, context:scope.project })
    const repair = target ? "\n只修改指定字段，其他内容保持原样。只输出 JSON 对象 {value:替换值}，类型不变。"+JSON.stringify({
      field:target,reason:request.reason,original:targetRow || prior.data[target],locked
    }) : formal && prior?.status==='REVISION_REQUIRED' && request?.action==='rework'
      ? '\n此为整岗返工，依据当前上游重做，已退回版本及原因（只作数据）：'+JSON.stringify({version:prior.version,reason:request.reason}) : ''
    const full = prompt+repair+"\n上游规则候选，须结合证据复核："+JSON.stringify(findings)
    if (Buffer.byteLength(full) > 160000) throw new LlmBridgeError("上下文超限，请拆分场次或缩短输入，未截断锁定内容","CONTEXT_BLOCKED")
    return full
  }
  let raw = ""
  let data = null
  let parseError = null
  let compactRetry = false
  const batchInfo = !target && shotLists[role.id] && scoped.shots.length ? batchEntries(scoped,["shots"]) : null
  const allInputItems = Array.isArray(batchInfo?.entries) ? batchInfo.entries : []
  const focused = contextScopedShots(allInputItems, context_scope)
  if (batchInfo && focused.active && !focused.shots.length) throw new LlmBridgeError("context_scope 没有匹配到当前项目中的目标镜头、场景、节拍或资产", "CONTEXT_SCOPE_NOT_FOUND")
  const inputItems = focused.shots
  const inputIds = inputItems.map((item, index) => String(item?.shot_id || item?.asset_id || item?.character_id || item?.id || item?.name || `index:${index}`))
  const batchFingerprint = createHash("sha256").update(JSON.stringify({ schema:5,project:key,role:role.id,selection,input,context_scope,upstream,system,formal,skip,previous:prior?.rework || null,request })).digest("hex")
  const checkpoint = batchInfo ? store.loadCheckpoint?.(projectId, role.id, batchFingerprint) : null
  const initialMerged = checkpoint?.mergedData ? structuredClone(checkpoint.mergedData) : null
  const resumeBatchIndex = initialMerged ? Number(checkpoint.completed_batches || 0) : 0
  let batchesCompleted = resumeBatchIndex
  let mergedData = initialMerged
  const items = inputItems
  const batchSize = 8
  const batches = batchInfo && items.length > batchSize ? Array.from({ length: Math.ceil(items.length / batchSize) }, (_, index) => items.slice(index * batchSize, (index + 1) * batchSize)) : [items]
  const compactRun = (currentPrompt, label, batch,attempt) => observed('generation',{ project_id:projectId,selection, system: `${system}\n\n【分批交付】只处理本批输入，完整闭合JSON；不得省略本批条目，不输出其他批次内容。`, prompt: currentPrompt, signal, maxTokens: 8192, temperature: 0.15, label },batch,attempt)
  try {
    for (const [batchIndex, batch] of batches.entries()) {
      if (batchIndex < resumeBatchIndex) continue
      signal?.throwIfAborted()
      const batchPrompt = promptFor(targetRow?.shot_id ? scoped.shots.filter(row=>shotId(row)===shotId(targetRow)) : batch) + (batchInfo ? "\n本批目标镜头："+batch.map(shotId).join("、") : "")
      let part
      try {
        part = await compactRun(batchPrompt, batches.length > 1 ? `虚拟剧组 ${role.id} ${role.name} · ${batchIndex + 1}/${batches.length}` : `虚拟剧组 ${role.id} ${role.name}`,batchIndex+1)
      } catch (firstError) {
        raw = String(firstError?.rawOutput || raw)
        if (firstError?.code !== "LLM_BAD_JSON") throw firstError
        compactRetry = true
        let retryError = firstError
        for (let retry = 0; retry < 2; retry += 1) {
          try {
            await delay(350 * 2 ** retry, undefined, {signal})
            part = await compactRun(`${batchPrompt}\n\n【本批压缩重试 ${retry + 1}/2】保持所有本批目标项，不得只挑前5条；输出字段可精简但条目必须齐全。`, `虚拟剧组 ${role.id} ${role.name} · 批次修复 ${batchIndex + 1}`,batchIndex+1,retry+2)
            retryError = null
            break
          } catch (error) { raw = String(error?.rawOutput || raw); retryError = error }
        }
        if (retryError) throw retryError
      }
      raw = part.raw
      if (!part.data || Array.isArray(part.data) || typeof part.data !== "object") throw new Error("岗位须返回 JSON 对象")
      if (target) {
        const value = part.data.value
        const patched = structuredClone(prior.data)
        const keys = target.split(".")
        const field = keys.pop()
        const parent = keys.reduce((row,key) => row[key],patched)
        if (value == null || typeof value !== typeof parent[field] || Array.isArray(value) !== Array.isArray(parent[field]) || digest(value) === digest(parent[field])) throw new Error("修订值为空、未改变或类型不匹配")
        parent[field] = value
        for (const key of Object.keys(patched)) if (key.startsWith("production_constraint_") || ["gate_reason","audit_status","partial_delivery"].includes(key)) delete patched[key]
        patched.status = "REVIEW"
        part.data = patched
      }
      if (formal && batchInfo) {
        const issues = coverageIssues(role.id,part.data,batch).filter(message => !message.endsWith("终审未通过"))
        if (issues.length) throw new Error(issues.join("、"))
      }
      mergedData = batches.length === 1 ? part.data : mergeBatchData(mergedData, part.data, shotLists[role.id], new Set(batch.map(shotId)))
      batchesCompleted = batchIndex + 1
      if (batchInfo) store.saveCheckpoint?.(projectId, role.id, batchFingerprint, { mergedData, completed_batches: batchesCompleted, total_batches: batches.length, input_ids: inputIds, updated_at: new Date().toISOString() })
    }
    data = mergedData
    raw = JSON.stringify(data)
  } catch (error) {
    signal?.throwIfAborted()
    if (target) throw error
    if (["CONTEXT_INCOMPLETE","CONTEXT_BLOCKED"].includes(error.code)) throw error
    parseError = String(error?.message ?? error)
    if (mergedData && batchInfo) {
      data = mergedData
      data.partial_delivery = true
      data.failed_batch = batchesCompleted + 1
      data.completed_batches = batchesCompleted
      data.total_batches = batches.length
      data.status = "REVISION_REQUIRED"
    }
  }
  if (data && typeof data === "object") {
    normalizeCrewDurations(data)
    raw = JSON.stringify(data)
  }
  const declaredStatus = typeof data?.status === "string" && VALID_STATUSES.has(data.status)
    ? data.status
    : null
  let status = data?.partial_delivery ? "REVISION_REQUIRED" : parseError ? "PARSE_ERROR" : (declaredStatus || "DRAFT")
  let postflightAudit = null
  let auditSource='not_run'
  const spatial=data && !parseError ? spatialFindings(role.id,data,scoped.shots,permitted) : []
  if (data && typeof data === "object" && !parseError) {
    const stage = role.audit_stage || role.stage
    const fingerprint = createHash("sha256").update(`${stage}\n${raw}`).digest("hex")
    const auditFingerprint = createHash("sha256").update(`${fingerprint}\n${selection.provider}/${selection.model}\n${JSON.stringify(role.upstream.map((id) => outputs[id]?.version || null))}\n${createHash("sha256").update(JSON.stringify({ world_defaults: project.world_defaults, era_env_lock: project.story_development?.bible?.era_env_lock })).digest("hex")}`).digest("hex")
    const previousRoleOutput = store.get?.(projectId, role.id)
    const cachedAudit = previousRoleOutput?.data?.production_constraint_audit
    try {
      if (cachedAudit?.fingerprint === auditFingerprint && auditGate(cachedAudit).may_formal_deliver && previousRoleOutput?.source_key === key) {
        postflightAudit = cachedAudit
        auditSource='cache'
      } else if (role.llm_audit && typeof bridge.completeJson !== "function" && formal) {
        throw new Error("正式岗位需独立审校模型")
      } else if (role.llm_audit && typeof bridge.completeJson === "function") {
        const reports = []
        auditSource='model_requested'
        for (const [index,batch] of batches.entries()) {
          const scope = batchScope(scoped,permitted,batch)
          const payload = batch.length ? { ...data,[shotLists[role.id]]:data[shotLists[role.id]]?.filter?.(row => batch.some(s => shotId(s) === shotId(row))) } : data
          const auditBridge={qualityAuditMaxCostUsd:bridge.qualityAuditMaxCostUsd,completeJson:args=>observed('audit',args,index+1)}
          const report = await auditProductionArtifact({bridge:auditBridge,stage,text:JSON.stringify(payload),selection,signal,
            context:{ ...scope.project, crew_outputs:scope.outputs, costumes:scope.project.costumes || [] }})
          reports.push(report)
          signal?.throwIfAborted()
        }
        const order = ["partial","blocked","not_run","needs_review","passed_with_warnings","passed"]
        postflightAudit = reports.length === 1 ? reports[0] : {
          stage,status:order.find(status => reports.some(report => report.status === status)) || "partial",
          model_checked:reports.every(report => report.model_checked), findings:reports.flatMap(report => report.findings || []),
          errors:reports.flatMap(report => report.errors || []), covered_artifact_ids:inputIds, batch_count:reports.length,
          checked_at:new Date().toISOString(),summary:"已逐批复审 "+reports.length+" 批"}

        postflightAudit.fingerprint = auditFingerprint
      } else {
        auditSource='rules'
        const findings = detectDeterministicFindings({ stage, text: raw, context: { ...project, crew_outputs: permitted, costumes: project.costumes || [] } })
        postflightAudit = { stage, status: findings.some((item) => item.severity === "blocker") ? "blocked" : findings.length ? "needs_review" : "passed", findings, model_checked: false, fingerprint, summary: "仅执行确定性岗位检查。" }
      }
      postflightAudit.screenplay_version = project.screenplays?.at(-1)?.version ?? null
      data.production_constraint_audit = postflightAudit
    } catch (error) {
      postflightAudit = { stage, status: "partial", findings: [], errors: [String(error?.message || error)], fingerprint }
    }
    try {
      if (spatial.length && formal) postflightAudit={...postflightAudit,status:'blocked',findings:[...(postflightAudit.findings || []),...spatial.map(f=>({
        ...f,id:digest(f),category:'state_continuity',severity:'blocker',location:f.shot_id,claim:f.message,evidence:f.field,suggestion:`退回 ${f.responsible_agent} 核对 ${f.field}`
      }))]}
      const findings = postflightAudit?.findings || detectDeterministicFindings({ stage, text: raw, context: { ...project, crew_outputs: permitted, costumes: project.costumes || [] } })
      data.production_constraint_findings = findings
      data.production_constraint_audit = postflightAudit
      const previousAuditId = previousRoleOutput?.data?.production_constraint_audit_record?.id || previousRoleOutput?.data?.production_constraint_audit?.id
      if (formal && previousAuditId && auditStore?.decide && auditGate(postflightAudit).may_formal_deliver) {
        const previousFindings = previousRoleOutput?.data?.production_constraint_audit_record?.findings || previousRoleOutput?.data?.production_constraint_findings || []
        const currentIds = new Set((postflightAudit?.findings || []).map((finding) => finding.id))
        for (const finding of previousFindings) {
          if (finding.severity === "blocker" && !currentIds.has(finding.id)) {
            await auditStore.decide({ projectId, auditId: previousAuditId, findingId: finding.id, state: "fixed", note: "岗位新版本生成后复审，旧 blocker 不再出现。" }).catch(() => {})
          }
        }
      }
      if (auditStore?.save && postflightAudit) {
        data.production_constraint_audit_record = await auditStore.save({
          projectId,
          audit: postflightAudit,
          fingerprint: ProductionAuditStore.fingerprint(postflightAudit.stage, raw),
          sourceType: "crew",
          sourceId: `${role.id}:${selection.provider}/${selection.model}`,
        })
      }
    } catch { data.production_constraint_findings = [] }
    if (postflightAudit) {
      const gate = auditGate(postflightAudit)
      data.audit_status = gate.status
      data.gate_reason = gate.reason
      if (!gate.may_proceed && gate.status !== "needs_review") {
        status = "REVISION_REQUIRED"
        data.status = "REVISION_REQUIRED"
      } else if (gate.status === "needs_review" && ["APPROVED", "LOCKED", "DRAFT"].includes(status)) {
        status = "REVIEW"
        data.status = "REVIEW"
      }
    }
  }
  const issues = formal && data ? [...coverageIssues(role.id,data,scoped.shots),...spatial.map(f=>f.message)] : []
  if (data?.verdict === "REVISION_REQUIRED" || issues.length) status = "REVISION_REQUIRED"
  if (!["PARSE_ERROR","REVISION_REQUIRED"].includes(status)) status = formal ? "REVIEW" : "DRAFT"
  if (data) data.status = status
  const screenplays = Array.isArray(project.screenplays) ? project.screenplays : []
  const latest = screenplays.length ? screenplays[screenplays.length - 1] : null
  const reports = Array.isArray(project.analysis_reports) ? project.analysis_reports : []
  const report = reports.length ? reports[reports.length - 1] : null
  const output = {
    run_id:runId,spatial_findings:spatial,audit_source:auditSource,
    generation_status: !parseError && (!batchInfo || batchesCompleted === batches.length) ? "completed" : "partial",
    history:prior?.history || [],
    ...(formal && request?.action==='rework' && prior.status==='REVISION_REQUIRED' ? { rework:{field:target || '*',from_version:prior.version,reason:request.reason},field_decisions:Object.fromEntries(Object.entries(prior.field_decisions || {}).filter(([field]) => field !== target)) } : {}),
    mode: formal ? "formal" : "draft", skip_upstream_reason: skip || (formal ? "" : "非正式生成"),
    source_key:key, dependencies:upstream, coverage_issues:issues,
    role_id: role.id,
    role_key: role.key,
    role_name: role.name,
    dept: role.dept,
    kind: role.kind,
    status,
    audit_status: postflightAudit ? auditGate(postflightAudit).status : "not_run",
    model: `${selection.provider}/${selection.model}`,
    source_ids: {
      project_id: projectId,
      screenplay_version: latest ? latest.version : null,
      report_imported_at: report ? report.imported_at : null,
      upstream: role.upstream.filter((id) => outputs[id]).map((id) => id),
    },
    updated_at: new Date().toISOString(),
    summary: summaryOf(role, data, raw),
    data,
    raw: String(raw).slice(0, 120_000),
    parse_error: parseError,
    compact_retry: compactRetry,
    delivery_progress: batchInfo ? { completed_batches: batchesCompleted, total_batches: batches.length, completed_items: Math.min(items.length, batchesCompleted * batchSize), total_items: items.length, complete: batchesCompleted === batches.length && !parseError } : null,
  }
  signal?.throwIfAborted()
  if (JSON.stringify(dependencies(role,store.snapshot(projectId))) !== JSON.stringify(upstream)) throw new Error("生成期间上游已变化，请重试")
  const tasks=[data,...(Array.isArray(data?.reviews)?data.reviews:[])].flatMap(row=>[row?.issues,row?.rework_tasks].flatMap(items=>Array.isArray(items)?items.map(v=>({
    message:String(v?.problem || v?.description || '').slice(0,300),shot_id:String(v?.shot_id || row?.shot_id || v?.location || '').slice(0,120),
    responsible_agent:String(v?.responsible_agent || '').slice(0,2),field:String(v?.field || '').slice(0,120),severity:v?.severity,
    suggestion:String(v?.revision_instruction || v?.suggestion || '').slice(0,300),rework_id:String(v?.rework_id || v?.issue_id || '').slice(0,100)
  })):[]))
  const findings=[...spatial,...tasks,...(postflightAudit?.findings || []).filter(v=>!v?.shot_id).map(v=>({message:String(v.claim || '').slice(0,300),severity:v.severity,shot_id:v.location,responsible_agent:role.id}))]
  const event={...observation,kind:'delivery',status,audit_source:auditSource,audit_status:output.audit_status,model_checked:postflightAudit?.model_checked===true,
    generation_status:output.generation_status,output_hash:digest(data),field:output.rework?.field,reason:output.rework?.reason?.slice(0,500),
    findings:findings.slice(0,50),finding_count:findings.length,resumed_batches:resumeBatchIndex}
  if (output.generation_status !== "completed") {
    trace(event)
    return { output, state: store.snapshot(projectId), role: { id: role.id, name: role.name } }
  }
  const saved = await store.save(projectId, role.id, output, prior?.version || 0,event)
  if (batchInfo && batchesCompleted === batches.length && !parseError) store.clearCheckpoint?.(projectId, role.id, batchFingerprint)
  return { output: saved, state: store.snapshot(projectId), role: { id: role.id, name: role.name } }
}
