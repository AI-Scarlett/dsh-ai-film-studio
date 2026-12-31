import {nativeTurnConflict,resolveAudioMode} from './audio-policy.mjs'
import { createHash } from "node:crypto"
import { isSimplifiedStateShot, resolveShotType, validateCameraMotion } from "./shot-contract.mjs"
import { validateStateTransition } from "../continuity-state.mjs"

const list = value => Array.isArray(value) ? value : []
const dict = value => value && typeof value === "object" && !Array.isArray(value)
const text = value => Array.isArray(value) ? value.map(text).join(" ") : dict(value) ? Object.values(value).map(text).join(" ") : String(value ?? "").trim()
const fingerprint = value => createHash("sha256").update(String(value || "")).digest("hex")

function finding(blockers, type, field, message, repair, evidence = null) {
  blockers.push({ type, field, message, repair_instruction: repair, evidence })
}

function entityState(state, collection, ids, allowRoot = false) {
  const table = dict(state?.[collection]) ? state[collection] : {}
  for (const id of ids.filter(Boolean)) {
    const row = Object.entries(table).find(([key, value]) => key === id || value?.id === id || value?.asset_id === id)?.[1]
    if (row) return row
  }
  return allowRoot ? state : null
}

function hasStateField(row, keys) {
  return Boolean(row && keys.some(key => Object.hasOwn(row, key)
    && (typeof row[key] !== "string" || row[key].trim() !== "")
    && row[key] !== null && row[key] !== undefined))
}

function hasExplicitSpatialState(state, shot) {
  if (!dict(state)) return false
  if (isSimplifiedStateShot(shot)) {
    return Object.keys(state).length > 0
  }
  const subjects = list(shot.subjects).filter(s=>dict(s) && !['environment','object','prop','vehicle','voice'].includes(s.kind))
  if (subjects.length) {
    for (const [index, subject] of subjects.entries()) {
      const id = String(subject.asset_id || subject.character_id || subject.id || subject.name || "")
      const row = entityState(state, "characters", [id, subject.name, subject.character_id], subjects.length === 1 && index === 0)
      if (!hasStateField(row, ["position_facing", "position", "location"])
        || !hasStateField(row, ["posture", "pose"])
        || !Array.isArray(row.held_props)) return false
    }
  } else if (!hasStateField(state, ["position_facing", "position", "location"])
    || !hasStateField(state, ["posture", "pose"]) || !Array.isArray(state.held_props)) return false
  const props = [...new Set([
    ...list(shot.prop_ids).map(String),
    ...list(shot.props).map(prop => String(prop?.prop_id || prop?.asset_id || prop?.id || "")),
  ].filter(Boolean))]
  for (const id of props) {
    const row = entityState(state, "props", [id])
    if (!row || !Object.hasOwn(row, "holder") || !hasStateField(row, ["position", "location"])
      || !hasStateField(row, ["state", "object_state", "condition"])) return false
  }
  return true
}

/**
 * 10-dimension evidence-backed prompt quality & model execution feasibility audit.
 * Separates Prompt Quality from Execution Feasibility while keeping hard blockers.
 */
export function auditPromptExecutability(compiled = {}, shot = {}) {
  const prompt = String(compiled.compiled_prompt || compiled.prompt || "")
  const blockers = []
  const warnings = []
  const humanReviewItems = []
  const exemptions = list(shot.audit_exemptions).filter(dict)
  const repairs = []
  const dimensions = []
  const shotType = resolveShotType(shot)
  const simplified = shotType.simplified_state === true
  const addDimension = (name, score, weight, note = "", evidence = null, category = "prompt_quality") => {
    const bounded = Math.max(0, Math.min(100, Number(score) || 0))
    dimensions.push({ name, score: bounded, weight, note, evidence, category })
  }
  const subjects = list(shot.subjects).filter(dict)
  const actions = list(shot.actions).filter(dict)
  const phases = list(shot.action_phases).filter(dict)
  const duration = Number(shot.duration_sec)

  // 1. Subject clarity
  if (!subjects.length) {
    finding(blockers, "SUBJECT_UNDEFINED", "subjects", "没有定义可识别的画面主体。", "补全主体 ID、名称、数量、外观和站位。", "subjects=[]")
    repairs.push("补全主体 ID、名称、数量、外观和站位")
    addDimension("subject_clarity", 0, 12, "主体缺失", "subjects=[]")
  } else {
    const invalid = subjects.filter(item => !text(item.name) || !Number.isInteger(Number(item.count)) || Number(item.count) < 1)
    if (invalid.length) {
      finding(blockers, "SUBJECT_IDENTITY_INCOMPLETE", "subjects", "主体名称、身份或出现数量不完整。", "为每个主体补齐名称、身份和整数数量。", JSON.stringify(invalid))
      repairs.push("为每个主体补齐名称、身份和整数数量")
    }
    addDimension("subject_clarity", invalid.length ? 35 : 100, 12, invalid.length ? "主体定义不完整" : "主体数量与身份已结构化", subjects.map(s => s.name || s.asset_id).join(","))
  }

  // 2. Visible action
  const actionText = text([shot.action, shot.image_description, actions, phases, shot.environment_motion])
  if (!actions.length && !actionText) {
    finding(blockers, "ACTION_NOT_VISIBLE", "actions", "没有可由镜头直接观察的动作。", "补充主体、身体部位、方向、接触点和动作落点；静景要写明环境动态。", "actions=[]")
    repairs.push("补充可观察动作，或为静景补充环境动态")
    addDimension("visible_action", 0, 12, "动作缺失", "actions=[]")
  } else {
    const observed = actions.some(action => text(action.verb || action.motion) && text(action.actor_id || action.actor))
    const visual = observed || /风|雨|雪|雾|烟|火|水面|树叶|布料|光线|environment|wind|rain|snow|smoke|water|leaves|light/i.test(actionText)
    if (!visual) {
      finding(blockers, "ACTION_NOT_OBSERVABLE", "actions", "动作只有情绪或概括性词语，缺少可拍摄的身体运动或环境变化。", "写清动作主体、身体部位、方向、轨迹、接触和落点。", actionText.slice(0, 120))
      repairs.push("写清动作主体、身体部位、方向、轨迹、接触和落点")
    }
    addDimension("visible_action", visual ? 100 : 30, 12, visual ? "存在可观察动作" : "动作可视性不足", actionText.slice(0, 120))
  }

  // 3. Physical executability
  const handoff = dict(shot.handoff) ? shot.handoff : null
  const endState = shot.end_state
  const handoffBroken = handoff && (!handoff.final_holder || handoff.final_holder !== handoff.receiver ||
    dict(endState) && dict(endState.props) && dict(endState.props[handoff.object_id]) && endState.props[handoff.object_id].holder !== handoff.receiver)
  const hasContact = actions.some(action => text(action.contact || action.contact_points)) || phases.some(phase => list(phase.contact_points).length)
  if (handoffBroken || (handoff && !hasContact)) {
    finding(blockers, "ACTION_RESULT_MISSING", "action_phases", "交接动作缺少接触过程或明确的最终持有人。", "补充双方接触、共同持有、交出方松手和最终持有人。", JSON.stringify(handoff))
    repairs.push("补充双方接触、交出方松手和最终持有人")
  }
  const transition = simplified ? { ok: true, issues: [] } : validateStateTransition(shot)
  for (const issue of transition.issues) {
    finding(blockers, issue.code || "STATE_TRANSITION_UNEXPLAINED", issue.field || "start_state/end_state",
      issue.message, "补充能解释该状态变化的主体动作、接触关系、明确结果，或为对应实体和字段填写有理由的例外。", `${issue.before} -> ${issue.after}`)
    repairs.push("补齐镜头内状态变化的动作过程或逐实体例外")
  }
  const physicalScore = handoff
    ? handoffBroken || !hasContact || !transition.ok ? 20 : 100
    : transition.ok ? (actions.length || simplified ? 90 : 50) : 20
  addDimension("physical_executability", physicalScore, 12, handoff ? "检查道具交接" : simplified ? "空镜/特写简化物理校验通过" : "结构化动作可用", transition.ok ? "ok" : transition.issues.map(i => i.field).join(","))

  // 4. Time feasibility (both prompt quality & execution feasibility)
  const isSpecialDuration = shot.duration_sec === -1 || shot.duration_sec === "auto"
  if (!isSpecialDuration && (!Number.isFinite(duration) || duration <= 0)) {
    finding(blockers, "DURATION_INVALID", "duration_sec", "镜头时长不是正数。", "设定明确的镜头时长并与动作时间轴一致。", String(shot.duration_sec))
    repairs.push("设定明确的镜头时长并与动作时间轴一致")
    addDimension("time_feasibility", 0, 10, "时长无效", String(shot.duration_sec), "execution_feasibility")
  } else {
    const ranges = phases.map(phase => String(phase.t || "").match(/^(\d+(?:\.\d+)?)\s*[-–]\s*(\d+(?:\.\d+)?)s?$/u)).filter(Boolean)
    const exceeds = !isSpecialDuration && ranges.some(range => Number(range[2]) > duration)
    if (exceeds) {
      finding(blockers, "ACTION_EXCEEDS_DURATION", "action_phases", "动作时间轴超出镜头时长。", "缩短动作时间或拆成多个镜头。", phases.map(p => p.t).join(","))
      repairs.push("缩短动作时间或拆成多个镜头")
    }
    addDimension("time_feasibility", exceeds ? 20 : 100, 10, exceeds ? "动作超时" : "动作时长在镜头范围内", `${shot.duration_sec}s`, "execution_feasibility")
  }

  // 5. Spatial clarity
  const start = shot.start_state
  const end = shot.end_state
  const spaceReady = hasExplicitSpatialState(start, shot) && hasExplicitSpatialState(end, shot)
  if (!spaceReady) {
    finding(blockers, "SPACE_STATE_INCOMPLETE", "start_state/end_state", "人物或道具的起始、结束空间状态不完整。", "补齐站位、朝向、姿态和持物，并说明变化后的关系。", JSON.stringify({ has_start: Boolean(start), has_end: Boolean(end) }))
    repairs.push("补齐起止站位、朝向、姿态和持物")
  }
  addDimension("spatial_clarity", spaceReady ? 100 : 25, 10, spaceReady ? "起止状态清楚" : "状态或空间关系缺失", shotType.id)

  // 6. Camera executability
  const cameraErrors = validateCameraMotion(shot)
  for (const message of cameraErrors) finding(blockers, "CAMERA_CONFLICT", "camera_motion", message, "保留一个主运镜，最多增加一个有明确关系的次运镜。", JSON.stringify(shot.camera_motion || shot.camera))
  if (cameraErrors.length) repairs.push("修正互斥运镜，明确主运镜与次运镜关系")
  addDimension("camera_executability", cameraErrors.length ? 20 : 100, 8, cameraErrors.join("；") || "摄影指令无冲突", shot.camera_motion?.primary || shot.camera || "", "execution_feasibility")

  // 7. Continuity & asset consistency
  const hasEventOrPurpose = Boolean(text(shot.event_id || shot.event_ids || shot.narrative_purpose || shot.beat_id))
  const assetRefsOk = !list(compiled.errors).some(err => /未登记|参考图|reference/i.test(text(err)))
  if (!hasEventOrPurpose) {
    humanReviewItems.push({ type: "TRACEABILITY_REVIEW", field: "event_id/beat_id", message: "镜头缺少 event_id 或 beat_id 追溯链接，请人工确认叙事归属。" })
  }
  const continuityScore = (transition.ok ? 60 : 10) + (assetRefsOk ? 30 : 0) + (hasEventOrPurpose ? 10 : 0)
  addDimension("continuity_consistency", continuityScore, 8, assetRefsOk ? "状态与资产引用一致" : "资产引用存在异常", hasEventOrPurpose ? text(shot.event_id || shot.beat_id) : "unlinked")

  // 8. Audio & dialogue feasibility
  const dialogueText = text(shot.dialogue?.line ?? shot.dialogue?.text ?? shot.dialogue) || (typeof shot.voice_over === 'string' ? shot.voice_over : '')
  const issue=resolveAudioMode(shot,compiled.vendor_id,compiled.audio_mode)==='native_sync' && nativeTurnConflict(shot)
  if(issue)finding(blockers,'DIALOGUE_TURNS_CONFLICT','dialogue',issue,'逐句保留发言人和画内外，拆分后重新编译')
  const audioError = issue || list(compiled.errors).some(err => /音频|台词|音色|对白|audio/i.test(text(err)))
  if (dialogueText && !text(shot.dialogue_speaker || shot.dialogue?.speaker || shot.speaker)) {
    humanReviewItems.push({ type: "DIALOGUE_SPEAKER_CHECK", field: "dialogue_speaker", message: "存在台词但未标注说话人，请人工核对声音归属。" })
  }
  addDimension("audio_dialogue_feasibility", audioError ? 25 : 100, 6, audioError ? "声音或对白存在冲突" : dialogueText ? "对白与音频配置可行" : "无对白冲突", dialogueText ? dialogueText.slice(0, 40) : "silent", "execution_feasibility")

  // 9. Model compatibility (Execution Feasibility core)
  const compileErrors = list(compiled.errors).map(text).filter(Boolean)
  const preflightErrors = list(compiled.preflight?.errors).map(text).filter(Boolean)
  const modelOk = compiled.status === "success" && !preflightErrors.length && !compileErrors.length
  if (!modelOk) {
    const reasons = [...new Set([...compileErrors, ...preflightErrors])]
    finding(blockers, "MODEL_INCOMPATIBLE", "vendor_profile", reasons.join("；") || "当前模型编译未通过。", "更换兼容模型，或按模型要求调整模态、提示词和输入素材。", reasons.join("；"))
    repairs.push("更换兼容模型或按其能力限制修正输入")
  }
  addDimension("model_compatibility", modelOk ? 100 : 0, 10, modelOk ? "编译和模型预检通过" : "编译或模型预检失败", compiled.vendor_id || compiled.vendor || "", "execution_feasibility")

  // 10. Intent fidelity
  const preserved = list(compiled.preserved_intents)
  const missing = list(compiled.structured_review?.missing)
  if (!prompt.trim() || missing.length) {
    finding(blockers, "INTENT_NOT_PRESERVED", "compiled_prompt", !prompt.trim() ? "最终提示词为空。" : "最终提示词丢失一个或多个关键镜头意图。", "按缺失意图恢复动作结果、表演情绪和镜头信息，再重新编译。", missing.join(","))
    repairs.push("按缺失意图恢复情节、动作结果和情绪重点")
  }
  addDimension("intent_fidelity", prompt.trim() && !missing.length ? 100 : 30, 12, missing.length ? "关键意图未完整保留" : preserved.length ? "编译器已核对意图保留" : "提示词已输出", preserved.join(","))

  for (const warning of list(compiled.warnings)) if (text(warning)) warnings.push({ type: "COMPILER_WARNING", message: text(warning) })
  if (shot.ai_mode === "start_end" || compiled.modality === "start_end") {
    humanReviewItems.push({ type: "KEYFRAME_PAIR_VISUAL_CHECK", field: "first_frame_image/last_frame_image", message: "首尾帧视觉一致性（人物、服装、光影）需人工并排复核。" })
  }

  const weightedAvg = (items) => {
    const totalWeight = items.reduce((sum, item) => sum + item.weight, 0)
    return totalWeight ? Math.round(items.reduce((sum, item) => sum + item.score * item.weight, 0) / totalWeight) : 0
  }
  const score = issue?Math.min(74,weightedAvg(dimensions)):weightedAvg(dimensions)
  const promptQualityScore = weightedAvg(dimensions.filter((d) => d.category === "prompt_quality"))
  const executionFeasibilityScore = weightedAvg(dimensions.filter((d) => d.category === "execution_feasibility"))
  const promptFingerprint = fingerprint(prompt)

  const audit = {
    schema_version: 1,
    shot_id: String(compiled.shot_id || shot.shot_id || shot.id || ""),
    shot_type: shotType.id,
    source_version: compiled.source_version ?? shot.source_version ?? null,
    vendor_profile: String(compiled.vendor_id || compiled.vendor || ""),
    prompt_fingerprint: promptFingerprint,
    executable: blockers.length === 0 && score >= 75,
    score,
    prompt_quality_score: promptQualityScore,
    execution_feasibility_score: executionFeasibilityScore,
    dimensions,
    blockers,
    warnings,
    human_review_items: humanReviewItems,
    exemptions,
    repair_instructions: [...new Set(repairs)],
    checked_at: new Date().toISOString(),
  }
  return audit
}

export function isCurrentExecutabilityAudit(compiled = {}) {
  const audit = compiled.executability_audit
  if (!audit || audit.schema_version !== 1 || audit.shot_id !== String(compiled.shot_id || "")) return false
  if (audit.source_version !== (compiled.source_version ?? null)) return false
  if (audit.vendor_profile !== String(compiled.vendor_id || compiled.vendor || "")) return false
  return audit.prompt_fingerprint === fingerprint(compiled.compiled_prompt || compiled.prompt || "")
}
