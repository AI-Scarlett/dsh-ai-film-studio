/**
 * Deterministic vendor compiler.
 * The model writes one intermediate shot; this module compiles per vendor/modality.
 */

import { createHash } from "node:crypto"
import { capabilityFor, normalizeModality } from "./vendor-capabilities.mjs"
import { mapVendorRequest, preflight } from "./vendor-preflight.mjs"
import { languageProfile } from "./language.mjs"
import { countActions, describeAction, validateShotIR } from "./shot-contract.mjs"
import { measurePrompt, resolveDuration } from "./prompt-measure.mjs"
import { validateActionPhasesByDuration } from "./validate-shot.mjs"

const I2V_STATIC_NOISE = /(全身正面|侧面全身|背面全身|白底无背景|站在画面中央|定妆|四视图|外貌锚点)/g

function words(text) {
  return String(text || "").trim().split(/\s+/).filter(Boolean)
}

function measure(text, counting) {
  return counting === "words" ? words(text).length : String(text || "").length
}

function joinParts(parts, lang, language = languageProfile(lang)) {
  const mark = language?.separator || "。"
  return parts.filter(Boolean).join(mark).replace(/([。.] )\1+/g, "$1").trim()
}

function actionsOf(shot) {
  if (Array.isArray(shot?.actions) && shot.actions.length) return shot.actions.map((item) => typeof item === "string" ? item : describeAction(item)).filter(Boolean)
  return String(shot?.action || "").split(/[；;。]/).map((part) => part.trim()).filter(Boolean)
}

export function checkIntentPreservation(shot, compiledPrompt, assets = {}) {
  const errors = []
  if (!Array.isArray(shot?.actions) || !shot.actions.length) return errors
  const haystack = String(compiledPrompt || "").toLowerCase()
  const labelOf = new Map()
  for (const kind of ["characters", "scenes", "props"]) {
    for (const item of assets?.[kind] || []) {
      const id = String(item?.id || item?.asset_id || "")
      if (id && item?.name) labelOf.set(id, String(item.name))
    }
  }
  const hasToken = (raw) => {
    const text = String(raw || "").trim()
    if (!text) return true
    if (haystack.includes(text.toLowerCase())) return true
    const mapped = labelOf.get(text)
    if (mapped && haystack.includes(mapped.toLowerCase())) return true
    return false
  }
  for (const action of shot.actions) {
    if (!action || typeof action !== "object") continue
    for (const field of ["body_part", "target_position", "source_position", "state_after"]) {
      if (action[field] && !hasToken(action[field])) {
        errors.push(`结构化动作 ${action.action_id || ""} 细节缺失：${field}=${action[field]}`)
      }
    }
    for (const refField of ["actor_id", "target_id"]) {
      if (action[refField] && !hasToken(action[refField])) {
        errors.push(`结构化动作 ${action.action_id || ""} 主体/目标缺失：${refField}=${action[refField]}`)
      }
    }
  }
  return errors
}

function intentText(value) {
  if (Array.isArray(value)) return value.map(intentText).filter(Boolean).join(" ")
  if (value && typeof value === "object") return Object.entries(value).map(([key, child]) => `${key} ${intentText(child)}`).filter(Boolean).join(" ")
  return String(value ?? "").trim()
}

function concreteState(value) {
  const text = intentText(value)
  return Boolean(text) && !/^(待定|未知|同上|无|不详|未提供|[-—]+)$/u.test(text.trim())
}

function purityClause(language, shot) {
  if (!shot?.text_in_frame) return language?.purity || ""
  return language?.code === "zh"
    ? "无额外字幕或水印；只呈现已登记的画面文字"
    : "No extra subtitles or watermark; render only the registered on-screen text exactly."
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
    const text = intentText(value)
    if (!text) continue
    const tokens = text.split(/[\s，,。/@]+/).filter((token) => token.length >= 2)
    const hits = tokens.filter((token) => haystack.includes(String(token).toLowerCase())).length
    const threshold = ["action", "start_state", "end_state"].includes(key) ? 0.75 : 0.5
    const kept = tokens.length > 0 && hits / tokens.length >= threshold
    if (!kept) missing.push(key)
  }
  return missing
}

function validateActionPhases(phases, duration) {
  const errors = []
  if (!Array.isArray(phases) || phases.length === 0) return ["action_phases 缺失"]
  let total = 0
  const ranges = []
  for (const [index, phase] of phases.entries()) {
    const range = String(phase?.t || "").match(/^(\d+(?:\.\d+)?)\s*[-–]\s*(\d+(?:\.\d+)?)s?$/u)
    if (!range) errors.push(`action_phases[${index}].t 缺少有效时间区间`)
    else {
      const start = Number(range[1])
      const end = Number(range[2])
      if (end <= start) errors.push(`action_phases[${index}].t 结束时间必须大于开始时间`)
      if (start < 0 || end > Number(duration)) errors.push(`action_phases[${index}].t 超出镜头时长`)
      ranges.push({ start, end, index })
      total += Math.max(0, end - start)
    }
    const required = [
      ["actor", Boolean(phase?.actor)],
      ["moving_parts", Array.isArray(phase?.moving_parts) && phase.moving_parts.length > 0],
      ["motion", Boolean(phase?.motion)],
      ["amplitude", Boolean(phase?.amplitude)],
      ["speed", Boolean(phase?.speed)],
      ["still_parts", Array.isArray(phase?.still_parts) && phase.still_parts.length > 0],
      ["contact_points", Array.isArray(phase?.contact_points) && phase.contact_points.length > 0],
      ["start_posture", Boolean(phase?.start_posture)],
      ["end_posture", Boolean(phase?.end_posture)],
    ]
    for (const [field, valid] of required) if (!valid) errors.push(`action_phases[${index}].${field} 缺失`)
    if (["seated_on_chair", "standing", "lying"].includes(phase?.start_posture || phase?.end_posture)
      && (!phase?.support || !Array.isArray(phase?.contact_points) || phase.contact_points.length < 2)) {
      errors.push(`action_phases[${index}] 坐/站/躺姿态必须提供 support 和至少两个 contact_points`)
    }
  }
  if (Math.round(total) !== Number(duration)) errors.push(`action_phases 总时长 ${total}s 与 duration_sec ${duration}s 不一致`)
  ranges.sort((left, right) => left.start - right.start)
  for (let index = 0; index < ranges.length; index += 1) {
    if (index === 0 && ranges[index].start !== 0) errors.push("action_phases 必须从 0 秒开始")
    if (index > 0 && Math.abs(ranges[index].start - ranges[index - 1].end) > 0.01) errors.push("action_phases 必须连续，不得重叠或留空档")
    if (index === ranges.length - 1 && ranges[index].end !== Number(duration)) errors.push("action_phases 必须覆盖到镜头结束时间")
  }
  return errors
}

function groundingClauses(shot, errors) {
  const subjects = Array.isArray(shot?.subjects) ? shot.subjects : []
  const clauses = []
  for (const [index, subject] of subjects.entries()) {
    if (!Number.isInteger(subject?.count) || subject.count < 1) continue
    clauses.push(`Exactly ${subject.count} instance${subject.count === 1 ? "" : "s"} of ${subject.asset_id || subject.name || `subject ${index + 1}`} remains visible as specified; no duplicate, clone, or mirror copy.`)
    if (["seated_on_chair", "standing", "lying"].includes(subject?.posture)) {
      if (!subject.support || (subject.contact_points || []).length < 2) {
        errors.push(`${subject.asset_id || subject.name || `subjects[${index}]`}: posture requires support and at least two contact_points`)
      } else {
        clauses.push(`${subject.asset_id || subject.name} is ${subject.posture.replaceAll("_", " ")} with support on ${subject.support}; contact points: ${subject.contact_points.join(", ")}.`)
      }
    }
    if (subject.relative_position) clauses.push(`Position ${subject.asset_id || subject.name}: ${subject.relative_position}.`)
  }
  if (Array.isArray(shot?.framing_must_include) && shot.framing_must_include.length) {
    clauses.push(`Keep these elements inside the frame: ${shot.framing_must_include.join(", ")}.`)
  }
  for (const phase of Array.isArray(shot?.action_phases) ? shot.action_phases : []) {
    if (phase?.contact_points?.length) clauses.push(`During ${phase.t}, maintain physical contact at ${phase.contact_points.join(", ")}.`)
  }
  return clauses
}

function vendorPrompt(capability, shot, { language, actionText, camera, performance, lighting, startState, endState, references, grounding }) {
  const image = String(shot?.image_description || "").trim()
  const phases = (shot?.action_phases || []).map((phase) => `${phase.t}: ${(phase.moving_parts || []).join(", ")} ${phase.motion}; ${phase.speed || ""}; keep ${(phase.still_parts || []).join(", ")} still`).join(language?.separator || "。")
  const template = capability.prompt_template || "standard"
  if (template === "h3_six_section") {
    const subjects = [...new Map((Array.isArray(shot?.subjects) ? shot.subjects : []).map((subject) => [String(subject.asset_id || subject.id || subject.name), subject])).values()]
    const assetKey = (value) => String(value || "").replace(/^@/u, "")
    const subjectDefinitions = subjects.map((subject, index) => {
      const label = `<Subject ${index + 1}>`
      const name = subject.name || subject.label || subject.asset_id || `主体 ${index + 1}`
      const refsForSubject = references.filter((item) => assetKey(item.asset_id) === assetKey(subject.asset_id) || (subject.reference_ids || []).some((id) => assetKey(id) === assetKey(item.asset_id)))
      const identity = refsForSubject.map((item) => `${item.label} defines ${item.role || "reference appearance"}`).join("; ")
      return `${label} is ${name}${identity ? `; ${identity}` : ""}.`
    }).join("\n")
    const instanceLocks = subjects.map((subject, index) => `Exactly ${Number(subject.count) || 1} instance${Number(subject.count) === 1 ? "" : "s"} of <Subject ${index + 1}> appears in the frame at all times; no duplicate, clone, second copy, or mirror image.`).join(" ")
    return [
      `subject_definitions:\n${subjectDefinitions}`,
      `summary: ${actionText}`,
      `retention_analysis: preserve the defined subject identity, outfit, and assigned reference roles. ${instanceLocks}`,
      `detailed_description: ${[image, camera, phases, actionText, performance, lighting, startState, endState, ...grounding].filter(Boolean).join(". ")}`,
      `overall_soundscape: ${shot?.sfx || (shot?.dialogue ? `Dialogue by ${shot?.dialogue_speaker || shot?.speaker || "the listed subject"}: ${shot.dialogue}` : "No dialogue or environmental sound is specified.")}`,
      `non_diegetic_music: ${shot?.music || "none"}`,
    ].join("\n")
  }
  if (template === "sora_cinematics") {
    return [`Cinematography: ${[camera, lighting].filter(Boolean).join(". ")}`, `Actions: ${[image, phases, actionText, startState, endState, ...grounding].filter(Boolean).join(". ")}`, `Dialogue: ${shot?.dialogue ? `\"${shot.dialogue}\"` : "none"}`].join("\n")
  }
  if (template === "runway_motion_only") return [camera, phases, actionText, performance, lighting, startState, endState, ...grounding].filter(Boolean).join(language?.separator || "。")
  if (template === "reference_list") return [`Subject and motion: ${[image, actionText, phases].filter(Boolean).join(". ")}`, `References: ${references.map((item) => `@Image${item.label.match(/\d+/u)?.[0] || ""} ${item.role || item.asset_id}`).join("; ")}`, [camera, performance, lighting, startState, endState, ...grounding].filter(Boolean).join(language?.separator || "。")].filter(Boolean).join("\n")
  if (template === "multi_prompt") return [camera, phases, actionText, performance, lighting, startState, endState, ...grounding].filter(Boolean).join(language?.separator || "。")
  if (template === "keyframe") return [`Keyframe continuity: preserve identity and geometry between the supplied keyframes.`, image, phases, actionText, camera, lighting, startState, endState, ...grounding].filter(Boolean).join(language?.separator || "。")
  if (template === "ingredient") return [`Ingredients: ${references.map((item) => `${item.label}=${item.role || item.asset_id}`).join("; ")}`, image, phases, actionText, camera, lighting, startState, endState, ...grounding].filter(Boolean).join(language?.separator || "。")
  if (template === "timeline") return [`Timeline: ${phases}`, image, actionText, camera, performance, lighting, startState, endState, ...grounding].filter(Boolean).join(language?.separator || "。")
  return [image, camera, phases, actionText, performance, lighting, startState, endState, ...grounding].filter(Boolean).join(language?.separator || "。")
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

function localEnvironmentContext(shot, dropped) {
  const value = shot?.global_env_lock
  if (!value) return ""
  const raw = typeof value === "string" ? value : [value.visual_tone, value.scene, value.location, value.weather, value.lighting].filter(Boolean).join(". ")
  const sentences = String(raw).replace(/^\s*GLOBAL\s*:?\s*/i, "").split(/(?<=[。.!?])\s*/u).map((item) => item.trim()).filter(Boolean)
  const anchors = [shot?.scene_name, shot?.location, shot?.scene_id, shot?.lighting, shot?.image_description].map((item) => String(item || "").toLowerCase()).filter(Boolean)
  const relevant = sentences.filter((sentence) => anchors.some((anchor) => {
    const words = anchor.split(/[\s，,。；;]+/u).filter((word) => word.length >= 2)
    return words.some((word) => sentence.toLowerCase().includes(word))
  }))
  const kept = (relevant.length ? relevant : sentences.slice(0, 2)).slice(0, 2)
  const removed = sentences.filter((sentence) => !kept.includes(sentence))
  if (removed.length) dropped.push({ field: "global_env_lock", reason: "只保留与本镜场景/光线相关的两句，其余全局内容不复制进镜头提示词", omitted_sentences: removed.length })
  return kept.join(" ")
}

export function compileShotPrompt(shot, {
  vendor = "happywan@replicate",
  modality = "t2v",
  audioMode = "native_sync",
  catalog,
  aspect = "9:16",
  assets = {},
} = {}) {
  const capability = capabilityFor(vendor, catalog)
  const warnings = []
  const errors = []
  const transformed = []
  const dropped = []
  const mode = normalizeModality(modality) || "t2v"
  const lang = capability?.lang || ""
  const language = languageProfile(lang)
  if (capability && !language) errors.push(`vendors.json ${vendor} uses unregistered language ${lang || "<empty>"}`)
  const resolvedDur = capability ? resolveDuration(capability, mode, shot?.duration_sec) : { ok: false, special: null, seconds: null }
  const isSpecialDuration = resolvedDur.ok && resolvedDur.special !== null
  const duration = isSpecialDuration ? resolvedDur.special : Number(shot?.duration_sec)
  const actions = actionsOf(shot)
  const actionCount = countActions(shot)
  const intents = deriveIntents(shot)
  const durationExceeded = !isSpecialDuration && Number.isFinite(duration) && Boolean(capability?.max_duration_sec && duration > capability.max_duration_sec)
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
  if (actionCount > capability.max_actions) {
    errors.push(`${vendor} 单镜动作数 ${actionCount} 超过上限 ${capability.max_actions}，须拆镜`)
  }
  const shotContract = validateShotIR(shot, { durationSec: isSpecialDuration ? undefined : duration, maxActions: capability.max_actions })
  errors.push(...shotContract.errors.map((message) => `${shot?.shot_id || "shot"}: ${message}`))
  if (!isSpecialDuration && (!Number.isInteger(duration) || duration <= 0)) errors.push("duration_sec must be an explicit positive integer; do not infer a default")
  if (audioMode === "native_sync" && shot?.dialogue && !capability.supports_audio) {
    dropped.push("native_audio")
    errors.push(`${vendor} 不支持原生音频；改用支持音频的模型或拆分后期配音`)
  }
  const refs = filterEmptySceneRefs(shot, mode)
  if (refs.length > capability.max_reference_images) {
    errors.push(`${vendor} 最多 ${capability.max_reference_images} 张参考图`)
  }
  if (!concreteState(shot?.start_state)) errors.push(`${shot?.shot_id || "shot"}: start_state 缺失或含糊，须回环节 4 补齐`)
  if (!concreteState(shot?.end_state)) errors.push(`${shot?.shot_id || "shot"}: end_state 缺失或含糊，须回环节 4 补齐`)
  if (!Array.isArray(shot?.subjects) || shot.subjects.length === 0) errors.push("subjects 缺失；至少提供本镜主体与实例数量")
  const mapping = {}
  const referenceAssets = Array.isArray(shot?.reference_images) ? shot.reference_images : Array.isArray(shot?.reference_assets) ? shot.reference_assets : refs.map((assetId) => {
    const found = ["characters", "scenes", "props"].flatMap((key) => assets?.[key] || []).find((item) => String(item.id || item.asset_id) === String(assetId))
    return found ? { ...found, asset_id: assetId } : { asset_id: assetId }
  })
  const labeledReferenceAssets = referenceAssets.map((item, index) => {
    const label = capability.prompt_template === "multi_prompt"
      ? `Element ${index + 1}`
      : language?.referenceLabel(index + 1) || `Picture ${index + 1}`
    mapping[`@${item.asset_id || item.id}`] = label
    return { ...item, label }
  })
  const actionText = stripI2vNoise(actions.join(language?.listSeparator || "，"), mode)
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
      negative_prompt: capability.negative_field ? capability.negative_text : "",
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
  const referenceRecords = labeledReferenceAssets.map((item, index) => ({
    label: capability.prompt_template === "h3_six_section" ? `<Picture ${index + 1}>` : language?.referenceLabel(index + 1) || `Picture ${index + 1}`,
    asset_id: item.asset_id || item.id || "",
    file: item.file || item.path || item.url || "",
    url: item.url || "",
    url_verified: item.url_verified === true,
    role: item.role || item.reference_role || "",
    sha256: item.sha256 || item.hash || "",
    format: item.format || "",
    size_mb: item.size_mb,
    duration_sec: item.duration_sec,
    asset_type: item.asset_type || "",
  }))
  if (refs.length && referenceRecords.some((item) => !item.file)) errors.push("参考资产缺少可提交的真实文件或可访问 URL")
  const cameraText = [shot?.shot_size, shot?.angle || shot?.camera_angle, shot?.camera || shot?.camera_movement].filter(Boolean).join(language?.listSeparator || ", ")
  const startState = typeof intents.start_state === "string" ? intents.start_state : JSON.stringify(intents.start_state || "")
  const endState = typeof intents.end_state === "string" ? intents.end_state : JSON.stringify(intents.end_state || "")
  const grounding = groundingClauses(shot, errors)
  const environment = localEnvironmentContext(shot, dropped)
  const sourceText = [environment, vendorPrompt(capability, shot, { language, actionText, camera: cameraText, performance: shot?.expression || shot?.performance || "", lighting: shot?.lighting || "", startState, endState, references: referenceRecords, grounding })].filter(Boolean).join(language?.separator || "。")
  const purity = purityClause(language, shot)
  const limit = capability.prompt_limits?.[mode]
  if (!Number.isFinite(Number(limit)) || Number(limit) <= 0) errors.push(`vendor ${vendor} missing prompt_limits.${mode}`)
  const registeredText = shot?.text_in_frame
    ? language?.code === "zh" ? `画面文字仅呈现已登记内容：${String(shot.text_in_frame)}` : `Registered on-screen text: ${String(shot.text_in_frame)}`
    : ""
  const compiledPrompt = mapAssetPlaceholders([sourceText, registeredText, purity].filter(Boolean).join(language?.separator || "。"), mapping)
  const promptMeasure = measurePrompt(compiledPrompt, capability.prompt_counting || "characters")
  if (promptMeasure.unknown) errors.push(`vendor ${vendor} prompt_counting ${promptMeasure.counting} lacks official tokenizer`)
  else if (Number.isFinite(Number(limit)) && Number(limit) > 0 && promptMeasure.value > Number(limit)) errors.push(`prompt length ${promptMeasure.value} > ${limit} for ${mode}; 禁止截断，须拆镜或精简`)
  if (/@R\d+|\bGLOBAL\b/i.test(sourceText)) errors.push("prompt contains a legacy @Rxx or GLOBAL reference; recompile from asset IDs and shot-local context")
  if (/(硬切|叠化|淡入淡出|闪回|蒙太奇|分屏|时间跳跃)/u.test(sourceText)) errors.push("prompt contains a transition instruction; transitions belong in the edit plan, not a single-shot prompt")
  if (/(认真写字|伤心地走开|激烈打斗|优雅地|迅速地)/u.test(String(shot?.action || ""))) errors.push("action is expressed as emotion or degree; provide body part, direction, contact and landing state")
  if (/字幕浮现|片尾字幕|根据真实事件改编/u.test(sourceText) && !String(shot?.text_in_frame || "").trim()) errors.push("on-screen text requires a registered text_in_frame field")
  errors.push(...validateActionPhasesByDuration(shot?.action_phases, duration, shot, { isSpecialDuration }))
  if (Array.isArray(shot?.subjects) && shot.subjects.some((subject) => !Number.isInteger(subject?.count) || subject.count < 1)) errors.push("subjects[].count must be an integer >= 1")
  if ((shot?.subjects || []).some((subject) => ["seated_on_chair", "standing", "lying"].includes(subject?.posture) && (!subject.support || (subject.contact_points || []).length < 2))) errors.push("posture requires support and at least two contact_points")
  const declaredSubjects = Array.isArray(shot?.subjects) ? shot.subjects : []
  const dialogueSpeaker = String(shot?.dialogue_speaker || shot?.speaker || shot?.dialogue?.speaker || "").trim()
  if (shot?.dialogue && (!dialogueSpeaker || !declaredSubjects.some((subject) => [subject.asset_id, subject.id, subject.name, subject.label].some((value) => String(value || "").trim() === dialogueSpeaker)))) {
    errors.push("dialogue speaker must match a declared subjects[] entry")
  }
  const requiredIntentKeys = ["action", "start_state", "end_state", "camera", "performance", "props"]
  const requiredIntents = Object.fromEntries(Object.entries(intents).filter(([key]) => requiredIntentKeys.includes(key)))
  const missingIntents = intentPresent(compiledPrompt, requiredIntents)
  const intentCritical = missingIntents.filter((key) => ["action", "start_state", "end_state", "props"].includes(key))
  if (intentCritical.length) errors.push(`关键意图丢失：${intentCritical.join("、")}`)
  else if (missingIntents.length) warnings.push(`导演/表演提示字段可能被裁剪：${missingIntents.join("、")}`)
  const requestValues = {
    mode,
    duration_sec: duration,
    resolution: shot?.resolution || capability.resolutions?.[0] || "",
    aspect_ratio: aspect,
    prompt: capability.prompt_template === "multi_prompt" && mode === "multi_shot" ? "" : compiledPrompt,
    negative_prompt: capability.negative_field ? [...new Set([capability.negative_text, shot?.negative_prompt].filter(Boolean).flatMap((value) => String(value).split(/[,，]/u).map((part) => part.trim()).filter(Boolean)))].join(", ") : "",
    seed: shot?.seed,
    task_type: shot?.task_type,
    prompt_extend: shot?.prompt_extend,
    cfg_scale: shot?.cfg_scale,
    ingredients_mode: shot?.ingredients_mode,
    reference_images: referenceRecords,
    reference_videos: (shot?.reference_videos || []).map((item) => typeof item === "string" ? { file: item } : item),
    reference_audios: (shot?.reference_audios || []).map((item) => typeof item === "string" ? { file: item } : item),
    // Keep the generated keyframes in the review and delivery package. Only
    // send them as vendor request parameters in explicit start/end mode.
    first_frame_image: mode === "start_end" ? shot?.first_frame_image : undefined,
    last_frame_image: mode === "start_end" ? shot?.last_frame_image : undefined,
    boundary_frames: shot?.boundary_frames,
    multi_prompt: capability.prompt_template === "multi_prompt" && mode === "multi_shot"
      ? [{ prompt: compiledPrompt, duration_sec: duration }]
      : undefined,
  }
  const preflightResult = preflight(capability, requestValues)
  errors.push(...preflightResult.errors)
  const mapFile = (item) => typeof item === "string" ? item : (item?.url || item?.file || item?.path || "")
  const compiledRequest = mapVendorRequest(capability, {
    ...requestValues,
    reference_images: requestValues.reference_images.map(mapFile),
    reference_videos: requestValues.reference_videos.map(mapFile),
    reference_audios: requestValues.reference_audios.map(mapFile),
    first_frame_image: mapFile(requestValues.first_frame_image),
    last_frame_image: mapFile(requestValues.last_frame_image),
  })
  for (const field of capability.required_request_fields || []) {
    if (compiledRequest[field] === undefined || compiledRequest[field] === null || compiledRequest[field] === "") errors.push(`request missing required field ${field}`)
  }
  for (const field of capability.required_request_sources || []) {
    const source = field === "duration" ? "duration_sec" : field
    if (requestValues[source] === undefined || requestValues[source] === null || requestValues[source] === "") errors.push(`request input missing required field ${source}`)
  }
  const status = errors.length ? "failed" : "success"
  const deliverablePrompt = status === "success" ? compiledPrompt : ""
  const deliverableRequest = status === "success" ? compiledRequest : {}
  const request = status === "success" ? { model: capability.model_id, ...deliverableRequest } : {}
  return {
    compilation_id: `CMP_${createHash("sha1").update(`${vendor}:${mode}:${shot?.shot_id || ""}:${compiledPrompt}`).digest("hex").slice(0, 10)}`,
    source_prompt_id: shot?.prompt_id || shot?.shot_id || "",
    shot_id: shot?.shot_id || shot?.id || "",
    vendor_id: vendor,
    vendor,
    model_id: capability.model_id,
    status,
    compiled_prompt: deliverablePrompt,
    prompt: deliverablePrompt,
    compiled_parameters: {
      ...deliverableRequest,
      mode,
      native_audio: Boolean(capability.supports_audio && audioMode === "native_sync" && shot?.dialogue),
      modality: mode,
    },
    duration_sec: duration,
    modality: mode,
    negative_prompt: requestValues.negative_prompt,
    request,
    asset_manifest: status === "success" ? [
      ...referenceRecords.map((item) => ({ label: item.label, asset_id: item.asset_id, file: item.file, role: item.role, sha256: item.sha256 })),
      ...(shot?.first_frame_image ? [{ label: "First frame", asset_id: shot.shot_id || shot.id || "", file: typeof shot.first_frame_image === "string" ? shot.first_frame_image : shot.first_frame_image.file, role: "start_frame", sha256: shot.first_frame_sha256 || "" }] : []),
      ...(shot?.last_frame_image ? [{ label: "Last frame", asset_id: shot.shot_id || shot.id || "", file: typeof shot.last_frame_image === "string" ? shot.last_frame_image : shot.last_frame_image.file, role: "end_frame", sha256: shot.last_frame_sha256 || "" }] : []),
    ] : [],
    preflight: { ...preflightResult, ok: errors.length === 0, status: errors.length ? "failed" : "success", errors: [...new Set(errors)] },
    shot_contract: shotContract,
    prompt_measure: promptMeasure,
    preserved_intents: Object.keys(requiredIntents).filter((key) => !missingIntents.includes(key)),
    missing_intents: missingIntents,
    transformed_fields: transformed,
    dropped_fields: dropped,
    warnings,
    errors,
    remedies: errors.length ? ["拆分镜头", "调整动作", "更换模型", "调整生成模式"] : [],
  }
}

export function compileProjectPrompts(project, vendor = "happywan@replicate", options = {}) {
  const modality = normalizeModality(options.modality) || "t2v"
  return (project?.shots || []).map((source) => {
    const nested = source?.parameters?.storyboard && typeof source.parameters.storyboard === "object"
      ? source.parameters.storyboard
      : {}
    const shot = {
      ...source,
      ...Object.fromEntries(Object.entries(nested).filter(([, value]) => value !== undefined)),
      shot_id: source?.shot_id || source?.id || nested.shot_id,
      duration_sec: source?.duration_sec ?? source?.duration_seconds ?? nested.duration_sec,
    }
    return compileShotPrompt(shot, {
    vendor,
    modality,
    audioMode: options.audioMode || project?.storyboard_settings?.audio_mode || "native_sync",
    aspect: options.aspect || project?.storyboard_settings?.aspect_ratio || "9:16",
    assets: project?.assets || {},
    })
  })
}
