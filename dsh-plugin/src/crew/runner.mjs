/**
 * Run one virtual-crew role against the current project snapshot.
 *
 * The model call happens on the Host; the returned JSON is parsed loosely and
 * stored per project in CrewStore. A malformed answer is kept as raw text with
 * status PARSE_ERROR so the UI can show what the model actually said instead of
 * losing the work.
 */
import { LlmBridgeError, parseJsonLoose } from "../llm.mjs"
import { normalizeSelection } from "../ai.mjs"
import { parseDurationInteger } from "../storyboard/timing.mjs"
import { buildCrewPrompt, GLOBAL_RULES, ROLES } from "./roles.mjs"
import { auditProductionArtifact, detectDeterministicFindings, ProductionAuditStore, PRODUCTION_CONSTRAINTS } from "../production-constraints.mjs"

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
export async function runCrewRole({ bridge, store, roleId, project, model, input = "", signal, auditStore = null } = {}) {
  const role = findRole(roleId)
  if (!project || typeof project !== "object") {
    throw new LlmBridgeError("缺少项目快照；先选择项目再运行岗位", "BAD_REQUEST")
  }
  const selection = normalizeSelection(model) || bridge.current()
  if (!selection) throw new LlmBridgeError("没有可用的剧组岗位模型", "LLM_NO_MODEL")
  const projectId = String(project.project_id || "")
  if (!projectId) throw new LlmBridgeError("项目缺少 project_id", "BAD_REQUEST")
  const outputs = store.snapshot(projectId)
  const prompt = buildCrewPrompt(role, { project, outputs, input })
  const system = `${GLOBAL_RULES}\n\n${PRODUCTION_CONSTRAINTS}\n\n【你的岗位】${role.id} ${role.name}（${role.dept}）\n${role.system}`
  const upstreamText = JSON.stringify({ project, outputs })
  const preflightFindings = detectDeterministicFindings({ stage: "continuity", text: upstreamText, context: { ...project, costumes: project.costumes || [], characters: project.characters || [] } })
  const generationPrompt = `${prompt}\n\n【本次上游生产约束候选】\n${preflightFindings.length ? JSON.stringify(preflightFindings).slice(0, 8000) : "没有本地规则候选；仍请按生成约束核对上游证据。"}\n任何候选必须结合证据/意图决定，不得无依据改写。`
  let raw = await bridge.complete({
    selection,
    system,
    prompt: generationPrompt,
    signal,
    maxTokens: 16384,
    label: `虚拟剧组 ${role.id} ${role.name}`,
  })
  let data = null
  let parseError = null
  let compactRetry = false
  try {
    data = parseJsonLoose(raw)
  } catch (error) {
    parseError = String(error?.message ?? error)
    // A full-project review can overflow one answer. Retry once with a hard
    // output budget: a complete smaller delivery beats a truncated big one.
    try {
      const retryRaw = await bridge.complete({
        selection,
        system: `${system}\n\n【压缩重试】上一次回答过长或被截断。只输出最小可用 JSON：保留最重要的 5 条（或前 5 个镜头），字段精简，完整闭合；不要解释；在 summary 写“本批部分交付，下一批继续”。`,
        prompt: `${generationPrompt}\n\n【压缩重试】请只交付本批最重要的 5 条/镜头，严格闭合 JSON。`,
        signal,
        maxTokens: 8192,
        label: `虚拟剧组 ${role.id} ${role.name} · 压缩重试`,
      })
      data = parseJsonLoose(retryRaw)
      raw = retryRaw
      parseError = null
      compactRetry = true
    } catch (retryError) {
      parseError = String(retryError?.message ?? retryError)
    }
  }
  if (data && typeof data === "object") normalizeCrewDurations(data)
  const declaredStatus = typeof data?.status === "string" && VALID_STATUSES.has(data.status)
    ? data.status
    : null
  const status = parseError ? "PARSE_ERROR" : (declaredStatus || "DRAFT")
  let postflightAudit = null
  if (data && typeof data === "object" && !parseError) {
    try {
      postflightAudit = await auditProductionArtifact({
        bridge: typeof bridge.completeJson === "function" ? bridge : null,
        stage: role.id === "01" || role.id === "02" ? "screenplay" : role.id === "04" ? "breakdown" : role.id === "10" ? "storyboard_assets" : role.id === "11" ? "storyboard_shots" : "continuity",
        text: raw,
        context: { ...project, crew_outputs: outputs, costumes: project.costumes || [] },
        selection,
        signal,
      })
      data.production_constraint_audit = postflightAudit
    } catch (error) {
      postflightAudit = { stage: "continuity", status: "partial", findings: [], errors: [String(error?.message || error)] }
    }
    try {
      const findings = postflightAudit?.findings || detectDeterministicFindings({ stage: "continuity", text: raw, context: { ...project, crew_outputs: outputs } })
      data.production_constraint_findings = findings
      data.production_constraint_audit = postflightAudit
      const previousRoleOutput = store.get?.(projectId, role.id)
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
  }
  const saved = await store.save(projectId, role.id, output)
  return { output: saved, state: store.snapshot(projectId), role: { id: role.id, name: role.name } }
}
