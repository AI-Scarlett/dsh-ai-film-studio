import {editNotes,renderDub} from '../production/reading-edit.mjs'
import {referenceLabel} from '../reference-manifest.mjs'
import {precheckDelivery} from '../production/delivery-precheck.mjs'
import {opticsErrors,shotOptics} from '../production/optics.mjs'
import { assetSheet } from '../storyboard/asset-sheet.mjs'
import {maskSchedule,maskTable} from '../production/mask-schedule.mjs'
import {prepareCopies} from './copy-prompt.mjs'
import { localizePack } from './prompt-language.mjs'
import { audioLockErrors } from '../storyboard/prompt-integrity.mjs'
import {projectWorld,visualIssues} from '../storyboard/visual-world.mjs'
import {resolveWorldLock,WORLD_FIELDS} from '../world-lock.mjs'
/**
 * Structured prompt-pack builder & human-ready Markdown renderer aligned with the
 * final 《项目名》_分镜提示词包.md delivery format:
 *
 * - 阅读说明（重要）: 制作备注 / 投喂正文 双区结构 + @（…）插图插帧标记约定
 * - 一、素材资产提示词: 中文 / 英文 / 跨镜锚点
 * - 二、视频生成提示词: 每镜 时长/场景 + 制作备注（挂图清单/起幅方式/尾帧输出）
 *   + 单段投喂正文（@（人物参考图）/@（资产参考图）/@（上一镜尾帧）/首尾帧静帧）
 * - 三、通用负面提示词
 * - 四、使用说明
 */

import {
  localizeSpeakingRate,
  resolveDialogueMode,
  resolveToneStyle,
} from "../storyboard/prompt-linter.mjs"
import { capabilityFor } from "../storyboard/vendor-capabilities.mjs"
import { createHash } from "node:crypto"
import { compileProjectPrompts } from "../storyboard/video-prompt-compiler.mjs"
import { buildPreproductionAssets, renderPreproductionAssets } from "../storyboard/preproduction-assets.mjs"
import { buildAssetIndex, sceneIdList, finalizePromptText } from "./final-prompt.mjs"
export * from "./final-prompt.mjs"


const DEFAULT_UNIVERSAL_NEGATIVE_ZH = "低清, 变形, 畸形手, 水印, 台标, 多余手指, 肢体穿模, 悬浮失真"

const READING_NOTES = Object.freeze([
  "制作备注供出图和剪辑使用。投喂正文整块复制，包含首行绑定图与首次出现的固定资产别名。全片同名同图，切换厂商时由程序转换实际槽位。",
])

const VIDEO_READING_NOTE = "每个片段对应一个正文代码块；六段式须保留六行标题，时间轴按本片段从 0 秒起算。文生视频不挂图；参考模式按本镜清单顺序及名称绑定素材，不要把标记当文件名。待修复片段不得直接投喂。"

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

function normalizeAssetEntry(item = {}, kind = "characters",world_defaults,errors) {
  const id = cleanStr(item.id || item.asset_id || item.character_id || item.scene_id || item.prop_id)
  const name = cleanStr(item.name || item.display_name || id || "未命名")
  const conflicts=visualIssues(world_defaults,item.prompt_zh,item.prompt,item.prompt_en,item.english_prompt)
  errors.push(...conflicts.map(e=>`${name}：${e}`))
  const rejected = conflicts.length>0 || item.status === 'rejected' || item.prompt_quality?.valid === false
  const rawPromptZh = rejected ? '' : cleanStr(item.prompt_zh || item.prompt)
  const rawPromptEn = rejected ? '' : cleanStr(item.prompt_en || item.english_prompt)
  const {apply, fields} = assetSheet(kind, {...item,world_defaults})
  const negativePrompt = fields.negative_prompt
  const promptZh = mergeNegativeIntoAssetPrompt(apply(rawPromptZh), negativePrompt, "zh")
  const promptEn = mergeNegativeIntoAssetPrompt(apply(rawPromptEn,true), fields.negative_prompt_en, "en")
  const anchors = Array.isArray(item.anchors)
    ? item.anchors.map(cleanStr).filter(Boolean)
    : cleanStr(item.anchors)
      ? [cleanStr(item.anchors)]
      : []
  if (!/^[A-Za-z][A-Za-z0-9_.-]*$/.test(id)) errors.push(`${name}：需提供英文资产 ID`)
  if (!rawPromptZh || !/\p{Script=Han}/u.test(rawPromptZh)) errors.push(`${name}：缺少中文提示词`)
  if (!rawPromptEn || !/[a-z]{2}/i.test(rawPromptEn) || /仅用中文|待补全|^(?:none|null|n\/a)$/i.test(rawPromptEn)) errors.push(`${name}：缺少英文提示词`)
  if (kind === 'characters' && !anchors.length) errors.push(`${name}：缺少跨镜锚点`)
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

function sceneDisplayFor(shot = {}, sceneNameById = new Map()) {
  const ids = sceneIdList(shot)
  const names = ids.map((id) => cleanStr(sceneNameById.get(id) || "")).filter(Boolean)
  if (names.length) return [...new Set(names)].join("、")
  return cleanStr(shot.scene_name || shot.scene_title || shot.location || "") || "未标注场景"
}

function dialogueOf(shot = {}) {
  const raw = shot.dialogue?.line ?? shot.dialogue?.text ?? (shot.dialogue || (typeof shot.voice_over === 'string' ? shot.voice_over : ''))
  return cleanStr(raw)
}

function dialogueLinesOf(shot = {}) {
  const raw = shot.dialogue
  const speaker = cleanStr(shot.dialogue_speaker || raw?.speaker || shot.speaker || "")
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

/** 起幅方式标签（制作备注，不投喂给模型）。 */
export function startModeLabel(frameContinuity = {}) {
  const mode = cleanStr(frameContinuity.mode)
  if (mode === "continue_prev_end_frame") {
    const prev = cleanStr(frameContinuity.prev_shot_id)
    return prev ? `承接上一镜（${prev}）尾帧作首帧` : "承接上一镜尾帧作首帧"
  }
  if (mode === "start_end_frames") return "首尾帧插值（先出两张静帧再插值）"
  if (frameContinuity.input === "first") return "单张首帧起幅（只上传本镜首帧）"
  return "独立起幅"
}

function titleForShot(shot = {}, sceneTitle = "") {
  return cleanStr(
    shot.framing_title || shot.shot_title || shot.title || shot.segment_title
    || shot.narrative_title || shot.intent || shot.narrative_purpose || ""
  ) || cleanStr(sceneTitle) || cleanStr(shot.shot_id) || "未命名镜头"
}

/** Read-only storyboard export. Recompile from live IR to discard stale or cross-vendor rewrites. */
export function buildBoardPack({ title, meta = {}, shots = [], assets = {}, vendor, modality } = {}) {
  const structured = buildStructuredPromptPack({ title, meta, shots, assets }, { vendor, modality })
  return { structured, markdown: renderPromptPackMarkdown(structured) }
}

export async function buildLocalizedBoardPack(input, context) {
  const {structured} = buildBoardPack(input)
  await localizePack(structured,input.meta?.prompt_language,context)
  return {structured, markdown:renderPromptPackMarkdown(structured)}
}

function boardPrompts(pack, options, meta) {
  const vendors = options.vendor ? [options.vendor] : meta.vendors?.length ? meta.vendors : [pack.shots?.[0]?.selected_vendor_profile]
  const modes = options.modality ? [options.modality] : meta.modalities?.length ? meta.modalities : [null]
  const prompts = []
  for (const vendor of new Set(vendors)) {
    const profile = capabilityFor(vendor, options.catalog)
    if (!profile) continue
    for (const mode of new Set(modes)) {
      if (mode && !profile.modes.includes(mode) && modes.length > 1) continue
      prompts.push(...compileProjectPrompts(pack, profile.id, {
        ...options, deliveryKind: "prompt_text", modality: mode,
        aspect: options.aspect || meta.aspect_ratio, audioMode: options.audioMode || meta.audio_mode,
      }))
    }
  }
  return prompts
}

export function buildStructuredPromptPack(pack = {}, options = {}) {
  const projectName = cleanStr(pack.project?.name || pack.title || options.projectName || "未命名项目").replace(/^《(.+)》$/u, "$1")
  const meta = pack.meta || pack.storyboard_meta || {}
  const prompts = pack.prompts ?? boardPrompts(pack, options, meta)
  const genre = cleanStr(options.genre || meta.genre_label || (Array.isArray(meta.genres) ? meta.genres.join(" / ") : "") || "写实剧情")
  const world_defaults=resolveWorldLock(options.world_defaults,projectWorld(pack.project),projectWorld(pack))
  const projectToneStyle = cleanStr(world_defaults.tone_style || options.toneStyle || meta.tone_style || pack.project?.tone_style || pack.project?.["影调风格"] || "")
  const defaultToneStyle = resolveToneStyle({ tone_style: projectToneStyle }, { lang: "zh" })
  const visualTone = cleanStr(world_defaults.tone_style || options.visualTone || meta.visual_tone || defaultToneStyle)
  const firstPrompt = prompts[0] || {}
  const vendorProfile = cleanStr(options.vendor || firstPrompt.vendor_id || firstPrompt.vendor || pack.vendor_selection?.vendor_id || "未指定厂商")
  const aspectRatio = cleanStr(options.aspect || meta.aspect_ratio || firstPrompt.aspect_ratio || firstPrompt.compiled_parameters?.aspect_ratio || "16:9")
  const audioMode = cleanStr(options.audioMode || meta.audio_mode || prompts.find(item=>item.audio_mode==='native_sync')?.audio_mode || firstPrompt.audio_mode || "native_sync")
  const preproduction = buildPreproductionAssets({shots: pack.shots || [], assets: pack.assets || {}, meta: {...meta, world_defaults, aspect_ratio: aspectRatio, tone_style: defaultToneStyle, audio_mode: audioMode}})

  const errors = []
  const assets = {
    characters: (pack.assets?.characters || []).map((item) => normalizeAssetEntry(item, "characters",world_defaults,errors)),
    scenes: (pack.assets?.scenes || []).map((item) => normalizeAssetEntry(item, "scenes",world_defaults,errors)),
    props: (pack.assets?.props || []).map((item) => normalizeAssetEntry(item, "props",world_defaults,errors)),
  }
  const assetIndex = buildAssetIndex(pack.assets || assets)

  const shots = pack.shots || []
  const masks=maskSchedule(shots)
  preproduction.issues.push(...masks.issues)
  for(const m of masks.issues)if(m.severity==='blocker')errors.push(m.shot_id+' '+m.message)
  const shotIndexes = new Map(shots.map((shot, index) => [cleanId(shot.shot_id || shot.id), index]))
  if (shotIndexes.size !== shots.length || shotIndexes.has("")) errors.push("镜头编号为空或重复")
  if (!shots.length || !prompts.length) errors.push("没有可交付的镜头或目标模型")
  if (meta.partial || meta.asset_quality_failures?.length) errors.push("上游分镜或资产尚未生成完整")
  const seen = new Set(), covered = new Set()
  const sceneNameById = new Map((pack.assets?.scenes || []).map((scene) => [cleanId(scene.id || scene.scene_id), cleanStr(scene.name)]))

  const videoPromptGroups = []
  const negativeTerms = new Set(DEFAULT_UNIVERSAL_NEGATIVE_ZH.split(/[,，]/u).map(cleanStr).filter(Boolean))

  for (const [idx, item] of prompts.entries()) {
    const shotId = cleanStr(item.shot_id || item.source_prompt_id)
    const index = shotIndexes.get(cleanId(shotId))
    const shot = shots[index] || {}
    const sceneId = cleanStr(shot.scene_id)
    const sceneTitle = cleanStr(shot.scene_title || sceneNameById.get(cleanId(sceneId)) || sceneId)
    const sceneDisplay = sceneDisplayFor(shot, sceneNameById)
    const dialogue = dialogueOf(shot)
    const dialogueMode = resolveDialogueMode(shot) || (dialogue ? "on_screen" : "none")
    const dialogueSpeaker = cleanStr(shot.dialogue_speaker || shot.speaker)
    const speakingRateRaw = cleanStr(shot.voice_profile?.speaking_rate || shot.speech_rate || (dialogue ? "normal" : ""))
    const speakingRateZh = speakingRateRaw ? localizeSpeakingRate(speakingRateRaw, "zh") : ""
    const voiceTimbre = cleanStr(shot.voice_profile?.timbre || "")
    const prevShot = shots[index - 1] || null
    const vendorId = cleanStr(item.vendor_id || item.vendor || vendorProfile)
    const capability = capabilityFor(vendorId, options.catalog)
    const mode = item.modality || options.modality || shot.ai_mode || ""
    const key = JSON.stringify([shotId, vendorId, mode])
    const rawPrompt = String(item.compiled_prompt ?? item.prompt ?? "")
    const final = finalizePromptText({ compiledPrompt: rawPrompt, shot, promptItem: item, assets: pack.assets || assets,
      assetIndex, capability: capability || {}, modality: mode, prevShot, alreadyFinal: true,
      toneStyle: item.tone_style || resolveToneStyle(shot, { lang: capability?.lang, toneStyle: projectToneStyle }) })
    const { compiled_prompt: compiledPrompt, prompt_dialect: dialect, reference_list: referenceList, frame_continuity: frameContinuity, tone_style: toneStyle } = final
    const fingerprint = createHash("sha256").update(compiledPrompt).digest("hex")
    const issues = [...(item.errors || []), ...(item.format_check?.errors || []), ...opticsErrors(shotOptics(shot))]
    if (options.vendor && capabilityFor(options.vendor, options.catalog)?.id !== capability?.id) issues.push('厂商与目标规格不一致，需重新编译')
    if (options.modality && mode !== options.modality) issues.push('模态与目标规格不一致，需重新编译')
    if (item.aspect_ratio && item.aspect_ratio !== aspectRatio) issues.push('画幅与目标规格不一致，需重新编译')
    if (dialogue && item.audio_mode && (options.audioMode || meta.audio_mode) && item.audio_mode !== audioMode) issues.push('音频与目标规格不一致，需重新编译')
    if (Number(meta.duration_max) > 0 && Number(item.duration_sec) > Number(meta.duration_max)) issues.push('片段超过锁定的单镜时长上限，请重新规划')
    for(const m of masks.issues)if(m.shot_id===shotId && m.severity==='blocker')issues.push(m.message)
    if (!item.compilation_id || !item.executability_audit?.prompt_fingerprint || !item.compile_success) issues.push('缺少成功编译记录或正文审核指纹')
    if (compiledPrompt.includes('```')) issues.push('正文包含嵌套代码围栏')
    issues.push(...visualIssues(world_defaults,compiledPrompt))
    // API payloads use the vendor's request syntax, not the manual insertion grammar.
    if (item.delivery_kind !== "api_request_package") issues.push(...final.format_check.errors)
    if (compiledPrompt && item.delivery_kind==='prompt_text' && capability) issues.push(...audioLockErrors(compiledPrompt,shot,item,dialect,pack.assets || assets))
    if (!compiledPrompt || item.status !== "success" || item.format_check?.ok === false) issues.push("正文编译或格式校验未通过")
    if (!capability || !capability.modes.includes(mode)) issues.push("目标模型或模态不受支持")
    if (index == null || !shotId || seen.has(key)) issues.push("镜头编号未匹配或同一模型/模态重复")
    if (shot.generation_status === "blocked" || shot.stale || shot.invalidated_at) issues.push("镜头处于阻断或过期状态")
    if (item.executability_audit && item.executability_audit.prompt_fingerprint !== fingerprint) issues.push("实际交付正文与审核指纹不符")
    if (item.executability_audit?.executable === false) issues.push("正文可执行性检查未通过")
    if (item.duration_sec != null && shot.duration_sec != null && String(item.duration_sec) !== String(shot.duration_sec)) issues.push("正文时长与镜头时长不一致")
    seen.add(key)
    covered.add(cleanId(shotId))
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
      mode,
      modality: mode,
      source_shot_id: shot.source_shot_id || shot.shot_id || shot.id,
      clip_id: shot.clip_id,
      time_range: shot.time_range,
      edit_sec: shot.edit_sec,
      required_masks:shot.required_masks??masks.rows.filter(m=>m.shot_id===shotId).map(m=>[m.asset_id,m.target].filter(Boolean).join(' ')),
      states:shot.states,
      source_takes: shot.source_takes,
      edit_start_sec:shot.edit_start_sec,
      title,
      duration_sec: item.duration_sec ?? shot.duration_sec ?? null,
      speech_window: shot.speech_window,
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
      previous_id: shots[index-1]?.shot_id || shots[index-1]?.id,
      compiled_prompt: compiledPrompt,
      raw_compiled_prompt: rawPrompt,
      negative_prompt: neg,
      status: issues.length ? "failed" : "success",
      prompt_fingerprint: fingerprint,
      format_check: { ok: !issues.length, errors: [...new Set(issues)], warnings: [...new Set([...(item.warnings || []), ...final.format_check.warnings])] },
      llm_rewrite: item.prompt_rewrite_applied ? (item.prompt_rewrite || null) : null,
      reference_list: referenceList,
      required_reference_ids: ['ref_video','multi_ref','multi_shot'].includes(mode)
        ? [...new Set([...(shot.spatial_lock?.reference_ids||[]),...(shot.reference_images||[]).filter(r=>!r.archive_only && !/frame|audio|video|voice/iu.test(r.role)).map(r=>r.asset_id||r.id)].filter(Boolean).map(cleanId))]
        : [],
      prompt_dialect: dialect,
      prompt_measure: final.prompt_measure,
      production_note: {
        reference_list: referenceList.map(referenceLabel),
        source_ids: [shot.source_shot_id,shot.beat_id,...(Array.isArray(shot.event_ids)?shot.event_ids:[])].filter(v=>v && v!==shotId).join(' / '),
        edit_cue: [shot.editing_transition?.in_cut,shot.editing_transition?.out_cut || shot.transition].map(cleanStr).filter(Boolean).join(' → '),
        start_mode: startMode,
        end_frame_ref: endFrameRef,
        strong_physical_action: strongPhysicalAction
          ? "按首尾帧插值流程，先出首尾两张静帧再插值，避免穿模"
          : "",
      },
    }
    errors.push(...segment.format_check.errors.map(message => `${shotId} / ${vendorId} / ${mode}：${message}`))
    videoPromptGroups.push({
      group_index: idx + 1,
      scene_id: sceneId,
      scene_title: title,
      summary: cleanStr(shot.intent || shot.narrative_purpose || ""),
      segments: [segment],
    })
  }

  for (const id of shotIndexes.keys()) if (!covered.has(id)) errors.push(`镜头 ${id} 缺少正文`)
  const totalCount = prompts.length
  const passedCount = videoPromptGroups.filter(g => g.segments[0].format_check.ok).length
  const assetBlocked = preproduction.issues.some(issue => issue.severity === "blocker")

  const usageNotes = [
    "**先出资产图**：用第一部分提示词生成并锁定角色/场景/道具设定图，人工审核一致性。",
    "**复制正文**　按绑定图首行顺序选择同名素材，正文里的重复别名沿用同一张图。",
    "**帧输入**　仅按每镜的起幅方式上传。连续接拍取上一镜实际尾帧作唯一首帧。独立图生视频只放本镜首帧。首尾帧模式按起、落顺序放两张图。参考图和纯文本模式不挂帧。",
    audioMode === 'silent_for_dubbing' ? '**口型与音频**：静音画面，按声音说明单独配音。' : '**口型与音频**：默认由视频模型原生生成对白、配音、独白与旁白；画内同步口型，画外音不驱动画面人物开口。',
    "**画面文字**：字幕、片尾字按平台规范后期添加，不写进提示词正文。",
  ]

  const vendorConstraints = []
  const seenVendors = new Set()
  for (const group of videoPromptGroups) for (const segment of group.segments) {
    const dialect = segment.prompt_dialect
    const key = `${segment.vendor_id}/${segment.mode}`
    if (!dialect || seenVendors.has(key)) continue
    seenVendors.add(key)
    vendorConstraints.push({
      vendor_id: segment.vendor_id,
      modality: segment.mode,
      named_references: dialect.named_references,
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

  return prepareCopies({
    schema_version: "dsh-prompt-pack/1.2",
    title: `《${projectName}》分镜提示词包`,
    draft: Boolean(pack.draft || errors.length || assetBlocked),
    preproduction,
    mask_schedule:masks.rows,
    scope: pack.delivery_gate ? "production" : "preproduction",
    header: {
      generator: "film-studio",
      world_defaults,
      genre,
      visual_tone: visualTone,
      tone_style: defaultToneStyle,
      vendor_profile: [...new Set(vendorConstraints.map(row => row.vendor_id))].join(" / ") || vendorProfile,
      aspect_ratio: aspectRatio,
      targetSec:meta.targetSec??meta.target_sec??meta.target_duration_sec??pack.targetSec,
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
      ok: !errors.length,
      errors,
    },
    usage_notes: usageNotes,
    video_reading_note: VIDEO_READING_NOTE,
  })
}

function normalizeStructured(pack, options) {
  const structured = pack.prompt_pack || pack
  if (structured && Array.isArray(structured.video_prompt_groups) && structured.schema_version === "dsh-prompt-pack/1.2") {
    return prepareCopies(structuredClone(structured))
  }
  return buildStructuredPromptPack(pack, options)
}

// Older archived packs serialized all director fields as bullets in start_mode.
// Keep the actionable frame instruction and the one parsePack post-dub record,
// not a second, unofficial copy of the screenplay or camera specification.
function executionNote(note,seg) {
  const [start,...legacy]=cleanStr(note.start_mode).split(/\r?\n/u)
  const lines=[`- 起幅方式：${start || '独立起幅'}`]
  if(seg.frame_continuity?.reason && seg.mode==='i2v')lines.push('- 接点依据：'+seg.frame_continuity.reason)
  if(note.source_ids) lines.push(`- 来源：${note.source_ids}`)
  if(note.edit_cue && !seg.compiled_prompt?.includes(note.edit_cue) && !(seg.dialogue && note.edit_cue.includes(seg.dialogue))) lines.push(`- 剪辑点：${note.edit_cue}`)
  if(note.fallback) lines.push('- 提醒：11号动作缺失，本镜仅为预排备稿。')
  if(note.end_frame_ref) lines.push(`- 尾帧输出：\`${note.end_frame_ref}\`（仅作落幅记录，下镜明确承接才上传）`)
  if(note.strong_physical_action) lines.push(`- 强物理动作：${note.strong_physical_action}`)
  if(note.post_audio) lines.push(`- 后期：${note.post_audio}`)
  if(Array.isArray(note.post_dialogue) && note.post_dialogue.length===2){
    lines.push(renderDub(note.post_dialogue))
  } else {
    for(const row of legacy){
      if(/^- (?:母镜|剪辑点)：/u.test(row))lines.push(row)
      if(row.startsWith('- 后期对白任务：')){
        try{lines.push(renderDub(JSON.parse(row.slice('- 后期对白任务：'.length))))}
        catch{lines.push('- 提醒：后期对白记录损坏，请回查原文。')}
      }
    }
  }
  for(const warning of new Set(seg.format_check?.warnings || [])){
    const text=cleanStr(warning).replace(/\s+/gu,' ')
    if(!text || seg.compiled_prompt?.includes(text))continue
    const echo=[seg.dialogue,seg.compiled_prompt].some(v=>v && text.includes(v))
    lines.push(`- 提醒：${echo?'请按镜号核对原文与格式检查记录。':text}`)
  }
  return [...new Set(lines)]
}

// The JSON pack keeps its complete audio and edit archive. Only remove duplicate
// native voice scripts from the human rendering; an absent body is not delivery.
function productionAppendix(structured) {
  const source=structured.preproduction
  const native=new Set(structured.video_prompt_groups.flatMap(g=>g.segments.filter(s=>s.compiled_prompt).map(s=>s.shot_id)))
  const rows=source.audio?.dialogues || []
  const dialogues=rows.filter(row=>row.audio_mode!=='native_sync' || !native.has(row.shot_id))
  // Standard board edit prompts combine camera prose with cut directions. The
  // structured archive retains the original; present the cut in the shot note
  // and keep only the timeline linkage here. Planner rows contain cuts only.
  const editing=(source.editing || []).map(row=>Object.hasOwn(row,'previous_shot_id') ? {
    ...row,prompt:`${row.previous_shot_id || '片头'} → ${row.shot_id} → ${row.next_shot_id || '片尾'}`,
  } : row)
  const view={...source,editing,audio:{...source.audio,dialogues}}
  let text=renderPreproductionAssets(view)
  if(!dialogues.length)text=text.replace(/### 逐句配音\s+未指定。/u,'逐句人声按视频章节的原声正文或后期对白任务执行；不另抄台词。')
  return text.replace(/^### /gm, '#### ').replace(/^## [五六七]、/gm, '### ')
}

export function renderPromptPackMarkdown(pack = {}, options = {}) {
  const structured = normalizeStructured(pack, options)
  const lines = []
  const draftBanner = structured.draft ? "（草稿预览）" : ""

  lines.push(`# ${structured.title}${draftBanner}`)
  lines.push("")
  const visual=structured.header.visual_tone
  lines.push(`> 由 ${structured.header.generator} 生成。题材：${structured.header.genre}。${visual && visual!==structured.header.tone_style ? `视觉基调：${visual}。` : ''}`)
  lines.push(`> 影调风格：${structured.header.tone_style}。`)
  const world=structured.header.world_defaults || {}
  const settings=Object.entries(WORLD_FIELDS).filter(([k])=>world[k] && k!=='tone_style').map(([k,label])=>`${label}：${world[k]}`)
  if(settings.length) lines.push(`> 世界观设定（制作核对）：${settings.join('；')}。`)
  lines.push(`> 视频厂商档案：${structured.header.vendor_profile}，画幅 ${structured.header.aspect_ratio}。`)
  const target=Number(structured.header.targetSec)
  if(Number.isFinite(target) && target>0)lines.push('> 剪辑目标 '+target+' 秒')
  const language = structured.header.prompt_language || 'auto'
  lines.push(`> 资产：中英双语。视频：${({auto:'中文优先，按模型档案适配',zh:'中文',en:'英文',bilingual:'中英双语，每次仅复制一种语言'})[language]}。台词保留原文；译文不改变厂商请求语种。`)
  for (const constraint of structured.vendor_constraints || []) {
    lines.push(`> 厂商提示词约束（${constraint.vendor_id} / ${constraint.modality}）：${constraint.summary}。`)
  }
  if (structured.scope === "preproduction") lines.push("> 前置制作资料，仅供创作和复核，不是已审批的正式制作包。")
  if (!structured.format_check?.ok) for (const issue of structured.format_check?.errors || []) lines.push(`> 待修复：${issue}`)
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
  lines.push("用途：先生成并人工审核锁定静态设定图。仅已完成的条目可用于出图；缺失或被拒绝的资产需先补齐。")
  lines.push("")

  const pinned = new Map()
  for(const g of structured.video_prompt_groups)for(const seg of g.segments){
    for(const b of seg.copy_bindings||[])pinned.set(b.id,b.alias)
  }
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
      if(pinned.has(entry.id))lines.push('- **固定挂图名**　'+pinned.get(entry.id),'')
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

  lines.push("> 绑定图按首行顺序挂入同名素材，正文同一别名只对应一份附件。粘贴文本不会自动上传文件。厂商接口使用独立的原生槽位。", "")
  for (const group of structured.video_prompt_groups) {
    for (const seg of group.segments) {
      lines.push(`### 镜头 ${group.group_index}｜${seg.title || group.scene_title}`)
      lines.push("")
      const durLabel = seg.duration_sec != null ? `${seg.duration_sec} 秒` : "未定时长"
      lines.push(`- ${seg.edit_sec!=null?'生成':''}时长：${durLabel} ｜ 场景：${seg.scene || "未标注场景"}`)
      if(seg.edit_sec!=null)lines.push(`- 剪辑取用：${seg.edit_sec} 秒`)
      const requiredMasks=seg.required_masks?.length?seg.required_masks:undefined
      lines.push(...editNotes({takes:seg.source_takes,requiredMasks,states:seg.states}))
      if(seg.speech_window!==undefined)lines.push(seg.speech_window?
        `- 镜内发声窗口：${seg.speech_window.startSec}–${seg.speech_window.endSec} 秒`:'- 镜内发声窗口：无可用区间')
      lines.push(`- 厂商：${seg.vendor_id || structured.header.vendor_profile}${seg.prompt_dialect?.template_label ? `（${seg.prompt_dialect.template_label}）` : ""} ｜ 模态：${seg.mode} ｜ 镜号：${seg.shot_id}`)
      if (seg.time_range) lines.push(`- 时间范围：${seg.time_range}`)
      lines.push("")
      lines.push("**制作备注（给出图/剪辑时看，勿复制给模型）**")
      lines.push("")
      const note = seg.production_note || {}
      const refList = (note.reference_list || []).join("；")
      const frameNote = seg.mode==='start_end' ? '先挂本镜首帧，再挂本镜尾帧' :
        seg.mode==='i2v' ? (seg.frame_continuity?.input==='previous_end'?'仅上一镜实际尾帧 → 本镜首帧':'仅本镜首帧') : ''
      lines.push(`- 挂图清单：${refList || frameNote || "（无挂图资产）"}`)
      lines.push(...executionNote(note,seg))
      lines.push("")
      if (seg.compiled_prompt && !seg.compiled_prompt.includes("```")) {
        const copy = seg.translation
        const receipt=copy && language!=='bilingual' && seg.format_check?.ok ? copy.copy_receipt : seg.copy_receipt
        if(receipt)lines.push("固定别名校验 "+receipt,"")
        if (!seg.format_check?.ok || !copy && language !== 'auto' && language !== seg.prompt_dialect?.lang) {
          lines.push('**待修复草稿，勿投喂**', '', '```text', seg.copy_prompt, '```')
        } else {
          if (!copy || language === 'bilingual') lines.push('**投喂正文**', '', '```text', seg.copy_prompt, '```')
          if (copy) lines.push('', `**${copy.lang === 'en' ? '英文' : '中文'}译文（已复核，按平台语言能力选用）**`, '', '```text', copy.copy_prompt, '```')
        }
      } else lines.push("（没有可用正文，请按待修复项重新生成。）")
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
  lines.push("上述词表仅供人工筛选，并未自动写入各镜正文；请剔除与本镜画风、画面文字等要求冲突的词。")
  for (const row of structured.vendor_constraints || []) lines.push(row.negative_field
    ? `- ${row.vendor_id} / ${row.modality}：支持独立负面词字段 ${row.negative_field}，按该入口限制选填。`
    : `- ${row.vendor_id} / ${row.modality}：档案未声明独立负面词字段，请勿另传 negative_prompt。`)
  lines.push("")

  // 四、使用说明
  lines.push("## 四、使用说明")
  lines.push("")
  structured.usage_notes.filter(note => !note.includes('编译状态')).forEach((note, idx) => {
    lines.push(`${idx + 1}. ${note}`)
  })
  lines.push("")
  lines.push(...maskTable(structured.mask_schedule))
  if (structured.preproduction) {
    const appendix = productionAppendix(structured)
    lines.push('<details>', '<summary>制作附录：图片、声音与剪辑（不复制到视频正文）</summary>', '', appendix, '</details>', '')
  }
  const {passed, total} = structured.compile_summary || {}
  let success = total > 0 && passed === total && structured.format_check?.ok && !structured.draft
  if(success){
    // Check what was actually rendered, including translation and receipts.
    const result=precheckDelivery(lines.join('\n'))
    const expected=structured.video_prompt_groups.reduce((n,g)=>n+g.segments.length,0)
    if(!result.ready || result.count!==expected){
      success=false
      lines.push('> 交付回读待复核。'+(result.count!==expected?'镜头数量与结构化记录不一致。':'')+
        [...result.failures,...result.warnings].slice(0,3).join('。'),'')
    }
  }
  if(total){
    const review=precheckDelivery(lines.join('\n'),{accept:true})
    const {production,handoff,channel}=review.checks
    if(!review.ready)success=false
    const time=review.timeline
    if(time)lines.push('生成素材 '+time.generatedSec+' 秒 ｜ 计划取用 '+(time.usedSec??time.programEndSec)+' 秒 ｜ 已排至 '+time.programEndSec+' 秒'+
      (time.targetSec?' ｜ 目标 '+time.targetSec+' 秒，差额 '+time.deltaSec+' 秒':'')+
      (time.estimatedSpeech?' ｜ '+time.estimatedSpeech+' 句按整镜估算，待补发声窗':''),'')
    lines.push('**本次文字验收** '+review.status+' ｜ ready='+review.ready+' ｜ '+review.failures.length+' 项阻断，'+review.warnings.length+' 项待核','')
    lines.push('**导出时回读**：制作 '+production.status+' ｜ 全案 '+handoff.status+' ｜ 渠道 '+channel.status+
      ' ｜ 实投未核验。修改、合订或拆分后须重新验收。','')
  }
  lines.push('片段编译只检查本地文本。最终交付以合订后 --accept 回执中的 inputSha256 和 ready 为准。厂商接收、媒体生成和审批另行确认。', '',
    total ? `**编译状态**：${passed}/${total} 个片段通过本地检查；提示词包 status=${success ? 'success' : 'draft'}。` : '**编译状态**：未编译。')

  return lines.join("\n")
}
