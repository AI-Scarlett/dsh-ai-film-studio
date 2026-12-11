const REFERENCE_ROLES = new Set([
  "identity_face", "identity_side", "identity_back", "outfit", "scene", "prop",
  "composition", "first_frame", "last_frame", "voice",
])

const EMOTION_ONLY_ACTION = /(认真写字|伤心地走开|激烈打斗|优雅地|迅速地|紧张地|愤怒地|悲伤地)/u
const TRANSITION_TERMS = /(硬切|叠化|淡入淡出|闪回|蒙太奇|分屏|时间跳跃|上一镜|下一镜|\d+小时前|\d+小时后)/u
const CAMERA_MOVEMENTS = [
  ["push", /(推近|推进|dolly\s*in|push\s*in)/iu],
  ["pull", /(拉远|后拉|dolly\s*out|pull\s*out)/iu],
  ["pan", /(横摇|摇摄|pan\s*(left|right)?)/iu],
  ["track", /(横移|跟移|tracking|truck\s*(left|right)?)/iu],
  ["tilt", /(上摇|下摇|tilt\s*(up|down)?)/iu],
]

function textOf(value) {
  if (Array.isArray(value)) return value.map(textOf).join(" ")
  if (value && typeof value === "object") return Object.values(value).map(textOf).join(" ")
  return String(value ?? "").trim()
}

function spokenUnits(value) {
  const text = String(value || "").trim()
  const chinese = (text.match(/[\p{Script=Han}]/gu) || []).length
  const nonChinese = text.replace(/[\p{Script=Han}\s]/gu, "").match(/[\p{L}\p{N}]+/gu) || []
  return { chinese, englishWords: nonChinese.length }
}

export function validateShotIR(shot = {}, { durationSec = shot.duration_sec, maxActions = 2 } = {}) {
  const errors = []
  const id = String(shot.shot_id || shot.id || "shot")
  const duration = Number(durationSec)
  for (const field of ["start_state", "end_state"]) {
    const value = textOf(shot[field])
    if (!value || /^(待定|未知|同上|无|不详|未提供|[-—]+)$/u.test(value)) errors.push(`${field} missing or vague`)
  }
  if (!Array.isArray(shot.subjects) || !shot.subjects.length) errors.push("subjects[] is required")
  const seenSubjects = new Set()
  for (const [index, subject] of (shot.subjects || []).entries()) {
    const key = String(subject?.asset_id || subject?.id || subject?.name || `subject-${index + 1}`)
    if (seenSubjects.has(key)) errors.push(`subjects[] repeats ${key}; merge references into one subject definition`)
    seenSubjects.add(key)
    if (!Number.isInteger(subject?.count) || subject.count < 1) errors.push(`subjects[${index}].count must be an integer >= 1`)
    if (["seated_on_chair", "standing", "lying"].includes(subject?.posture)
      && (!textOf(subject.support) || !Array.isArray(subject.contact_points) || subject.contact_points.length < 2)) {
      errors.push(`subjects[${index}] ${subject.posture} requires support and at least two contact_points`)
    }
  }

  const actions = Array.isArray(shot.actions) && shot.actions.length
    ? shot.actions
    : String(shot.action || "").split(/[；;。]/u).map((item) => item.trim()).filter(Boolean)
  if (actions.length > maxActions) errors.push(`core action count ${actions.length} exceeds max_actions ${maxActions}; split the shot`)
  if (actions.some((action) => EMOTION_ONLY_ACTION.test(String(action)))) errors.push("action needs body parts, direction, contact points, and a visible landing state")
  if (TRANSITION_TERMS.test([shot.action, shot.image_description, shot.intent].map(textOf).join(" "))) errors.push("single-shot action contains a transition or cross-shot time reference")
  if (Array.isArray(shot.action_phases)) {
    for (const [index, phase] of shot.action_phases.entries()) {
      if (!phase?.motion || !Array.isArray(phase.moving_parts) || !phase.moving_parts.length) errors.push(`action_phases[${index}] requires motion and moving_parts`)
    }
  }

  const camera = textOf(shot.camera || shot.camera_movement)
  const movements = CAMERA_MOVEMENTS.filter(([, pattern]) => pattern.test(camera)).map(([name]) => name)
  if (new Set(movements).size > 1) errors.push("camera must contain one primary movement; split compound camera moves")

  const references = Array.isArray(shot.reference_images)
    ? shot.reference_images
    : Array.isArray(shot.reference_assets)
      ? shot.reference_assets
      : (shot.refs || []).map((asset_id) => ({ asset_id }))
  const roleByAsset = new Map()
  const hashes = new Set()
  for (const [index, reference] of references.entries()) {
    const assetId = String(reference?.asset_id || reference?.id || `reference-${index + 1}`)
    const role = String(reference?.role || reference?.reference_role || "")
    if (!role || !REFERENCE_ROLES.has(role)) errors.push(`reference ${assetId} must have one supported role`)
    const previousRole = roleByAsset.get(assetId)
    if (previousRole && previousRole !== role) errors.push(`reference ${assetId} is assigned multiple roles (${previousRole}, ${role})`)
    roleByAsset.set(assetId, role)
    if (["contact_sheet", "multiview", "setting_sheet"].includes(reference?.asset_type)) errors.push(`reference ${assetId} is a setting sheet; split it into a single-angle reference image`)
    const hash = String(reference?.sha256 || reference?.hash || "")
    if (hash && hashes.has(hash)) errors.push(`duplicate reference image hash ${hash}; remove duplicate before compilation`)
    if (hash) hashes.add(hash)
  }
  if (Array.isArray(shot.framing_must_include) && shot.framing_must_include.length) {
    const framing = textOf([shot.shot_size, shot.framing, shot.composition])
    const needsWide = shot.framing_must_include.some((item) => /chair|floor|椅子|地面/iu.test(String(item)))
    if (needsWide && /(close.?up|特写|腰部以上|胸像)/iu.test(framing)) errors.push("framing crops an element required by framing_must_include")
  }

  const dialogue = typeof shot.dialogue === "object" ? shot.dialogue.text : shot.dialogue
  if (String(dialogue || "").trim()) {
    const speaker = String(shot.dialogue_speaker || shot.speaker || shot.dialogue?.speaker || "").trim()
    if (!speaker || !(shot.subjects || []).some((subject) => [subject.asset_id, subject.id, subject.name, subject.label].some((value) => String(value || "").trim() === speaker))) {
      errors.push("dialogue speaker must match a declared subject")
    }
    const units = spokenUnits(dialogue)
    const requiredSeconds = Math.max(units.chinese / 4, units.englishWords / 2.5)
    if (Number.isFinite(duration) && requiredSeconds > duration) errors.push(`dialogue needs about ${requiredSeconds.toFixed(1)}s but shot duration is ${duration}s; shorten or split it`)
  }
  if (shot.text_in_frame && /no subtitles|no on-screen text|無字幕|无字幕/iu.test(String(shot.prompt || shot.compiled_prompt || ""))) errors.push("text_in_frame conflicts with a no-text prompt; render registered text in a frame asset instead")

  return { shot_id: id, ok: errors.length === 0, errors }
}

export const SHOT_REVIEW_ISSUES = Object.freeze([
  "duplicate_person", "posture_broken", "identity_drift", "clothing_jump", "prop_jump",
  "end_frame_miss", "action_wrong", "camera_wrong", "audio_wrong", "silent_failure",
])

const REPAIR_HINTS = Object.freeze({
  duplicate_person: "合并同一角色的参考图到一个主体定义，并强化实例数量锁定句。",
  posture_broken: "补足支撑面与至少两个接触点，并收紧景别以保留支撑物。",
  identity_drift: "核对 identity_face 参考和主体映射，减少冲突参考。",
  clothing_jump: "回到服装锁并核对起止状态；只在剧情明确换装时允许变化。",
  prop_jump: "核对道具持有者和状态变化，补充交接动作或状态锁。",
  end_frame_miss: "按 end_state 重做尾帧并重新检查起止帧一致性。",
  action_wrong: "把动作拆成部位、方向、接触点和落点，再运行 Shot IR 校验。",
  camera_wrong: "为镜头指定一种主导运镜，删除冲突运动。",
  audio_wrong: "核对对白说话人、音频参考和模型原生音频能力。",
  silent_failure: "保存请求快照并按 failure-playbook 逐项最小复现。",
})

export function repairHintForReviewIssue(issue) {
  return REPAIR_HINTS[String(issue || "")] || "请重新检查 Shot IR 与厂商预检报告。"
}
