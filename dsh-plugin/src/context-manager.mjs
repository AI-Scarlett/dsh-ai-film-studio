const STAGE_FIELDS = Object.freeze({
  screenplay: ["project_id", "brief", "story_development", "narrative_design", "genre", "duration_policy", "world_defaults"],
  scoring: ["project_id", "genre", "story_development.bible.era_env_lock", "narrative_design", "screenplay"],
  breakdown: ["project_id", "screenplay", "genre", "duration_policy", "world_defaults", "characters", "locations"],
  character_architecture: ["project_id", "story_development.bible.world_and_assets.characters", "screenplay", "world_defaults"],
  storyboard: ["project_id", "screenplay", "beats", "characters", "locations", "assets", "world_defaults", "duration_policy"],
  camera: ["project_id", "shots", "scenes", "assets", "beats", "duration_policy"],
  performance: ["project_id", "shots", "characters", "beats", "duration_policy"],
  image_prompts: ["project_id", "assets", "shots", "camera_plan", "performance_plan", "aspect_ratio"],
  video_prompts: ["project_id", "shots", "camera_plan", "performance_plan", "assets", "vendor_capabilities", "duration_policy"],
  continuity: ["project_id", "shots", "assets", "characters", "costumes", "locations", "production_policy"],
})

function getPath(source, dottedPath) {
  return dottedPath.split(".").reduce((value, key) => value?.[key], source)
}

function setPath(target, dottedPath, value) {
  const parts = dottedPath.split(".")
  let cursor = target
  for (const key of parts.slice(0, -1)) cursor = cursor[key] ||= {}
  cursor[parts.at(-1)] = value
}

function serializedSize(value) {
  return Buffer.byteLength(JSON.stringify(value ?? null), "utf8")
}

export function contextFields(stage) {
  return [...(STAGE_FIELDS[stage] || ["project_id", "brief"])]
}

export function buildStageContext(stage, source, { maxBytes = 24000, required = [], truncated = [] } = {}) {
  const fields = contextFields(stage)
  const context = {}
  const missing = []
  const omitted = []
  for (const field of fields) {
    const value = getPath(source, field)
    const empty = value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0)
    if (empty) {
      if (required.includes(field)) missing.push(field)
      continue
    }
    const trial = { ...context }
    setPath(trial, field, value)
    if (serializedSize(trial) > maxBytes) {
      omitted.push(field)
      continue
    }
    setPath(context, field, value)
  }
  const integrity = {
    status: missing.length || truncated.length ? "blocked" : omitted.length ? "partial" : "complete",
    missing,
    truncated: [...truncated, ...omitted],
    conflicts: [],
    included_fields: Object.keys(context),
  }
  return { context, integrity, status: integrity.status, token_estimate: Math.ceil(serializedSize(context) / 4) }
}

export function assertContextReady(result, { allowPartial = true } = {}) {
  if (result?.integrity?.status === "blocked" || (!allowPartial && result?.integrity?.status !== "complete")) {
    const error = new Error(`阶段上下文不完整：${(result?.integrity?.missing || []).join("、") || (result?.integrity?.truncated || []).join("、")}`)
    error.code = "CONTEXT_INCOMPLETE"
    throw error
  }
  return result
}
