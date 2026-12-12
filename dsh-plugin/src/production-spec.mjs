/**
 * Versioned production contracts shared by stage execution, artifacts,
 * validation, and delivery. Keep behavioral rules here; UI prose is a view.
 */
import { createHash } from "node:crypto"

export const PRODUCTION_SPEC_VERSION = "1.0.0"
export const PRODUCTION_RULES_VERSION = "1.0.0"
export const PROMPT_COMPILER_VERSION = "2.1.0"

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
