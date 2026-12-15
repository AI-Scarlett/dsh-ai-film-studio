/**
 * Structured prompt-pack builder & human-ready Markdown renderer aligned with the
 * final 《项目名》_分镜提示词包.md delivery format:
 *
 * - 阅读说明（重要）: 制作备注 / 投喂正文 双区结构 + @（…）插图插帧标记约定
 * - 一、素材资产提示词: 中文 / 英文 / 跨镜锚点
 * - 二、视频生成提示词: 每镜 时长/场景/对白 + 制作备注（挂图清单/起幅方式/尾帧输出）
 *   + 单段投喂正文（@（人物参考图）/@（资产参考图）/@（上一镜尾帧）/首尾帧静帧）
 * - 三、通用负面提示词
 * - 四、使用说明
 */

import {
  localizeSpeakingRate,
  resolveDialogueMode,
  resolveFrameContinuity,
  resolveToneStyle,
} from "../storyboard/prompt-linter.mjs"
import { capabilityFor } from "../storyboard/vendor-capabilities.mjs"
import { checkPromptLimit, promptDialectFor } from "../storyboard/prompt-dialect.mjs"

const DEFAULT_ASSET_NEGATIVE_ZH = "低清, 畸形手, 多指, 脸崩, 分身, 网红滤镜, 过度磨皮, 文字, 水印, 台标"
const DEFAULT_ASSET_NEGATIVE_EN = "low quality, deformed hands, extra fingers, distorted face, duplicate subject, beauty filter, text, subtitles, watermark, logo, split screen, collage"
const DEFAULT_UNIVERSAL_NEGATIVE_ZH = "低清, 变形, 畸形手, 文字, 台标, 噪点, 画面发灰, 不出现分身, 镜像或重复主体, 网红滤镜, 过度磨皮, 卡通, 动画脸, 多余手指, 物理穿模, 肢体穿模, 悬浮失真"

/** 插图/插帧槽位标记：最终投喂正文里唯一允许的参考图写法。 */
export const PROMPT_PACK_SLOT = Object.freeze({
  character: "@（人物参考图）",
  asset: "@（资产参考图）",
  previous_end_frame: "@（上一镜尾帧）",
  start_frame: "@（首帧静帧）",
  end_frame: "@（尾帧静帧）",
})

const SLOT_KIND = Object.freeze({
  characters: PROMPT_PACK_SLOT.character,
  scenes: PROMPT_PACK_SLOT.asset,
  props: PROMPT_PACK_SLOT.asset,
})

/** English-language slot markers for en vendor profiles (保持 @（…） 结构). */
export const PROMPT_PACK_SLOT_EN = Object.freeze({
  character: "@（character reference image）",
  asset: "@（asset reference image）",
  previous_end_frame: "@（previous shot end frame）",
  start_frame: "@（start frame still）",
  end_frame: "@（end frame still）",
})

const SLOT_KIND_EN = Object.freeze({
  characters: PROMPT_PACK_SLOT_EN.character,
  scenes: PROMPT_PACK_SLOT_EN.asset,
  props: PROMPT_PACK_SLOT_EN.asset,
})

const SLOT_TOKENS = Object.freeze([...Object.values(PROMPT_PACK_SLOT), ...Object.values(PROMPT_PACK_SLOT_EN)])

function slotsForLang(lang = "zh") {
  return lang === "en" ? PROMPT_PACK_SLOT_EN : PROMPT_PACK_SLOT
}

function slotKindForLang(lang = "zh") {
  return lang === "en" ? SLOT_KIND_EN : SLOT_KIND
}

const READING_NOTES = Object.freeze([
  "本包每个镜头两块：**制作备注**在前（给出图/剪辑时看，勿复制给模型，含挂图清单与起幅方式）；**投喂正文**在后（整段复制给视频大模型）。正文里的 `@（…）` 是插图/插帧标记：`@（人物参考图）`=角色定妆图，`@（资产参考图）`=场景/道具设定图，`@（上一镜尾帧）`=承接镜首帧，`@（首帧静帧）`/`@（尾帧静帧）`=插值静帧。",
])

const VIDEO_READING_NOTE = "每镜只有一段正文，整段复制给视频大模型即可。正文里的 `@（…）` 是插图/插帧标记，括号内写明该处要插什么图：`@（人物参考图）` 插对应角色定妆图，`@（资产参考图）` 插对应场景/道具设定图，`@（上一镜尾帧）` 插上一镜尾帧作首帧，`@（首帧静帧）`/`@（尾帧静帧）` 为强物理动作插值用的两张静帧。"

function cleanStr(value) {
  if (value == null) return ""
  if (Array.isArray(value)) return value.map(cleanStr).filter(Boolean).join(" ")
  if (typeof value === "object") return Object.values(value).map(cleanStr).filter(Boolean).join(" ")
  return String(value).trim()
}

function cleanId(value) {
  return cleanStr(value).replace(/^@/, "")
}

function trimEndPunct(text) {
  return cleanStr(text).replace(/[。.\s]+$/u, "")
}

function slugAnchor(text) {
  return cleanStr(text)
    .toLowerCase()
    .replace(/[^\p{Script=Han}a-z0-9\s-]/gu, "")
    .replace(/\s+/g, "-")
}

function mergeNegativeIntoAssetPrompt(promptText, negativeText, lang = "zh") {
  const base = cleanStr(promptText)
  const neg = cleanStr(negativeText)
  if (!base) return ""
  if (!neg) return base
  if (lang === "zh") {
    if (/(?:负面提示词|负面约束|禁止出现)[：:]/u.test(base)) return base
    return `${trimEndPunct(base)}。禁止出现：${trimEndPunct(neg)}。`
  }
  if (/(?:negative prompt|negative constraints|avoid)[：:]/iu.test(base)) return base
  return `${trimEndPunct(base)}. Avoid: ${trimEndPunct(neg)}.`
}

function normalizeAssetEntry(item = {}, kind = "characters") {
  const id = cleanStr(item.id || item.asset_id || item.character_id || item.scene_id || item.prop_id)
  const name = cleanStr(item.name || item.display_name || id || "未命名")
  const rawPromptZh = cleanStr(item.prompt || item.prompt_zh || item.prompt_zh_withheld || item.description)
  const rawPromptEn = cleanStr(item.prompt_en || item.english_prompt)
  const negativePrompt = cleanStr(item.negative_prompt || DEFAULT_ASSET_NEGATIVE_ZH)
  const negativePromptEn = cleanStr(item.negative_prompt_en || (/[\p{Script=Han}]/u.test(negativePrompt) ? DEFAULT_ASSET_NEGATIVE_EN : negativePrompt))
  const promptZh = mergeNegativeIntoAssetPrompt(rawPromptZh, negativePrompt, "zh")
  const promptEn = mergeNegativeIntoAssetPrompt(rawPromptEn, negativePromptEn, "en")
  const anchors = Array.isArray(item.anchors)
    ? item.anchors.map(cleanStr).filter(Boolean)
    : cleanStr(item.anchors)
      ? [cleanStr(item.anchors)]
      : []
  return {
    id,
    name,
    kind,
    prompt_zh: promptZh,
    prompt_en: promptEn,
    negative_prompt: negativePrompt,
    ...(kind === "characters" ? { anchors } : {}),
  }
}

/** id → { kind, name } using every asset list in the pack. */
export function buildAssetIndex(assets = {}) {
  const index = new Map()
  for (const kind of ["characters", "scenes", "props"]) {
    for (const item of assets[kind] || []) {
      for (const raw of [item.id, item.asset_id, item.character_id, item.scene_id, item.prop_id]) {
        const id = cleanId(raw)
        if (id && !index.has(id)) index.set(id, { kind, name: cleanStr(item.name || item.display_name || id), item })
      }
    }
  }
  return index
}

function sceneIdList(shot = {}) {
  const raw = [shot.scene_id, ...(Array.isArray(shot.scene_ids) ? shot.scene_ids : [])]
  const parts = raw.flatMap((value) => cleanStr(value).split(/[，,、/|\s]+/u)).map(cleanId).filter(Boolean)
  return [...new Set(parts)]
}

function sceneDisplayFor(shot = {}, sceneNameById = new Map()) {
  const ids = sceneIdList(shot)
  const names = ids.map((id) => cleanStr(sceneNameById.get(id) || "")).filter(Boolean)
  if (names.length) return [...new Set(names)].join("、")
  return cleanStr(shot.scene_name || shot.scene_title || shot.location || "") || "未标注场景"
}

function dialogueOf(shot = {}) {
  const raw = shot.dialogue?.line ?? shot.dialogue?.text ?? shot.dialogue ?? ""
  return cleanStr(raw)
}

function dialogueLinesOf(shot = {}) {
  const raw = shot.dialogue
  const speaker = cleanStr(shot.dialogue_speaker || shot.speaker || "")
  if (Array.isArray(raw)) {
    return raw.map((row) => {
      const who = cleanStr(row?.speaker || row?.character || speaker)
      const line = cleanStr(row?.line || row?.text || row)
      return { speaker: who, line }
    }).filter((row) => row.line)
  }
  const text = dialogueOf(shot)
  if (!text) return []
  return text.split(/\r?\n+/u).map((line) => line.trim()).filter(Boolean).map((line) => {
    const timed = line.match(/^([^：:\n]{1,24})[：:]\s*(.+)$/u)
    if (timed) return { speaker: timed[1].trim(), line: timed[2].trim() }
    return { speaker, line }
  })
}

function dialogueDisplayOf(shot = {}) {
  const lines = dialogueLinesOf(shot)
  if (!lines.length) return "无对白"
  return lines.map((row) => row.speaker ? `${row.speaker}：${row.line}` : row.line).join(" ")
}

function looksLikeShotId(id, shot = {}) {
  const value = cleanId(id)
  return Boolean(value) && [shot.shot_id, shot.id].filter(Boolean).some((candidate) => cleanId(candidate) === value)
}

/**
 * 挂图清单：该镜真正要挂的参考资产（人物定妆图 / 场景道具设定图），
 * 按 人物 → 场景 → 道具 排列；帧图（上一镜尾帧/首尾静帧）不列入挂图清单。
 */
export function referenceListForShot(shot = {}, promptItem = {}, assets = {}, assetIndex = buildAssetIndex(assets)) {
  const orderedIds = []
  const byName = new Map()
  for (const [id, entry] of assetIndex) if (entry.name && !byName.has(entry.name)) byName.set(entry.name, id)
  const add = (raw, fallbackName = "") => {
    let id = cleanId(raw)
    if (id && !assetIndex.has(id) && fallbackName) id = ""
    if (!id && fallbackName) id = byName.get(cleanStr(fallbackName)) || ""
    if (!id || orderedIds.includes(id)) return
    if (looksLikeShotId(id, shot)) return
    if (!assetIndex.has(id)) return
    orderedIds.push(id)
  }
  for (const id of shot.character_ids || []) add(id)
  for (const subject of shot.subjects || []) add(subject?.asset_id || subject?.id, subject?.name)
  for (const id of shot.refs || []) add(id)
  for (const id of shot.prop_ids || []) add(id)
  for (const id of sceneIdList(shot)) add(id)
  for (const entry of promptItem.asset_manifest || []) {
    if (/start_frame|end_frame/iu.test(String(entry.role || ""))) continue
    add(entry.asset_id || entry.id, entry.name)
  }
  const rank = (kind) => (kind === "characters" ? 0 : kind === "scenes" ? 1 : 2)
  return orderedIds
    .map((id) => ({ id, ...assetIndex.get(id) }))
    .filter((entry) => entry.kind)
    .sort((a, b) => rank(a.kind) - rank(b.kind))
    .map((entry) => ({ id: entry.id, name: entry.name, kind: entry.kind, label: SLOT_KIND[entry.kind] || PROMPT_PACK_SLOT.asset }))
}

function escapeRegExp(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

function replaceSlotLabel(text, label, marker) {
  const escaped = escapeRegExp(label)
  const guarded = /[0-9]$/.test(label) ? `${escaped}(?![0-9])` : escaped
  return text.replace(new RegExp(guarded, "gu"), marker)
}

function assetMarkerFor(kind, lang = "zh") {
  return slotKindForLang(lang)[kind] || slotsForLang(lang).asset
}

function slotForRefKind(kind, lang = "zh") {
  return slotKindForLang(lang)[kind] || ""
}

function sliderFallbackSlot(lang = "zh") {
  return slotsForLang(lang).asset
}

/**
 * 把编译器产出的提示词正文改写成《项目名》_分镜提示词包.md 的“投喂正文”。
 * 约束随厂商 dialect 改变：语言、时间轴是否保留、是否使用厂商编号语法、
 * 是否六段式换行（详见 prompt-dialect.mjs）。
 */
export function formatDeliveryPrompt({
  compiledPrompt = "",
  shot = {},
  promptItem = {},
  assets = {},
  assetIndex = buildAssetIndex(assets),
  toneStyle = "",
  frameContinuity = null,
  dialect = null,
  referenceList = null,
} = {}) {
  const lang = dialect?.lang === "en" ? "en" : "zh"
  const slots = slotsForLang(lang)
  const slotKind = slotKindForLang(lang)
  const toneLabel = lang === "en" ? "Tone & Style" : "影调风格"
  const multiline = dialect?.multiline === true
  const timelineRequired = dialect?.timeline_required === true
  const numbered = dialect?.numbered_references === true
  let text = cleanStr(compiledPrompt)
  if (!text) return ""
  if (!multiline) text = text.replace(/\s*\n+\s*/gu, "")
  const continuity = frameContinuity || promptItem.frame_continuity || {}
  const mode = cleanStr(continuity.mode)
  const startCue = /(?:首尾帧起始[：:][^。]*。|(?:Frame Continuity Start|Start-End Frame Transition)[^.]*\.\s*)/u

  // 1. 首尾帧起始衔接：不使用“首尾帧起始：……”文字代号，改用与插图一致的槽位标记
  if (mode === "continue_prev_end_frame") {
    if (startCue.test(text)) text = text.replace(startCue, slots.previous_end_frame)
    else if (!text.startsWith(slots.previous_end_frame)) text = `${slots.previous_end_frame}${text}`
  } else if (mode === "start_end_frames") {
    if (startCue.test(text)) {
      text = text.replace(startCue, lang === "en"
        ? `From ${slots.start_frame} transition naturally to ${slots.end_frame}. `
        : `从 ${slots.start_frame} 自然过渡至 ${slots.end_frame}。`)
    } else {
      text = lang === "en"
        ? `From ${slots.start_frame} transition naturally to ${slots.end_frame}. ${text}`
        : `从 ${slots.start_frame} 自然过渡至 ${slots.end_frame}。${text}`
    }
  } else {
    text = text.replace(startCue, "")
  }

  // 2. 非编号语法的厂商：把 图1 / @Image1 / <Picture 1> 统一改写着描述槽位；
  //    编号语法厂商（reference_list / h3_six_section / multi_prompt）保留 compile 标签。
  if (!numbered) {
    const labelPairs = []
    for (const entry of promptItem.asset_manifest || []) {
      const label = cleanStr(entry.label)
      if (!label) continue
      const role = cleanStr(entry.role)
      let marker = ""
      if (/start_frame|end_frame/iu.test(role) || /首帧|尾帧|first frame|last frame/iu.test(label)) {
        marker = /end_frame|尾帧|last frame/iu.test(`${role} ${label}`) ? slots.end_frame : slots.start_frame
      } else {
        const entryAsset = assetIndex.get(cleanId(entry.asset_id || entry.id))
        if (!entryAsset) continue
        marker = assetMarkerFor(entryAsset.kind, lang)
      }
      labelPairs.push([label, marker])
    }
    labelPairs.sort((a, b) => b[0].length - a[0].length)
    for (const [label, marker] of labelPairs) text = replaceSlotLabel(text, label, marker)
  }
  // 清理 “@（人物参考图） 小禾” 里多余的半角空格
  for (const slot of Object.values(slots)) {
    text = text.replace(new RegExp(`${escapeRegExp(slot)}[ \\t]+`, "gu"), slot)
  }

  // 3. 去掉编译器内部语义说明，只留可执行画面描述
  const timecodePattern = /(?:^|(?<=。)|(?<=，))\s*\d+(?:\.\d+)?\s*(?:-|–|~|至)\s*\d+(?:\.\d+)?\s*(?:s|秒)[ \t]*/gu
  text = text
    .replace(/参考资产语义[^。\n]*。?/gu, "")
    .replace(/人物外貌、发型、年龄、肤色和服装严格使用人物参考图，不再重复描述；只表现本镜状态。/gu, "")
    .replace(/Use the bound identity reference[^.]*\./gu, "")
    .replace(/动作幅度(?:克制|自然|舒展)[，,]?/gu, "")
    .replace(/节奏(?:缓慢|平稳|利落)[，,]?/gu, "")
    .replace(/人物真实同步张嘴说话，口型与语音精准匹配，非画外音旁白。/gu, "")
  // 时间轴必填的厂商（timeline=required）必须保留时间码；其他厂商去掉时间码
  if (!timelineRequired) text = text.replace(timecodePattern, "")

  // PixVerse V7 等使用方括号时间码的厂商：0-4s → [0-4s]
  if (dialect?.timeline_style === "bracket") {
    text = text.replace(/(?:^|(?<=。)|(?<=，))\s*(\d+(?:\.\d+)?)\s*(?:-|–|~|至)\s*(\d+(?:\.\d+)?)\s*(?:s|秒)[ \t]*/gu, "[$1s-$2s] ")
  }

  // 4. 为尚未带槽位标记的挂图资产补标记（清理后仍然缺标记的也补）
  const manifestSlots = new Map()
  for (const entry of promptItem.asset_manifest || []) {
    if (/start_frame|end_frame/iu.test(cleanStr(entry.role))) continue
    const id = cleanId(entry.asset_id || entry.id)
    if (id && cleanStr(entry.label)) manifestSlots.set(id, cleanStr(entry.label))
  }
  const refs = (referenceList || referenceListForShot(shot, promptItem, assets, assetIndex)).map((ref) => ({
    ...ref,
    slot: ref.slot || (numbered ? (manifestSlots.get(ref.id) || ref.label) : slotKind[ref.kind]) || slots.asset,
  }))
  const prefixRank = (kind) => (kind === "scenes" ? 0 : kind === "characters" ? 1 : 2)
  const prefixParts = []
  for (const ref of [...refs].sort((a, b) => prefixRank(a.kind) - prefixRank(b.kind))) {
    const marker = ref.slot
    const name = ref.name || ref.id
    if (text.includes(`${marker}${name}`) || (numbered && text.includes(marker))) continue
    prefixParts.push(`${marker}${name}`)
  }
  if (prefixParts.length && !multiline) {
    const lead = lang === "en" ? `${prefixParts.join(", ")}. ` : `${prefixParts.join("，")}。`
    if (text.startsWith(slots.previous_end_frame)) {
      text = `${slots.previous_end_frame}${lead}${text.slice(slots.previous_end_frame.length)}`
    } else {
      text = `${lead}${text}`
    }
  }

  const cleanTone = cleanStr(toneStyle).replace(/^(?:影调风格|Tone & Style)[：:]\s*/iu, "").replace(/[。.\s]+$/u, "")

  // 5. h3 六段式：保留换行与六段标题，影调风格已写在 summary 内，不再挪到末尾
  if (multiline) {
    let body = text
      .replace(/\n{3,}/gu, "\n\n")
      .replace(/[ \t]+\n/gu, "\n")
      .replace(/。{2,}/gu, "。")
      .trim()
    if (cleanTone && !/(?:影调风格|Tone & Style)/u.test(body)) {
      body = body.replace(/^summary:/mu, `summary: ${toneLabel}: ${cleanTone}。`)
    }
    return body
  }

  // 6. 其他厂商：影调风格统一放到段末（且整段只保留一次）
  text = text.replace(/影调风格[：:][^。]*。?/gu, "").replace(/Tone & Style\s*[:：][^.]*\.?/giu, "")
  const normalized = text
    .replace(/。{2,}/gu, "。")
    .replace(/\s+([，。；：、])/gu, "$1")
    .replace(/\s{2,}/gu, " ")
    .replace(/^[\s，。；]+/u, "")
    .trim()
  if (!normalized) return ""
  if (lang === "en") {
    return `${trimEndPunct(normalized)}. ${toneLabel}: ${cleanTone}.`
  }
  return `${trimEndPunct(normalized)}。影调风格：${cleanTone}。`
}

/**
 * 《项目名》_分镜提示词包.md 的投喂正文格式硬校验。
 * 只检查“能否直接整段复制投喂”的格式契约，并随厂商 dialect 切换：
 * 语言、时间轴、六段式、编号参考语法、提示词上限。
 */
export function lintPromptPackSegment(segment = {}) {
  const errors = []
  const warnings = []
  const text = cleanStr(segment.compiled_prompt)
  const continuity = segment.frame_continuity || {}
  const dialect = segment.prompt_dialect || {}
  const lang = dialect.lang === "en" ? "en" : "zh"
  const slots = slotsForLang(lang)
  const numbered = dialect.numbered_references === true
  const multiline = dialect.multiline === true
  const timelineRequired = dialect.timeline_required === true
  const toneLabel = lang === "en" ? "Tone & Style" : "影调风格"
  if (!text) errors.push("投喂正文为空（编译未通过）")
  if (!multiline && /[\r\n]/u.test(text)) errors.push("投喂正文必须为单段，不得换行")
  if (multiline) {
    if (!/(?:影调风格|Tone & Style)[：:]/u.test(text)) errors.push("六段式投喂正文的 summary 须显式包含影调风格")
  } else {
    const toneCount = (text.match(new RegExp(`${escapeRegExp(toneLabel)}[：:]`, "gu")) || []).length
    const hasTail = new RegExp(`${escapeRegExp(toneLabel)}[：:][^。.]+[。.]$`, "u").test(text)
    if (toneCount !== 1 || !hasTail) errors.push(`投喂正文必须以且仅以“${toneLabel}：……。”收尾`)
  }
  if (/首尾帧起始[：:]/u.test(text)) errors.push("投喂正文不得使用“首尾帧起始：”文字代号，改用 @（上一镜尾帧）")
  if (numbered) {
    for (const ref of segment.reference_list || []) {
      if (ref.slot && !text.includes(ref.slot)) errors.push(`挂图资产 ${ref.name || ref.id} 缺少厂商编号槽位 ${ref.slot}`)
    }
  } else {
    if (/@Image\d+|@Video\d+|<Picture\s*\d+>|(?<![（])图\d+/u.test(text)) errors.push("投喂正文仍含厂商编号式参考图写法（图1/@Image1/<Picture 1>）")
    if ((segment.reference_list || []).length && !/@（(?:人物参考图|资产参考图|character reference image|asset reference image)）/u.test(text)) errors.push("投喂正文缺少人物/资产参考图槽位标记")
  }
  if (timelineRequired && !/\d+(?:\.\d+)?s?\s*(?:-|–|~|至)\s*\d+(?:\.\d+)?s?/u.test(text)) {
    errors.push("该厂商时间轴必填：正文缺 `0-3s …` 这类时间码")
  }
  if (/\b(?:char|scene|prop|CHAR|SCENE|PROP|BG|VOICE)_[A-Za-z0-9_]+|\bshot_id\b|\baction_id\b/u.test(text)) errors.push("投喂正文含内部 ID 或字段名")
  if (continuity.mode === "continue_prev_end_frame" && !text.startsWith(slots.previous_end_frame)) errors.push("承接上一镜的镜头正文必须以 @（上一镜尾帧） 开头")
  if (continuity.mode === "start_end_frames" && (!text.includes(slots.start_frame) || !text.includes(slots.end_frame))) errors.push("首尾帧插值镜头须同时出现 @（首帧静帧） 与 @（尾帧静帧）")
  for (const match of text.matchAll(/@（[^）]*）/gu)) {
    if (!SLOT_TOKENS.includes(match[0])) errors.push(`投喂正文含未定义槽位标记 ${match[0]}`)
  }
  for (const ref of segment.reference_list || []) {
    const marker = ref.slot || assetMarkerFor(ref.kind, lang)
    if (!text.includes(marker)) errors.push(`挂图资产 ${ref.name || ref.id} 缺少 ${marker} 槽位标记`)
  }
  if (segment.prompt_measure?.ok === false) {
    errors.push(`投喂正文超限：${segment.prompt_measure.value}/${segment.prompt_measure.limit} ${segment.prompt_measure.counting}`)
  }
  if (lang === "en" && (text.match(/[\u4e00-\u9fff]/gu) || []).length > 12) {
    warnings.push("英文厂商的投喂正文仍含较多中文，请检查语言纯度")
  }
  return { ok: errors.length === 0, errors: [...new Set(errors)], warnings: [...new Set(warnings)] }
}

/** 起幅方式标签（制作备注，不投喂给模型）。 */
export function startModeLabel(frameContinuity = {}) {
  const mode = cleanStr(frameContinuity.mode)
  if (mode === "continue_prev_end_frame") {
    const prev = cleanStr(frameContinuity.prev_shot_id)
    return prev ? `承接上一镜（${prev}）尾帧作首帧` : "承接上一镜尾帧作首帧"
  }
  if (mode === "start_end_frames") return "首尾帧插值（先出两张静帧再插值）"
  return "独立起幅"
}

function titleForShot(shot = {}, sceneTitle = "") {
  return cleanStr(
    shot.framing_title || shot.shot_title || shot.title || shot.segment_title
    || shot.narrative_title || shot.intent || shot.narrative_purpose || ""
  ) || cleanStr(sceneTitle) || cleanStr(shot.shot_id) || "未命名镜头"
}

export function buildStructuredPromptPack(pack = {}, options = {}) {
  const projectName = cleanStr(pack.project?.name || options.projectName || "未命名项目")
  const meta = pack.meta || pack.storyboard_meta || {}
  const genre = cleanStr(options.genre || meta.genre_label || (Array.isArray(meta.genres) ? meta.genres.join(" / ") : "") || "写实剧情")
  const visualTone = cleanStr(options.visualTone || meta.visual_tone || "写实电影、35mm 胶片质感、自然光")
  const projectToneStyle = cleanStr(options.toneStyle || meta.tone_style || pack.project?.tone_style || pack.project?.["影调风格"] || "")
  const defaultToneStyle = resolveToneStyle({ tone_style: projectToneStyle }, { lang: "zh" })
  const firstPrompt = (pack.prompts || [])[0] || {}
  const vendorProfile = cleanStr(options.vendor || firstPrompt.vendor_id || firstPrompt.vendor || pack.vendor_selection?.vendor_id || "未指定厂商")
  const aspectRatio = cleanStr(options.aspect || firstPrompt.compiled_parameters?.aspect_ratio || meta.aspect_ratio || "9:16")
  const audioMode = cleanStr(options.audioMode || meta.audio_mode || "native_sync")

  const assets = {
    characters: (pack.assets?.characters || []).map((item) => normalizeAssetEntry(item, "characters")),
    scenes: (pack.assets?.scenes || []).map((item) => normalizeAssetEntry(item, "scenes")),
    props: (pack.assets?.props || []).map((item) => normalizeAssetEntry(item, "props")),
  }
  const assetIndex = buildAssetIndex(pack.assets || assets)

  const shotById = new Map((pack.shots || []).map((shot) => [cleanId(shot.shot_id || shot.id), shot]))
  const sceneNameById = new Map((pack.assets?.scenes || []).map((scene) => [cleanId(scene.id || scene.scene_id), cleanStr(scene.name)]))

  const videoPromptGroups = []
  const negativeTerms = new Set(DEFAULT_UNIVERSAL_NEGATIVE_ZH.split(/[,，]/u).map(cleanStr).filter(Boolean))

  for (const [idx, item] of (pack.prompts || []).entries()) {
    const shotId = cleanStr(item.shot_id || item.source_prompt_id || `S${String(idx + 1).padStart(2, "0")}`)
    const shot = shotById.get(cleanId(shotId)) || (pack.shots || [])[idx] || {}
    const sceneId = cleanStr(shot.scene_id || "SCENE_01")
    const sceneTitle = cleanStr(shot.scene_title || sceneNameById.get(cleanId(sceneId)) || sceneId)
    const sceneDisplay = sceneDisplayFor(shot, sceneNameById)
    const dialogue = dialogueOf(shot)
    const dialogueMode = resolveDialogueMode(shot) || (dialogue ? "on_screen" : "none")
    const dialogueSpeaker = cleanStr(shot.dialogue_speaker || shot.speaker)
    const speakingRateRaw = cleanStr(shot.voice_profile?.speaking_rate || shot.speech_rate || (dialogue ? "normal" : ""))
    const speakingRateZh = speakingRateRaw ? localizeSpeakingRate(speakingRateRaw, "zh") : ""
    const voiceTimbre = cleanStr(shot.voice_profile?.timbre || "")
    const prevPrompt = idx > 0 ? (pack.prompts || [])[idx - 1] : null
    const prevShotId = prevPrompt ? cleanStr(prevPrompt.shot_id || prevPrompt.source_prompt_id) : ""
    const prevShot = prevShotId ? (shotById.get(cleanId(prevShotId)) || (pack.shots || [])[idx - 1] || null) : null
    const vendorId = cleanStr(item.vendor_id || item.vendor || vendorProfile)
    const capability = capabilityFor(vendorId, options.catalog) || capabilityFor(vendorProfile, options.catalog)
    const dialect = promptDialectFor(capability || { prompt_template: "standard", lang: "zh", prompt_counting: "characters" })
    const toneStyle = resolveToneStyle(shot, { lang: dialect.lang, toneStyle: projectToneStyle })
    const frameContinuity = item.frame_continuity || resolveFrameContinuity(shot, { prevShot, lang: dialect.lang, modality: item.modality || "" })
    const rawPrompt = cleanStr(item.compiled_prompt || item.prompt || item.request?.prompt)
    const manifestSlotById = new Map()
    for (const entry of item.asset_manifest || []) {
      if (/start_frame|end_frame/iu.test(cleanStr(entry.role))) continue
      const id = cleanId(entry.asset_id || entry.id)
      if (id && cleanStr(entry.label)) manifestSlotById.set(id, cleanStr(entry.label))
    }
    const referenceList = referenceListForShot(shot, item, pack.assets || assets, assetIndex).map((ref) => ({
      ...ref,
      slot: dialect.numbered_references
        ? (manifestSlotById.get(ref.id) || ref.label)
        : (slotForRefKind(ref.kind, dialect.lang) || sliderFallbackSlot(dialect.lang)),
    }))
    const compiledPrompt = formatDeliveryPrompt({
      compiledPrompt: rawPrompt,
      shot,
      promptItem: item,
      assets: pack.assets || assets,
      assetIndex,
      toneStyle,
      frameContinuity,
      dialect,
      referenceList,
    })
    const neg = cleanStr(item.negative_prompt)
    if (neg) {
      for (const term of neg.split(/[,，;；、]/u).map(cleanStr).filter(Boolean)) negativeTerms.add(term)
    }
    const startMode = startModeLabel(frameContinuity)
    const endFrameRef = cleanStr(frameContinuity.end_frame_ref)
    const strongPhysicalAction = frameContinuity.mode === "start_end_frames"
    const title = titleForShot(shot, sceneTitle)
    const segment = {
      index: idx + 1,
      shot_id: shotId,
      vendor_id: vendorId,
      mode: item.modality || shot.ai_mode || "",
      title,
      duration_sec: item.duration_sec ?? shot.duration_sec ?? null,
      scene: sceneDisplay,
      dialogue,
      dialogue_display: dialogueDisplayOf(shot),
      dialogue_mode: dialogueMode,
      dialogue_speaker: dialogueSpeaker,
      voice_timbre: voiceTimbre,
      speaking_rate: speakingRateRaw,
      speaking_rate_zh: speakingRateZh,
      tone_style: toneStyle,
      frame_continuity: frameContinuity,
      compiled_prompt: compiledPrompt,
      raw_compiled_prompt: rawPrompt,
      negative_prompt: neg,
      status: cleanStr(item.status || "draft"),
      llm_rewrite: item.prompt_rewrite_applied ? (item.prompt_rewrite || null) : null,
      reference_list: referenceList,
      prompt_dialect: dialect,
      prompt_measure: checkPromptLimit(compiledPrompt, capability || {}, item.modality || shot.ai_mode || ""),
      production_note: {
        reference_list: referenceList.map((ref) => `\`${ref.id}\` ${ref.name}${dialect.numbered_references && ref.slot ? ` → ${ref.slot}` : ""}`.trim()),
        start_mode: startMode,
        end_frame_ref: endFrameRef,
        strong_physical_action: strongPhysicalAction
          ? "按首尾帧插值流程，先出首尾两张静帧再插值，避免穿模"
          : "",
      },
    }
    segment.format_check = lintPromptPackSegment(segment)
    videoPromptGroups.push({
      group_index: idx + 1,
      scene_id: sceneId,
      scene_title: title,
      summary: cleanStr(shot.intent || shot.narrative_purpose || ""),
      segments: [segment],
    })
  }

  const totalCount = (pack.prompts || []).length
  const passedCount = (pack.prompts || []).filter((item) => item.status === "success").length

  const usageNotes = [
    "**先出资产图**：用第一部分提示词生成并锁定角色/场景/道具设定图，人工审核一致性。",
    "**再看制作备注 / 投喂正文**：每镜先读制作备注里的挂图清单与起幅方式（给自己看），再复制整段正文给视频模型。正文里的每个 `@（…）` 是一个插图/插帧位置，按括号内标注上传对应图：人物参考图/资产参考图/上一镜尾帧/首帧静帧/尾帧静帧。",
    "**首尾帧衔接**：真正的衔接靠「上传上一镜尾帧图作为本镜首帧图」这个动作，不靠文字代号；正文开头的 `@（上一镜尾帧）` 即标示该首帧位。",
    `**口型与音频**：当前厂商档案 ${vendorProfile}，音频模式 ${audioMode}；若模型支持原生音频，正文对白可驱动口型；否则后期配音，可删去对白句。`,
    "**画面文字**：字幕、片尾字按平台规范后期添加，不写进提示词正文。",
    `**编译状态**：${passedCount}/${totalCount} 个片段通过 film-studio 镜头契约与词表校验（status=success）。`,
  ]

  const vendorConstraints = []
  const seenVendors = new Set()
  for (const group of videoPromptGroups) for (const segment of group.segments) {
    const dialect = segment.prompt_dialect
    if (!dialect || seenVendors.has(segment.vendor_id)) continue
    seenVendors.add(segment.vendor_id)
    vendorConstraints.push({
      vendor_id: segment.vendor_id,
      lang: dialect.lang,
      template: dialect.template,
      template_label: dialect.template_label,
      timeline_required: dialect.timeline_required,
      numbered_references: dialect.numbered_references,
      reference_syntax: dialect.reference_syntax,
      negative_field: dialect.negative_field,
      prompt_counting: dialect.prompt_counting,
      max_duration_sec: dialect.max_duration_sec,
      supports_audio: dialect.supports_audio,
      rules: dialect.rules,
      summary: dialect.summary,
    })
  }
  const headerCapability = capabilityFor(vendorProfile, options.catalog) || capabilityFor(vendorConstraints[0]?.vendor_id || "", options.catalog)
  const headerNegativeField = cleanStr(headerCapability?.negative_field || vendorConstraints[0]?.negative_field || "")

  return {
    schema_version: "dsh-prompt-pack/1.2",
    title: `《${projectName}》分镜提示词包`,
    draft: pack.draft === true,
    header: {
      generator: "film-studio",
      genre,
      visual_tone: visualTone,
      tone_style: defaultToneStyle,
      vendor_profile: vendorProfile,
      aspect_ratio: aspectRatio,
      audio_mode: audioMode,
      negative_field: headerNegativeField,
    },
    reading_notes: [...READING_NOTES],
    vendor_constraints: vendorConstraints,
    assets,
    video_prompt_groups: videoPromptGroups,
    universal_negative_prompt: [...negativeTerms].join(", "),
    compile_summary: { passed: passedCount, total: totalCount },
    format_check: {
      ok: videoPromptGroups.every((group) => group.segments.every((segment) => segment.format_check?.ok !== false)),
      errors: videoPromptGroups.flatMap((group) => group.segments.flatMap((segment) => segment.format_check?.errors || [])),
    },
    usage_notes: usageNotes,
    video_reading_note: VIDEO_READING_NOTE,
  }
}

function normalizeStructured(pack, options) {
  const structured = pack.prompt_pack
  if (structured && Array.isArray(structured.video_prompt_groups) && structured.schema_version === "dsh-prompt-pack/1.2") {
    return structured
  }
  return buildStructuredPromptPack(pack, options)
}

export function renderPromptPackMarkdown(pack = {}, options = {}) {
  const structured = normalizeStructured(pack, options)
  const lines = []
  const draftBanner = structured.draft ? "（草稿预览）" : ""

  lines.push(`# ${structured.title}${draftBanner}`)
  lines.push("")
  lines.push(`> 由 ${structured.header.generator} 生成。题材：${structured.header.genre}。视觉基调：${structured.header.visual_tone}。`)
  lines.push(`> 影调风格：${structured.header.tone_style}。`)
  lines.push(`> 视频厂商档案：${structured.header.vendor_profile}，画幅 ${structured.header.aspect_ratio}。`)
  for (const constraint of structured.vendor_constraints || []) {
    lines.push(`> 厂商提示词约束（${constraint.vendor_id}）：${constraint.summary}。`)
  }
  lines.push("")

  // 阅读说明（重要）
  lines.push("## 阅读说明（重要）")
  lines.push("")
  for (const note of structured.reading_notes || []) {
    lines.push(note)
    lines.push("")
  }

  // 目录（与最终稿一致：只列一级目录）
  lines.push("## 目录")
  lines.push("")
  lines.push("- [一、素材资产提示词](#一素材资产提示词)")
  lines.push("- [二、视频生成提示词](#二视频生成提示词)")
  lines.push("- [三、通用负面提示词](#三通用负面提示词)")
  lines.push("- [四、使用说明](#四使用说明)")
  lines.push("")

  // 一、素材资产提示词
  lines.push("## 一、素材资产提示词")
  lines.push("")
  lines.push("用途：先生成并人工审核锁定静态设定图，作为下方视频提示词的参考资产。每条已内置负面约束，可直接复制。")
  lines.push("")

  const renderAssetSection = (title, entries, showAnchors) => {
    lines.push(`### ${title}`)
    lines.push("")
    if (!entries.length) {
      lines.push("（暂无已登记资产）")
      lines.push("")
      return
    }
    for (const entry of entries) {
      lines.push(`#### ${entry.name}${entry.id ? ` \`${entry.id}\`` : ""}`)
      lines.push("")
      lines.push(`- **中文**：${entry.prompt_zh || "（待补全）"}`)
      lines.push("")
      lines.push(`- **英文**：${entry.prompt_en || "（待补全）"}`)
      if (showAnchors) {
        lines.push("")
        lines.push(`- **跨镜锚点**：${entry.anchors?.length ? entry.anchors.join("；") : "（待补全）"}`)
      }
      lines.push("")
    }
  }

  renderAssetSection("角色", structured.assets.characters, true)
  renderAssetSection("场景", structured.assets.scenes, false)
  renderAssetSection("道具", structured.assets.props, false)

  // 二、视频生成提示词
  lines.push("## 二、视频生成提示词")
  lines.push("")
  lines.push(`> ${structured.video_reading_note || VIDEO_READING_NOTE}`)
  lines.push("")

  for (const group of structured.video_prompt_groups) {
    for (const seg of group.segments) {
      lines.push(`### 镜头 ${group.group_index}｜${seg.title || group.scene_title}`)
      lines.push("")
      const durLabel = seg.duration_sec != null ? `${seg.duration_sec} 秒` : "未定时长"
      lines.push(`- 时长：${durLabel} ｜ 场景：${seg.scene || "未标注场景"}`)
      lines.push(`- 厂商：${seg.vendor_id || structured.header.vendor_profile}${seg.prompt_dialect?.template_label ? `（${seg.prompt_dialect.template_label}）` : ""}`)
      lines.push(`- 对白：${seg.dialogue_display || "无对白"}`)
      lines.push("")
      lines.push("**制作备注（给出图/剪辑时看，勿复制给模型）**")
      lines.push("")
      const note = seg.production_note || {}
      const refList = (note.reference_list || []).join("；")
      lines.push(`- 挂图清单：${refList || "（无挂图资产）"}`)
      lines.push(`- 起幅方式：${note.start_mode || "独立起幅"}`)
      if (note.end_frame_ref) lines.push(`- 尾帧输出：\`${note.end_frame_ref}\`（供下一镜挂图）`)
      if (note.strong_physical_action) lines.push(`- 强物理动作：${note.strong_physical_action}`)
      lines.push("")
      lines.push("```text")
      lines.push(seg.compiled_prompt || `（编译未通过：status=${seg.status}）`)
      lines.push("```")
      lines.push("")
    }
  }

  // 三、通用负面提示词
  lines.push("## 三、通用负面提示词")
  lines.push("")
  lines.push("```text")
  lines.push(structured.universal_negative_prompt)
  lines.push("```")
  lines.push("")
  const negativeField = cleanStr(structured.header.negative_field)
  lines.push(negativeField
    ? `${structured.header.vendor_profile} 通过 ${negativeField} 字段提交上述负面词。`
    : `${structured.header.vendor_profile} 没有独立负面词字段；上述负面词已按厂商约束以内联方式并入各镜投喂正文，不要另传 negative_prompt。`)
  lines.push("")

  // 四、使用说明
  lines.push("## 四、使用说明")
  lines.push("")
  structured.usage_notes.forEach((note, idx) => {
    lines.push(`${idx + 1}. ${note}`)
  })
  lines.push("")

  return lines.join("\n")
}
