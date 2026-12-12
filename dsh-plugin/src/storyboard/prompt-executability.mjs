import { createHash } from "node:crypto"
import { validateCameraMotion } from "./shot-contract.mjs"
import { validateStateTransition } from "../continuity-state.mjs"

const list = value => Array.isArray(value) ? value : []
const dict = value => value && typeof value === "object" && !Array.isArray(value)
const text = value => Array.isArray(value) ? value.map(text).join(" ") : dict(value) ? Object.values(value).map(text).join(" ") : String(value ?? "").trim()
const fingerprint = value => createHash("sha256").update(String(value || "")).digest("hex")

function finding(blockers, type, field, message, repair) {
  blockers.push({ type, field, message, repair_instruction: repair })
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
  const subjects = list(shot.subjects).filter(dict)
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

/** Score the final model-facing prompt while keeping hard failures blocking. */
export function auditPromptExecutability(compiled = {}, shot = {}) {
  const prompt = String(compiled.compiled_prompt || compiled.prompt || "")
  const blockers = []
  const warnings = []
  const repairs = []
  const dimensions = []
  const addDimension = (name, score, weight, note = "") => {
    const bounded = Math.max(0, Math.min(100, Number(score) || 0))
    dimensions.push({ name, score: bounded, weight, note })
  }
  const subjects = list(shot.subjects).filter(dict)
  const actions = list(shot.actions).filter(dict)
  const phases = list(shot.action_phases).filter(dict)
  const duration = Number(shot.duration_sec)

  if (!subjects.length) {
    finding(blockers, "SUBJECT_UNDEFINED", "subjects", "没有定义可识别的画面主体。", "补全主体 ID、名称、数量、外观和站位。")
    repairs.push("补全主体 ID、名称、数量、外观和站位")
    addDimension("subject_clarity", 0, 15, "主体缺失")
  } else {
    const invalid = subjects.filter(item => !text(item.name) || !Number.isInteger(Number(item.count)) || Number(item.count) < 1)
    if (invalid.length) {
      finding(blockers, "SUBJECT_IDENTITY_INCOMPLETE", "subjects", "主体名称、身份或出现数量不完整。", "为每个主体补齐名称、身份和整数数量。")
      repairs.push("为每个主体补齐名称、身份和整数数量")
    }
    addDimension("subject_clarity", invalid.length ? 35 : 100, 15, invalid.length ? "主体定义不完整" : "主体数量与身份已结构化")
  }

  const actionText = text([shot.action, shot.image_description, actions, phases])
  if (!actions.length && !actionText) {
    finding(blockers, "ACTION_NOT_VISIBLE", "actions", "没有可由镜头直接观察的动作。", "补充主体、身体部位、方向、接触点和动作落点；静景要写明环境动态。")
    repairs.push("补充可观察动作，或为静景补充环境动态")
    addDimension("visible_action", 0, 15, "动作缺失")
  } else {
    const observed = actions.some(action => text(action.verb || action.motion) && text(action.actor_id || action.actor))
    const visual = observed || /风|雨|雪|雾|烟|火|水面|树叶|布料|environment|wind|rain|snow|smoke|water|leaves/i.test(actionText)
    if (!visual) {
      finding(blockers, "ACTION_NOT_OBSERVABLE", "actions", "动作只有情绪或概括性词语，缺少可拍摄的身体运动或环境变化。", "写清动作主体、身体部位、方向、轨迹、接触和落点。")
      repairs.push("写清动作主体、身体部位、方向、轨迹、接触和落点")
    }
    addDimension("visible_action", visual ? 100 : 30, 15, visual ? "存在可观察动作" : "动作可视性不足")
  }

  const handoff = dict(shot.handoff) ? shot.handoff : null
  const endState = shot.end_state
  const handoffBroken = handoff && (!handoff.final_holder || handoff.final_holder !== handoff.receiver ||
    dict(endState) && dict(endState.props) && dict(endState.props[handoff.object_id]) && endState.props[handoff.object_id].holder !== handoff.receiver)
  const hasContact = actions.some(action => text(action.contact || action.contact_points)) || phases.some(phase => list(phase.contact_points).length)
  if (handoffBroken || (handoff && !hasContact)) {
    finding(blockers, "ACTION_RESULT_MISSING", "action_phases", "交接动作缺少接触过程或明确的最终持有人。", "补充双方接触、共同持有、交出方松手和最终持有人。")
    repairs.push("补充双方接触、交出方松手和最终持有人")
  }
  const transition = validateStateTransition(shot)
  for (const issue of transition.issues) {
    finding(blockers, issue.code || "STATE_TRANSITION_UNEXPLAINED", issue.field || "start_state/end_state",
      issue.message, "补充能解释该状态变化的主体动作、接触关系、明确结果，或为对应实体和字段填写有理由的例外。")
    repairs.push("补齐镜头内状态变化的动作过程或逐实体例外")
  }
  const physicalScore = handoff
    ? handoffBroken || !hasContact || !transition.ok ? 20 : 100
    : transition.ok ? actions.length ? 85 : 50 : 20
  addDimension("physical_executability", physicalScore, 15, handoff ? "检查道具交接" : "结构化动作可用")

  if (!Number.isFinite(duration) || duration <= 0) {
    finding(blockers, "DURATION_INVALID", "duration_sec", "镜头时长不是正数。", "设定明确的镜头时长并与动作时间轴一致。")
    repairs.push("设定明确的镜头时长并与动作时间轴一致")
    addDimension("time_feasibility", 0, 10, "时长无效")
  } else {
    const ranges = phases.map(phase => String(phase.t || "").match(/^(\d+(?:\.\d+)?)\s*[-–]\s*(\d+(?:\.\d+)?)s?$/u)).filter(Boolean)
    const exceeds = ranges.some(range => Number(range[2]) > duration)
    if (exceeds) {
      finding(blockers, "ACTION_EXCEEDS_DURATION", "action_phases", "动作时间轴超出镜头时长。", "缩短动作时间或拆成多个镜头。")
      repairs.push("缩短动作时间或拆成多个镜头")
    }
    addDimension("time_feasibility", exceeds ? 20 : 100, 10, exceeds ? "动作超时" : "动作时长在镜头范围内")
  }

  const start = shot.start_state
  const end = shot.end_state
  const spaceReady = hasExplicitSpatialState(start, shot) && hasExplicitSpatialState(end, shot)
  if (!spaceReady) {
    finding(blockers, "SPACE_STATE_INCOMPLETE", "start_state/end_state", "人物或道具的起始、结束空间状态不完整。", "补齐站位、朝向、姿态和持物，并说明变化后的关系。")
    repairs.push("补齐起止站位、朝向、姿态和持物")
  }
  addDimension("spatial_clarity", spaceReady ? 100 : 25, 10, spaceReady ? "起止状态清楚" : "状态或空间关系缺失")

  const cameraErrors = validateCameraMotion(shot)
  for (const message of cameraErrors) finding(blockers, "CAMERA_CONFLICT", "camera_motion", message, "保留一个主运镜，最多增加一个有明确关系的次运镜。")
  if (cameraErrors.length) repairs.push("修正互斥运镜，明确主运镜与次运镜关系")
  addDimension("camera_executability", cameraErrors.length ? 20 : 100, 10, cameraErrors.join("；") || "摄影指令无冲突")

  const compileErrors = list(compiled.errors).map(text).filter(Boolean)
  const preflightErrors = list(compiled.preflight?.errors).map(text).filter(Boolean)
  if (compiled.status !== "success" || preflightErrors.length || compileErrors.length) {
    const reasons = [...new Set([...compileErrors, ...preflightErrors])]
    finding(blockers, "MODEL_INCOMPATIBLE", "vendor_profile", reasons.join("；") || "当前模型编译未通过。", "更换兼容模型，或按模型要求调整模态、提示词和输入素材。")
    repairs.push("更换兼容模型或按其能力限制修正输入")
  }
  addDimension("model_compatibility", compiled.status === "success" && !preflightErrors.length && !compileErrors.length ? 100 : 0, 10,
    compiled.status === "success" && !preflightErrors.length && !compileErrors.length ? "编译和模型预检通过" : "编译或模型预检失败")

  const preserved = list(compiled.preserved_intents)
  const missing = list(compiled.structured_review?.missing)
  if (!prompt.trim() || missing.length) {
    finding(blockers, "INTENT_NOT_PRESERVED", "compiled_prompt", !prompt.trim() ? "最终提示词为空。" : "最终提示词丢失一个或多个关键镜头意图。", "按缺失意图恢复动作结果、表演情绪和镜头信息，再重新编译。")
    repairs.push("按缺失意图恢复情节、动作结果和情绪重点")
  }
  addDimension("intent_fidelity", prompt.trim() && !missing.length ? 100 : 30, 15, missing.length ? "关键意图未完整保留" : preserved.length ? "编译器已核对意图保留" : "提示词已输出")

  for (const warning of list(compiled.warnings)) if (text(warning)) warnings.push({ type: "COMPILER_WARNING", message: text(warning) })
  const score = Math.round(dimensions.reduce((sum, item) => sum + item.score * item.weight, 0) / dimensions.reduce((sum, item) => sum + item.weight, 0))
  const promptFingerprint = fingerprint(prompt)
  const audit = {
    schema_version: 1,
    shot_id: String(compiled.shot_id || shot.shot_id || shot.id || ""),
    source_version: compiled.source_version ?? shot.source_version ?? null,
    vendor_profile: String(compiled.vendor_id || compiled.vendor || ""),
    prompt_fingerprint: promptFingerprint,
    executable: blockers.length === 0 && score >= 75,
    score,
    dimensions,
    blockers,
    warnings,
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
