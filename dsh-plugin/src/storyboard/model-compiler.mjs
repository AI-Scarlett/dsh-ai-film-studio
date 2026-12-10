import { resolveDurationPolicy } from "../rules-config.mjs"

const VENDORS = {
  hailuo: { maxSec: 6, maxActions: 2, negative: true },
  kling: { maxSec: 10, maxActions: 2, negative: true },
  seedance: { maxSec: 10, maxActions: 3, negative: true },
  wan: { maxSec: 10, maxActions: 2, negative: true },
  sora: { maxSec: 15, maxActions: 3, negative: false },
  veo: { maxSec: 8, maxActions: 2, negative: true },
  runway: { maxSec: 10, maxActions: 2, negative: false },
  luma: { maxSec: 5, maxActions: 1, negative: false },
}

const PURITY = "无字幕，无画面文字，无水印，无台标"

export function compileShot(shot, { vendor = "hailuo", audioMode = "native_sync" } = {}) {
  const capability = VENDORS[vendor] || VENDORS.hailuo
  const warnings = []
  const duration = Number(shot?.duration_sec) || capability.maxSec
  const actions = Array.isArray(shot?.actions) ? shot.actions : String(shot?.action || "").split(/[；;。]/).filter(Boolean)
  if (duration > capability.maxSec) warnings.push(`${vendor} 最长 ${capability.maxSec} 秒，本镜 ${duration} 秒`)
  if (actions.length > capability.maxActions) warnings.push(`${vendor} 单镜最多 ${capability.maxActions} 个动作`)
  const bindings = [
    ...(shot?.character_ids || []),
    ...(shot?.prop_ids || []),
    shot?.scene_id,
  ].filter(Boolean)
  const parts = [
    shot?.global_env_lock,
    [shot?.shot_size, shot?.angle || shot?.camera_angle, shot?.camera || shot?.camera_movement].filter(Boolean).join("，"),
    bindings.length ? `参考资产 ${bindings.map((id) => `@${id}`).join(" ")}` : "",
    actions.join("，"),
    shot?.expression,
    audioMode === "native_sync" && shot?.dialogue ? `人物说出「${shot.dialogue}」` : "人物闭口，无对白",
    PURITY,
  ].filter(Boolean)
  return {
    shot_id: shot?.shot_id || shot?.id || "",
    vendor,
    duration_sec: Math.min(duration, capability.maxSec),
    prompt: parts.join("。"),
    negative_prompt: capability.negative ? "模糊，变形，多余手指，字幕，文字，水印" : "",
    warnings,
  }
}

export function compileProjectPrompts(project, vendor = "hailuo") {
  const policy = resolveDurationPolicy(project?.storyboard_settings?.duration_budget || "auto")
  return (project?.shots || []).map((shot) => compileShot({ ...shot, duration_sec: shot.duration_sec || policy.min }, { vendor }))
}
