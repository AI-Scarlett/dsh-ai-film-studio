/**
 * Deterministic vendor compiler.
 * The model writes one intermediate shot; this module compiles per vendor/modality.
 */

import { createHash } from "node:crypto"
import { capabilityFor, normalizeModality } from "./vendor-capabilities.mjs"

const PURITY = {
  zh: "无字幕，无画面文字，无水印，无台标",
  en: "no subtitles, no on-screen text, no watermark",
}

const I2V_STATIC_NOISE = /(全身正面|侧面全身|背面全身|白底无背景|站在画面中央|定妆|四视图|外貌锚点)/g

function words(text) {
  return String(text || "").trim().split(/\s+/).filter(Boolean)
}

function measure(text, lang) {
  return lang === "en" ? words(text).length : String(text || "").length
}

function joinParts(parts, lang) {
  const mark = lang === "en" ? ". " : "。"
  return parts.filter(Boolean).join(mark).replace(/([。.] )\1+/g, "$1").trim()
}

function clipMiddle(text, limit, lang, reserved) {
  const budget = Math.max(24, limit - reserved)
  if (measure(text, lang) <= budget) return { text, truncated: false }
  if (lang === "en") {
    const tokens = words(text)
    const keep = Math.max(8, budget)
    const head = Math.ceil(keep * 0.6)
    const tail = keep - head
    return { text: [...tokens.slice(0, head), "...", ...tokens.slice(-tail)].join(" "), truncated: true }
  }
  const head = Math.ceil(budget * 0.6)
  const tail = budget - head
  return { text: `${text.slice(0, head)}…${text.slice(-tail)}`, truncated: true }
}

function actionsOf(shot) {
  if (Array.isArray(shot?.actions) && shot.actions.length) return shot.actions.map(String).filter(Boolean)
  return String(shot?.action || "").split(/[；;。]/).map((part) => part.trim()).filter(Boolean)
}

export function deriveIntents(shot = {}) {
  return {
    subject: shot.subject || (shot.character_ids || []).join(" ") || shot.image_description || "",
    action: actionsOf(shot).join("，") || shot.action || "",
    start_state: shot.start_state || shot.startState || "",
    end_state: shot.end_state || shot.endState || "",
    camera: [shot.shot_size, shot.angle || shot.camera_angle, shot.camera || shot.camera_movement].filter(Boolean).join("，"),
    performance: shot.expression || shot.performance || "",
    props: (shot.prop_ids || []).join(" ") || shot.held_props || "",
    assets: [...(shot.character_ids || []), ...(shot.prop_ids || []), shot.scene_id, ...(shot.refs || [])].filter(Boolean),
  }
}

function intentPresent(compiled, intents) {
  const haystack = String(compiled || "").toLowerCase()
  const missing = []
  for (const [key, value] of Object.entries(intents)) {
    const text = Array.isArray(value) ? value.join(" ") : String(value || "").trim()
    if (!text) continue
    const tokens = text.split(/[\s，,。/@]+/).filter((token) => token.length >= 2)
    const kept = tokens.some((token) => haystack.includes(String(token).toLowerCase()))
    if (!kept) missing.push(key)
  }
  return missing
}

function filterEmptySceneRefs(shot, modality) {
  const refs = Array.isArray(shot.refs) ? shot.refs : []
  if (modality !== "ref_video" && modality !== "v2v") return refs
  return refs.filter((id) => !/^scene/i.test(String(id)))
}

function stripI2vNoise(text, modality) {
  if (modality !== "i2v") return text
  return String(text || "").replace(I2V_STATIC_NOISE, "").replace(/\s{2,}/g, " ").trim()
}

function mapAssetPlaceholders(text, mapping = {}) {
  let value = String(text || "")
  for (const [placeholder, label] of Object.entries(mapping)) {
    value = value.replaceAll(placeholder, label)
  }
  return value
}

export function compileShotPrompt(shot, {
  vendor = "hailuo",
  modality = "t2v",
  audioMode = "native_sync",
  catalog,
  aspect = "9:16",
} = {}) {
  const capability = capabilityFor(vendor, catalog)
  const warnings = []
  const errors = []
  const transformed = []
  const dropped = []
  const mode = normalizeModality(modality) || "t2v"
  const lang = capability?.lang === "en" ? "en" : "zh"
  const duration = Number(shot?.duration_sec) || capability?.max_duration_sec || 5
  const actions = actionsOf(shot)
  const intents = deriveIntents(shot)
  const durationExceeded = Boolean(capability?.max_duration_sec && duration > capability.max_duration_sec)
  if (!capability) {
    return {
      compilation_id: `CMP_${vendor}_${shot?.shot_id || "unknown"}`,
      source_prompt_id: shot?.prompt_id || shot?.shot_id || "",
      vendor_id: vendor,
      model_id: vendor,
      status: "failed",
      compiled_prompt: "",
      compiled_parameters: {},
      preserved_intents: [],
      transformed_fields: [],
      dropped_fields: [],
      warnings: [],
      errors: [`未知厂商 ${vendor}，不能默认支持`],
      negative_prompt: "",
      duration_sec: duration,
      modality: mode,
    }
  }
  if (capability.unknown) errors.push(`${vendor} 能力未知，禁止默认支持`)
  if (!capability.supported_modalities.includes(mode)) {
    errors.push(`${vendor} 不支持模态 ${mode}`)
  }
  if (durationExceeded) {
    errors.push(`${vendor} 单镜时长超限：${duration}秒，最多${capability.max_duration_sec}秒，超出${duration - capability.max_duration_sec}秒`)
    transformed.push({ field: "duration_sec", from: duration, to: null, reason: "禁止静默截短；拆成两镜、换模型或缩短动作" })
  }
  if (actions.length > capability.max_actions) {
    warnings.push(`${vendor} 单镜最多 ${capability.max_actions} 个动作`)
  }
  if (audioMode === "native_sync" && shot?.dialogue && !capability.supports_audio) {
    dropped.push("native_audio")
    warnings.push(`${vendor} 不支持原生音频，对白仅保留为后期参考`)
  }
  const refs = filterEmptySceneRefs(shot, mode)
  if (refs.length > capability.max_reference_images) {
    errors.push(`${vendor} 最多 ${capability.max_reference_images} 张参考图`)
  }
  const explicitIds = [...(shot?.character_ids || []), ...(shot?.prop_ids || []), shot?.scene_id].filter(Boolean)
  const mapping = {}
  refs.forEach((id, index) => { mapping[`@${id}`] = `图${index + 1}` })
  const actionText = stripI2vNoise(actions.join(lang === "en" ? ", " : "，"), mode)
  if (durationExceeded) {
    return {
      compilation_id: `CMP_${createHash("sha1").update(`${vendor}:${mode}:${shot?.shot_id || ""}:duration-failed:${duration}`).digest("hex").slice(0, 10)}`,
      source_prompt_id: shot?.prompt_id || shot?.shot_id || "",
      shot_id: shot?.shot_id || shot?.id || "",
      vendor_id: vendor,
      vendor,
      model_id: capability.model_id,
      status: "failed",
      compiled_prompt: "",
      prompt: "",
      compiled_parameters: { aspect, modality: mode },
      duration_sec: duration,
      modality: mode,
      negative_prompt: capability.negative_field ? capability.negative : "",
      preserved_intents: [],
      missing_intents: ["duration_sec"],
      transformed_fields: transformed,
      dropped_fields: dropped,
      warnings,
      errors,
      remedies: ["拆成两镜", "换模型", "缩短动作"],
      retry_required: true,
    }
  }
  const bodyParts = [
    shot?.global_env_lock,
    shot?.source_prompt || shot?.prompt || "",
    intents.camera,
    explicitIds.length ? `参考资产 ${explicitIds.map((id) => `@${id}`).join(" ")}` : (refs.length ? `参考资产 ${refs.map((id) => mapping[`@${id}`]).join(" ")}` : ""),
    actionText,
    intents.performance,
    typeof intents.start_state === "string" ? intents.start_state : JSON.stringify(intents.start_state || ""),
    typeof intents.end_state === "string" ? intents.end_state : JSON.stringify(intents.end_state || ""),
    audioMode === "native_sync" && shot?.dialogue && capability.supports_audio
      ? (lang === "en" ? `the character says "${shot.dialogue}"` : `人物说出「${shot.dialogue}」`)
      : (lang === "en" ? "mouth closed, no dialogue" : "人物闭口，无对白"),
  ].filter(Boolean)
  const purity = PURITY[lang]
  const limit = Number(capability.prompt_limits?.[mode] || capability.prompt_limits?.t2v || 800)
  const reserved = measure(purity, lang) + 8
  const clipped = clipMiddle(joinParts(bodyParts, lang), limit, lang, reserved)
  const compiledPrompt = mapAssetPlaceholders(`${clipped.text}${lang === "en" ? ", " : "。"}${purity}`, mapping)
  if (clipped.truncated) warnings.push(lang === "en" ? `truncated to ${limit} words, purity lock kept` : `已按厂商上限截中间描述，纯净度尾句保留`)
  const requiredIntentKeys = ["action", "start_state", "end_state", "camera", "performance", "props"]
  const requiredIntents = Object.fromEntries(Object.entries(intents).filter(([key]) => requiredIntentKeys.includes(key)))
  const missingIntents = intentPresent(compiledPrompt, requiredIntents)
  const intentCritical = missingIntents.filter((key) => ["action", "start_state", "end_state", "props", "assets"].includes(key))
  if (intentCritical.length) errors.push(`关键意图丢失：${intentCritical.join("、")}`)
  else if (missingIntents.length) warnings.push(`导演/表演提示字段可能被裁剪：${missingIntents.join("、")}`)
  const status = errors.length ? "failed" : "success"
  return {
    compilation_id: `CMP_${createHash("sha1").update(`${vendor}:${mode}:${shot?.shot_id || ""}:${compiledPrompt}`).digest("hex").slice(0, 10)}`,
    source_prompt_id: shot?.prompt_id || shot?.shot_id || "",
    shot_id: shot?.shot_id || shot?.id || "",
    vendor_id: vendor,
    vendor,
    model_id: capability.model_id,
    status,
    compiled_prompt: compiledPrompt,
    prompt: compiledPrompt,
    compiled_parameters: {
      duration_sec: duration,
      aspect,
      modality: mode,
      native_audio: Boolean(capability.supports_audio && audioMode === "native_sync" && shot?.dialogue),
    },
    duration_sec: duration,
    modality: mode,
    negative_prompt: capability.negative_field ? capability.negative : "",
    preserved_intents: Object.keys(requiredIntents).filter((key) => !missingIntents.includes(key)),
    missing_intents: missingIntents,
    transformed_fields: transformed,
    dropped_fields: dropped,
    warnings,
    errors,
    remedies: errors.length ? ["拆分镜头", "调整动作", "更换模型", "调整生成模式"] : [],
  }
}

export function compileProjectPrompts(project, vendor = "hailuo", options = {}) {
  const modality = normalizeModality(options.modality) || "t2v"
  return (project?.shots || []).map((shot) => compileShotPrompt(shot, {
    vendor,
    modality,
    audioMode: options.audioMode || project?.storyboard_settings?.audio_mode || "native_sync",
    aspect: options.aspect || project?.storyboard_settings?.aspect_ratio || "9:16",
  }))
}
