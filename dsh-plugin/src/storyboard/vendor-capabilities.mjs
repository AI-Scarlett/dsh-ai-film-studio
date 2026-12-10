/**
 * Versioned vendor/model capability table.
 * Unknown capabilities stay unknown; they are never treated as supported.
 */

import { readFileSync } from "node:fs"

const CAPABILITY_VERSION = 2

const DURATION_DEFAULTS = {
  hailuo: 6,
  kling: 10,
  seedance: 10,
  wan: 10,
  sora: 15,
  veo: 8,
  runway: 10,
  luma: 5,
}

const ACTION_DEFAULTS = {
  hailuo: 2,
  kling: 2,
  seedance: 3,
  wan: 2,
  sora: 3,
  veo: 2,
  runway: 2,
  luma: 1,
}

const EXTRA_MODES = {
  hailuo: ["ref_video", "start_end"],
  kling: ["ref_video", "start_end", "multi_ref"],
  seedance: ["ref_video", "start_end", "multi_ref"],
  wan: ["start_end"],
  sora: ["start_end", "multi_shot"],
  veo: ["start_end", "multi_ref"],
  runway: ["ref_video", "start_end", "multi_ref"],
  luma: ["ref_video"],
}

const AUDIO_SUPPORT = new Set(["seedance", "sora", "veo"])
const TIMELINE_SUPPORT = new Set(["kling", "seedance", "wan", "sora", "veo"])
const FIRST_LAST_FRAME = new Set(["hailuo", "kling", "seedance", "wan", "sora", "veo", "runway"])
const MULTI_SHOT = new Set(["sora"])
const REF_COUNTS = {
  hailuo: 4,
  kling: 6,
  seedance: 6,
  wan: 4,
  sora: 8,
  veo: 6,
  runway: 6,
  luma: 4,
}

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
  t2v: "t2v",
  text_to_video: "t2v",
  文生视频: "t2v",
  i2v: "i2v",
  image_to_video: "i2v",
  图生视频: "i2v",
  参考图生视频: "i2v",
  v2v: "v2v",
  video_to_video: "v2v",
  视频生视频: "v2v",
  ref_video: "ref_video",
  reference_video: "ref_video",
  参考视频: "ref_video",
  start_end: "start_end",
  first_last: "start_end",
  i2v_延续帧: "start_end",
  首尾帧: "start_end",
  multi_ref: "multi_ref",
  多参考: "multi_ref",
  multi_shot: "multi_shot",
  多镜头: "multi_shot",
})

export function normalizeModality(value) {
  const key = String(value || "").trim().toLowerCase()
  return MODALITY_ALIASES[key] || MODALITY_ALIASES[String(value || "").trim()] || ""
}

function loadVendorCatalog() {
  return JSON.parse(readFileSync(new URL("./data/vendors.json", import.meta.url), "utf8"))
}

export function vendorCapabilities(catalog = loadVendorCatalog()) {
  const items = Array.isArray(catalog?.items) ? catalog.items : []
  return items.map((item) => {
    const extra = EXTRA_MODES[item.id] || []
    const modes = [...new Set([...(item.modes || []), ...extra])]
    const unknown = !DURATION_DEFAULTS[item.id]
    return {
      vendor_id: item.id,
      model_id: item.id,
      version: CAPABILITY_VERSION,
      lang: item.lang || "zh",
      max_duration_sec: DURATION_DEFAULTS[item.id] ?? null,
      max_actions: ACTION_DEFAULTS[item.id] ?? null,
      supported_aspects: ["9:16", "16:9"],
      supported_resolutions: unknown ? [] : ["720p", "1080p"],
      supported_modalities: modes,
      max_reference_images: REF_COUNTS[item.id] ?? 0,
      supports_start_end: FIRST_LAST_FRAME.has(item.id),
      supports_audio: AUDIO_SUPPORT.has(item.id),
      supports_timeline: item.timeline === "required" || item.timeline === "optional" || TIMELINE_SUPPORT.has(item.id),
      supports_multi_shot: MULTI_SHOT.has(item.id),
      negative_field: Boolean(item.negativeField),
      negative: String(item.negative || ""),
      prompt_limits: item.limits || {},
      special_requirements: String(item.notes || ""),
      unknown,
    }
  })
}

export function capabilityFor(vendorId, catalog) {
  return vendorCapabilities(catalog).find((item) => item.vendor_id === vendorId) || null
}

export function publicVendorCatalog(catalog = loadVendorCatalog()) {
  return {
    ...catalog,
    version: CAPABILITY_VERSION,
    modalities: STANDARD_MODALITIES,
    capabilities: vendorCapabilities(catalog),
  }
}
