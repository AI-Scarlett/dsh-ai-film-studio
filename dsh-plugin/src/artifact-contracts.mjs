import { artifactContractMetadata } from "./production-spec.mjs"

/**
 * Unified artifact envelope used by every pipeline stage.
 * Status values are the only allowed production states; Markdown is a view.
 */

export const ARTIFACT_STATUSES = Object.freeze([
  "draft",
  "generating",
  "pending_review",
  "approved",
  "locked",
  "rejected",
  "blocked",
  "revised",
  "stale",
  "superseded",
])

export const ARTIFACT_TYPES = Object.freeze([
  "story_bible",
  "story_review",
  "narrative_design",
  "beat_sheet",
  "episode_outlines",
  "screenplay",
  "screenplay_review",
  "performance_bible",
  "visual_assets",
  "storyboard",
  "director_plan",
  "camera_plan",
  "performance_plan",
  "image_prompts",
  "video_prompts",
  "compiled_prompts",
  "frame_images",
  "audio_plan",
  "continuity_report",
  "edit_list",
  "qc_report",
  "delivery_gate",
  "production_pack",
  "crew_role_output",
])

export function createArtifact({
  artifactId,
  artifactType,
  projectId = "",
  stageId = "",
  version = 1,
  status = "draft",
  schemaVersion = "1.0",
  createdBy = "",
  sourceArtifacts = [],
  sourceFieldRefs = [],
  dependencies = [],
  content = {},
  inputCompleteness,
  quality,
  reviewStatus,
  unresolvedIssues = [],
  fieldLocks = [],
  specVersion,
  rulesVersion,
} = {}) {
  if (!ARTIFACT_TYPES.includes(artifactType)) throw new Error(`unknown artifact type: ${artifactType}`)
  if (!ARTIFACT_STATUSES.includes(status)) throw new Error(`unknown artifact status: ${status}`)
  const now = new Date().toISOString()
  const resolvedReviewStatus = String(reviewStatus || quality?.review_status || (status === "approved" || status === "locked" ? "approved" : "pending"))
  return {
    artifact_id: String(artifactId || ""),
    artifact_type: artifactType,
    project_id: String(projectId || ""),
    stage_id: String(stageId || ""),
    version: Number.isInteger(version) && version > 0 ? version : 1,
    status,
    schema_version: String(schemaVersion || "1.0"),
    created_by: String(createdBy || ""),
    created_at: now,
    updated_at: now,
    source_artifacts: Array.isArray(sourceArtifacts) ? sourceArtifacts : [],
    source_field_refs: Array.isArray(sourceFieldRefs) ? sourceFieldRefs : [],
    dependencies: Array.isArray(dependencies) ? dependencies : [],
    content: content && typeof content === "object" ? content : {},
    ...artifactContractMetadata(content, { spec_version: specVersion, rules_version: rulesVersion }),
    input_completeness: inputCompleteness && typeof inputCompleteness === "object"
      ? inputCompleteness
      : { status: "complete", missing: [], truncated: [], conflicts: [] },
    review_status: resolvedReviewStatus,
    unresolved_issues: Array.isArray(unresolvedIssues) ? unresolvedIssues : [],
    field_locks: Array.isArray(fieldLocks) ? fieldLocks : [],
    quality: quality && typeof quality === "object"
      ? { ...quality, review_status: resolvedReviewStatus }
      : { score: null, review_status: resolvedReviewStatus },
  }
}

export function validateArtifactContract(artifact = {}) {
  const errors = []
  if (!String(artifact?.artifact_id || "").trim()) errors.push("artifact_id 缺失")
  if (!ARTIFACT_TYPES.includes(artifact?.artifact_type)) errors.push(`未知 artifact_type: ${artifact?.artifact_type || ""}`)
  if (!ARTIFACT_STATUSES.includes(artifact?.status)) errors.push(`未知 status: ${artifact?.status || ""}`)
  if (!Number.isInteger(Number(artifact?.version)) || Number(artifact.version) < 1) errors.push("version 必须为正整数")
  if (!Array.isArray(artifact?.source_artifacts)) errors.push("source_artifacts 必须为数组")
  if (!Array.isArray(artifact?.source_field_refs)) errors.push("source_field_refs 必须为数组")
  if (!Array.isArray(artifact?.unresolved_issues)) errors.push("unresolved_issues 必须为数组")
  if (!String(artifact?.review_status || artifact?.quality?.review_status || "").trim()) errors.push("review_status 缺失")
  return { ok: errors.length === 0, errors }
}

export function isApproved(artifact) {
  return artifact?.status === "approved" || artifact?.status === "locked"
}
