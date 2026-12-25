import { existsSync } from "node:fs"
import { measurePrompt, resolveDuration } from "./prompt-measure.mjs"

import { STANDARD_MODALITIES } from "./modalities.mjs"

const MODES = STANDARD_MODALITIES.map(mode => mode.id)

export function validateVendorProfile(profile) {
  const errors = []
  for (const key of ["model_id", "channel", "source_url", "verified_at", "duration", "resolutions", "aspect_ratios", "negative", "audio", "references", "mutual_exclusions", "reference_syntax", "param_names", "prompt_template"]) {
    if (profile?.[key] === undefined || profile?.[key] === null) errors.push(`missing ${key}`)
  }
  if (profile?.source_verified !== true) errors.push("source_url has not been verified against the named channel")
  if (!profile?.prompt_limits || typeof profile.prompt_limits !== "object") errors.push("missing prompt_limits")
  else for (const mode of MODES) if (!Object.hasOwn(profile.prompt_limits, mode) || profile.prompt_limits[mode] === undefined) errors.push(`missing prompt_limits.${mode}`)
  if (!Array.isArray(profile?.modes) || profile.modes.length === 0) errors.push("missing modes")
  for (const key of ["duration", "resolution", "aspect_ratio", "prompt"]) {
    const combined = Object.values(profile?.combined_parameters || {}).some((item) => item?.source_keys?.includes(key))
    if (!profile?.param_names?.[key] && !combined) errors.push(`missing param_names.${key}`)
  }
  if (profile?.negative?.supported === true && !profile?.param_names?.negative_prompt) errors.push("negative_prompt is supported but param_names.negative_prompt is missing")
  for (const [kind, rule] of Object.entries(profile?.references || {})) {
    if (Number(rule?.max_count ?? 0) > 0 && !profile?.param_names?.[`reference_${kind}`]) errors.push(`missing param_names.reference_${kind}`)
  }
  if (profile?.max_actions_kind !== "heuristic") errors.push("max_actions must be identified as a heuristic")
  return errors
}

const nonempty = (value) => value != null && value !== "" && !(Array.isArray(value) && value.length === 0)

export function preflight(profile, request = {}) {
  const errors = validateVendorProfile(profile).map((item) => `${profile?.id || "profile"}: ${item}`)
  const mode = String(request.mode || "")
  if (!(profile?.modes || []).includes(mode)) errors.push(`mode ${mode} is not supported`)
  if (!["i2v","start_end"].includes(mode) && (nonempty(request.first_frame_image)||nonempty(request.last_frame_image))) errors.push("该模式不接收首尾帧")
  if (mode==="i2v" && (nonempty(request.last_frame_image)||nonempty(request.boundary_frames))) errors.push("单首帧模式不可同时传入目标尾帧")
  if (["i2v","start_end"].includes(mode) && nonempty(request.reference_images)) errors.push("mutually exclusive fields: 帧与普通参考图不能混传")
  if (mode==="i2v" && !request.first_frame_image) errors.push("i2v requires a real first_frame_image")
  if (["ref_video","multi_ref"].includes(mode) && !request.reference_images?.length) errors.push("reference_images required")
  if (mode==="v2v" && !request.reference_videos?.length) errors.push("reference_videos required")
  const realStart = typeof request.first_frame_image === "string" ? request.first_frame_image : request.first_frame_image?.file
  const realEnd = typeof request.last_frame_image === "string" ? request.last_frame_image : request.last_frame_image?.file
  const hasRealStartAndEnd = Boolean(realStart && existsSync(realStart) && realEnd && existsSync(realEnd))
  if (nonempty(request.boundary_frames) && !hasRealStartAndEnd) errors.push("boundary_frames text is not a deliverable asset; provide real first/last frame files or remove it")
  const resolvedDur = resolveDuration(profile, mode, request.duration_sec)
  if (!resolvedDur.ok) errors.push(resolvedDur.error)
  if (Array.isArray(profile?.resolutions) && profile.resolutions.length && !profile.resolutions.includes(request.resolution)) errors.push(`resolution ${request.resolution} is not in ${profile.resolutions.join(",")}`)
  if (Array.isArray(profile?.aspect_ratios) && profile.aspect_ratios.length && !profile.aspect_ratios.includes(request.aspect_ratio)) errors.push(`aspect_ratio ${request.aspect_ratio} is not in the profile enum`)
  const limit = profile?.prompt_limits?.[mode]
  if (limit == null) errors.push(`missing prompt_limits.${mode}; no verified limit is available`)
  else {
    const multi = Array.isArray(request.multi_prompt) ? request.multi_prompt.map((item) => String(item?.prompt || "")).join("\n") : ""
    const prompt = String(request.prompt || multi)
    if (!prompt.trim()) errors.push("prompt or multi_prompt is required")
    const measured = measurePrompt(prompt, profile.prompt_counting || "characters")
    if (measured.unknown) errors.push(`prompt_counting ${measured.counting} lacks official tokenizer; cannot verify limit ${limit}`)
    else if (measured.value > limit) errors.push(`prompt length ${measured.value} > ${limit} ${measured.counting}; split the shot or shorten it, never truncate`)
  }
  for (const group of profile?.mutual_exclusions || []) {
    const present = group.filter((key) => key === "boundary_frames"
      ? mode === "start_end" || nonempty(request.first_frame_image) || nonempty(request.last_frame_image) || nonempty(request.boundary_frames)
      : nonempty(request[key]))
    if (present.length > 1) errors.push(`mutually exclusive fields: ${present.join(" + ")}`)
  }
  if (nonempty(request.prompt) && nonempty(request.multi_prompt)) errors.push("prompt and multi_prompt cannot be submitted together; use the profile's declared request shape")
  for (const [kind, rule] of Object.entries(profile?.references || {})) {
    const items = request[`reference_${kind}`] || []
    if (!Array.isArray(items)) { errors.push(`reference_${kind} must be an array`); continue }
    if (rule.max_count != null && items.length > rule.max_count) errors.push(`reference_${kind} ${items.length} > max ${rule.max_count}`)
    const totalMb=items.reduce((sum,item)=>sum+Number(item?.size_mb || 0),0)
    if (rule.max_total_mb != null && (items.some(item=>!(item?.size_mb>0)) || totalMb>rule.max_total_mb)) errors.push("reference_"+kind+" total size missing or exceeded")
    const total = items.reduce((sum, item) => sum + Number(item?.duration_sec || 0), 0)
    if (rule.max_total_sec != null && total > rule.max_total_sec) errors.push(`reference_${kind} total ${total}s > max ${rule.max_total_sec}s`)
    for (const item of items) {
      if (!item?.file && !item?.path && !item?.url) errors.push(`reference_${kind} item needs a file or URL`)
      const filePath = item?.file || item?.path
      const source = String(filePath || item?.url || "")
      const format = String(item?.format || source.split(/[?#]/u)[0].split(".").at(-1) || "").replace(/^\./, "").toLowerCase()
      if (rule.formats && !format) errors.push(`reference_${kind} format is required`)
      else if (rule.formats && !rule.formats.includes(format)) errors.push(`reference_${kind} format ${format} is not allowed`)
      if (filePath && !existsSync(filePath)) errors.push(`reference_${kind} file does not exist: ${filePath}`)
      if (filePath && item?.exists === false) errors.push(`reference_${kind} file is unavailable: ${filePath}`)
      if (item?.url && item.url_verified !== true) errors.push(`reference_${kind} URL reachability has not been verified`)
      if (rule.max_mb != null && !Number.isFinite(Number(item?.size_mb))) errors.push(`reference_${kind} size_mb is required for the ${rule.max_mb}MB limit`)
      else if (rule.max_mb != null && Number(item?.size_mb) > rule.max_mb) errors.push(`reference_${kind} ${item.size_mb}MB > max ${rule.max_mb}MB`)
      if (rule.min_edge != null || rule.max_edge != null || rule.min_aspect_ratio != null || rule.max_aspect_ratio != null) {
        const width = Number(item?.width), height = Number(item?.height)
        if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) errors.push(`reference_${kind} width and height are required for dimension limits`)
        else {
          const ratio = width / height
          const minEdge = Math.min(width, height), maxEdge = Math.max(width, height)
          if (rule.min_edge != null && minEdge < rule.min_edge) errors.push(`reference_${kind} short edge ${minEdge}px < ${rule.min_edge}px`)
          if (rule.max_edge != null && maxEdge > rule.max_edge) errors.push(`reference_${kind} long edge ${maxEdge}px > ${rule.max_edge}px`)
          if (rule.min_aspect_ratio != null && ratio < rule.min_aspect_ratio) errors.push(`reference_${kind} aspect ratio ${ratio.toFixed(3)} < ${rule.min_aspect_ratio}`)
          if (rule.max_aspect_ratio != null && ratio > rule.max_aspect_ratio) errors.push(`reference_${kind} aspect ratio ${ratio.toFixed(3)} > ${rule.max_aspect_ratio}`)
        }
      }
      if ((rule.min_duration_sec != null || rule.max_duration_sec != null || rule.max_total_sec != null)
        && !Number.isFinite(Number(item?.duration_sec))) errors.push(`reference_${kind} duration_sec is required for duration limits`)
      if (rule.min_duration_sec != null && Number.isFinite(Number(item?.duration_sec)) && Number(item.duration_sec) < rule.min_duration_sec) errors.push(`reference_${kind} duration is below ${rule.min_duration_sec}s`)
      if (rule.max_duration_sec != null && Number.isFinite(Number(item?.duration_sec)) && Number(item.duration_sec) > rule.max_duration_sec) errors.push(`reference_${kind} duration exceeds ${rule.max_duration_sec}s`)
      if (kind === "images" && item?.asset_type && item.asset_type !== "reference_image") errors.push(`reference image asset_type ${item.asset_type} is not reference_image`)
      if (kind === "images" && !item?.role) errors.push("reference image must have one declared role")
    }
    if (rule.min_count != null && items.length < rule.min_count) errors.push(`reference_${kind} ${items.length} < min ${rule.min_count}`)
    if (kind === "images") {
      const hashes = items.map((item) => item.sha256 || item.hash).filter(Boolean)
      if (new Set(hashes).size !== hashes.length) errors.push("duplicate reference image hashes must be removed before compilation")
    }
  }
  for (const key of ["first_frame_image", "last_frame_image"]) {
    const value = request[key]
    if (!nonempty(value)) continue
    const file = typeof value === "string" ? value : value?.file
    if (!file || !existsSync(file)) errors.push(`${key} must resolve to an existing image file`)
  }
  if (mode === "start_end" && (!request.first_frame_image || !request.last_frame_image)) errors.push("start_end requires two real image files: first_frame_image and last_frame_image")
  if (mode === "start_end" && request.boundary_frames && (!request.first_frame_image || !request.last_frame_image)) errors.push("text boundary_frames cannot replace real start/end image files")
  const negativeSupported = profile?.negative?.supported === true
  if (!negativeSupported && nonempty(request.negative_prompt)) errors.push("negative_prompt is not supported by this profile")
  if (negativeSupported && profile.negative.max_chars != null && [...String(request.negative_prompt || "")].length > profile.negative.max_chars) errors.push(`negative_prompt exceeds ${profile.negative.max_chars} characters`)
  const taskType = String(request.task_type || "generate").toLowerCase()
  if (["edit", "extend"].includes(taskType) && !(request.reference_videos || []).length) errors.push(`task_type=${taskType} requires a reference video`)
  if (taskType === "edit") {
    const sourceDuration = Number((request.reference_videos || [])[0]?.duration_sec)
    if (!Number.isFinite(sourceDuration) || sourceDuration !== Number(request.duration_sec)) errors.push("task_type=edit duration_sec must equal the reference video duration")
    if (request.aspect_ratio !== "adaptive") errors.push("task_type=edit requires aspect_ratio=adaptive")
  }
  const whenMatches = (when = {}) => Object.entries(when).every(([key, expected]) => {
    if (key === "reference_audios_nonempty") return Boolean((request.reference_audios || []).length) === Boolean(expected)
    if (key === "reference_images_nonempty") return Boolean((request.reference_images || []).length) === Boolean(expected)
    if (key === "reference_videos_nonempty") return Boolean((request.reference_videos || []).length) === Boolean(expected)
    if (key === "mode_in") return Array.isArray(expected) && expected.includes(mode)
    if (key === "resolution_in") return Array.isArray(expected) && expected.includes(request.resolution)
    return request[key] === expected
  })
  for (const rule of profile?.requirements || []) {
    if (rule.when && !whenMatches(rule.when)) continue
    if (Array.isArray(rule.requires_any) && !rule.requires_any.some((key) => nonempty(request[key]))) errors.push(rule.message || `one of ${rule.requires_any.join(", ")} is required`)
    for (const [key, expected] of Object.entries(rule.equals || {})) if (request[key] !== expected) errors.push(rule.message || `${key} must equal ${expected}`)
  }
  for (const rule of profile?.exact_counts || []) {
    if (rule.when && !whenMatches(rule.when)) continue
    const count = Array.isArray(request[rule.field]) ? request[rule.field].length : 0
    if (count !== Number(rule.count)) errors.push(rule.message || `${rule.field} requires exactly ${rule.count} item(s)`)
  }
  for (const rule of profile?.conditional_rules || []) {
    if (!whenMatches(rule.when || {})) continue
    for (const [key, expected] of Object.entries(rule.equals || {})) if (request[key] !== expected) errors.push(rule.message || `${key} must equal ${expected}`)
  }
  const params = profile?.param_names || {}
  for (const source of ["reference_images", "reference_videos", "reference_audios", "first_frame_image", "last_frame_image", "seed", "task_type", "prompt_extend", "cfg_scale", "fps"]) {
    const value = request[source]
    if (nonempty(value) && !params[source]) errors.push(`missing param_names.${source}`)
  }
  if (request.model && request.model !== profile?.model_id) errors.push(`request model ${request.model} does not match profile model_id ${profile?.model_id}`)
  if (request.vendor_profile && request.vendor_profile !== profile?.id) errors.push(`vendor_profile ${request.vendor_profile} does not match ${profile?.id}`)
  const requiredSources = profile?.required_request_sources || ["duration", "resolution", "aspect_ratio", "prompt"]
  for (const source of requiredSources) {
    const input = source === "duration" ? request.duration_sec : request[source]
    if (source === "prompt" && !nonempty(input) && Array.isArray(request.multi_prompt) && request.multi_prompt.length) continue
    if (!nonempty(input)) errors.push(`request input missing required field ${source === "duration" ? "duration_sec" : source}`)
  }
  for (const [target, definition] of Object.entries(profile?.combined_parameters || {})) {
    if (!definition?.source_keys?.length) continue
    const lookup = definition.source_keys.map((key) => key === "duration" ? request.duration_sec : request[key])
    if (lookup.some((value) => !nonempty(value))) continue
    const combinedKey = lookup.join("|")
    if (!definition.values?.[combinedKey]) errors.push(`combined request field ${target} has no declared mapping for ${combinedKey}`)
  }
  const submittedKeys = Object.keys(request).filter((key) => key !== "mode" && key !== "duration_sec" && key !== "negative_prompt")
  if (submittedKeys.some((key) => /^@R\d+$/.test(key))) errors.push("legacy @R reference ids are not accepted")
  return { ok: errors.length === 0, status: errors.length ? "failed" : "success", errors, checked_at: new Date().toISOString(), profile_id: profile?.id || "" }
}

export function mapVendorRequest(profile, values = {}) {
  const params = profile?.param_names || {}
  const result = {}
  for (const key of ["duration", "resolution", "aspect_ratio", "prompt", "negative_prompt", "seed", "task_type", "prompt_extend", "cfg_scale", "fps", "ingredients_mode", "generate_audio", "reference_images", "reference_videos", "reference_audios", "first_frame_image", "last_frame_image", "multi_prompt"]) {
    const source = key === "duration" ? "duration_sec" : key
    const target = params[key]
    if (target && (!Array.isArray(values[source]) || values[source].length) && values[source] !== undefined && !(typeof values[source] === "string" && !values[source].trim())) result[target] = values[source]
  }
  for (const [target, definition] of Object.entries(profile?.combined_parameters || {})) {
    if (target === "size" && definition?.format === "resolution_aspect") {
      const sizes = definition.values || {}
      const key = `${values.aspect_ratio}|${values.resolution}`
      if (sizes[key]) result[target] = sizes[key]
    }
  }
  if (profile.adapter_format === "dashscope_video") {
    const { prompt, negative_prompt, first_frame_image, last_frame_image, aspect_ratio, ...parameters } = result
    const input = { prompt }
    if (negative_prompt) input.negative_prompt = negative_prompt
    if (first_frame_image) input.media = [{ type: "first_frame", url: first_frame_image }]
    if (last_frame_image) (input.media ??= []).push({ type: "last_frame", url: last_frame_image })
    return { input, parameters: { ...parameters, ratio: aspect_ratio } }
  }
  return result
}
