import {mapPromptQuotes,promptQuotes} from '../storyboard/prompt-quotes.mjs'
import {spatialBodyErrors} from '../production/scene-space.mjs'
import { resolveFrameContinuity, resolveToneStyle } from "../storyboard/prompt-linter.mjs"
import { checkPromptLimit, promptDialectFor } from "../storyboard/prompt-dialect.mjs"
import {readStyle} from '../storyboard/style-lock.mjs'
import {deliveryOptics,resolver} from '../storyboard/prompt-body.mjs'
import {cameraInstructions,photographyOmissions,visualInstructions} from '../production/optics.mjs'
import {hasShotMarker} from '../production/voice-cues.mjs'

/** 描述性槽位供手动插帧；有原生编号或命名语法时使用模型的标记。 */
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

export function sceneIdList(shot = {}) {
  const raw = [shot.scene_id, ...(Array.isArray(shot.scene_ids) ? shot.scene_ids : [])]
  const parts = raw.flatMap((value) => cleanStr(value).split(/[，,、/|\s]+/u)).map(cleanId).filter(Boolean)
  return [...new Set(parts)]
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

const sections = ["subject_definitions", "summary", "retention_analysis", "detailed_description", "overall_soundscape", "non_diegetic_music"]
const rangePattern = /(?<![\d.\-])(?:\[\s*)?(\d+(?:\.\d+)?)\s*(?:s|秒)?\s*(?:-|–|~|至)\s*(\d+(?:\.\d+)?)\s*(?:s|秒)(?![A-Za-z\d])(?:\s*\])?/gu
const nativeToken = /\[(?:Image|Video|Audio)\s*\d+\]|<(?:Picture|Audio|Video)\s*\d+>|@(?:Image|Element|Video|Audio)\d+|图\d+/giu

function referencesForDelivery(shot, item, assets, assetIndex, dialect, capability, modality) {
  if (["t2v", "i2v", "start_end", "v2v"].includes(modality)) return []
  const visual = row => row && !row.archive_only && !/^(?:start_frame|end_frame|first_frame|last_frame|videos?|audios?|voice)$/iu.test(row.role || "")
  const manifest = (item.asset_manifest || []).filter(visual)
  const supplied = manifest.length ? manifest : (shot.reference_images || []).filter(visual)
  if (modality === "multi_shot" && !supplied.length) return []
  const list = supplied.length ? supplied.map((row, index) => {
    const id = cleanId(row.asset_id || row.id)
    const asset = assetIndex.get(id)
    const kind = asset?.kind || (row.role === "scene" ? "scenes" : row.role === "prop" ? "props" : "characters")
    return { id, kind, ...(row.purpose ? {purpose: row.purpose} : {}), name: asset?.name || row.name || `参考图 ${index + 1}`, label: row.label }
  }) : referenceListForShot(shot, item, assets, assetIndex)
  const template = capability.reference_label_template || (dialect.multiline ? "<Picture {n}>" : "@Image{n}")
  return list.map((ref, i) => {
    const label = cleanStr(ref.label)
    let slot = assetMarkerFor(ref.kind, dialect.lang)
    if (dialect.named_references) slot = /^@[a-z][\w-]*$/iu.test(label) ? label : `@image${i + 1}`
    else if (dialect.numbered_references) slot = template.replaceAll("{n}", String(i + 1))
    const name = dialect.lang === "en" && /\p{Script=Han}/u.test(ref.name) ? assetIndex.get(ref.id)?.item?.name_en || `Reference ${i + 1}` : ref.name
    return { ...ref, label: label || slot, slot, prompt_name: name }
  })
}

/** One pure, shared finalization boundary. Export never edits already-reviewed text. */
export function finalizePromptText({ compiledPrompt, shot = {}, promptItem = {}, assets = {}, assetIndex = buildAssetIndex(assets), toneStyle, frameContinuity, capability = {}, modality, prevShot = null, alreadyFinal = false } = {}) {
  const mode = modality || promptItem.modality || shot.ai_mode || ""
  const dialect = promptDialectFor(capability, mode)
  const lang = dialect.lang
  const tone = cleanStr(toneStyle || promptItem.tone_style || resolveToneStyle(shot, { lang })).replace(/^(?:影调风格|Tone & Style)[：:]\s*/iu, "").replace(/[。.\s]+$/u, "")
  // Re-evaluate against the actual predecessor. A saved cue may predate a recut.
  const continuity = mode ? resolveFrameContinuity(shot,{prevShot,lang,modality:mode})
    : frameContinuity || promptItem.frame_continuity || resolveFrameContinuity(shot,{prevShot,lang})
  const refs = referencesForDelivery(shot, promptItem, assets, assetIndex, dialect, capability, mode)
  const spec=deliveryOptics(shot,lang),resolve=resolver(shot,assets,lang)
  const camera=spec?.focal_length || spec?.aperture ? resolve(cameraInstructions(spec,shot.spatial_lock,lang)) : ''
  const text = alreadyFinal ? String(compiledPrompt || "") : formatDeliveryPrompt({ compiledPrompt, shot, promptItem, assets, assetIndex, toneStyle: tone, frameContinuity: continuity, dialect, referenceList: refs, camera })
  // Local paths, signed URLs and compiler-only cue strings never belong to portable notes.
  const publicFrame = { mode: continuity.mode, input: continuity.input, reason: continuity.reason, prev_shot_id: continuity.prev_shot_id || "",
    start_frame_ref: /^@[^/\\\s]+$/u.test(continuity.start_frame_ref) ? continuity.start_frame_ref : "",
    end_frame_ref: /^@[^/\\\s]+$/u.test(continuity.end_frame_ref) ? continuity.end_frame_ref : "" }
  const result = { compiled_prompt: text, reference_list: refs, prompt_dialect: dialect, prompt_measure: checkPromptLimit(text, capability, mode), frame_continuity: publicFrame, tone_style: tone }
  const format = lintPromptPackSegment({ ...result, mode, duration_sec: promptItem.duration_sec ?? shot.duration_sec })
  if(camera){
    format.errors.push(...photographyOmissions(text,spec,{lang,resolve}))
    const image=visualInstructions(text)
    for(const param of [spec.focal_length,spec.aperture])if(param && !image.includes(param))format.errors.push(`投喂正文缺少摄影参数 ${param}，须重新编译并复审`)
  }
  format.errors.push(...spatialBodyErrors(text,shot.spatial_lock,resolve,lang))
  if (Number(capability.max_reference_images) > 0 && refs.length > capability.max_reference_images) format.errors.push(`挂图超过模型上限 ${capability.max_reference_images}`)
  if (mode === "multi_ref" && !refs.length && !shot.reference_videos?.length) format.errors.push("多参考模式缺少参考素材")
  format.ok = format.errors.length === 0
  return { ...result, format_check: format }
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
  camera = '',
} = {}) {
  const lang = dialect?.lang === "en" ? "en" : "zh"
  const slots = slotsForLang(lang)
  const slotKind = slotKindForLang(lang)
  const toneLabel = lang === "en" ? "Tone & Style" : "影调风格"
  const multiline = dialect?.multiline === true
  const timelineRequired = dialect?.timeline_required === true
  const numbered = dialect?.numbered_references === true || dialect?.named_references === true
  let text = cleanStr(compiledPrompt)
  if (!text) return ""
  const lines = []
  text = mapPromptQuotes(text, line => `\uE000${lines.push(line) - 1}\uE001`)
  if(camera){
    const known=visualInstructions(text)
    const details=camera.split(/[；;]\s*/u).filter(part=>!known.includes(part.replace(/^[^:：]+[:：]\s*/u,''))).join(lang==='en'?'; ':'；')
    if(details)text=multiline?text.replace(/^summary:\s*/mu,()=>`summary: ${details}。`):details+(lang==='en'?'. ':'。')+text
  }
  const restore = value => value.replace(/\uE000(\d+)\uE001/gu, (whole, index) => lines[index] ?? whole)
  if (!multiline) text = text.replace(/\s*\n+\s*/gu, lang === "en" ? " " : "")
  const continuity = frameContinuity || promptItem.frame_continuity || {}
  const mode = cleanStr(continuity.mode)
  const startCue = /(?:首尾帧起始[：:][^。\n]*。?|(?:Frame Continuity Start|Start-End Frame Transition):[^\n]*?(?:\(previous shot end frame\)|to the target end frame)\.?[ \t]*)/gu
  text = text.replace(startCue, "")
  const prepend = lead => multiline ? text.replace(/^detailed_description:\s*/mu, () => `detailed_description: ${lead}`) : lead + text
  if (mode === "continue_prev_end_frame" && !text.includes(slots.previous_end_frame)) {
    text = prepend(slots.previous_end_frame)
  } else if (continuity.input === "first" && !text.includes(slots.start_frame)) {
    text = prepend(slots.start_frame)
  } else if (mode === "start_end_frames" && !text.includes(slots.start_frame) && !text.includes(slots.end_frame)) {
    text = prepend(lang === "en" ? `From ${slots.start_frame} transition naturally to ${slots.end_frame}. ` : `从${slots.start_frame}自然过渡至${slots.end_frame}。`)
  }

  // 2. 非编号语法的厂商：把 图1 / @Image1 / <Picture 1> 统一改写着描述槽位；
  //    编号语法厂商（reference_list / h3_six_section / multi_prompt）保留 compile 标签。
  if (numbered) {
    for (const ref of referenceList || []) {
      if (ref.label && ref.label !== ref.slot && !ref.label.startsWith("@（")) text = replaceSlotLabel(text, ref.label, ref.slot)
    }
  } else {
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
  text = text
    .replace(/参考资产语义[^。\n]*。?/gu, "")
    .replace(/人物外貌、发型、年龄、肤色和服装严格使用人物参考图，不再重复描述；只表现本镜状态。/gu, "")
    .replace(/Use the bound identity reference[^.]*\./gu, "")
    .replace(/动作幅度(?:克制|自然|舒展)[，,]?/gu, "")
    .replace(/节奏(?:缓慢|平稳|利落)[，,]?/gu, "")
    .replace(/人物真实同步张嘴说话，口型与语音精准匹配，非画外音旁白。/gu, "")
  // 时间轴必填的厂商（timeline=required）必须保留时间码；其他厂商去掉时间码
  if (!timelineRequired) text = text.replace(rangePattern, "")

  // PixVerse V7 等使用方括号时间码的厂商：0-4s → [0-4s]
  if (dialect?.timeline_style === "bracket") {
    text = text.replace(rangePattern, "[$1s-$2s] ")
  }
  if (timelineRequired && !rangePattern.test(text) && Number(shot.duration_sec) > 0 && !shot.action_phases?.length) {
    const full = dialect.timeline_style === "bracket" ? `[0s-${shot.duration_sec}s] ` : `0-${shot.duration_sec}s `
    const head = [slots.previous_end_frame,slots.start_frame].find(slot=>text.startsWith(slot))
    text = head ? head + full + text.slice(head.length) : prepend(full)
  }
  rangePattern.lastIndex = 0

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
    const name = ref.prompt_name || ref.name || ref.id
    if (new RegExp(escapeRegExp(marker) + "\\s*" + escapeRegExp(name), "u").test(text) || (numbered && new RegExp(escapeRegExp(marker) + "(?![0-9])", "u").test(text))) continue
    prefixParts.push(`${marker}${numbered ? " " : ""}${name}`)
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
    if (prefixParts.length) text = text.replace(/^subject_definitions:[ \t]*/mu, () => `subject_definitions: ${prefixParts.join("；")}。`)
    let body = text
      .replace(/\n{3,}/gu, "\n\n")
      .replace(/[ \t]+\n/gu, "\n")
      .replace(/。{2,}/gu, "。")
      .trim()
    if (cleanTone && !/(?:影调风格|Tone & Style)/u.test(body)) {
      body = body.replace(/^summary:[^\n]*/mu, summary => `${trimEndPunct(summary)}${lang==='en'?'. Tone & Style: ':'。影调风格：'}${cleanTone}${lang==='en'?'.':'。'}`)
    }
    return restore(body)
  }

  // 6. 其他厂商：影调风格统一放到段末（且整段只保留一次）
  text = text.replace(/影调风格[：:][^。]*。?/gu, "").replace(/Tone & Style\s*[:：].*?(?:\.(?=\s|$)|$)/giu, "")
  const normalized = text
    .replace(/。{2,}/gu, "。")
    .replace(/\s+([，。；：、])/gu, "$1")
    .replace(/\s{2,}/gu, " ")
    .replace(/^[\s，。；]+/u, "")
    .trim()
  if (!normalized) return ""
  if (dialect?.template === 'directing') {
    const names = refs.filter(r=>r.kind==='characters' && (!r.purpose || r.purpose==='identity')).map(r=>r.name).filter(Boolean)
    const world = cleanStr(shot.scene_name || shot.scene_title || shot.narrative_purpose || shot.image_description)
    const scene = [shot.composition,shot.lighting].map(cleanStr).filter(Boolean).join('；')
    return restore(`【世界观】${world || '承接当前场景'}。【人物】${names.length ? names.join('、')+'按人物参考保持身份外观' : '保持已绑定主体，不新增人物'}。【风格】${cleanTone}。【场景】${scene || '保持参考空间与环境声'}。【完整脚本】${trimEndPunct(normalized)}。【负面清单】不加画外解说，不让配乐盖过现场声。`)
  }
  if (lang === "en") {
    return restore(`${trimEndPunct(normalized)}. ${toneLabel}: ${cleanTone}.`)
  }
  return restore(`${trimEndPunct(normalized)}。影调风格：${cleanTone}。`)
}

/**
 * 《项目名》_分镜提示词包.md 的投喂正文格式硬校验。
 * 只检查“能否直接整段复制投喂”的格式契约，并随厂商 dialect 切换：
 * 语言、时间轴、六段式、编号参考语法、提示词上限。
 */
function timelineErrors(text, duration, bracket) {
  let ranges = [...text.matchAll(rangePattern)]
  // An explicit full-length header may contain timed Chinese camera cues.
  // Keep validating their order and bounds without counting them as cuts.
  if(!bracket && ranges.length>1 && /^0(?:\.0+)?-\d+(?:\.\d+)?s$/u.test(ranges[0][0]) && Number(ranges[0][2])===Number(duration)){
    let end=0
    const inline=ranges.slice(1).every(r=>{
      const start=Number(r[1]),stop=Number(r[2])
      if(!r[0].includes('至') || !r[0].endsWith('秒') || start<end || stop<=start || stop>Number(duration) ||
        !/[\p{L}]/u.test(text.slice(r.index+r[0].length,r.index+r[0].length+16)))return false
      end=stop
      return true
    })
    if(inline)ranges=ranges.slice(0,1)
  }
  if (!ranges.length) return ["该厂商时间轴必填：正文缺带秒单位的连续时间码"]
  const errors = []
  let last = 0
  for (const [index, match] of ranges.entries()) {
    const start = Number(match[1]), end = Number(match[2])
    if (bracket && !/^\[\d+(?:\.\d+)?s-\d+(?:\.\d+)?s\]$/u.test(match[0])) errors.push("时间轴须使用 [0s-2s] 方括号时间码")
    if (start !== last || end <= start) errors.push("时间轴必须从0秒开始、连续递增，不允许重叠或空档")
    if (!/[\p{L}]/u.test(text.slice(match.index + match[0].length, ranges[index + 1]?.index))) errors.push("时间轴片段没有画面或声音描述")
    last = end
  }
  if (Number(duration) > 0 && last !== Number(duration)) errors.push(`时间轴结束于 ${last}s，须完整覆盖 ${duration}s`)
  return errors
}

export function lintPromptPackSegment(segment = {},audio) {
  const errors = []
  const warnings = []
  const source = cleanStr(segment.compiled_prompt)
  const parsed = promptQuotes(source,audio)
  errors.push(...parsed.errors)
  const text = mapPromptQuotes(source,undefined,undefined,parsed.spans)
  const continuity = segment.frame_continuity || {}
  const dialect = segment.prompt_dialect || {}
  const lang = dialect.lang === "en" ? "en" : "zh"
  const slots = slotsForLang(dialect.slot_lang || lang)
  const numbered = dialect.numbered_references === true || dialect.named_references === true
  const multiline = dialect.multiline === true
  const timelineRequired = dialect.timeline_required === true
  const toneLabel = lang === "en" ? "Tone & Style" : "影调风格"
  if (!text) errors.push("投喂正文为空（编译未通过）")
  if (/```|\[object Object\]|\{\s*"[^"\n]+"\s*:/u.test(cleanStr(segment.compiled_prompt))) errors.push("正文含代码块、JSON 或对象占位符")
  if (!multiline && /[\r\n]/u.test(text)) errors.push("投喂正文必须为单段，不得换行")
  if (dialect.template === 'directing') {
    if (!/^【世界观】.+【人物】.+【风格】.+【场景】.+【完整脚本】.+【负面清单】.+$/u.test(text)) errors.push('实时导演稿须包含完整的六段设定和脚本')
    if (!readStyle(text) || (text.match(/【风格】|(?:影调风格|Tone & Style)[：:]/giu) || []).length!==1) errors.push('实时导演稿须且仅须包含一个有效【风格】段')
  } else if (multiline) {
    const rows = text.split(/\r?\n/u)
    if (rows.length !== sections.length || sections.some((key, i) => !rows[i]?.startsWith(`${key}:`) || !rows[i].slice(key.length + 1).trim())) errors.push("六段式须按顺序提供六个非空章节")
    if (!/^summary:.*(?:影调风格|Tone & Style)[：:]\s*\S+/mu.test(text) || (text.match(/(?:影调风格|Tone & Style)[：:]/gu) || []).length !== 1) errors.push("六段式投喂正文的 summary 须且仅须包含一次影调风格")
  } else {
    const toneCount = (text.match(new RegExp(`${escapeRegExp(toneLabel)}[：:]`, "gu")) || []).length
    const hasTail = new RegExp(`${escapeRegExp(toneLabel)}[：:]\\s*[^。\\s.](?:[^。.]|\\.(?=\\d))*[。.]$`, "u").test(text)
    if (toneCount !== 1 || !hasTail) errors.push(`投喂正文必须以且仅以“${toneLabel}：……。”收尾`)
  }
  if (segment.tone_style && !dialect.slot_lang && !(lang==='en' && /\p{Script=Han}/u.test(segment.tone_style))) {
    const canon = s=>String(s).normalize('NFKC').replace(/[\s。.,，；;、]+/gu,'').toLowerCase()
    if (canon(readStyle(text))!==canon(segment.tone_style)) errors.push('投喂正文与锁定影调风格不一致')
  }
  if (/首尾帧起始[：:]/u.test(text)) errors.push("投喂正文不得使用“首尾帧起始：”文字代号，改用 @（上一镜尾帧）")
  const refs = segment.reference_list || []
  if (numbered) {
    const known = new Set(refs.map(ref => ref.slot))
    for (const token of text.match(nativeToken) || []) if (!known.has(token)) errors.push(`未绑定的参考槽位 ${token}`)
    if (dialect.named_references) for (const token of text.match(/@[\w-]+/gu) || []) if (!known.has(token)) errors.push(`未绑定的命名槽位 ${token}`)
    if (/@（(?:人物参考图|资产参考图|character reference image|asset reference image)）/u.test(text)) errors.push("不得混用描述槽位和厂商编号/命名语法")
  } else {
    if (/@Image\d+|@Video\d+|<Picture\s*\d+>|(?<![（])图\d+/u.test(text.replace(/构图(?=\d+(?:\.\d+)?秒)/gu," "))) errors.push("投喂正文仍含厂商编号式参考图写法（图1/@Image1/<Picture 1>）")
    if ((segment.reference_list || []).length && !/@（(?:人物参考图|资产参考图|character reference image|asset reference image)）/u.test(text)) errors.push("投喂正文缺少人物/资产参考图槽位标记")
  }
  if (segment.mode === "t2v" && (/@（[^）]+）|@(?:image|video|audio|element)\d+|\[(?:image|video|audio)\s*\d+\]/iu.test(text) || refs.length)) errors.push("文生视频不应引用未上传的图片或帧")
  if (timelineRequired) errors.push(...timelineErrors(text.split(/(?:影调风格|Tone & Style)[：:]/u)[0], segment.duration_sec, dialect.timeline_style === "bracket"))
  if (hasShotMarker(text) || /\b(?:char|scene|prop|CHAR|SCENE|PROP|BG|VOICE)_[A-Za-z0-9_]+|\bshot_id\b|\baction_id\b/u.test(text)) errors.push("投喂正文含内部 ID 或字段名")
  if (continuity.mode === "continue_prev_end_frame" && !(multiline ? text.includes(`detailed_description: ${slots.previous_end_frame}`) : text.startsWith(slots.previous_end_frame))) errors.push("承接上一镜的镜头正文必须以 @（上一镜尾帧） 开头")
  if (continuity.mode === "start_end_frames" && (!text.includes(slots.start_frame) || !text.includes(slots.end_frame))) errors.push("首尾帧插值镜头须同时出现 @（首帧静帧） 与 @（尾帧静帧）")
  // Frame markers are actual upload positions. They cannot double as identity references.
  const frames = [PROMPT_PACK_SLOT, PROMPT_PACK_SLOT_EN].flatMap(s=>[s.start_frame,s.end_frame,s.previous_end_frame])
  const found = [...text.matchAll(/@（[^）]*）/gu)].map(m=>m[0]).filter(t=>frames.includes(t))
  const pair = segment.mode==="start_end"
  const first = segment.mode==="i2v"
  const previous = continuity.mode==="continue_prev_end_frame"
  const expected = pair ? [slots.start_frame,slots.end_frame] : first ? [previous?slots.previous_end_frame:slots.start_frame] : []
  if (segment.mode && (found.length!==expected.length || found.some((s,i)=>s!==expected[i])))
    errors.push("帧槽位与生成模式或起止顺序不一致，禁止重复、缺失或混用首尾帧")
  if (first && !previous && !(multiline ? text.includes("detailed_description: "+slots.start_frame) : text.startsWith(slots.start_frame))) errors.push("单首帧起幅须在动作正文开头标明首帧静帧")
  if ((pair || first) && (refs.length || /@（(?:人物参考图|资产参考图|character reference image|asset reference image)）/iu.test(text))) errors.push("帧模式禁止同时上传普通参考图，请把人物和场景合入静帧")
  if (/@[\w.-]+_(?:尾帧|首帧|end_frame|start_frame)|I2V_延续帧/iu.test(text)) errors.push("正文残留帧编号或制作指令，须移到挂图清单")
  for (const match of text.matchAll(/@（[^）]*）/gu)) {
    if (!SLOT_TOKENS.includes(match[0])) errors.push(`投喂正文含未定义槽位标记 ${match[0]}`)
  }
  for (const ref of refs) {
    const marker = ref.slot || assetMarkerFor(ref.kind, lang)
    const suffix = dialect.named_references ? "(?= )" : numbered ? "(?!\\d)" : `\\s*${escapeRegExp(ref.prompt_name || ref.name || "")}`
    if (!new RegExp(escapeRegExp(marker) + suffix, "u").test(text)) errors.push(`挂图资产 ${ref.name || ref.id} 缺少 ${marker} 槽位标记`)
  }
  if (segment.prompt_measure?.ok === false) {
    errors.push(`投喂正文超限：${segment.prompt_measure.value}/${segment.prompt_measure.limit} ${segment.prompt_measure.counting}`)
  }
  const languageText = dialect.slot_lang ? text.replace(/@（[^）]+）|【[^】]+】/gu, '') : text
  if (lang === "en" && /\p{Script=Han}/u.test(languageText)) errors.push("英文厂商指令中仍有中文，请翻译画面与影调描述，保留原语言对白")
  if (segment.prompt_measure?.unknown || segment.prompt_measure?.limit === null) warnings.push("计数器或上限未确认，请在目标模型中核对长度")
  return { ok: errors.length === 0, errors: [...new Set(errors)], warnings: [...new Set(warnings)] }
}
