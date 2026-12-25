/**
 * Versioned production contracts shared by stage execution, artifacts,
 * validation, and delivery. Keep behavioral rules here; UI prose is a view.
 */
import { createHash } from "node:crypto"

export const PRODUCTION_SPEC_VERSION = "1.0.0"
export const PRODUCTION_RULES_VERSION = "1.2.0"
export const PROMPT_COMPILER_VERSION = "2.10.0"

export const FIELD_LOCKS = Object.freeze({
  plot_lock: Object.freeze({
    id: "plot_lock",
    label: "剧情事实锁",
    fields: ["visual_events", "five_act_narrative", "ending", "core_conflict", "event_id", "beat_id"],
    description: "已锁定的核心剧情事件、结局与因果链，下游无变更单严禁改写。",
  }),
  character_identity_lock: Object.freeze({
    id: "character_identity_lock",
    label: "人物身份锁",
    fields: ["character_id", "name", "ethnicity", "appearance", "visual_dna_locked", "voice_profile", "relationships"],
    description: "人物稳定 ID、外貌 DNA、声纹与核心人物关系，下游不得漂移或覆盖。",
  }),
  visual_asset_lock: Object.freeze({
    id: "visual_asset_lock",
    label: "视觉资产锁",
    fields: ["asset_id", "sha256", "reference_views", "anchors", "era_env_lock", "visual_tone"],
    description: "已审批视觉资产、参考视图与时代视觉锁，未经重新审批不得替换。",
  }),
  prop_lock: Object.freeze({
    id: "prop_lock",
    label: "道具状态锁",
    fields: ["prop_id", "physical_material", "initial_state", "holder", "prop_states"],
    description: "道具稳定 ID、材质属性与跨镜持有人链，不得凭空改变或丢弃。",
  }),
  narrative_intent_lock: Object.freeze({
    id: "narrative_intent_lock",
    label: "叙事意图锁",
    fields: ["narrative_purpose", "dramatic_turn", "emotion_arc", "required_visual_evidence"],
    description: "单镜叙事目的与核心情绪转折，编译与优化不得消解。",
  }),
  action_outcome_lock: Object.freeze({
    id: "action_outcome_lock",
    label: "动作结果锁",
    fields: ["start_state", "end_state", "action_result", "state_after", "final_holder", "handoff"],
    description: "镜头起落状态、动作结果与交接最终持有人，不得在下游被省略或反转。",
  }),
})

export function validateFieldLockCompliance(previous = {}, next = {}, { locks = Object.keys(FIELD_LOCKS), changeRequest = null } = {}) {
  const violations = []
  const approvedChange = Boolean(
    changeRequest
    && changeRequest.approved === true
    && String(changeRequest.approved_by || "").trim()
    && String(changeRequest.reason || "").trim(),
  )
  const approvedFields = new Set(Array.isArray(changeRequest?.fields) ? changeRequest.fields.map(String) : [])
  const prevObj = previous && typeof previous === "object" ? previous : {}
  const nextObj = next && typeof next === "object" ? next : {}
  for (const lockKey of locks) {
    const lock = FIELD_LOCKS[lockKey]
    if (!lock) continue
    for (const field of lock.fields) {
      if (!Object.hasOwn(prevObj, field) || prevObj[field] === undefined) continue
      const before = JSON.stringify(prevObj[field])
      const after = JSON.stringify(nextObj[field])
      if (before === after) continue
      if (approvedChange && (!approvedFields.size || approvedFields.has(field) || approvedFields.has(lockKey))) continue
      violations.push({
        lock: lockKey,
        label: lock.label,
        field,
        message: `锁定字段 ${field}（${lock.label}）未经变更审批被修改`,
      })
    }
  }
  return { ok: violations.length === 0, violations }
}

export const PRODUCTION_STAGES = Object.freeze({
  story: Object.freeze({ id: "P01", inputs: ["brief"], outputs: ["story"], review: true }),
  story_analysis: Object.freeze({ id: "P02", inputs: ["story"], outputs: ["story_review", "narrative_design"], review: true }),
  story_bible: Object.freeze({ id: "P03", inputs: ["story", "story_analysis"], outputs: ["story_bible"], review: true }),
  screenplay: Object.freeze({ id: "P04", inputs: ["story_bible"], outputs: ["screenplay"], review: true }),
  screenplay_review: Object.freeze({ id: "P05", inputs: ["screenplay", "story_bible"], outputs: ["screenplay_review"], review: true }),
  storyboard: Object.freeze({ id: "P06", inputs: ["screenplay", "story_bible"], outputs: ["storyboard", "shot_ir"], review: true }),
  director: Object.freeze({ id: "P07", inputs: ["storyboard", "story_bible"], outputs: ["director_plan"], review: true }),
  camera: Object.freeze({ id: "P08", inputs: ["storyboard", "director_plan"], outputs: ["camera_plan"], review: true }),
  performance: Object.freeze({ id: "P09", inputs: ["storyboard", "story_bible"], outputs: ["performance_plan"], review: true }),
  shot_ir: Object.freeze({ id: "P10", inputs: ["screenplay", "story_bible", "storyboard"], outputs: ["shot_ir"], review: true }),
  assets: Object.freeze({ id: "P11", inputs: ["story_bible", "shot_ir"], outputs: ["visual_assets"], review: true }),
  prompt_compile: Object.freeze({ id: "P12", inputs: ["shot_ir", "visual_assets", "vendor_profile"], outputs: ["compiled_prompts"], review: true }),
  prompt_review: Object.freeze({ id: "P13", inputs: ["compiled_prompts", "shot_ir"], outputs: ["qc_report"], review: true }),
  delivery: Object.freeze({ id: "P14", inputs: ["compiled_prompts", "visual_assets", "qc_report"], outputs: ["production_pack"], review: true }),
})

export const PRODUCTION_ISSUE_SEVERITIES = Object.freeze(["INFO", "WARNING", "ERROR", "BLOCKER"])

export function productionIssue(input = {}) {
  const severity = String(input.severity || "WARNING").toUpperCase()
  const normalizedSeverity = PRODUCTION_ISSUE_SEVERITIES.includes(severity) ? severity : "WARNING"
  const stableSource = [input.code, input.stage, input.artifact_id, input.shot_id, input.field, input.message].map((v) => String(v || "")).join("\0")
  const id = String(input.issue_id || input.problem_id || `ISSUE_${createHash("sha256").update(stableSource).digest("hex").slice(0, 16)}`)
  return Object.freeze({
    issue_id: id,
    code: String(input.code || "PRODUCTION_REVIEW"),
    severity: normalizedSeverity,
    stage: String(input.stage || ""),
    artifact_id: String(input.artifact_id || ""),
    shot_id: String(input.shot_id || ""),
    field: String(input.field || ""),
    message: String(input.message || input.description || "").slice(0, 1000),
    evidence: input.evidence ?? null,
    suggested_fix: String(input.suggested_fix || input.suggestion || "").slice(0, 1000),
    resolution_status: String(input.resolution_status || "open"),
    source: String(input.source || "validator"),
  })
}

export function contentHash(value) {
  return createHash("sha256").update(JSON.stringify(value ?? null)).digest("hex")
}

export function artifactContractMetadata(content, overrides = {}) {
  return {
    spec_version: String(overrides.spec_version || PRODUCTION_SPEC_VERSION),
    rules_version: String(overrides.rules_version || PRODUCTION_RULES_VERSION),
    content_hash: contentHash(content),
  }
}

export function stageContract(stage) {
  const definition = PRODUCTION_STAGES[String(stage || "")]
  return definition ? { stage: String(stage), ...definition, spec_version: PRODUCTION_SPEC_VERSION } : null
}
