import {viewChanged} from '../production/scene-space.mjs'
/**
 * Deterministic pre-compile & post-assembly prompt linter, style override arbiter,
 * and dialogue/lip-sync hygiene utilities.
 */

export const SPEAKING_RATE_ZH = Object.freeze({
  slow: "放慢语速",
  steady: "平稳语速",
  normal: "正常语速",
  medium: "正常语速",
  fast: "急促语速",
  very_fast: "极快语速",
})

export const AMPLITUDE_ZH = Object.freeze({
  small: "动作幅度克制",
  medium: "动作幅度自然",
  large: "动作幅度舒展",
})

export const SPEED_ZH = Object.freeze({
  slow: "节奏缓慢",
  steady: "节奏平稳",
  fast: "节奏利落",
})

export const DIALOGUE_MODES = Object.freeze(["on_screen", "voice_over", "none"])

export const DEFAULT_TONE_STYLE_ZH = "依照场景实际光源与时段，保持色彩、明暗和材质连续"
export const DEFAULT_TONE_STYLE_EN = "Consistent color, contrast and materials under the established scene lighting and time of day"

export function resolveToneStyle(shot = {}, { lang = "zh", toneStyle = "" } = {}) {
  const explicit = [
    shot?.world_defaults?.tone_style,
    shot?.tone_style,
    shot?.visual_tone_style,
    shot?.["影调风格"],
    toneStyle,
    shot?.global_tone_style,
  ]
    .map((v) => String(v ?? "").trim())
    .find(Boolean) || ""
  if (explicit) {
    return explicit.replace(/^影调风格[：:]\s*/u, "").replace(/[。.\s]+$/u, "")
  }
  const light=shot?.lighting
  if(typeof light==='string' && light.trim() && light.length<=80 && !/[。.!?！?\n]/u.test(light) && (lang==='zh' || !/\p{Script=Han}/u.test(light))) {
    return lang==='zh' ? `沿用${light}，保持色彩与材质连续` : `Consistent color and materials under ${light}`
  }
  return lang === "zh" ? DEFAULT_TONE_STYLE_ZH : DEFAULT_TONE_STYLE_EN
}

function shotSizeTier(shotSize = "") {
  const s = String(shotSize || "").trim()
  if (!s) return -1
  if (/大远景|远景|全景|extreme wide|wide shot|long shot|full shot|establishing/iu.test(s)) return 0
  if (/中近景|近景|medium close[- ]?up|close shot/iu.test(s)) return 2
  if (/特写|大特写|close[- ]?up|extreme close/iu.test(s)) return 3
  if (/中景|medium shot|mid shot/iu.test(s)) return 1
  return -1
}

function subjectKeySet(shot = {}) {
  const keys = new Set()
  for (const id of Array.isArray(shot?.character_ids) ? shot.character_ids : []) {
    const v = String(id || "").trim().replace(/^@/, "")
    if (v) keys.add(v.toLowerCase())
  }
  for (const s of Array.isArray(shot?.subjects) ? shot.subjects : []) {
    if (!s || typeof s !== "object") continue
    if (["environment", "voice"].includes(s.kind)) continue
    for (const raw of [s.asset_id, s.id, s.name]) {
      const v = String(raw || "").trim().replace(/^@/, "")
      if (v) keys.add(v.toLowerCase())
    }
  }
  return keys
}

export function resolveFrameContinuity(shot = {}, { prevShot = null, lang = "zh", modality = "" } = {}) {
  const shotId = String(shot?.shot_id || shot?.id || "").trim()
  const candidate = String(prevShot?.shot_id || prevShot?.id || "").trim()
  const requested = String(shot.prev_shot_id || shot.continue_from_shot || shot.previous_shot_id || "").trim()
  const ref = String(shot.start_frame_ref || "").trim()
  const refId = ref.match(/^@([^/\\\s]+)_(?:尾帧|end_frame)$/iu)?.[1]
  const ownFrame = value => String(typeof value === "string" ? value : value?.file || value?.path || "").trim()
  const first = ownFrame(shot.first_frame_image), last = ownFrame(shot.last_frame_image)
  const pair = modality === "start_end" || (!modality && first && last)
  const usesFrame = !modality || modality === "i2v" || pair
  const priorScene = String(prevShot?.scene_id || ""), scene = String(shot.scene_id || "")
  const transition = [shot.editing_transition?.in_cut, prevShot?.editing_transition?.out_cut, shot.transition?.type,
    typeof shot.transition === 'string' ? shot.transition : '',shot.spatial_lock?.cut_type].filter(Boolean).join(" ")
  const angle = s => String(s?.angle || s?.camera_angle || s?.shot_camera_specs?.angle || "").trim()
  const size = s => shotSizeTier(s?.shot_size || s?.shot_camera_specs?.shot_size)
  const subjects = subjectKeySet(shot), prior = subjectKeySet(prevShot)
  const knownPositions = shot.spatial_lock?.positions
  const priorPositions = prevShot?.spatial_lock?.positions
  const displaced = Array.isArray(knownPositions) && Array.isArray(priorPositions) && knownPositions.some(row=>{
    const was = priorPositions.find(p=>p?.character_id && p.character_id===row?.character_id)
    return was?.world_mark && row.world_mark && row.world_mark!==was.world_mark
  })
  const hasCommon = [...subjects].some(k=>prior.has(k))
  const changed = viewChanged(prevShot?.spatial_lock,shot.spatial_lock) ||
    ['camera_anchor','camera_facing','camera_height','focal_length','camera_side'].some(key=>{
      const a=prevShot?.spatial_lock?.[key] || prevShot?.[key] || prevShot?.shot_camera_specs?.[key]
      const b=shot.spatial_lock?.[key] || shot[key] || shot.shot_camera_specs?.[key]
      return !!(a && b && String(a)!==String(b))
    })
  const explicit = !!(refId || shot.pipeline_mode === 'I2V_延续帧' || shot.frame_continuity === 'continue' || shot.continue_from_shot)
  const sameFile = first && first === ownFrame(prevShot?.last_frame_image)
  const prevHash = prevShot?.last_frame_sha256 || prevShot?.last_frame_image?.sha256
  const sameHash = prevHash && prevHash === (shot.first_frame_sha256 || shot.first_frame_image?.sha256)
  // A reference to a narrative predecessor is not proof of a physical splice.
  let reason = ""
  if (!usesFrame) reason = "按本镜模态独立生成，不上传首尾帧"
  else if (pair) reason = "按本镜指定的首帧与尾帧控制起落幅"
  else if (shot.independent_start || shot.frame_continuity === "independent") reason = "显式独立起幅"
  else if (!candidate || candidate === shotId) reason = "无可用上镜，按本镜构图起幅"
  else if ((requested && requested !== candidate) || (ref && refId !== candidate)) reason = "引用与实际上一镜不一致，独立起幅"
  else if (!scene || !priorScene || priorScene !== scene) reason = "跨场景或场景未确认，独立起幅"
  else if (changed || /reframe|reestablish/u.test(transition)) reason = "机位或构图变化，保留物理状态并按新机位起幅"
  else if (/硬切|反打|跳切|切镜|插镜|空镜|转场|hard[ _-]*cut|reverse|cutaway|jump[ _-]*cut/iu.test(transition)
    || /反打|reverse/iu.test(angle(shot)) || (angle(shot)!==angle(prevShot) && (angle(prevShot) || /过肩|俯拍|仰拍|\bots\b/iu.test(angle(shot))))) reason = "硬切或拍摄角度改变，独立起幅"
  else if (displaced) reason = "人物位置已改变，按新位置独立起幅"
  else if (prevShot.spatial_lock?.match_out && shot.spatial_lock?.match_in && prevShot.spatial_lock.match_out!==shot.spatial_lock.match_in) reason = "动作接点不一致，独立起幅"
  else if (!hasCommon) reason = "主体切换或主体未确认，独立起幅"
  else if (size(shot)>=0 && size(prevShot)>=0 && Math.abs(size(shot)-size(prevShot))>=2) reason = "景别跨档跳切，独立起幅"
  else if (modality==="i2v" && (size(shot)!==size(prevShot) || size(shot)<0 || !angle(shot) || !angle(prevShot))) reason = "景别或机位无法匹配，独立起幅"
  else if (first && !(sameFile || sameHash)) reason = "使用本镜独立首帧"
  else if (modality === "i2v" && !explicit && !sameFile && !sameHash) reason = "未指定连续接拍，使用本镜首帧"
  const continuing = !reason
  if (continuing) reason = "同场同主体连续构图，承接上一镜尾帧"
  const mode = pair ? "start_end_frames" : continuing ? "continue_prev_end_frame" : "independent_start_frame"
  const zh=lang!=="en"
  const tail = id => id ? "@"+id+(zh?"_尾帧":"_end_frame") : ""
  const start = continuing ? tail(candidate) : ""
  const end = tail(shotId)
  // API prose must not expose workstation paths, shot ids or editor slot syntax.
  const cue = pair ? (zh?"从所附首帧起幅，按动作过程到达所附尾帧的构图和姿态":"Start from the supplied first frame and finish in the pose and composition of the supplied last frame")
    : modality==="i2v" ? (zh?"从所附首帧的构图、姿态与接触关系开始":"Begin with the composition, pose and contact points of the supplied first frame") : ""
  return {
    mode, reason, prev_shot_id: continuing ? candidate : "",
    start_frame_ref:start, end_frame_ref:end,
    start_frame_file:usesFrame ? first : "", end_frame_file:pair ? last : "",
    start_frame_cue:cue, markdown_hint:reason,
    input:pair?"pair":continuing?"previous_end":modality==="i2v"?"first":"none",
    incompatible_previous:!!(modality==="i2v" && !continuing && prevShot && (sameFile || sameHash)),
  }
}

const BELOW_WAIST_PATTERN = /双脚|左脚|右脚|赤脚|光脚|泥脚|脚[部掌底跟尖踝趾背]|膝盖|裤腿|鞋[面子底]|全身站姿|蹲姿全身|\b(?:feet|foot|ankles?|toes?|shoes?|knees?|trouser legs?)\b/iu
const CLOSE_FRAMING_PATTERN = /(特写|近景|中近景|close[- ]?up|medium close[- ]?up)/iu
const WIDE_FRAMING_PATTERN = /(大远景|远景|全景|extreme wide|wide shot|long shot|full shot|establishing)/iu
const BACK_ORIENTATION_PATTERN = /(背影|背对镜头|背面朝向|侧背|背身|面朝内侧|背对观众|from behind|back view|facing away)/iu
const LOW_ANGLE_PATTERN = /(仰视|仰拍|低角度仰拍|low[- ]?angle)/iu
const HIGH_ANGLE_PATTERN = /(俯视|俯拍|高角度俯拍|high[- ]?angle)/iu
const LOOK_UP_PATTERN = /(仰起头|仰头|抬头看上方|仰望|looking up|tilts? head up)/iu
const LOOK_DOWN_PATTERN = /(低头看地面|低头看墓碑|低头盯着地面|俯视地面|looking down at (?:the )?(?:ground|floor|tombstone))/iu
const STATIC_SUPPRESS_PATTERN = /(电影剧照|剧照质感|剧照|保持静止的部位为[^。；，\n]*|保持静止|完全静止|定格画面|定格|still photograph|frozen still)/gu
const LIP_SYNC_ACTIVE_PATTERN = /(口型|开口说|张嘴说话|嘴唇清晰张合|口型与语音精准匹配)/u
const EMOTION_DYNAMIC_PATTERN = /(眼泪|泪水|流泪|哭腔|哽咽|抽泣|颤抖|眼眶泛红|tears?|crying|trembling|sobbing)/iu
const CUTAWAY_PATTERN = /(切镜|切至手部|切至脚部|切到裤腿|切特写|插镜|多机位切换|丝滑切镜|裤腿滴泪|眼泪掉在裤腿|泪水滴在裤腿)/u
const NEGATIVE_IN_POSITIVE_PATTERN = /(不出现分身|不要出现分身|禁止分身|镜像或重复主体|no duplicate or mirror copy)/iu
const RAW_ZH_ENUM_PATTERN = /\b(?:normal|very_fast|on_screen|voice_over|standing|sitting|crouching|steady|(?:slow|fast|small|medium|large)(?!\s+(?:shot|close[- ]?up|push|pull|pan|tilt|motion|angle|wide|long|frame|lens)))\b/u
const DUPLICATE_CJK_NOUN_PATTERN = /([\u4e00-\u9fff]{2,4})\1/u

const GLOBAL_LIGHTING_CONFLICT_PATTERNS = [
  /[^，,。；;]*(?:深秋金黄|金黄色调|暖黄色调|暖色调|冷色调|冷蓝光|夕阳暖光|黄金时刻|暖光|冷光|日光|月光|霓虹光|阴天光|高饱和暖色|金色阳光|逆光剪影)[^，,。；;]*/gu,
]
const GLOBAL_CAMERA_CONFLICT_PATTERNS = [
  /[^，,。；;]*(?:极度丝滑切镜|丝滑切镜|快速切镜|切镜|多机位|动态运镜|电影剧照|剧照)[^，,。；;]*/gu,
]

const textOf = (value) => {
  if (Array.isArray(value)) return value.map(textOf).join(" ")
  if (value && typeof value === "object") return Object.values(value).map(textOf).join(" ")
  return String(value ?? "").trim()
}

import { dialogueText, isVoiceOver } from './audio-policy.mjs'

export function resolveDialogueMode(shot = {}) {
  const explicit = String(shot?.dialogue_mode ?? shot?.dialogue?.mode ?? "").trim().toLowerCase()
  if (dialogueText(shot).trim() && isVoiceOver(shot)) return 'voice_over'
  if (explicit) return explicit
  return dialogueText(shot).trim() ? '' : 'none'
}

export function localizeSpeakingRate(rate, lang = "zh") {
  const raw = String(rate || "").trim()
  if (!raw) return ""
  if (lang !== "zh") return raw
  return SPEAKING_RATE_ZH[raw.toLowerCase()] || raw
}

export function translateSkeletonField(kind, value, lang = "zh") {
  const raw = String(value || "").trim()
  if (!raw) return ""
  if (lang !== "zh") return raw
  if (kind === "amplitude") return AMPLITUDE_ZH[raw.toLowerCase()] || raw
  if (kind === "speed") return SPEED_ZH[raw.toLowerCase()] || raw
  return raw
}

export function isCloseFraming(shotSize = "") {
  const s = String(shotSize || "").trim()
  if (!s) return false
  return CLOSE_FRAMING_PATTERN.test(s) && !/中景|全景|远景|medium shot|wide|long/iu.test(s)
}

// Dialogue is not evidence that the corresponding object is visible in frame.
export function visualText(value) {
  return textOf(value).replace(/“[^”]*”|「[^」]*」|『[^』]*』|"[^"\n]*"/gu,' ')
    .replace(/^(?:overall_soundscape|non_diegetic_music):.*$/gmu,'')
}

const detailSubject = /手部|双手|手指|指尖|手掌|手背|道具|物件|局部|地面特写|鞋|\b(?:hands?|fingers?|prop|object|detail)\b/iu
const faceSubject = /脸部|面部|脸庞|人脸|小脸|眼部|嘴唇|上半身|胸像|\b(?:face|facial|portrait|lips?)\b/iu
const tiltUp = /上摇|上移|向上摇|向上移|摇升|抬升|tilt(?:s|ing)? up/iu
const detail = value => detailSubject.test(value) || BELOW_WAIST_PATTERN.test(value)

// Use framing instructions, not support points/wardrobe in continuity metadata.
// An unspecified portrait close-up keeps the original conservative crop.
export function isDetailCloseFraming(shot = {}) {
  const size = visualText(shot?.shot_size)
  const framing = [shot?.composition,shot?.framing_must_include,shot?.camera,shot?.image_description,shot?.action].map(visualText).join('。')
  if (!isCloseFraming(size || framing)) return false
  const visual = `${size}。${framing}`
  if (tiltUp.test(visual) && detail(visual)) return true
  if (faceSubject.test(size)) return false
  if (detail(size) || detail(visualText(shot?.framing_must_include))) return true
  if (/(面部|脸部|人脸|眼部|嘴唇)(?:大)?(?:特写|近景)|(?:特写|近景)(?:人物)?(?:面部|脸部)|close[- ]?up of (?:the )?face/iu.test(framing)) return false
  if (/特写|close[- ]?up/iu.test(size) && /脚踝|脚趾|光脚|赤脚|泥脚|脚背|脚底|鞋底|手部|\b(?:ankles?|toes?|bare feet)\b/iu.test(framing)) return true
  return framing.split(/[，,；;。\n]/u).some(clause =>
    detail(clause) && /特写|近景|聚焦|对准|焦点|画面中心|占满画面|只拍|close[- ]?up|focus on/iu.test(clause))
}

export function isFaceCloseFraming(shot = {}) {
  return isCloseFraming(shot?.shot_size || visualText([shot?.image_description,shot?.camera,shot?.composition])) && !isDetailCloseFraming(shot)
}

export function isBelowWaistText(value = "") {
  return BELOW_WAIST_PATTERN.test(visualText(value))
}

export function normalizeDialogueQuotes(line = "", lang = "zh") {
  const stripped = String(line || "")
    .trim()
    .replace(/^[“”"'「『]+/u, "")
    .replace(/[“”"'」』]+$/u, "")
    .replace(/[“”"]/gu, "")
    .trim()
  if (!stripped) return ""
  return lang === "zh" ? `“${stripped}”` : `"${stripped}"`
}

export function stripStaticTermsForDynamicShot(text = "", shot = {}) {
  const mode = resolveDialogueMode(shot)
  const dialogue = String(shot?.dialogue?.line ?? shot?.dialogue?.text ?? shot?.dialogue ?? "").trim()
  const dynamicSpeech = mode === "on_screen" || (Boolean(dialogue) && mode !== "voice_over" && shot?.native_audio !== false)
  const dynamicEmotion = EMOTION_DYNAMIC_PATTERN.test(textOf([shot?.expression, shot?.emotion, shot?.performance, shot?.action]))
  if (!dynamicSpeech && !dynamicEmotion) return String(text || "")
  return String(text || "")
    .replace(STATIC_SUPPRESS_PATTERN, "")
    .replace(/[，,]{2,}/gu, "，")
    .replace(/。{2,}/gu, "。")
    .replace(/^[，,。\s]+/u, "")
    .trim()
}

/**
 * Style override arbiter: single-shot lighting/camera > scene ambient > global style.
 * Compresses global quality prefix to <= 35 Chinese characters.
 */
export function arbitrateGlobalStyle(globalStyle = "", shot = {}, lang = "zh") {
  let prefix = String(globalStyle || "").trim()
  if (!prefix) return ""
  const hasShotLighting = Boolean(String(shot?.lighting || "").trim())
  const isFixedCamera = shot?.camera_motion?.primary === "static"
    || /固定机位|固定镜头|定机|static|fixed/iu.test(String(shot?.camera || ""))
  const mode = resolveDialogueMode(shot)
  const isLipSync = mode === "on_screen"
    || (Boolean(String(shot?.dialogue?.line ?? shot?.dialogue?.text ?? shot?.dialogue ?? "").trim()) && mode !== "voice_over")

  if (hasShotLighting) {
    for (const pattern of GLOBAL_LIGHTING_CONFLICT_PATTERNS) {
      prefix = prefix.replace(pattern, "")
    }
  }
  if (isFixedCamera || isLipSync) {
    for (const pattern of GLOBAL_CAMERA_CONFLICT_PATTERNS) {
      prefix = prefix.replace(pattern, "")
    }
  }

  const parts = prefix
    .split(/[，,。；;\n]+/u)
    .map((item) => item.trim())
    .filter(Boolean)
  const unique = [...new Set(parts)]
  if (lang !== "zh") {
    return unique.join(", ")
  }
  const kept = []
  let charCount = 0
  for (const part of unique) {
    const nextLen = charCount + (kept.length ? 1 : 0) + [...part].length
    if (nextLen > 35) break
    kept.push(part)
    charCount = nextLen
  }
  if (!kept.length) return "写实电影质感，35mm胶片颗粒，浅景深，真实皮肤质感"
  return kept.join("，")
}

/**
 * Compute deterministic minimum duration for a dialogue shot.
 * Formula: min_duration = 1.5 + Math.ceil(char_count / rate)
 * - Child / crying / emotional / slow speech: 3.0 chars/sec (2.8-3.2)
 * - Normal adult speech: 3.8 chars/sec (3.5-4.0)
 */
export function computeDialogueMinDuration(shot = {}) {
  const rawLine = String(shot?.dialogue?.line ?? shot?.dialogue?.text ?? shot?.dialogue ?? "").trim()
  if (!rawLine) return { has_dialogue: false, char_count: 0, rate: 0, buffer_sec: 0, min_duration_sec: 0 }
  const cleaned = rawLine
    .replace(/^[^：:\n]{1,24}[：:]\s*/u, "")
    .replace(/（[^）]*）|\([^)]*\)/gu, "")
    .trim()
  const zhChars = (cleaned.match(/[\p{Script=Han}]/gu) || []).length
  const enWords = (cleaned.replace(/[\p{Script=Han}\s]/gu, "").match(/[\p{L}\p{N}]+/gu) || []).length
  const emotionalSignal = /哽咽|哭腔|低语|压抑|独白|儿童|童声|child|soft child|crying|sob|tear|泪|哭|颤抖/iu.test(
    textOf([shot?.tone, shot?.speech_tone, shot?.voice_profile?.timbre, shot?.expression, shot?.emotion])
  ) || String(shot?.voice_profile?.speaking_rate || shot?.speech_rate || "").toLowerCase() === "slow"
  const zhRate = emotionalSignal ? 3.0 : 3.8
  const enRate = emotionalSignal ? 2.2 : 2.8
  const bufferSec = 1.5
  const speechSec = zhChars > 0 ? Math.ceil(zhChars / zhRate) : Math.ceil(enWords / enRate)
  const minDurationSec = zhChars > 0 || enWords > 0 ? bufferSec + speechSec : 0
  return {
    has_dialogue: zhChars > 0 || enWords > 0,
    char_count: zhChars || enWords,
    is_chinese: zhChars > 0,
    emotional_or_child: emotionalSignal,
    rate: zhChars > 0 ? zhRate : enRate,
    buffer_sec: bufferSec,
    min_duration_sec: minDurationSec,
  }
}

/**
 * Deterministic pre-output prompt linter covering:
 * 1. Quote pairing
 * 2. Adjacent duplicate nouns & raw English enum leaks in Chinese prompts
 * 3. Cross-layer physical/framing/angle/static conflicts
 * 4. Positive/negative separation
 * 5. Speaker & voice anchor consistency
 */
export function lintCompiledPrompt(promptText = "", shot = {}, { lang = "zh" } = {}) {
  const text = String(promptText || "")
  const errors = []
  const warnings = []

  // 1. Quote pairing check (Chinese “ ” and straight ")
  let openDepth = 0
  let quoteUnbalanced = false
  for (const ch of text) {
    if (ch === "“") openDepth += 1
    else if (ch === "”") {
      if (openDepth === 0) { quoteUnbalanced = true; break }
      openDepth -= 1
    }
  }
  if (quoteUnbalanced || openDepth !== 0) {
    errors.push("提示词中文引号未闭合或配对错误（请检查“与”）")
  }
  const straightQuotes = (text.match(/"/g) || []).length
  if (straightQuotes % 2 !== 0) {
    errors.push("提示词英文双引号未闭合")
  }

  // 2. Duplicate CJK nouns & raw English enum leaks (zh)
  if (lang === "zh") {
    const dupMatch = text.match(DUPLICATE_CJK_NOUN_PATTERN)
    if (dupMatch) {
      errors.push(`提示词含槽位重复词：${dupMatch[0]}`)
    }
    const enumRegex = new RegExp(RAW_ZH_ENUM_PATTERN.source, "gu")
    for (const m of text.matchAll(enumRegex)) {
      const token = m[0]
      const idx = m.index ?? 0
      const isSnakeEnum = token.includes("_")
      const before = text.slice(Math.max(0, idx - 6), idx)
      const after = text.slice(idx + token.length, idx + token.length + 6)
      const insideEnglishPhrase = /[A-Za-z][,\s]+$/u.test(before) || /^[,\s]+[A-Za-z]/u.test(after)
      if (isSnakeEnum || !insideEnglishPhrase) {
        errors.push(`中文提示词残留未本地化英文枚举：${token}`)
        break
      }
    }
  }

  // 3. Cross-layer conflicts
  const visual = visualText(text)
  const framing = {...shot, image_description:[shot?.image_description,visual]}
  if (isFaceCloseFraming(framing) && BELOW_WAIST_PATTERN.test(visual)) {
    errors.push("景别与身体描写冲突：近景/特写提示词中出现腰部以下描写（双脚/膝盖/鞋/裤腿等）")
  }
  if (LOW_ANGLE_PATTERN.test(visual) && LOOK_UP_PATTERN.test(visual)) {
    errors.push("机位与视线冲突：提示词同时出现仰视/仰拍与角色仰头向上看")
  }
  if (HIGH_ANGLE_PATTERN.test(visual) && LOOK_DOWN_PATTERN.test(visual)) {
    errors.push("机位与视线冲突：提示词同时出现俯视/俯拍与角色低头看下方")
  }
  if (LIP_SYNC_ACTIVE_PATTERN.test(text.replace(/不驱动口型/gu,''))) {
    if (/(电影剧照|剧照|保持静止|定格)/u.test(text)) {
      errors.push("口型与静态词冲突：口型对白提示词中含剧照/保持静止/定格等抑制动态词汇")
    }
    if (CUTAWAY_PATTERN.test(text)) {
      errors.push("口型与切镜冲突：口型对白单镜提示词中含切镜或插镜描述")
    }
  }

  // 4. Positive/Negative separation
  if (NEGATIVE_IN_POSITIVE_PATTERN.test(text)) {
    errors.push("正负向词未隔离：正向提示词中含否定防崩坏词（如“不出现分身”），请移至 negative_prompt")
  }

  // 5. Speaker & voice anchor consistency
  const speaker = String(shot?.dialogue_speaker || shot?.speaker || "").trim().replace(/^@/, "")
  if (speaker) {
    const voiceBindings = [
      shot?.voice_profile?.character_id,
      shot?.voice_profile?.speaker_id,
      ...(Array.isArray(shot?.reference_audios) ? shot.reference_audios.map((a) => a?.character_id).filter(Boolean) : []),
    ].map((v) => String(v || "").trim().replace(/^@/, "")).filter(Boolean)
    const speakerAliases = new Set([speaker])
    for (const s of Array.isArray(shot?.subjects) ? shot.subjects : []) {
      const vals = [s?.asset_id, s?.id, s?.name].map((v) => String(v || "").trim().replace(/^@/, "")).filter(Boolean)
      if (vals.includes(speaker)) vals.forEach((v) => speakerAliases.add(v))
    }
    for (const bound of voiceBindings) {
      if (!speakerAliases.has(bound)) {
        errors.push(`锚点一致性冲突：对白说话人 ${speaker} 与音色绑定角色 ${bound} 不一致`)
      }
    }
    // Check explicit @[char_id] / @[voice_id] tags if present in prompt text
    const charAnchors = [...text.matchAll(/@\[([a-zA-Z0-9_-]+)\]/g)].map((m) => m[1])
    if (charAnchors.length >= 2) {
      const voiceAnchor = charAnchors.find((id) => /voice/i.test(id))
      const charAnchor = charAnchors.find((id) => !/voice/i.test(id))
      if (voiceAnchor && charAnchor) {
        const charCore = charAnchor.replace(/^(?:char_|ch_)/i, "")
        const voiceCore = voiceAnchor.replace(/^(?:voice_|v_)/i, "")
        if (charCore && voiceCore && charCore.toLowerCase() !== voiceCore.toLowerCase()) {
          errors.push(`锚点一致性冲突：画面说话锚点 @[${charAnchor}] 与音色锚点 @[${voiceAnchor}] 指向不同角色`)
        }
      }
    }
  }

  return { ok: errors.length === 0, errors: [...new Set(errors)], warnings: [...new Set(warnings)] }
}

export {
  BELOW_WAIST_PATTERN,
  CLOSE_FRAMING_PATTERN,
  WIDE_FRAMING_PATTERN,
  BACK_ORIENTATION_PATTERN,
  LOW_ANGLE_PATTERN,
  HIGH_ANGLE_PATTERN,
  LOOK_UP_PATTERN,
  LOOK_DOWN_PATTERN,
  CUTAWAY_PATTERN,
}
