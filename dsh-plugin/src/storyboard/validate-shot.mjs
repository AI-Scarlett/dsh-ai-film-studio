/**
 * Single unified shot validation entry shared by engine.mjs,
 * video-prompt-compiler.mjs, and delivery-gate.mjs.
 */
import { validateIntentSlots } from "./intent-rules.mjs"
import { validateShotIR, countActions } from "./shot-contract.mjs"

export const REQUIRED_DELIVERY_SHOT_FIELDS = Object.freeze([
  "scene_id",
  "shot_id",
  "duration_sec",
  "shot_size",
  "angle",
  "camera",
  "composition",
  "image_description",
  "action",
  "expression",
  "dialogue",
  "sfx",
  "lighting",
  "ai_mode",
])

export function validateActionPhases(phases, duration, { isSpecialDuration = false } = {}) {
  const errors = []
  if (!Array.isArray(phases) || phases.length === 0) return ["action_phases 缺失"]
  let total = 0
  const ranges = []
  for (const [index, phase] of phases.entries()) {
    const range = String(phase?.t || "").match(/^(\d+(?:\.\d+)?)\s*[-–]\s*(\d+(?:\.\d+)?)s?$/u)
    if (!range) {
      errors.push(`action_phases[${index}].t 缺少有效时间区间`)
    } else {
      const start = Number(range[1])
      const end = Number(range[2])
      if (end <= start) errors.push(`action_phases[${index}].t 结束时间必须大于开始时间`)
      if (!isSpecialDuration && Number.isFinite(Number(duration)) && (start < 0 || end > Number(duration))) {
        errors.push(`action_phases[${index}].t 超出镜头时长`)
      }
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
    for (const [field, valid] of required) {
      if (!valid) errors.push(`action_phases[${index}].${field} 缺失`)
    }
    if (["seated_on_chair", "standing", "lying"].includes(phase?.start_posture || phase?.end_posture)
      && (!phase?.support || !Array.isArray(phase?.contact_points) || phase.contact_points.length < 2)) {
      errors.push(`action_phases[${index}] 坐/站/躺姿态必须提供 support 和至少两个 contact_points`)
    }
  }
  if (!isSpecialDuration && Number.isFinite(Number(duration)) && Math.abs(total - Number(duration)) > 0.01) {
    errors.push(`action_phases 总时长 ${total}s 与 duration_sec ${duration}s 不一致`)
  }

  for (let index = 0; index < ranges.length; index += 1) {
    if (index === 0 && ranges[index].start !== 0) errors.push("action_phases 必须从 0 秒开始")
    if (index > 0 && Math.abs(ranges[index].start - ranges[index - 1].end) > 0.01) {
      errors.push("action_phases 必须连续，不得重叠或留空档")
    }
    if (!isSpecialDuration && Number.isFinite(Number(duration)) && index === ranges.length - 1 && ranges[index].end !== Number(duration)) {
      errors.push("action_phases 必须覆盖到镜头结束时间")
    }
  }
  return errors
}

export function timelinePolicyForDuration(durationSec, shot = {}) {
  const duration = Number(durationSec)
  const actions = Array.isArray(shot.actions) ? shot.actions : []
  const subjects = Array.isArray(shot.subjects) ? shot.subjects.filter((subject) => !["environment", "object", "prop", "vehicle", "voice"].includes(subject?.kind)) : []
  const interactive = subjects.length > 1 && actions.some((action) => action && typeof action === "object" && action.actor_id)
  const complex = shot?.action_complexity === "complex" || Boolean(shot.handoff) || actions.length > 1 || interactive
  if (!Number.isFinite(duration) || duration <= 0) return { mode: "optional", minPhases: 0 }
  if (complex) return { mode: "required", minPhases: 2 }
  if (duration <= 3) return { mode: "none", minPhases: 0 }
  if (duration <= 5) return { mode: "optional", minPhases: 0 }
  if (duration >= 8) return { mode: "required", minPhases: 2 }
  return { mode: "required", minPhases: 1 }
}

export function validateActionPhasesByDuration(phases, durationSec, shot = {}, { isSpecialDuration = false } = {}) {
  const policy = timelinePolicyForDuration(durationSec, shot)
  const count = Array.isArray(phases) ? phases.length : 0
  if (!isSpecialDuration && count < policy.minPhases) return [String(durationSec)+"s 镜头须有 action_phases 动作时间轴，至少 "+policy.minPhases+" 段"]
  return count ? validateActionPhases(phases,durationSec,{isSpecialDuration}) : []
}

export function validateShotForDelivery(shot = {}, {
  durationSec = shot?.duration_sec,
  modality = "",
  maxActions = 3,
  require15Fields = true,
  isSpecialDuration = false,
  knownAssetIds = null, capability, audioMode, assets,
} = {}) {
  const errors = []
  const warnings = []

  if (require15Fields) {
    for (const field of REQUIRED_DELIVERY_SHOT_FIELDS) {
      const value = field === "angle" ? (shot.angle ?? shot.camera_angle)
        : field === "camera" ? (shot.camera ?? shot.camera_movement)
        : field === "dialogue" ? (shot.dialogue !== undefined ? shot.dialogue : "")
        : shot[field]
      if (field === "dialogue" || field === "sfx") {
        if (shot[field] === undefined || shot[field] === null) errors.push(`镜头字段缺失：${field}`)
      } else if (value === undefined || value === null || String(value).trim() === "") {
        errors.push(`镜头字段缺失：${field}`)
      }
    }
  }

  if (shot?.transition && /叠化|分屏|蒙太奇|闪回|硬切|淡入淡出/u.test(String(shot.transition))) {
    warnings.push("transition 含剪辑转场，已移至剪辑表，不进单镜提示词")
  }

  const slots=validateIntentSlots(shot,{durationSec,modality,isSpecialDuration,capability,audioMode,assets})
  errors.push(...slots.errors)
  warnings.push(...slots.warnings)
  const ir = validateShotIR(shot, { durationSec:isSpecialDuration ? capability?.max_duration_sec : durationSec, maxActions, knownAssetIds })
  errors.push(...ir.errors)

  errors.push(...validateActionPhasesByDuration(shot?.action_phases, durationSec, shot, { isSpecialDuration }))

  return {
    shot_id: String(shot?.shot_id || shot?.id || "shot"),
    ok: errors.length === 0,
    errors: [...new Set(errors)],
    warnings: [...new Set(warnings)],
  }
}
