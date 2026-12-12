/** Vendor/model/channel capability registry. All delivery constraints come from vendors.json. */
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
    if (!/^https?:\/\//.test(String(profile.source_url)) || !/^\d{4}-\d{2}-\d{2}$/.test(String(profile.verified_at))) throw new Error(`vendors.json ${profile.id} has invalid source_url/verified_at`)
    for (const flag of ["supports_audio", "supports_start_end", "supports_timeline", "supports_multi_shot"]) if (typeof profile[flag] !== "boolean") throw new Error(`vendors.json ${profile.id} missing ${flag}`)
  }
  return profiles
}

export function computeDeliverability(profile) {
  if (profile?.source_verified !== true) return { deliverable: false, status_badge: "unverified" }
  const modes = Array.isArray(profile?.modes) ? profile.modes : []
  const hasVerifiedLimit = modes.some((m) => Number.isFinite(Number(profile?.prompt_limits?.[m])) && Number(profile.prompt_limits[m]) > 0)
  if (!hasVerifiedLimit) return { deliverable: false, status_badge: "pending_limits" }
  if (profile?.prompt_counting === "tokens") return { deliverable: false, status_badge: "pending_tokenizer" }
  return { deliverable: true, status_badge: "deliverable" }
}

export function vendorCapabilities(catalog = loadVendorCatalog()) {
  return validateProfiles(catalog).map((profile) => ({
    ...computeDeliverability(profile),
    ...profile,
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
