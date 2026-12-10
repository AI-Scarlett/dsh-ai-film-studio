import { createHash } from "node:crypto"

const DEPENDENCIES = Object.freeze({
  story_bible: ["story_review", "narrative_design", "beat_sheet", "screenplay", "visual_assets", "storyboard", "image_prompts", "video_prompts", "compiled_prompts", "production_pack"],
  narrative_design: ["beat_sheet", "episode_outlines", "screenplay", "storyboard", "image_prompts", "video_prompts", "production_pack"],
  beat_sheet: ["screenplay", "storyboard", "camera_plan", "performance_plan", "image_prompts", "video_prompts", "production_pack"],
  screenplay: ["screenplay_review", "visual_assets", "storyboard", "camera_plan", "performance_plan", "image_prompts", "video_prompts", "qc_report", "production_pack"],
  visual_assets: ["storyboard", "image_prompts", "video_prompts", "compiled_prompts", "production_pack"],
  storyboard: ["camera_plan", "performance_plan", "image_prompts", "video_prompts", "compiled_prompts", "qc_report", "production_pack"],
  camera_plan: ["performance_plan", "image_prompts", "video_prompts", "compiled_prompts", "qc_report", "production_pack"],
  performance_plan: ["image_prompts", "video_prompts", "compiled_prompts", "qc_report", "production_pack"],
  image_prompts: ["video_prompts", "compiled_prompts", "qc_report", "production_pack"],
  video_prompts: ["compiled_prompts", "prompt_review", "delivery_gate", "production_pack"],
  compiled_prompts: ["prompt_review", "delivery_gate", "production_pack"],
})

export function dependencyTypes(artifactType) {
  return [...(DEPENDENCIES[artifactType] || [])]
}

export function artifactFingerprint(value) {
  return createHash("sha256").update(JSON.stringify(value ?? null)).digest("hex")
}

export function buildDependencies({ artifactId, version, upstream = [] } = {}) {
  return upstream.filter((item) => item?.artifact_id && Number.isInteger(Number(item.version))).map((item) => ({
    artifact_id: String(item.artifact_id),
    version: Number(item.version),
    fingerprint: String(item.fingerprint || ""),
  }))
}

export function checkDependencyFreshness(artifact, latestVersions = {}) {
  const dependencies = Array.isArray(artifact?.dependencies) ? artifact.dependencies : []
  const stale = dependencies.filter((dependency) => Number(latestVersions[dependency.artifact_id] || 0) !== Number(dependency.version))
  return { valid: stale.length === 0, stale_dependencies: stale }
}

export function invalidateMap(artifactType, updatedArtifactId, affected = {}) {
  const result = { ...affected }
  for (const type of dependencyTypes(artifactType)) {
    if (result[type]) result[type] = { ...result[type], status: "blocked", invalidated_by: updatedArtifactId }
  }
  return result
}
