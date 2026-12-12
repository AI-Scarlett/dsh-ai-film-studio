/** Vendor/model/channel capability registry. All delivery constraints come from vendors.json. */
import { mapVendorRequest,validateVendorProfile } from "./vendor-preflight.mjs"
import { readFileSync } from "node:fs"

export const STANDARD_MODALITIES = Object.freeze([
  { id: "t2v", zh: "文生视频", en: "Text to video" },
  { id: "i2v", zh: "图生视频", en: "Image to video" },
  { id: "v2v", zh: "视频生视频", en: "Video to video" },
  { id: "ref_video", zh: "参考视频", en: "Reference video" },
  { id: "start_end", zh: "首尾帧", en: "First and last frame" },
  { id: "multi_ref", zh: "多参考", en: "Multi-reference" },
  { id: "multi_shot", zh: "多镜头", en: "Multi-shot" },
])

export const MODALITY_ALIASES = Object.freeze({
  t2v: "t2v", text_to_video: "t2v", 文生视频: "t2v",
  i2v: "i2v", image_to_video: "i2v", 图生视频: "i2v", 参考图生视频: "i2v",
  v2v: "v2v", video_to_video: "v2v", 视频生视频: "v2v",
  ref_video: "ref_video", reference_video: "ref_video", 参考视频: "ref_video",
  start_end: "start_end", first_last: "start_end", 首尾帧: "start_end",
  multi_ref: "multi_ref", 多参考: "multi_ref", multi_shot: "multi_shot", 多镜头: "multi_shot",
})

const MODE_IDS = STANDARD_MODALITIES.map((item) => item.id)
const REQUIRED_PROFILE_FIELDS = ["schema_version", "model_id", "channel", "source_url", "verified_at", "source_verified", "modes", "prompt_limits", "duration", "resolutions", "aspect_ratios", "max_actions", "max_reference_images", "supports_audio", "supports_start_end", "supports_timeline", "supports_multi_shot", "param_names", "references", "mutual_exclusions", "reference_syntax", "prompt_template", "audio"]

function loadVendorCatalog() {
  return JSON.parse(readFileSync(new URL("./data/vendors.json", import.meta.url), "utf8"))
}

export function normalizeModality(value) {
  const key = String(value || "").trim().toLowerCase()
  return MODALITY_ALIASES[key] || MODALITY_ALIASES[String(value || "").trim()] || ""
}

function validateProfiles(catalog) {
  const profiles = Array.isArray(catalog?.profiles) ? catalog.profiles : []
  if (!profiles.length) throw new Error("vendors.json is missing model/channel profiles")
  const seen = new Set()
  for (const profile of profiles) {
    if (!profile?.id || seen.has(profile.id)) throw new Error(`vendors.json has missing or duplicate profile id: ${profile?.id || ""}`)
    seen.add(profile.id)
    if (profile.schema_version !== 2) throw new Error(`vendors.json ${profile.id} has unsupported schema_version`)
    for (const field of REQUIRED_PROFILE_FIELDS) if (profile[field] === undefined || profile[field] === null) throw new Error(`vendors.json ${profile.id} missing ${field}`)
    for (const mode of MODE_IDS) if (!Object.hasOwn(profile.prompt_limits, mode)) throw new Error(`vendors.json ${profile.id} missing prompt_limits.${mode}`)
    for (const mode of profile.modes) {
      if (!MODE_IDS.includes(mode)) throw new Error(`vendors.json ${profile.id} has unregistered modality ${mode}`)
      const limit = profile.prompt_limits[mode]
      if (limit !== null && (!Number.isFinite(Number(limit)) || Number(limit) <= 0)) throw new Error(`vendors.json ${profile.id} has invalid prompt_limits.${mode}`)
    }
    if (profile.adapter_contract !== undefined) {
      const registered = profile.adapter_contract?.verified_modes
      if (!Array.isArray(registered) || registered.some((mode) => !profile.modes.includes(mode)) || new Set(registered).size !== registered.length) throw new Error(`vendors.json ${profile.id} has invalid adapter_contract.verified_modes`)
    }
    if (!/^https?:\/\//.test(String(profile.source_url)) || !/^\d{4}-\d{2}-\d{2}$/.test(String(profile.verified_at))) throw new Error(`vendors.json ${profile.id} has invalid source_url/verified_at`)
    for (const flag of ["supports_audio", "supports_start_end", "supports_timeline", "supports_multi_shot"]) if (typeof profile[flag] !== "boolean") throw new Error(`vendors.json ${profile.id} missing ${flag}`)
  }
  return profiles
}

// Check actual request mapping against the saved channel contracts. This is an
// offline adapter check only. It says nothing about successful generation.
function adapterChecks(profile) {
  const contract = profile?.adapter_contract || {}
  const registeredModes = new Set(contract.verified_modes || [])
  const contractMatches = contract.model_id === profile?.model_id && contract.channel === profile?.channel
    && JSON.stringify(contract.param_names || {}) === JSON.stringify(profile?.param_names || {})
  const checks = {}
  for (const mode of profile.modes || []) {
    const input={duration_sec:4,aspect_ratio:"9:16",resolution:profile.resolutions?.[0],prompt:"test"}
    const output={duration:4,aspect_ratio:"9:16",resolution:input.resolution,prompt:"test"}
    if (["i2v","start_end"].includes(mode)) input.first_frame_image=output.first_frame_image="first.png"
    if (mode==="start_end") input.last_frame_image=output.last_frame_image="last.png"
    if (["ref_video","multi_ref"].includes(mode)) input.reference_images=["identity.png"]
    if (mode==="multi_shot") {
      delete input.prompt
      delete output.prompt
      input.multi_prompt=output.multi_prompt=[{prompt:"test",duration_sec:4}]
    }
    const actual=mapVendorRequest(profile,input)
    const fixtures = { duration_sec:"duration", aspect_ratio:"aspect_ratio", resolution:"resolution", prompt:"prompt", first_frame_image:"first_frame_image", last_frame_image:"last_frame_image", reference_images:"reference_images", multi_prompt:"multi_prompt" }
    const expectedKeys = Object.entries(fixtures).filter(([source,key]) => profile.param_names?.[key] && input[source] !== undefined).map(([,key]) => profile.param_names[key])
    const keysMatch = expectedKeys.length === Object.keys(actual).length && expectedKeys.every((key) => Object.hasOwn(actual,key))
    const verified = registeredModes.has(mode)
    const ok=verified && contractMatches && keysMatch && !validateVendorProfile(profile).length && expectedKeys.every((key) => actual[key] !== undefined)
    checks[mode]={adapter:!verified?"not_run":ok?"passed":"failed",limit:profile.prompt_limits?.[mode],counting:profile.prompt_counting}
  }
  return checks
}

export function computeDeliverability(profile) {
  if (profile?.source_verified === true && profile.source_url && vendorEvidence(profile).documentation === "inferred") return {deliverable:false,status_badge:"inferred"}
  if (profile?.source_verified !== true) return { deliverable: false, status_badge: "unverified" }
  const modes = Array.isArray(profile?.modes) ? profile.modes : []
  const hasVerifiedLimit = modes.length && modes.every((m) => Number.isFinite(Number(profile?.prompt_limits?.[m])) && Number(profile.prompt_limits[m]) > 0)
  if (!hasVerifiedLimit) return { deliverable: false, status_badge: "pending_limits" }
  if (profile?.prompt_counting === "tokens") return { deliverable: false, status_badge: "pending_tokenizer" }
  if (!["characters","words"].includes(profile.prompt_counting)) return {deliverable:false,status_badge:"unknown_measure"}
  const checks=adapterChecks(profile)
  if (!modes.every(m=>checks[m].adapter==="passed")) return {deliverable:false,status_badge:"pending_adapter"}
  return { deliverable: true, status_badge: "deliverable" }
}

export function modelCapability(profile, catalog = loadVendorCatalog()) {
  const id = String(profile?.id || profile?.profile_id || "")
  const existing = validateProfiles(catalog).find((item) => item.id === id || item.aliases?.includes(id))
  const source = existing ? { ...existing, ...(profile || {}) } : profile || {}
  const modes = Array.isArray(source.modes) ? source.modes : []
  const textReady = source.source_verified === true && modes.length > 0 && Boolean(String(source.prompt_template || "").trim())
  const adapter = adapterChecks(source)
  const requestReady = textReady && modes.every((mode) => adapter[mode]?.adapter === "passed")
  const provider = source.provider_verification || {}
  const generation = source.generation_verification || {}
  const providerAccepted = provider.status === "accepted" && Boolean(provider.verified_at && provider.evidence_url)
  const generationValidated = generation.status === "validated" && Number(generation.sample_count) > 0
    && Boolean(generation.verified_at && generation.evidence_url && generation.quality_standard)
  const level = generationValidated ? "L4" : providerAccepted ? "L3" : requestReady ? "L2" : textReady ? "L1" : "L0"
  const labels = {
    L0: "Profile Only",
    L1: "Prompt Ready",
    L2: "Adapter Verified",
    L3: "Provider Accepted",
    L4: "Generation Validated",
  }
  const deliverables = {
    L0: ["profile"],
    L1: ["prompt_text"],
    L2: ["prompt_text", "api_request_package"],
    L3: ["prompt_text", "api_request_package", "provider_accepted_request"],
    L4: ["prompt_text", "api_request_package", "provider_accepted_request", "generation_evidence"],
  }
  return {
    level,
    label: labels[level],
    deliverables: deliverables[level],
    provider_accepted: providerAccepted,
    generation_validated: generationValidated,
    evidence: {
      source_verified: source.source_verified === true,
      prompt_profile_ready: textReady,
      adapter_modes: adapter,
      provider: providerAccepted ? provider : { status: provider.status || "not_run" },
      generation: generationValidated ? generation : { status: generation.status || "not_run" },
    },
  }
}

export function vendorCapabilities(catalog = loadVendorCatalog()) {
  return validateProfiles(catalog).map((profile) => ({
    ...profile,
    ...computeDeliverability(profile),
    capability: modelCapability(profile, catalog),
    evidence: vendorEvidence(profile),
    verification:{version:profile.model_version || profile.model_id,profile_revision:profile.verified_at,channel:profile.channel,
      source_url:profile.source_url,verified_at:profile.verified_at,modes:adapterChecks(profile),generation_test:"not_run"},
    vendor_id: profile.id,
    profile_id: profile.id,
    version: Number(catalog.version || 2),
    lang: profile.lang,
    limits: profile.prompt_limits,
    supported_modalities: [...profile.modes],
    max_duration_sec: Number(profile.max_duration_sec || profile.duration.max || Math.max(...(profile.duration.enum || [0]))),
    negative_field: profile.negative?.supported ? profile.negative.field : "",
    negative_text: profile.negative?.supported ? String(profile.negative.default || "") : "",
    unknown: false,
  }))
}

export function capabilityFor(vendorId, catalog) {
  const requested = String(vendorId || "")
  return vendorCapabilities(catalog).find((item) => item.profile_id === requested || item.aliases?.includes(requested) || item.vendor_id === requested) || null
}

export function publicVendorCatalog(catalog = loadVendorCatalog()) {
  return { ...catalog, modalities: STANDARD_MODALITIES, capabilities: vendorCapabilities(catalog) }
}

export function vendorEvidence(profile) {
  const domain = new URL(profile.source_url).hostname
  const official = ["help.aliyun.com","developers.openai.com"].includes(domain)
  const channel = ["replicate.com","vercel.com","fal.ai","docs.scenario.com","docs.magnific.com"].includes(domain)
  return { source_url:profile.source_url,verified_at:profile.verified_at,channel:profile.channel,
    documentation:official ? "official_documentation" : channel ? "channel_documentation" : "inferred",
    channel_verified:channel && profile.source_verified === true,
    template:"template_design", action_limit:"heuristic", generation_test:"not_run" }
}
