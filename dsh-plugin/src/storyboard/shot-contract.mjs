import { MOVES } from "./intent-rules.mjs"
import { isVoiceOver } from './audio-policy.mjs'
import { PHYSICAL_FIELDS, HANDOFF_ORDER } from "../rules-config.mjs"
const REFERENCE_ROLES = new Set([
  "identity_face", "identity_side", "identity_back", "outfit", "scene", "prop",
  "composition", "first_frame", "last_frame", "voice",
])

export const SHOT_TYPES = Object.freeze({
  single_action: Object.freeze({ id: "single_action", label: "单人动作镜头", simplified_state: false }),
  multi_person_interaction: Object.freeze({ id: "multi_person_interaction", label: "多人交互镜头", simplified_state: false }),
  prop_handoff: Object.freeze({ id: "prop_handoff", label: "道具交接镜头", simplified_state: false }),
  emotion_performance: Object.freeze({ id: "emotion_performance", label: "情绪表演镜头", simplified_state: false }),
  dialogue_reaction: Object.freeze({ id: "dialogue_reaction", label: "对白与反应镜头", simplified_state: false }),
  complex_camera: Object.freeze({ id: "complex_camera", label: "复杂运镜镜头", simplified_state: false }),
  continuous_action: Object.freeze({ id: "continuous_action", label: "连续动作链镜头", simplified_state: false }),
  scene_transition: Object.freeze({ id: "scene_transition", label: "场景建立/转场空镜", simplified_state: true }),
  still_atmosphere: Object.freeze({ id: "still_atmosphere", label: "静物/氛围空镜", simplified_state: true }),
  close_up_detail: Object.freeze({ id: "close_up_detail", label: "局部特写镜头", simplified_state: true }),
  start_end_keyframe: Object.freeze({ id: "start_end_keyframe", label: "首尾帧控制镜头", simplified_state: false }),
})

export function resolveShotType(shot = {}) {
  const explicit = String(shot?.shot_type || "").trim()
  if (explicit && Object.hasOwn(SHOT_TYPES, explicit)) return SHOT_TYPES[explicit]
  const subjects = Array.isArray(shot?.subjects) ? shot.subjects : []
  const humans = subjects.filter((s) => !["environment", "object", "prop", "vehicle", "voice"].includes(s?.kind))
  if (shot?.handoff) return SHOT_TYPES.prop_handoff
  if (shot?.ai_mode === "start_end" || (shot?.first_frame_image && shot?.last_frame_image)) return SHOT_TYPES.start_end_keyframe
  if (humans.length === 0) {
    return /特写|close.?up/iu.test(String(shot?.shot_size || "")) ? SHOT_TYPES.close_up_detail : SHOT_TYPES.still_atmosphere
  }
  if (humans.length > 1) return SHOT_TYPES.multi_person_interaction
  if (shot?.camera_motion?.secondary) return SHOT_TYPES.complex_camera
  if (Array.isArray(shot?.actions) && shot.actions.length > 1) return SHOT_TYPES.continuous_action
  if (String(shot?.dialogue?.line ?? shot?.dialogue?.text ?? shot?.dialogue ?? "").trim()) return SHOT_TYPES.dialogue_reaction
  if (/特写|close.?up/iu.test(String(shot?.shot_size || "")) && !shot?.actions?.length) return SHOT_TYPES.close_up_detail
  return SHOT_TYPES.single_action
}

export function isSimplifiedStateShot(shot = {}) {
  return resolveShotType(shot).simplified_state === true
}

export function validateAudioAssetMetadata(audio = {}) {
  const errors = []
  if (!audio || typeof audio !== "object") return { ok: false, errors: ["音频参考资产必须为对象"] }
  if (!String(audio.asset_id || audio.id || "").trim()) errors.push("音频资产缺少 asset_id")
  if (!String(audio.source || audio.origin || "").trim()) errors.push("音频资产缺少来源 source")
  if (!String(audio.authorization || audio.license || "").trim()) errors.push("音频资产缺少授权声明 authorization/license")
  if (!String(audio.usage_scope || audio.scope || "").trim()) errors.push("音频资产缺少使用范围 usage_scope/scope")
  return { ok: errors.length === 0, errors }
}

const EMOTION_ONLY_ACTION = /(认真写字|伤心地走开|激烈打斗|优雅地|迅速地|紧张地|愤怒地|悲伤地)/u
const TRANSITION_TERMS = /(硬切|叠化|淡入淡出|闪回|蒙太奇|分屏|时间跳跃|上一镜|下一镜|\d+小时前|\d+小时后)/u

export const CAMERA_MOVEMENTS = Object.freeze([
  ["fast_push", /(快速推|急推|fast\s+push[- ]?in|rapid\s+push[- ]?in)/iu],
  ["slow_push", /(缓慢推|慢推|slow\s+push[- ]?in)/iu],
  ["push", /(缓推|推镜|(?<!缓慢)(?<!快速)(?<!急)推近|推进|dolly\s*in|push\s*in)/iu],
  ["pull", /(拉远|后拉|dolly\s*out|pull\s*out)/iu],
  ["pan", /(横摇|摇摄|\bpan(?:\s+(?:left|right))?\b)/iu],
  ["track", /(手持跟拍|handheld\s+tracking)/iu],
  ["slider", /(滑轨|slider)/iu],
  ["dolly", /(轨道车|\bdolly(?!\s*(?:in|out)\b))/iu],
  ["track", /(横移|跟移|tracking|truck\s*(?:left|right)?)/iu],
  ["tilt", /(上摇|下摇|\btilt(?:\s+(?:up|down))?\b)/iu],
  ["orbit", /(环绕|绕拍|\borbit\b|arc\s*around)/iu],
  ["follow", /(跟拍|跟随|\bfollow(?:\s+shot)?\b)/iu],
  ["crane", /(升降|摇臂|\bcrane(?:\s+(?:up|down))?\b|\bjib\b)/iu],
  ["aerial", /(无人机|\bdrone\b|航拍|空中俯拍|\baerial\b)/iu],
  ["zoom", /(变焦|推焦|拉焦|\bzoom(?:\s+(?:in|out))?\b)/iu],
  ["dutch", /(荷兰角|倾斜角|dutch\s*(?:angle|tilt)?)/iu],
  ["whip", /(甩镜|快摇|whip\s*pan)/iu],
  ["static", /(固定|定机|fixed|static\s*(?:camera|shot)?|locked\s*off)/iu],
  ["rack_focus", /(移焦|跟焦|焦点转移|rack\s*focus|pull\s*focus)/iu],
])

const STABILIZER_PATTERN = /(手持|稳定器|斯坦尼康|handheld|steadicam|gimbal)/iu

const UNPUNCTUATED_ACTION_VERBS = /(走到|放在|起身|站起|坐下|拿起|放下|端起|推开|拉开|关上|打开|转身|回头|低头|抬头|走开|走进|走出|走向|跑向|伸手|递给|接过|收起|掀开|按住|扶住|拍下|举起|指向|挥手|点头|摇头|拥抱|推倒|拔出|刺向|跳跃|弯腰|跪下|躺下|放进|取出|推到|展开)/gu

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

export function describeAction(action) {
  if (typeof action === "string") return action.trim()
  if (!action || typeof action !== "object") return ""
  const parts = [
    action.actor_id || action.actor || "",
    action.body_part ? `with ${action.body_part}` : "",
    action.verb || action.motion || "",
    action.target_id || action.target || "",

    action.source_position ? `from ${action.source_position}` : "",
    action.target_position ? `to ${action.target_position}` : "",
    action.state_before || action.state_after
      ? `(${action.state_before || ""} -> ${action.state_after || ""})`
      : "",
    ...[...PHYSICAL_FIELDS,"direction","contact_points","interaction_order"].filter(key => action[key] != null).map(key => key+"="+textOf(action[key])),
  ].filter(Boolean)
  return parts.join(" ").trim()
}

export function countActions(shot = {}) {
  if (Array.isArray(shot?.actions) && shot.actions.length > 0) {
    return shot.actions.length
  }
  const raw = String(shot?.action || "").trim()
  if (!raw) return 0
  const segments = raw.split(/[，,、；;。]|然后|接着|随后|并且/u).map((item) => item.trim()).filter(Boolean)
  const verbMatches = raw.match(UNPUNCTUATED_ACTION_VERBS) || []
  return Math.max(segments.length, verbMatches.length)
}

export function validateCameraMotion(shot = {}) {
  const errors = []
  const motion = shot.camera_motion || {}
  const {primary,secondary,relation}=motion
  if (!Object.hasOwn(MOVES,primary)) errors.push("camera_motion.primary 缺失或不在运镜词表")
  if (secondary && !Object.hasOwn(MOVES,secondary)) errors.push("camera_motion.secondary 不在运镜词表")
  if (!["simultaneous","sequential"].includes(relation)) errors.push("camera_motion.relation 必须为 simultaneous 或 sequential")
  const camera = textOf(shot.camera || shot.camera_movement).replace(STABILIZER_PATTERN," ")
  const moves=CAMERA_MOVEMENTS.filter(([,pattern])=>pattern.test(camera)).map(([key])=>key)
  const normalized=key=>["follow","handheld_track"].includes(key) ? "track"
    : ["slow_push","fast_push"].includes(key) ? "push"
      : ["drone","aerial"].includes(key) ? "aerial" : key
  const all=new Set([...moves,primary,secondary].filter(Boolean).map(normalized))
  if (all.has("static") && all.size>1) errors.push("固定机位不能与移动运镜并用")
  if (all.size>2 || motion.tertiary || moves.some(key=>![primary,secondary].map(normalized).includes(normalized(key)))) errors.push("camera must contain one primary movement and at most one declared secondary move")
  if (/\d+(?:\.\d+)?\s*[%％]/u.test(textOf([camera,motion]))) errors.push("运镜不能写百分比")
  return errors
}

export function validateShotIR(shot = {}, { durationSec = shot.duration_sec, maxActions = 2, knownAssetIds = null, assets } = {}) {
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
    if (knownAssetIds && subject?.asset_id && !knownAssetIds.has(String(subject.asset_id))) {
      errors.push(`subjects[${index}].asset_id ${subject.asset_id} not found in project assets`)
    }
    if (!Number.isInteger(subject?.count) || subject.count < 1) errors.push(`subjects[${index}].count must be an integer >= 1`)
    if (["seated_on_chair", "standing", "lying"].includes(subject?.posture)
      && (!textOf(subject.support) || !Array.isArray(subject.contact_points) || subject.contact_points.length < 2)) {
      errors.push(`subjects[${index}] ${subject.posture} requires support and at least two contact_points`)
    }
  }

  const actionCount = countActions(shot)
  if (shot.actions?.every?.(item=>item && typeof item==="object") && actionCount > maxActions) errors.push(`core action count ${actionCount} exceeds max_actions ${maxActions}; split the shot`)

  const actionTexts = Array.isArray(shot.actions) && shot.actions.length
    ? shot.actions.map((item, idx) => {
      if (item && typeof item === "object" && !String(item.verb || item.motion || "").trim()) {
        errors.push(`actions[${idx}].verb is required`)
      }
      return describeAction(item)
    })
    : String(shot.action || "").split(/[；;。]/u).map((item) => item.trim()).filter(Boolean)

  if (actionTexts.some((action) => EMOTION_ONLY_ACTION.test(String(action)))) {
    errors.push("action needs body parts, direction, contact points, and a visible landing state")
  }
  if (TRANSITION_TERMS.test([shot.action, shot.image_description, shot.intent, ...actionTexts].map(textOf).join(" "))) {
    errors.push("single-shot action contains a transition or cross-shot time reference")
  }
  if (Array.isArray(shot.action_phases)) {
    for (const [index, phase] of shot.action_phases.entries()) {
      if (!phase?.motion || !Array.isArray(phase.moving_parts) || !phase.moving_parts.length) {
        errors.push(`action_phases[${index}] requires motion and moving_parts`)
      }
    }
  }

  const transfer = shot.handoff
  const motion = [shot.action,...actionTexts].join(" ")
  const handoff = transfer || /递给|交给|递交|转交|交接|接过|hands? (?:over|to)|passes? .+ to /iu.test(motion)
  const phases = Array.isArray(shot.action_phases) ? shot.action_phases : []
  if (handoff || shot.action_complexity === "complex" || /拧开|揭开|掀开|撬开|推开|拉开|开.{0,6}壶盖/u.test(motion)) {
    const physical = [...phases,...(Array.isArray(shot.actions) ? shot.actions : [])].filter(a => a && typeof a === "object")
    for (const key of [...PHYSICAL_FIELDS,"contact_points"]) {
      if (!physical.some(a => textOf(a[key]).trim())) errors.push("动作物理过程缺少 "+key)
    }
  }
  if (handoff) {
    const {giver,receiver,object_id,final_holder,interaction_order,giver_contact,receiver_contact} = transfer || {}
    const subjects = new Set((shot.subjects || []).flatMap(s => [s.asset_id,s.name,s.id]).filter(Boolean))
    if (!giver || !receiver || giver === receiver || !subjects.has(giver) || !subjects.has(receiver) || !object_id || final_holder !== receiver)
      errors.push("handoff 必须指定两位已登记主体、道具及最终归属")
    if (!textOf(giver_contact) || !textOf(receiver_contact)) errors.push("handoff 必须写明双方手部和接触点 giver_contact / receiver_contact")
    if (shot.prop_ids?.length && !shot.prop_ids.includes(object_id)) errors.push("handoff.object_id 未登记")
    if (JSON.stringify(interaction_order) !== JSON.stringify(HANDOFF_ORDER)) errors.push("handoff.interaction_order 须依次接触、共同持有、松手、接收")
    if (shot.end_state?.holder && shot.end_state.holder !== receiver) errors.push("handoff 与 end_state.holder 不一致")
  }
  errors.push(...validateCameraMotion(shot))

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
    if (["contact_sheet", "multiview", "setting_sheet"].includes(reference?.asset_type)) {
      errors.push(`reference ${assetId} is a setting sheet; split it into a single-angle reference image`)
    }
    const hash = String(reference?.sha256 || reference?.hash || "")
    if (hash && hashes.has(hash)) errors.push(`duplicate reference image hash ${hash}; remove duplicate before compilation`)
    if (hash) hashes.add(hash)
  }
  if (Array.isArray(shot.framing_must_include) && shot.framing_must_include.length) {
    const framing = textOf([shot.shot_size, shot.framing, shot.composition])
    const needsWide = shot.framing_must_include.some((item) => /chair|floor|椅子|地面/iu.test(String(item)))
    if (needsWide && /(close.?up|特写|腰部以上|胸像)/iu.test(framing)) errors.push("framing crops an element required by framing_must_include")
  }

  const dialogue = shot.dialogue?.line ?? shot.dialogue?.text ?? shot.dialogue
  if (String(dialogue || "").trim()) {
    const speaker = String(shot.dialogue_speaker || shot.speaker || shot.dialogue?.speaker || "").trim()
    const matches = row => [row?.asset_id,row?.id,row?.name,row?.label,row?.speaker,row?.speaker_id,row?.character_id,row?.voice_id]
      .some(value => value && String(value).trim().replace(/^@/,'') === speaker.replace(/^@/,''))
    const offscreen = isVoiceOver(shot)
    const declared = (shot.subjects || []).some(subject => matches(subject) && (offscreen || subject.kind !== 'voice'))
    const registeredVoice = offscreen && (matches(shot.voice_profile) ||
      [assets?.characters,assets?.voices,shot.cast,shot.reference_audios].some(rows => Array.isArray(rows) && rows.some(matches)))
    if (!speaker || (!declared && !registeredVoice)) {
      errors.push("dialogue speaker must match a declared subject or registered off-screen voice")
    }
    const units = spokenUnits(dialogue)
    const requiredSeconds = Math.max(units.chinese / 4, units.englishWords / 2.5)
    if (Number.isFinite(duration) && duration > 0 && requiredSeconds > duration) {
      errors.push(`dialogue needs about ${requiredSeconds.toFixed(1)}s but shot duration is ${duration}s; extend or split the shot`)
    }
  }
  if (shot.text_in_frame && /no subtitles|no on-screen text|無字幕|无字幕/iu.test(String(shot.prompt || shot.compiled_prompt || ""))) {
    errors.push("text_in_frame conflicts with a no-text prompt; render registered text in a frame asset instead")
  }

  return { shot_id: id, ok: errors.length === 0, errors }
}

export const SHOT_REVIEW_ISSUES = Object.freeze([
  "duplicate_person", "posture_broken", "identity_drift", "clothing_jump", "prop_jump",
  "end_frame_miss", "action_wrong", "camera_wrong", "audio_wrong", "silent_failure",
  "scene_drift", "lighting_jump", "pacing_off", "lip_sync_off",
])

export const ISSUE_TO_ROLE = Object.freeze({
  duplicate_person: "04",
  posture_broken: "06",
  identity_drift: "04",
  clothing_jump: "04",
  prop_jump: "04",
  end_frame_miss: "07",
  action_wrong: "06",
  camera_wrong: "05",
  audio_wrong: "09",
  silent_failure: "10",
  scene_drift: "04",
  lighting_jump: "05",
  pacing_off: "03",
  lip_sync_off: "09",
})

export function roleForReviewIssue(issue) {
  return ISSUE_TO_ROLE[String(issue || "")] || "10"
}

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
  scene_drift: "核对场景锁定表与主场景参考图，移除冲突环境词。",
  lighting_jump: "核对光源方向、色温与阴影锁定，保持同场光影连续。",
  pacing_off: "调整镜头时长、动作分期或拆镜，匹配叙事节奏。",
  lip_sync_off: "缩短对白字数或调整口型/音频驱动参考，匹配镜头时长。",
})

export function repairHintForReviewIssue(issue) {
  return REPAIR_HINTS[String(issue || "")] || "请重新检查 Shot IR 与厂商预检报告。"
}
