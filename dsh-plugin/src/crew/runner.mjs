/**
 * Run one virtual-crew role against the current project snapshot.
 *
 * The model call happens on the Host; the returned JSON is parsed loosely and
 * stored per project in CrewStore. A malformed answer is kept as raw text with
 * status PARSE_ERROR so the UI can show what the model actually said instead of
 * losing the work.
 */
import { createHash } from "node:crypto"
import { LlmBridgeError, parseJsonLoose } from "../llm.mjs"
import { normalizeSelection } from "../ai.mjs"
import { parseDurationInteger } from "../storyboard/timing.mjs"
import { buildCrewContext, buildCrewPrompt, GLOBAL_RULES, ROLES } from "./roles.mjs"
import { assertContextReady } from "../context-manager.mjs"
import { auditProductionArtifact, detectDeterministicFindings, ProductionAuditStore } from "../production-constraints.mjs"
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

function mergeBatchData(merged, part, key, targetIds = null) {
  const result = merged || {}
  const identity = (item, index) => String(item?.shot_id || item?.scene_block_id || item?.character_id || item?.asset_id || item?.relation_id || item?.id || item?.name || index)
  for (const [field, value] of Object.entries(part || {})) {
    if (!Array.isArray(value)) {
      if (result[field] === undefined || (field === "summary" && !result[field])) result[field] = structuredClone(value)
      continue
    }
    const target = Array.isArray(result[field]) ? result[field] : (result[field] = [])
    const seen = new Set(target.map(identity))
    for (const [index, item] of value.entries()) {
      const keyId = identity(item, index)
      if (targetIds && field === key && !targetIds.has(keyId)) continue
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
export async function runCrewRole({ bridge, store, roleId, project, model, input = "", signal, auditStore = null, enforceUpstream = false, skip_upstream_reason = "" } = {}) {
  const role = findRole(roleId)
  if (!project || typeof project !== "object") {
    throw new LlmBridgeError("缺少项目快照；先选择项目再运行岗位", "BAD_REQUEST")
  }
  const selection = normalizeSelection(model) || bridge.current()
  if (!selection) throw new LlmBridgeError("没有可用的剧组岗位模型", "LLM_NO_MODEL")
  const projectId = String(project.project_id || "")
  if (!projectId) throw new LlmBridgeError("项目缺少 project_id", "BAD_REQUEST")
  const roleContext = buildCrewContext(role, project)
  try { assertContextReady(roleContext) } catch (error) {
    throw new LlmBridgeError(`${error.message}；岗位 ${role.id} ${role.name} 未执行`, error.code || "CONTEXT_BLOCKED", { missing: error.missing, conflicts: error.conflicts })
  }
  const outputs = store.snapshot(projectId)
  if (enforceUpstream && !String(skip_upstream_reason || "").trim() && Array.isArray(role.upstream) && role.upstream.length) {
    const missing = role.upstream.filter((id) => !outputs[id])
    if (missing.length) throw new LlmBridgeError(`上游岗位未运行：${missing.join("、")}`, "UPSTREAM_REQUIRED")
    const blockedUp = role.upstream.filter((id) => ["REVISION_REQUIRED", "PARSE_ERROR"].includes(outputs[id]?.status))
    if (blockedUp.length) throw new LlmBridgeError(`上游岗位未通过审核：${blockedUp.join("、")}`, "UPSTREAM_BLOCKED")
  }
  const prompt = buildCrewPrompt(role, { project, outputs, input })
  const system = `${GLOBAL_RULES}\n\n【你的岗位】${role.id} ${role.name}（${role.dept}）\n${role.system}`
  const upstreamText = JSON.stringify({ project: roleContext.context, outputs })
  const allPreflight = detectDeterministicFindings({ stage: role.stage, text: upstreamText, context: { ...roleContext.context, crew_outputs: outputs, costumes: project.costumes || [], characters: project.characters || [] } })
  const preflightFindings = allPreflight.filter((f) => !f.stage || f.stage === role.stage || f.stage === role.audit_stage || f.severity === "blocker")
  const generationPrompt = `${prompt}\n\n【本次上游生产约束候选】\n${preflightFindings.length ? JSON.stringify(preflightFindings).slice(0, 8000) : "没有本地规则候选；仍请按生成约束核对上游证据。"}\n任何候选必须结合证据/意图决定，不得无依据改写。`
  let raw = ""
  let data = null
  let parseError = null
  let compactRetry = false
  const batchInfo = role.id === "04" || role.id === "05" || role.id === "06" || role.id === "10" || role.id === "11"
    ? batchEntries(project, role.id === "04" || role.id === "05" || role.id === "06" || role.id === "11" ? ["shots"] : ["characters", "assets", "shots"])
    : null
  const inputItems = Array.isArray(batchInfo?.entries) ? batchInfo.entries : []
  const inputIds = inputItems.map((item, index) => String(item?.shot_id || item?.asset_id || item?.character_id || item?.id || item?.name || `index:${index}`))
  const batchFingerprint = createHash("sha256").update(JSON.stringify({ schema: 2, role: role.id, key: batchInfo?.key || "", inputIds, model: `${selection.provider}/${selection.model}`, instruction: input, prompt: generationPrompt, screenplay: project.screenplays?.at?.(-1)?.version || null, upstream: role.upstream.map((id) => outputs[id]?.version || null) })).digest("hex")
  const batchInputIds = new Set(inputIds)
  const checkpoint = batchInfo ? store.loadCheckpoint?.(projectId, role.id, batchFingerprint) : null
  const initialMerged = checkpoint?.mergedData ? structuredClone(checkpoint.mergedData) : null
  const resumeBatchIndex = initialMerged ? Number(checkpoint.completed_batches || 0) : 0
  let batchesCompleted = resumeBatchIndex
  let mergedData = initialMerged
  const items = batchInfo?.entries || []
  const batchSize = 8
  const batches = batchInfo && items.length > batchSize ? Array.from({ length: Math.ceil(items.length / batchSize) }, (_, index) => items.slice(index * batchSize, (index + 1) * batchSize)) : [items]
  const compactRun = async (currentPrompt, label) => {
    const rawPart = await bridge.complete({ selection, system: `${system}\n\n【分批交付】只处理本批输入，完整闭合JSON；不得省略本批条目，不输出其他批次内容。`, prompt: currentPrompt, signal, maxTokens: 8192, temperature: 0.15, label })
    try { return { raw: rawPart, data: parseJsonLoose(rawPart) } }
    catch (error) { error.rawOutput = rawPart; throw error }
  }
  try {
    for (const [batchIndex, batch] of batches.entries()) {
      if (batchIndex < resumeBatchIndex) continue
      const batchPrompt = batchInfo ? `${generationPrompt}\n\n【批次 ${batchIndex + 1}/${batches.length}｜${batchInfo.key}】\n目标ID：${batch.map((item, index) => item?.shot_id || item?.asset_id || item?.character_id || item?.id || item?.name || (batchIndex * batchSize + index)).join("、")}\n${JSON.stringify(batch)}` : generationPrompt
      let part
      try {
        part = await compactRun(batchPrompt, batches.length > 1 ? `虚拟剧组 ${role.id} ${role.name} · ${batchIndex + 1}/${batches.length}` : `虚拟剧组 ${role.id} ${role.name}`)
      } catch (firstError) {
        raw = String(firstError?.rawOutput || raw)
        if (firstError?.code !== "LLM_BAD_JSON") throw firstError
        compactRetry = true
        let retryError = firstError
        for (let retry = 0; retry < 2; retry += 1) {
          try {
            part = await compactRun(`${batchPrompt}\n\n【本批压缩重试 ${retry + 1}/2】保持所有本批目标项，不得只挑前5条；输出字段可精简但条目必须齐全。`, `虚拟剧组 ${role.id} ${role.name} · 批次修复 ${batchIndex + 1}`)
            retryError = null
            break
          } catch (error) { raw = String(error?.rawOutput || raw); retryError = error }
        }
        if (retryError) throw retryError
      }
      raw = part.raw
      mergedData = mergeBatchData(mergedData, part.data, batchInfo?.key, batchInfo ? batchInputIds : null)
      batchesCompleted = batchIndex + 1
      if (batchInfo) store.saveCheckpoint?.(projectId, role.id, batchFingerprint, { mergedData, completed_batches: batchesCompleted, total_batches: batches.length, input_ids: inputIds, updated_at: new Date().toISOString() })
    }
    data = mergedData
  } catch (error) {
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
  if (data && typeof data === "object") normalizeCrewDurations(data)
  const declaredStatus = typeof data?.status === "string" && VALID_STATUSES.has(data.status)
    ? data.status
    : null
  let status = data?.partial_delivery ? "REVISION_REQUIRED" : parseError ? "PARSE_ERROR" : (declaredStatus || "DRAFT")
  let postflightAudit = null
  if (data && typeof data === "object" && !parseError) {
    const stage = role.audit_stage || role.stage
    const fingerprint = createHash("sha256").update(`${stage}\n${raw}`).digest("hex")
    const auditFingerprint = createHash("sha256").update(`${fingerprint}\n${selection.provider}/${selection.model}\n${JSON.stringify(role.upstream.map((id) => outputs[id]?.version || null))}\n${createHash("sha256").update(JSON.stringify({ world_defaults: project.world_defaults, era_env_lock: project.story_development?.bible?.era_env_lock })).digest("hex")}`).digest("hex")
    const previousRoleOutput = store.get?.(projectId, role.id)
    const cachedAudit = previousRoleOutput?.data?.production_constraint_audit
    try {
      if (cachedAudit?.fingerprint === auditFingerprint) {
        postflightAudit = cachedAudit
      } else if (role.llm_audit && typeof bridge.completeJson === "function") {
        postflightAudit = await auditProductionArtifact({
          bridge,
          stage,
          text: raw,
          context: { ...project, crew_outputs: outputs, costumes: project.costumes || [] },
          selection,
          signal,
        })
        postflightAudit.fingerprint = auditFingerprint
      } else {
        const findings = detectDeterministicFindings({ stage, text: raw, context: { ...project, crew_outputs: outputs, costumes: project.costumes || [] } })
        postflightAudit = { stage, status: findings.some((item) => item.severity === "blocker") ? "blocked" : findings.length ? "needs_review" : "passed", findings, model_checked: false, fingerprint, summary: "仅执行确定性岗位检查。" }
      }
      data.production_constraint_audit = postflightAudit
    } catch (error) {
      postflightAudit = { stage, status: "partial", findings: [], errors: [String(error?.message || error)], fingerprint }
    }
    try {
      const findings = postflightAudit?.findings || detectDeterministicFindings({ stage, text: raw, context: { ...project, crew_outputs: outputs, costumes: project.costumes || [] } })
      data.production_constraint_findings = findings
      data.production_constraint_audit = postflightAudit
      const previousAuditId = previousRoleOutput?.data?.production_constraint_audit_record?.id || previousRoleOutput?.data?.production_constraint_audit?.id
      if (previousAuditId && auditStore?.decide) {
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
  const screenplays = Array.isArray(project.screenplays) ? project.screenplays : []
  const latest = screenplays.length ? screenplays[screenplays.length - 1] : null
  const reports = Array.isArray(project.analysis_reports) ? project.analysis_reports : []
  const report = reports.length ? reports[reports.length - 1] : null
  const output = {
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
  const saved = await store.save(projectId, role.id, output)
  if (batchInfo && batchesCompleted === batches.length && !parseError) store.clearCheckpoint?.(projectId, role.id, batchFingerprint)
  return { output: saved, state: store.snapshot(projectId), role: { id: role.id, name: role.name } }
}
