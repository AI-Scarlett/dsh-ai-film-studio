/** Vendor/model/channel capability registry. All delivery constraints come from vendors.json. */
import { mapVendorRequest,validateVendorProfile } from "./vendor-preflight.mjs"
import { readFileSync } from "node:fs"

import { createHash } from "node:crypto"
import { isDeepStrictEqual } from "node:util"
import { STANDARD_MODALITIES } from "./modalities.mjs"
export { STANDARD_MODALITIES, MODALITY_ALIASES, normalizeModality } from "./modalities.mjs"

const samples = JSON.parse(readFileSync(new URL("./data/adapter-samples.json", import.meta.url), "utf8"))
const MODE_IDS = STANDARD_MODALITIES.map((item) => item.id)
const REQUIRED_PROFILE_FIELDS = ["schema_version", "model_id", "channel", "source_url", "verified_at", "source_verified", "modes", "prompt_limits", "duration", "resolutions", "aspect_ratios", "max_actions", "max_reference_images", "supports_audio", "supports_start_end", "supports_timeline", "supports_multi_shot", "param_names", "references", "mutual_exclusions", "reference_syntax", "prompt_template", "audio"]

const shippedCatalog = JSON.parse(readFileSync(new URL("./data/vendors.json", import.meta.url), "utf8"))
function loadVendorCatalog() { return structuredClone(shippedCatalog) }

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
  const fixture = samples[profile.id]
  const digest = fixture && createHash("sha256").update(JSON.stringify(fixture)).digest("hex")
  const validEvidence = fixture && digest === contract.sample_request_hash
    && contract.evidence_url === profile.source_url && /^https:\/\//.test(contract.evidence_url)
    && contract.verified_at === profile.verified_at && /^\d{4}-\d{2}-\d{2}$/.test(contract.verified_at)
  const matches = contract.model_id === profile.model_id && contract.channel === profile.channel
  const checks = {}
  for (const mode of profile.modes || []) {
    const example = fixture?.[mode]
    let adapter = "pending"
    if (validEvidence && example && contract.verified_modes?.includes(mode)) {
      const actual = mapVendorRequest(profile, { ...example.input, mode })
      adapter = matches && !validateVendorProfile(profile).length && isDeepStrictEqual(actual, example.expected) ? "passed" : "failed"
    }
    checks[mode] = { adapter, limit: profile.prompt_limits?.[mode], counting: profile.prompt_counting,
      evidence_url: contract.evidence_url || null, verified_at: contract.verified_at || null,
      sample_request_hash: contract.sample_request_hash || null, evidence_kind: "offline_request_snapshot" }
  }
  return checks
}

function promptReadiness(profile) {
  const reasons = []
  if (profile.source_verified !== true) reasons.push("unverified")
  if (vendorEvidence(profile).documentation === "inferred") reasons.push("inferred")
  if (!String(profile.prompt_template || "").trim()) reasons.push("missing_template")
  if (!profile.modes?.length || !profile.modes.every(mode => Number.isFinite(profile.prompt_limits?.[mode]) && profile.prompt_limits[mode] > 0)) reasons.push("pending_limits")
  if (profile.prompt_counting === "tokens") reasons.push("pending_tokenizer")
  else if (!["characters","words"].includes(profile.prompt_counting)) reasons.push("unknown_measure")
  return reasons
}

export function computeDeliverability(profile = {}) {
  const reasons = promptReadiness(profile)
  const checks = adapterChecks(profile)
  if (!profile.modes?.every(mode => checks[mode].adapter === "passed")) reasons.push("pending_adapter")
  return { deliverable: !reasons.length, status_badge: reasons[0] || "deliverable", pending_reasons: reasons }
}

export function modelCapability(profile, catalog = loadVendorCatalog()) {
  const id = String(profile?.id || profile?.profile_id || "")
  const existing = validateProfiles(catalog).find((item) => item.id === id || item.aliases?.includes(id))
  const source = existing ? { ...existing, ...(profile || {}) } : profile || {}
  const modes = Array.isArray(source.modes) ? source.modes : []
  const reasons = promptReadiness(source)
  const textReady = reasons.length === 0
  const adapter = adapterChecks(source)
  const requestReady = textReady && modes.every((mode) => adapter[mode]?.adapter === "passed")
  const provider = source.provider_verification || {}
  const generation = source.generation_verification || {}
  const providerAccepted = textReady && provider.status === "accepted" && Boolean(provider.verified_at && provider.evidence_url)
  const generationValidated = textReady && generation.status === "validated" && Number(generation.sample_count) > 0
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
  // Prompt text is a public-guidance deliverable: any profile with a written
  // template + language can be used to write a prompt. API request packing
  // (adapter contract, tokenizer) stays gated at L2+; it is not needed to
  // analyse publicly documented model behaviour.
  const promptGuidanceReady = Boolean(String(source.prompt_template || "").trim())
    && (source.lang === "zh" || source.lang === "en")
  const levelDeliverables = [...deliverables[level]]
  if (promptGuidanceReady && !levelDeliverables.includes("prompt_text")) levelDeliverables.splice(1, 0, "prompt_text")
  return {
    level,
    label: labels[level],
    pending_reasons: textReady && !requestReady ? ["pending_adapter"] : reasons,
    deliverables: levelDeliverables,
    prompt_guidance_ready: promptGuidanceReady,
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

function textOf(value) {
  if (Array.isArray(value)) return value.map(textOf).join(" ")
  if (value && typeof value === "object") return Object.values(value).map(textOf).join(" ")
  return String(value ?? "")
}

/** Compare a shot's production task with explicit vendor evidence. Missing
 * claims stay unknown; cost and speed must never turn unknown physics support
 * into a positive recommendation. */
export function matchShotTask(profile = {}, shot = {}) {
  const capabilities = profile.task_capabilities && typeof profile.task_capabilities === "object"
    ? profile.task_capabilities : {}
  const people = (Array.isArray(shot.subjects) ? shot.subjects : [])
    .filter(subject => !["environment", "object", "prop", "vehicle", "voice"].includes(subject?.kind))
  const actions = Array.isArray(shot.actions) ? shot.actions : []
  const phases = Array.isArray(shot.action_phases) ? shot.action_phases : []
  const actionText = textOf([shot.action, shot.image_description, actions, phases, shot.handoff])
  const handoff = Boolean(shot.handoff) || /(?:递给|交给|交接|接过|传递|hand(?:s|ed)? over|pass(?:es|ed)? to|transfer)/iu.test(actionText)
  const contact = handoff || actions.some(action => action?.contact || action?.contact_relation)
    || phases.some(phase => phase?.contact_relation || phase?.handoff)
  const identity = people.length > 1 && (shot.reference_images?.length || shot.reference_assets?.length)
  const audioReference = Boolean(shot.reference_audios?.length || shot.voice_profile?.reference_asset_id)
  const multiAction = actions.length > 1 || phases.length > 1
  const cameraComplex = Boolean(shot.camera_motion?.secondary || shot.camera_motion?.tertiary
    || /环绕|无人机|航拍|手持跟拍|orbit|drone|aerial|handheld/iu.test(String(shot.camera || "")))
  const needs = []
  if (people.length > 1) needs.push(["multi_person", true, "多人同镜"])
  if (contact) needs.push(["physical_contact", true, "人物或道具接触"])
  if (handoff) needs.push(["prop_handoff", true, "道具交接"])
  if (identity) needs.push(["multi_subject_identity", true, "多人物身份一致性"])
  if (audioReference) needs.push(["reference_audio", true, "声音参考"])
  if (multiAction) needs.push(["continuous_actions", true, "连续动作"])
  if (cameraComplex) needs.push(["complex_camera", true, "复杂运镜"])
  if (!needs.length) return { status: "not_required", supported: [], unknown: [], incompatible: [] }
  const supported = [], unknown = [], incompatible = []
  for (const [key, required, label] of needs) {
    const value = capabilities[key]
    if (value === undefined || value === null) unknown.push({ capability: key, task: label })
    else if (value !== required) incompatible.push({ capability: key, task: label, supported: value === true })
    else supported.push({ capability: key, task: label })
  }
  const maxSubjects = Number(capabilities.max_subjects)
  if (people.length > 1 && Number.isFinite(maxSubjects)) {
    if (maxSubjects < people.length) incompatible.push({ capability: "max_subjects", task: "多人同镜", required: people.length, supported: maxSubjects })
    else supported.push({ capability: "max_subjects", task: "人物数量", supported: maxSubjects })
  } else if (people.length > 1 && capabilities.max_subjects === undefined) {
    unknown.push({ capability: "max_subjects", task: "人物数量" })
  }
  return { status: incompatible.length ? "incompatible" : unknown.length ? "unknown" : "supported", supported, unknown, incompatible }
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

export const ALLOWED_EVIDENCE_TYPES = Object.freeze([
  "official_documentation",
  "channel_documentation",
  "official_api_sample",
  "manual_verification",
  "generation_test",
])

export function vendorEvidence(profile, { now = new Date() } = {}) {
  const source = URL.canParse(profile.source_url) ? new URL(profile.source_url) : null
  const domain = source?.protocol === "https:" && !source.username && !source.password ? source.hostname : ""
  const official = ["help.aliyun.com", "developers.openai.com", "platform.minimax.io", "minimaxh3.studio"].includes(domain)
  const channel = ["replicate.com", "vercel.com", "fal.ai", "docs.scenario.com", "docs.magnific.com"].includes(domain)
  const explicitType = ALLOWED_EVIDENCE_TYPES.includes(profile.evidence_type) ? profile.evidence_type : ""
  const documentation = explicitType || (official ? "official_documentation" : channel ? "channel_documentation" : "inferred")
  const verifiedAt = String(profile.verified_at || "")
  const maxAgeDays = Number(profile.evidence_max_age_days || 180)
  const verifiedDate = /^\d{4}-\d{2}-\d{2}$/.test(verifiedAt) ? new Date(`${verifiedAt}T00:00:00Z`) : null
  const ageDays = verifiedDate ? Math.floor((now.getTime() - verifiedDate.getTime()) / 86_400_000) : null
  const stale = Boolean(
    profile.evidence_expires_at && new Date(profile.evidence_expires_at).getTime() < now.getTime(),
  ) || Boolean(ageDays !== null && ageDays > maxAgeDays)
  const deploymentMode = profile.deployment_mode || (/local|self_host|comfyui|ollama/i.test(String(profile.channel || "")) ? "local_model" : "online_api")
  const generationTest = profile.generation_verification?.status || "not_run"
  return {
    source_url: profile.source_url,
    verified_at: verifiedAt,
    channel: profile.channel,
    deployment_mode: deploymentMode,
    evidence_type: documentation,
    documentation,
    evidence_stale: stale,
    evidence_age_days: ageDays,
    channel_verified: (channel || documentation === "channel_documentation") && profile.source_verified === true,
    template: "template_design",
    action_limit: "heuristic",
    generation_test: generationTest,
  }
}

// catalog is read at module load; after editing data/vendors.json touch this file so HMR re-imports the catalog.

// (revision 2) vendor catalog reload trigger for Seedance 2.5 addition.

// revision 3: duration-aware engine + H3/Runway adapter data reload.
