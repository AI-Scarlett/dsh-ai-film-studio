import { PRODUCTION_SPEC_VERSION, stageContract } from "./production-spec.mjs"

const STAGE_FIELDS = Object.freeze({
  screenplay: ["project_id", "brief", "story_development", "narrative_design", "genre", "duration_policy", "world_defaults"],
  director: ["project_id", "brief", "screenplay", "beats", "shots", "era_env_lock"],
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

const ENTITY_PATHS = Object.freeze([
  ["shots", "shot"], ["beats", "beat"], ["characters", "character"], ["locations", "scene"], ["scenes", "scene"],
  ["assets.characters", "character"], ["assets.scenes", "scene"], ["assets.props", "asset"],
  ["story_development.bible.world_and_assets.characters", "character"],
  ["camera_plan.shots", "shot"], ["performance_plan.shots", "shot"],
  ["camera_plan.shot_camera_specs", "shot"], ["performance_plan.shot_performances", "shot"],
  ["final_segments", "shot"], ["image_tasks", "shot"], ["audio_tracks", "shot"],
])
const SCOPE_KEYS = Object.freeze({
  shot_ids: "shot", shotIds: "shot", shots: "shot",
  scene_ids: "scene", sceneIds: "scene", scenes: "scene",
  beat_ids: "beat", beatIds: "beat", beats: "beat",
  character_ids: "character", characterIds: "character", characters: "character",
  asset_ids: "asset", assetIds: "asset", assets: "asset",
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

function rowId(row, kind, index = 0) {
  if (kind === "shot") return String(row?.shot_id || row?.clip_id || row?.id || `index:${index}`)
  if (kind === "beat") return String(row?.beat_id || row?.id || `index:${index}`)
  if (kind === "scene") return String(row?.scene_id || row?.location_id || row?.asset_id || row?.id || `index:${index}`)
  if (kind === "character") return String(row?.character_id || row?.asset_id || row?.id || `index:${index}`)
  return String(row?.asset_id || row?.prop_id || row?.id || `index:${index}`)
}

function relationIds(row, keys) {
  const result = new Set()
  for (const key of keys) {
    const value = row?.[key]
    for (const item of Array.isArray(value) ? value : value == null ? [] : [value]) {
      const id = typeof item === "string" ? item : item?.asset_id || item?.prop_id || item?.character_id || item?.scene_id || item?.id
      if (id != null && String(id).trim()) result.add(String(id).replace(/^@/, ""))
    }
  }
  return result
}

function normalizeScope(scope = {}) {
  const ids = { shot: new Set(), scene: new Set(), beat: new Set(), character: new Set(), asset: new Set() }
  const errors = []
  if (!scope || typeof scope !== "object" || Array.isArray(scope)) {
    throw Object.assign(new Error("context_scope must be an object of entity ID arrays"), { code: "CONTEXT_SCOPE_INVALID", status: 400 })
  }
  for (const [key, kind] of Object.entries(SCOPE_KEYS)) {
    if (scope[key] === undefined) continue
    const values = Array.isArray(scope[key]) ? scope[key] : [scope[key]]
    if (values.length > 200) errors.push(`${key}:max_200`)
    for (const value of values.slice(0, 200)) {
      const id = String(value ?? "").trim().replace(/^@/, "")
      if (!id || id.length > 160) errors.push(`${key}:invalid_id`)
      else ids[kind].add(id)
    }
  }
  const unknown = Object.keys(scope).filter((key) => !Object.hasOwn(SCOPE_KEYS, key))
  if (unknown.length) errors.push(...unknown.map((key) => `${key}:unknown_scope`))
  if (Object.values(ids).reduce((sum, values) => sum + values.size, 0) > 200) errors.push("scope:max_200_unique_ids")
  if (errors.length) throw Object.assign(new Error(`context_scope invalid: ${errors.join(", ")}`), { code: "CONTEXT_SCOPE_INVALID", status: 400, details: errors })
  return ids
}

function selectEntities(source, scope) {
  const requested = normalizeScope(scope)
  const active = Object.values(requested).some((ids) => ids.size > 0)
  if (!active) return { active: false, requested, selected: null, missing: [] }

  const collections = new Map(ENTITY_PATHS.map(([path, kind]) => [path, { kind, rows: getPath(source, path) }]))
  const allKnown = { shot: new Set(), scene: new Set(), beat: new Set(), character: new Set(), asset: new Set() }
  for (const [path, { kind, rows }] of collections) {
    if (!Array.isArray(rows)) continue
    rows.forEach((row, index) => allKnown[kind].add(rowId(row, kind, index)))
  }
  const missing = []
  for (const [kind, ids] of Object.entries(requested)) {
    for (const id of ids) if (!allKnown[kind].has(id)) missing.push(`${kind}:${id}`)
  }

  const selected = Object.fromEntries(Object.entries(requested).map(([kind, ids]) => [kind, new Set(ids)]))
  for (const id of requested.character) selected.asset.add(id)
  const shotRows = Array.isArray(source?.shots) ? source.shots : []
  const shotMatches = (row, index) => {
    const id = rowId(row, "shot", index)
    const sceneIds = relationIds(row, ["scene_id", "scene", "location_id"])
    const beatIds = relationIds(row, ["beat_id", "beat"])
    const assetIds = relationIds(row, ["asset_refs", "asset_ids", "refs", "reference_images", "reference_assets", "subjects", "character_ids", "prop_ids", "props"])
    return selected.shot.has(id) || [...sceneIds].some((value) => selected.scene.has(value))
      || [...beatIds].some((value) => selected.beat.has(value))
      || [...assetIds].some((value) => selected.asset.has(value) || selected.character.has(value))
  }
  const matchedShots = shotRows.map((row, index) => ({ row, index })).filter(({ row, index }) => shotMatches(row, index))
  if (selected.shot.size || selected.scene.size || selected.beat.size || selected.asset.size || selected.character.size) {
    for (const { row } of matchedShots) {
      for (const id of relationIds(row, ["scene_id", "scene", "location_id"])) selected.scene.add(id)
      for (const id of relationIds(row, ["beat_id", "beat"])) selected.beat.add(id)
      for (const id of relationIds(row, ["asset_refs", "asset_ids", "refs", "reference_images", "reference_assets", "prop_ids", "props"])) selected.asset.add(id)
      for (const id of relationIds(row, ["subjects", "character_ids"])) {
        selected.asset.add(id)
        selected.character.add(id)
      }
      const serialized = JSON.stringify(row)
      for (const [, id] of serialized.matchAll(/@([A-Za-z0-9_.:-]{1,160})/gu)) selected.asset.add(id)
      for (const id of relationIds(row.spatial_lock,['reference_ids'])) selected.asset.add(id)
    }
    if (!requested.shot.size && matchedShots.length) for (const { row, index } of matchedShots) selected.shot.add(rowId(row, "shot", index))
    for(const task of Array.isArray(source?.image_tasks)?source.image_tasks:[]) {
      if(selected.shot.has(rowId(task,'shot'))) for(const id of relationIds(task,['reference_slots'])) selected.asset.add(id)
    }
    for(const id of selected.asset){
      if(allKnown.character.has(id))selected.character.add(id)
      if(allKnown.scene.has(id))selected.scene.add(id)
    }
  }
  return { active, requested, selected, missing }
}

function entityFilteredValue(path, kind, value, selection) {
  if (!selection.active || !kind || !Array.isArray(value)) return { value, ids: [] }
  const ids = selection.selected[kind]
  if (!ids?.size) return { value: [], ids: [] }
  const filtered = value.map((row, index) => ({ row, index })).filter(({ row, index }) => ids.has(rowId(row, kind, index)))
  return { value: filtered.map(({ row }) => row), ids: filtered.map(({ row, index }) => rowId(row, kind, index)) }
}

function scopeFieldValue(field, value, selection) {
  if (!selection.active || !value || typeof value !== "object" || Array.isArray(value)) return entityFilteredValue(field, ENTITY_PATHS.find(([path]) => path === field)?.[1], value, selection)
  const entityIds = {}
  if (field === "assets") {
    const result = { ...value }
    for (const [name, kind] of [["characters", "character"], ["scenes", "scene"], ["props", "asset"]]) {
      if (!Array.isArray(value[name])) continue
      const filtered = entityFilteredValue(`assets.${name}`, kind, value[name], selection)
      result[name] = filtered.value
      entityIds[`assets.${name}`] = filtered.ids
    }
    return { value: result, ids: entityIds }
  }
  if (["camera_plan", "performance_plan"].includes(field)) {
    const plan={...value}
    for(const key of ['shots','shot_camera_specs','shot_performances']) if(Array.isArray(value[key])) {
      const filtered=entityFilteredValue(`${field}.${key}`, 'shot', value[key], selection)
      plan[key]=filtered.value
      entityIds[`${field}.${key}`]=filtered.ids
    }
    return { value: plan, ids: entityIds }
  }
  return { value, ids: [] }
}

export function contextFields(stage) {
  return [...(STAGE_FIELDS[stage] || ["project_id", "brief"])]
}

/** Build stage context by entity IDs first, then fill the byte budget entity by entity. */
export function buildStageContext(stage, source, { maxBytes = 24000, required = [], truncated = [], entityScope = {}, roleFields } = {}) {
  const fields = [...new Set([...required, ...(roleFields || contextFields(stage))])]
  const spec = stageContract(stage)
  const contract = roleFields && source?.auto_draft===true
    ? {spec_version:PRODUCTION_SPEC_VERSION,stage,mode:'auto_draft',inputs:required}
    : spec
  const context = { production_contract: contract }
  const selection = selectEntities(source || {}, entityScope)
  const missing = [...selection.missing]
  const omitted = []
  const includedEntities = {}
  const includedEntityCounts = {}
  const omittedEntities = []

  for (const field of fields) {
    const rawValue = getPath(source, field)
    const empty = rawValue === undefined || rawValue === null || rawValue === "" || (Array.isArray(rawValue) && rawValue.length === 0)
    if (empty) {
      if (required.includes(field)) missing.push(field)
      continue
    }
    const kind = ENTITY_PATHS.find(([path]) => path === field)?.[1]
    const selected = scopeFieldValue(field, rawValue, selection)
    const value = selected.value
    if (selection.active && Array.isArray(rawValue) && Array.isArray(value) && value.length === 0 && required.includes(field)) missing.push(field)
    if (Array.isArray(value)) {
      const included = []
      const includedIds = []
      for (const [index, item] of value.entries()) {
        const trial = structuredClone(context)
        setPath(trial, field, [...included, item])
        if (serializedSize(trial) > maxBytes) {
          const id = kind ? rowId(item, kind, index) : `index:${index}`
          omittedEntities.push({ field, id })
          if (required.includes(field)) missing.push(`${field}:${id}`)
          continue
        }
        included.push(item)
        if (kind) includedIds.push(rowId(item, kind, index))
      }
      if (included.length) {
        setPath(context, field, included)
        if (kind) {
          includedEntities[field] = includedIds.slice(0, 200)
          includedEntityCounts[field] = includedIds.length
        }
      } else if (value.length) {
        omitted.push(field)
        if (required.includes(field) && !missing.includes(field)) missing.push(field)
      }
      if (included.length < value.length && !omitted.includes(field)) omitted.push(field)
      continue
    }
    if (selected.ids && !Array.isArray(selected.ids) && typeof selected.ids === "object") {
      for (const [entityField, ids] of Object.entries(selected.ids)) if (ids?.length) {
        includedEntities[entityField] = ids.slice(0, 200)
        includedEntityCounts[entityField] = ids.length
      }
    }
    const trial = structuredClone(context)
    setPath(trial, field, value)
    if (serializedSize(trial) > maxBytes) {
      omitted.push(field)
      if (required.includes(field)) missing.push(field)
      continue
    }
    setPath(context, field, value)
  }

  const latestScreenplay = source?.screenplays?.at?.(-1)
  const latestReport = source?.analysis_reports?.at?.(-1)
  const reportVersion = latestReport?.screenplay_version ?? latestReport?.source?.screenplay_version
  const conflicts = latestScreenplay && reportVersion != null && Number(reportVersion) !== Number(latestScreenplay.version)
    ? [{ field: "screenplay_version", expected: Number(latestScreenplay.version), actual: Number(reportVersion), message: "拆解报告与当前剧本版本不一致" }]
    : []
  const omittedEntityRefs = omittedEntities.map(({ field, id }) => `${field}:${id}`)
  const allTruncated = [...truncated, ...omitted, ...omittedEntityRefs.slice(0, 200)]
  const status = missing.length || conflicts.length ? "blocked" : allTruncated.length ? "partial" : "complete"
  const integrity = {
    status,
    missing: [...new Set(missing)],
    truncated: [...new Set(allTruncated)],
    conflicts,
    included_fields: fields.filter((field) => getPath(context, field) !== undefined),
    included_entities: includedEntities,
    included_entity_counts: includedEntityCounts,
    omitted_entities: omittedEntities.slice(0, 200),
    omitted_entity_count: omittedEntities.length,
    truncated_entity_count: omittedEntityRefs.length,
    scope: selection.active ? Object.fromEntries(Object.entries(selection.selected).map(([kind, ids]) => [`${kind}_ids`, [...ids].slice(0, 200)]).concat([
      ["truncated", Object.values(selection.selected).some((ids) => ids.size > 200)],
    ])) : null,
  }
  return { context, integrity, status: integrity.status, spec_version: PRODUCTION_SPEC_VERSION, token_estimate: null, token_estimate_status: "unknown_tokenizer" }
}

export function assertContextReady(result, { allowPartial = false } = {}) {
  if (result?.integrity?.status === "blocked" || (!allowPartial && result?.integrity?.status !== "complete")) {
    const errors = [...(result?.integrity?.missing || []), ...(result?.integrity?.truncated || []), ...(result?.integrity?.conflicts || []).map((item) => item.field || item.message)]
    const error = new Error(`阶段上下文不完整：${errors.join("、") || result?.integrity?.status}`)
    error.code = "CONTEXT_INCOMPLETE"
    error.missing = result?.integrity?.missing || []
    error.conflicts = result?.integrity?.conflicts || []
    throw error
  }
  return result
}
