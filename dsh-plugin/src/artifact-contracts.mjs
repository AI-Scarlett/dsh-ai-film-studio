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
  version = 1,
  status = "draft",
  createdBy = "",
  sourceArtifacts = [],
  dependencies = [],
  content = {},
  inputCompleteness,
  quality,
  specVersion,
  rulesVersion,
} = {}) {
  if (!ARTIFACT_TYPES.includes(artifactType)) throw new Error(`unknown artifact type: ${artifactType}`)
  if (!ARTIFACT_STATUSES.includes(status)) throw new Error(`unknown artifact status: ${status}`)
  const now = new Date().toISOString()
  return {
    artifact_id: String(artifactId || ""),
    artifact_type: artifactType,
    project_id: String(projectId || ""),
    version: Number.isInteger(version) && version > 0 ? version : 1,
    status,
    created_by: String(createdBy || ""),
    created_at: now,
    updated_at: now,
    source_artifacts: Array.isArray(sourceArtifacts) ? sourceArtifacts : [],
    dependencies: Array.isArray(dependencies) ? dependencies : [],
    content: content && typeof content === "object" ? content : {},
    ...artifactContractMetadata(content, { spec_version: specVersion, rules_version: rulesVersion }),
    input_completeness: inputCompleteness && typeof inputCompleteness === "object"
      ? inputCompleteness
      : { status: "complete", missing: [], truncated: [], conflicts: [] },
    quality: quality && typeof quality === "object"
      ? quality
      : { score: null, review_status: "pending" },
  }
}

export function isApproved(artifact) {
  return artifact?.status === "approved" || artifact?.status === "locked"
}
