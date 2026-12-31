import {purposeFor} from './prompt-facts.mjs'
import {stalePortrait} from '../crew/art-evidence.mjs'
import {mapShot,spaceErrors,spatialSequence,spatialBodyErrors} from '../production/scene-space.mjs'
/**
 * Deterministic vendor compiler.
 * The model writes one intermediate shot; this module compiles per vendor/modality.
 */

import { createHash } from "node:crypto"
import { capabilityFor, normalizeModality } from "./vendor-capabilities.mjs"
import { mapVendorRequest, preflight } from "./vendor-preflight.mjs"
import { languageProfile } from "./language.mjs"
import { countActions, describeAction } from "./shot-contract.mjs"
import { measurePrompt, resolveDuration } from "./prompt-measure.mjs"
import { validateShotForDelivery } from "./validate-shot.mjs"
import { assembleBody, dialogueContent, forbiddenBody, resolver } from "./prompt-body.mjs"
import { clipAudioMode, supportsNativeAudio, voiceOverPrefix, dialogueText, nativeTurnConflict } from './audio-policy.mjs'
import { resolveDialogueMode, resolveFrameContinuity } from './prompt-linter.mjs'
import { finalizePromptText } from '../exporters/final-prompt.mjs'
import {lockShots,countText,countErrors} from '../prop-counts.mjs'
import {referenceMode} from './modalities.mjs'
import {projectWorld,visualContext,visualIssues} from './visual-world.mjs'
import {resolveWorldLock} from '../world-lock.mjs'
import {shotTerms} from '../visual-lock.mjs'
import { audioLockErrors,rewriteFingerprint,validateRewrittenPrompt } from './prompt-integrity.mjs'
import {readStyle} from './style-lock.mjs'
import { arbitrateGlobalStyle, lintCompiledPrompt } from "./prompt-linter.mjs"
import { deriveReferenceRole } from "./reference-policy.mjs"
import { auditPromptExecutability } from "./prompt-executability.mjs"
import { contentHash, PROMPT_COMPILER_VERSION, PRODUCTION_RULES_VERSION } from "../production-spec.mjs"

function actionsOf(shot) {
  if (Array.isArray(shot?.actions) && shot.actions.length) return shot.actions.map((item) => typeof item === "string" ? item : describeAction(item)).filter(Boolean)
  return String(shot?.action || "").split(/[；;。]/).map((part) => part.trim()).filter(Boolean)
}

function withExecutability(result, shot) {
  result.executability_audit = auditPromptExecutability(result, shot)
  return result
}

export function checkIntentPreservation(shot,compiledPrompt,assets={},lang="zh") {
  const render=resolver(shot,assets,lang)
  const errors=[]
  const norm=value=>String(value || "").toLowerCase().normalize("NFKC").replace(/[\s，,。；;.!?]/gu,"")
  const body=norm(compiledPrompt)
  const clauses=String(shot?.action || "").match(/(?:左手|右手|left hand|right hand)[^，。；,;.]+/giu) || []
  for (const clause of clauses) {
    const hand=clause.match(/左手|右手|left hand|right hand/iu)[0]
    const anchor=/扶|撑|握|抓|拄|grip|support|hold/i.test(clause) ? clause : hand
    if (!body.includes(norm(render(anchor)))) errors.push("左右手动作或持续支撑丢失 "+clause)
  }
  let cursor=0
  for (const a of shot.actions || []) {
    if (!a || typeof a!=="object") continue
    const [actor,part,verb,target]=['actor_id','body_part','verb','target_id'].map(k=>norm(render(a[k])))
    const object = verb.endsWith(target) ? '' : target
    const sequence = lang==='en' ? [actor,verb,object,part] : [actor,verb.includes(part) ? '' : part,verb,object]
    for(const token of sequence.filter(Boolean)) {
      const pos=body.indexOf(token,cursor)
      if(pos<0) {errors.push("动作角色、手部、动词、目标或顺序改变 "+a.action_id);break}
      cursor=pos+token.length
    }
    for (const key of ["actor_id","body_part","verb","target_id","source_position","target_position","state_before","state_after"]) {
      if (a[key] && !body.includes(norm(render(a[key])))) errors.push("结构化动作细节缺失 "+key+"="+a[key])
    }
  }
  return errors
}

function intentText(value) {
  if (Array.isArray(value)) return value.map(intentText).filter(Boolean).join(" ")
  if (value && typeof value === "object") return Object.entries(value).map(([key, child]) => `${key} ${intentText(child)}`).filter(Boolean).join(" ")
  return String(value ?? "").trim()
}

function concreteState(value) {
  const text = intentText(value)
  return Boolean(text) && !/^(待定|未知|同上|无|不详|未提供|[-—]+)$/u.test(text.trim())
}

export function deriveIntents(shot = {}) {
  return {
    subject: shot.subject || (shot.character_ids || []).join(" ") || shot.image_description || "",
    action: actionsOf(shot).join("，") || shot.action || "",
    start_state: shot.start_state || shot.startState || "",
    end_state: shot.end_state || shot.endState || "",
    camera: [shot.shot_size, shot.angle || shot.camera_angle, shot.camera || shot.camera_movement].filter(Boolean).join("，"),
    performance: shot.expression || shot.performance || "",
    props: (shot.prop_ids || []).join(" ") || shot.held_props || "",
    assets: [...(shot.character_ids || []), ...(shot.prop_ids || []), shot.scene_id, ...(shot.refs || [])].filter(Boolean),
  }
}

function promptStats(text, sections) {
  const zh = text.match(/\p{Script=Han}/gu)?.length || 0
  const en = text.match(/[a-z]/giu)?.length || 0
  return { chinese_ratio:zh/(zh+en || 1), english_ratio:en/(zh+en || 1),
    section_chars:Object.fromEntries(Object.entries(sections).map(([key,value]) => [key,[...String(value || "")].length])) }
}

function filterEmptySceneRefs(shot, modality) {
  const refs = Array.isArray(shot.refs) ? shot.refs : []
  if (modality !== "ref_video" && modality !== "v2v") return refs
  return refs.filter((id) => !/^scene/i.test(String(id)))
}

export function compileShotPrompt(shot, {
  vendor = "",
  modality = "",
  audioMode,
  catalog,
  aspect = shot?.aspect_ratio || "16:9",
  assets = {},
  deliveryKind = "api_request_package",
  frameImages = [],
  globalStyle = "",
  toneStyle = "",
  prevShot = null,
  world_defaults,
} = {}) {
  if (!vendor && deliveryKind==='prompt_text') vendor=shot?.selected_vendor_profile || 'seedance25@vercel-gateway'
  if (!String(vendor || "").trim()) throw Object.assign(new Error("编译前必须通过推荐或用户选择确定厂商"), { code: "VENDOR_REQUIRED", status: 400 })
  const capability = capabilityFor(vendor, catalog)
  if (!modality && deliveryKind==='prompt_text') modality=shot?.ai_mode || shot?.modality || referenceMode(capability?.modes)
  const warnings = []
  const errors = []
  const voiceIssue=nativeTurnConflict(shot)
  if(voiceIssue && clipAudioMode(shot,capability||{},audioMode,true)==='native_sync')errors.push(voiceIssue)
  shot = mapShot({...shot})
  errors.push(...(shot.spatial_errors||[]))
  const scene=assets.scenes?.find?.(r=>String(r.id||r.scene_id).replace(/^@/,'')===String(shot.scene_id||'').replace(/^@/,''))
  errors.push(...spaceErrors(shot,scene,resolver(shot,assets,capability?.lang)))
  if(prevShot?.scene_id && prevShot.scene_id===shot.scene_id){
    errors.push(...spatialSequence([shot],{history:[prevShot],cast:assets.characters}).map(f=>f.message))
  }
  if(shot.spatial_lock?.cuts?.length && !(capability?.timeline==='required' && deliveryKind==='prompt_text'))
    errors.push('该交付方式不能在同一条正文内分段换机位，须按切点拆镜')
  const lock=resolveWorldLock(shot.story_date && shot.world_defaults,world_defaults,shot.world_defaults,shot.era_env_lock)
  if(Object.values(lock).some(Boolean)) shot.world_defaults=lock
  if (deliveryKind==='prompt_text' && !shot.ai_mode) shot.ai_mode=normalizeModality(modality)
  for (const key of ["subjects","actions","action_phases","prop_ids","character_ids","reference_images","reference_assets","reference_videos","reference_audios","refs","cast","prop_states"]) {
    if (shot[key] == null) continue
    if (!Array.isArray(shot[key]) || shot[key].some(v=>v==null || (["subjects","action_phases"].includes(key) && typeof v!=="object"))) {
      errors.push(key+" 数据类型无效")
      shot[key]=[]
    }
  }
  const transformed = []
  const dropped = []
  const normalizedMode = normalizeModality(modality)
  const mode = normalizedMode || ""
  if (!normalizedMode) errors.push(`未知生成模态：${String(modality || "<empty>")}`)
  if (!["prompt_text", "api_request_package"].includes(deliveryKind)) errors.push(`未知交付类型：${String(deliveryKind || "<empty>")}`)
  const capabilityTier = capability?.capability?.level || ""
  const promptTextOnly = deliveryKind === "prompt_text" && capability?.capability?.deliverables?.includes("prompt_text")
  if (deliveryKind === "prompt_text" && !promptTextOnly) errors.push("该模型等级不允许正式交付提示词文本")
  if (deliveryKind !== "prompt_text" && capabilityTier && !capability.capability.deliverables.includes("api_request_package")) errors.push("该模型等级不允许交付 API 请求包")
  const lang = capability?.lang || ""
  const language = languageProfile(lang)
  if (capability && !language) errors.push(`vendors.json ${vendor} uses unregistered language ${lang || "<empty>"}`)
  const resolvedDur = capability ? resolveDuration(capability, mode, shot?.duration_sec) : { ok: false, special: null, seconds: null }
  const isSpecialDuration = resolvedDur.ok && resolvedDur.special !== null
  const duration = isSpecialDuration ? resolvedDur.special : Number(shot?.duration_sec)
  const original = shot
  const decision=resolveFrameContinuity(shot,{prevShot,modality:mode,lang})
  if (mode==='i2v' && decision.input==='first' && (shot.start_frame_ref || shot.pipeline_mode==='I2V_延续帧')) warnings.push(decision.reason+'，不承接上一镜尾帧')
  if (decision.incompatible_previous) errors.push("上镜尾帧与本镜机位或接点不兼容，请按本镜构图重做首帧")
  const inherited = decision.input==='previous_end'
  // The predecessor's last image has its own review, hash and version. Never
  // authorize that image with the independent start record of this shot.
  const frameFor = boundary => inherited && boundary==='start'
    ? listLatestFrame(frameImages,prevShot,'end') : listLatestFrame(frameImages,shot,boundary)
  if (inherited) {
    if (prevShot.stale || prevShot.invalidated_at) errors.push("引用的上一镜已失效，请重新核验接点")
    const source = frameFor("start")
    const file = prevShot.last_frame_image || source?.package_file || source?.file
    shot = {...shot, first_frame_image:file, first_frame_sha256:prevShot.last_frame_sha256 || file?.sha256 || source?.sha256,
      first_frame_review_status:prevShot.last_frame_review_status,first_frame_version:prevShot.last_frame_version,
      start_frame_prompt:prevShot.end_frame_prompt}
    if (!file && !source && promptTextOnly && !shot.start_frame_prompt)
      warnings.push("首帧需从上一镜实际成片截取，截取前仅为接拍计划")
  }
  if (mode==='i2v' && !inherited && shot.first_frame_image && prevShot && shot.start_frame_ref && !shot.independent_start
      && String(shot.start_frame_ref).match(/^@.+_(?:尾帧|end_frame)$/u) && !decision.incompatible_previous)
    warnings.push('现有独立首帧优先，旧的上镜尾帧代号已停用')
  if (mode==='start_end' && shot.spatial_lock?.cuts?.length) errors.push('首尾帧对只控制同一连续镜头，镜内换机位须拆镜或改用时间轴参考模式')
  if (mode==='start_end') {
    const a=frameFor('start')||shot.first_frame_image,b=frameFor('end')||shot.last_frame_image
    if (a?.width && b?.width && (Number(a.width)!==Number(b.width) || Number(a.height)!==Number(b.height))) errors.push('首尾帧分辨率不一致')
  }
  const line = dialogueContent(shot)
  audioMode = clipAudioMode(shot, capability, audioMode, Boolean(line))
  if (Array.isArray(shot.dialogue)) errors.push('工作室编译规则：多句结构化对白须先按说话人拆分为独立镜头')
  else if (line) shot={...shot, dialogue:line, dialogue_mode:resolveDialogueMode(shot), native_audio:audioMode==='native_sync',
    vocal_direction:shot.vocal_direction || shot.dialogue?.tone,
    dialogue_speaker:shot.dialogue_speaker || shot.dialogue?.speaker || shot.speaker || voiceOverPrefix(dialogueText(shot))}
  if (promptTextOnly && ['t2v','start_end','i2v'].includes(mode) && !shot.reference_images && !shot.reference_assets) shot={...shot,reference_images:[]}
  const actionCount = countActions(shot)
  const durationExceeded = !isSpecialDuration && Number.isFinite(duration) && Boolean(capability?.max_duration_sec && duration > capability.max_duration_sec)
  if (!capability) {
    return withExecutability({
      compilation_id: `CMP_${vendor}_${shot?.shot_id || "unknown"}`,
      source_prompt_id: shot?.prompt_id || shot?.shot_id || "",
      shot_id: shot?.shot_id || shot?.id || "", source_version:shot?.source_version,
      vendor_id: vendor,
      model_id: vendor,
      status: "failed", compile_success:false,preflight_success:false,generation_success:false,
      compiled_prompt: "",
      compiled_parameters: {},
      preserved_intents: [],
      transformed_fields: [],
      dropped_fields: [],
      warnings: [],
      errors: [`未知厂商 ${vendor}，不能默认支持`],
      negative_prompt: "",
      duration_sec: duration,
      modality: mode,
    }, shot)
  }
  if (capability.unknown) errors.push(`${vendor} 能力未知，禁止默认支持`)
  if (promptTextOnly && !resolvedDur.ok) errors.push(resolvedDur.error)
  if (!capability.supported_modalities.includes(mode)) {
    errors.push(`${vendor} 不支持模态 ${mode}`)
  }
  if (durationExceeded) {
    errors.push(`${vendor} 单镜时长超限：${duration}秒，最多${capability.max_duration_sec}秒，超出${duration - capability.max_duration_sec}秒`)
    transformed.push({ field: "duration_sec", from: duration, to: null, reason: "禁止静默截短；拆成两镜、换模型或缩短动作" })
  }
  if (actionCount > capability.max_actions) {
    errors.push(`${capability.max_actions_kind==='heuristic' || capability.action_limit==='heuristic'?'工作室拆镜规则（'+vendor+'）':vendor} 单镜动作数 ${actionCount} 超过上限 ${capability.max_actions}，须拆镜`)
  }
  const shotContract = validateShotForDelivery(shot,{durationSec:duration,maxActions:capability.max_actions,modality:mode,isSpecialDuration,capability,audioMode,assets,deliveryKind})
  errors.push(...shotContract.errors)
  warnings.push(...shotContract.warnings)
  if (!normalizeModality(modality)) errors.push("未知生成模式")
  if (!isSpecialDuration && (!Number.isInteger(duration) || duration <= 0)) errors.push("duration_sec must be an explicit positive integer; do not infer a default")
  const audioBlocked = audioMode === 'native_sync' && line && !supportsNativeAudio(capability, true)
  if (audioBlocked) errors.unshift(`${vendor} 不支持原生音频对白；请更换支持原生音频的模型，或显式选择静音（后期配音）`)
  const refs = filterEmptySceneRefs(shot, mode)
  if (["ref_video","multi_ref","v2v"].includes(mode) && refs.length > capability.max_reference_images) {
    errors.push(`${vendor} 最多 ${capability.max_reference_images} 张参考图`)
  }
  if (!concreteState(shot?.start_state)) errors.push(`${shot?.shot_id || "shot"}: start_state 缺失或含糊，须回环节 4 补齐`)
  if (!concreteState(shot?.end_state)) errors.push(`${shot?.shot_id || "shot"}: end_state 缺失或含糊，须回环节 4 补齐`)
  if (!Array.isArray(shot?.subjects) || shot.subjects.length === 0) errors.push("subjects 缺失；至少提供本镜主体与实例数量")
  const requestedMedia = [...(shot.reference_images || []),...(shot.reference_assets || [])]
  const frameOnly = ["t2v","start_end","i2v"].includes(mode)
  if (frameOnly && requestedMedia.length && !promptTextOnly) {
    if (mode !== "t2v") errors.push("mutually exclusive fields: reference_images 与首尾帧不能混用")
    dropped.push({field:"reference_images", reason:"选择的模式只提交正文或指定首尾帧，参考图保留在分镜资料"})
    warnings.push("此模式不附加参考图，需图像参考时请选择参考生成模式")
  }
  const referenceAssets = frameOnly ? [] : Array.isArray(shot?.reference_images) ? shot.reference_images : Array.isArray(shot?.reference_assets) ? shot.reference_assets : refs.map((assetId) => {
    const found = ["characters", "scenes", "props"].flatMap((key) => assets?.[key] || []).find((item) => String(item.id || item.asset_id) === String(assetId))
    return found ? { ...found, asset_id: assetId } : { asset_id: assetId }
  })
  for(const ref of referenceAssets)errors.push(...stalePortrait(ref,assets.characters))
  const promptFrameAssets = promptTextOnly && ["i2v", "start_end"].includes(mode)
    ? (mode === "start_end" ? ["start", "end"] : ["start"]).map(boundary => {
      const side = boundary === "start" ? "first" : "last"
      const frame = frameFor(boundary)
      const direct = shot[side + "_frame_image"] && typeof shot[side + "_frame_image"] === "object" ? shot[side + "_frame_image"] : null
      const recorded = frame || direct || shot[side + "_frame_asset"] || null
      return recorded ? {
        ...recorded,
        asset_id: recorded.asset_id || recorded.frame_id || shot[side + "_frame_asset_id"] || `${shot.shot_id || shot.id || "shot"}_${boundary}_frame`,
        name: recorded.name || recorded.label || (boundary === "start" ? "首帧" : "尾帧"),
        description: recorded.description || recorded.visual_description || shot[side + "_frame_description"] || "",
        status: recorded.review_status || recorded.status || shot[side + "_frame_review_status"] || "",
        version: recorded.version || shot[side + "_frame_version"],
        role: boundary === "start" ? "start_frame" : "end_frame",
      } : null
    }).filter(Boolean)
    : []
  const referenceLabelFor = (index) => {
    const template = String(capability.reference_label_template || "")
    if (template) return template.replaceAll("{n}", String(index + 1))
    if (capability.prompt_template === "reference_list") return `@Image${index + 1}`
    if (capability.prompt_template === "h3_six_section") return `<Picture ${index + 1}>`
    if (capability.prompt_template === "multi_prompt") return `Element ${index + 1}`
    return language?.referenceLabel(index + 1) || `Picture ${index + 1}`
  }
  const labeledReferenceAssets = [...referenceAssets, ...promptFrameAssets].map((source, index) => {
    const item = typeof source === "string" ? { file: source } : source || {}
    const label = referenceLabelFor(index)
    return { ...item, label }
  })
  if (durationExceeded) {
    return withExecutability({
      compilation_id: `CMP_${createHash("sha1").update(`${vendor}:${mode}:${shot?.shot_id || ""}:duration-failed:${duration}`).digest("hex").slice(0, 10)}`,
      source_prompt_id: shot?.prompt_id || shot?.shot_id || "",
      shot_id: shot?.shot_id || shot?.id || "", source_version:shot?.source_version,
      vendor_id: vendor,
      vendor,
      model_id: capability.model_id,
      status: "failed", compile_success:false,preflight_success:false,generation_success:false,
      compiled_prompt: "",
      prompt: "",
      compiled_parameters: { aspect, modality: mode },
      duration_sec: duration,
      modality: mode,
      negative_prompt: capability.negative_field ? capability.negative_text : "",
      preserved_intents: [],
      missing_intents: ["duration_sec"],
      transformed_fields: transformed,
      dropped_fields: dropped,
      warnings,
      errors,
      remedies: ["拆成两镜", "换模型", "缩短动作"],
      retry_required: true,
    }, shot)
  }
  const referenceRecords = labeledReferenceAssets.map((item, index) => ({
    label: referenceLabelFor(index),
    asset_id: item.asset_id || item.id || "",
    name: item.name || item.display_name || "",
    description: item.description || item.visual_description || item.appearance || item.prompt || "",
    file: item.file || item.path || "", width:item.width, height:item.height,
    url: item.url || "",
    url_verified: item.url_verified === true,
    purpose:purposeFor(item),role: deriveReferenceRole(item), character_id:item.character_id, version:item.version, status:item.status,approved_at:item.approved_at,
    view:item.view,face_count:item.face_count,clean_background:item.clean_background,single_subject:item.single_subject,
    sha256: item.sha256 || item.hash || "",
    format: item.format || "",
    size_mb: item.size_mb,
    duration_sec: item.duration_sec,
    asset_type: item.asset_type || "",
  }))
  for(const item of referenceRecords){
    if(item.purpose==='voice')errors.push('声音不可占用图像槽位，请改用支持声音参考的模式')
    // A supplied predecessor may guide continuity with other references,
    // but it does not become a second first-frame control.
    if(!frameOnly && ['start_frame','end_frame'].includes(item.purpose)){
      item.purpose='continuity'
      item.role='composition'
    }
  }
  if (promptTextOnly) for (const item of referenceRecords) {
    if (!String(item.asset_id || "").trim()) errors.push("提示词文本参考资产缺少 asset_id")
    if (!String(item.name || item.description || "").trim()) errors.push("提示词文本参考资产缺少语义描述")
    if (item.status === 'rejected') errors.push('提示词文本参考资产未通过审核')
  }
  if (!promptTextOnly && refs.length && referenceRecords.some((item) => !item.file && !item.url)) errors.push("参考资产缺少可提交的真实文件或可访问 URL")
  const silent = audioMode === "silent_for_dubbing"
  const dialogue=shot.dialogue?.line ?? shot.dialogue?.text ?? shot.dialogue
  const nativeAudio=Boolean(!silent && dialogue && !audioBlocked)
  const visualRefs=promptTextOnly && ['t2v','i2v','start_end'].includes(mode) ? [] : referenceRecords
  const {body,sections,negativeLocks = [],toneStyle: resolvedToneStyle = "",frameContinuity} = assembleBody(shot,capability,assets,visualRefs,silent,errors,{toneStyle,prevShot,modality:mode,deliveryKind})
  const stylePrefix = arbitrateGlobalStyle(globalStyle || shot?.global_style || shot?.style_prefix || "", shot, lang)
  const languageLock = language?.purity || ""
  const baseNegative = [capability.negative_text, shot?.negative_prompt || shot.negatives_by_vendor?.[vendor]]
    .filter(Boolean).flatMap(value=>String(value).split(/[,，;；]/u).map(s=>s.trim()).filter(Boolean))
  const negative = [...new Set([...baseNegative, ...negativeLocks])]
  const tail = [languageLock,...(capability.negative_field ? [] : baseNegative.filter(term=>!languageLock.toLowerCase().includes(term.toLowerCase()) && !/(不出现分身|不要出现分身|禁止分身|镜像或重复主体|duplicate subject|mirror copy|extra person)/iu.test(term)))]
  if(!shot.prop_counts?.length) shot=lockShots([shot],assets.props)[0]
  errors.push(...(shot.quantity_errors || []))
  if(shot.prop_counts.length) tail.unshift(countText(shot,lang))
  const worldLine=visualContext('video',lock,shot,lang==='en',body)
  if(worldLine) tail.unshift(worldLine)
  tail.unshift(...shotTerms(shot,lang==='en').filter(t=>!body.includes(t)))
  const h3 = capability.prompt_template==='h3_six_section'
  const sourceText = h3 ? body.replace(/^summary: /mu,()=>`summary: ${stylePrefix ? stylePrefix+'。' : ''}`).replace(/^retention_analysis: (.*)$/mu,(_,locks)=>`retention_analysis: ${[locks,...tail].join('。')}`) : [stylePrefix,body,...tail].filter(Boolean).join(language?.separator || "。")
  let compiledPrompt = sourceText.trim()
  const limit = capability.prompt_limits?.[mode]
  const limitKnown = Number.isFinite(Number(limit)) && Number(limit) > 0
  if (!limitKnown) {
    if (promptTextOnly) warnings.push(`厂商提示词上限未公开（${mode}）：按公开资料输出，未做长度上限校验`)
    else errors.push("厂商提示词上限未知 "+mode)
  }
  const requiredIntents = Object.fromEntries(Object.entries(sections).filter(([,value])=>value))
  const missingIntents = Object.entries(requiredIntents).filter(([,value])=>!compiledPrompt.includes(value)).map(([key])=>key)
  if (missingIntents.length) errors.push("关键意图丢失："+missingIntents.join("、"))
  const finalized = promptTextOnly ? finalizePromptText({compiledPrompt,shot,promptItem:{asset_manifest:referenceRecords},assets,toneStyle:resolvedToneStyle,frameContinuity,capability,modality:mode,prevShot}) : null
  if (finalized) {
    compiledPrompt=finalized.compiled_prompt
    errors.push(...audioLockErrors(compiledPrompt,shot,{audio_mode:audioMode},finalized.prompt_dialect,assets))
  }
  let promptMeasure = measurePrompt(compiledPrompt, capability.prompt_counting || "characters")
  if (!promptTextOnly && !promptMeasure.unknown && limitKnown && promptMeasure.value > Number(limit)) {
    const deduped = [...new Set(compiledPrompt.split(lang === "zh" ? /(?<=[。；\n])/u : /(?<=[.;\n])/u).map(s => s.trim()).filter(Boolean))].join(lang === "zh" ? "" : " ").replace(/\s{2,}/g, " ").trim()
    const remeasured = measurePrompt(deduped, capability.prompt_counting || "characters")
    if (!remeasured.unknown && remeasured.value < promptMeasure.value) {
      transformed.push({ field: "compiled_prompt", from: promptMeasure.value, to: remeasured.value, reason: "deduplicate_without_truncation" })
      compiledPrompt = deduped
      promptMeasure = remeasured
    }
  }
  if (promptMeasure.unknown) {
    if (promptTextOnly) warnings.push(`prompt_counting ${promptMeasure.counting} lacks official tokenizer；按公开资料输出，未做长度校验`)
    else errors.push(`vendor ${vendor} prompt_counting ${promptMeasure.counting} lacks official tokenizer`)
  } else if (limitKnown && promptMeasure.value > Number(limit)) errors.push(`prompt length ${promptMeasure.value} > ${limit} for ${mode}; 禁止截断，须拆镜或精简`)
  if (/@R\d+|\bGLOBAL\b/i.test(sourceText)) errors.push("prompt contains a legacy @Rxx or GLOBAL reference; recompile from asset IDs and shot-local context")
  if (/(硬切|叠化|淡入淡出|闪回|蒙太奇|分屏|时间跳跃)/u.test(sourceText)) errors.push("prompt contains a transition instruction; transitions belong in the edit plan, not a single-shot prompt")
  if (/(认真写字|伤心地走开|激烈打斗|优雅地|迅速地)/u.test(String(shot?.action || ""))) errors.push("action is expressed as emotion or degree; provide body part, direction, contact and landing state")
  if (/字幕浮现|片尾字幕|根据真实事件改编/u.test(sourceText) && !String(shot?.text_in_frame || "").trim()) errors.push("on-screen text requires a registered text_in_frame field")
  const lintResult = lintCompiledPrompt(compiledPrompt,shot,{lang})
  if(shot.timeline_id) for(const term of shotTerms(shot,lang==='en')) if(!compiledPrompt.includes(term)) errors.push(`最终正文遗漏时间点 ${shot.timeline_id} 的锁定设定`)
  if(!promptTextOnly)errors.push(...spatialBodyErrors(compiledPrompt,shot.spatial_lock,resolver(shot,assets,lang),lang))
  errors.push(...countErrors(compiledPrompt,shot.prop_counts,lang))
  errors.push(...visualIssues(lock,shot.action,shot.image_description,compiledPrompt))
  errors.push(...forbiddenBody(compiledPrompt),...lintResult.errors)
  warnings.push(...lintResult.warnings,...(finalized?.format_check.warnings || []))
  errors.push(...checkIntentPreservation(shot,compiledPrompt,assets,lang))
  const formatErrors = finalized?.format_check.errors || []
  const translationErrors = formatErrors.filter(e=>lang==='en' && /英文.*中文/.test(e))
  errors.push(...formatErrors.filter(e=>!translationErrors.includes(e)))
  const stats=promptStats(compiledPrompt,sections)
  const compileSuccess=!errors.length
  const requestValues = {
    mode,
    duration_sec: duration,
    resolution: shot?.resolution || capability.resolutions?.[0] || "",
    aspect_ratio: aspect,
    prompt: capability.prompt_template === "multi_prompt" && mode === "multi_shot" ? "" : compiledPrompt,
    negative_prompt: capability.negative_field ? negative.join(", ") : "",
    seed: shot?.seed,
    task_type: shot?.task_type,
    prompt_extend: shot?.prompt_extend,
    cfg_scale: shot?.cfg_scale,
    ingredients_mode: shot?.ingredients_mode,
    generate_audio: capability.param_names?.generate_audio ? !silent : undefined,
    reference_images: frameOnly ? [] : referenceRecords,
    reference_videos: frameOnly && promptTextOnly ? [] : (shot?.reference_videos?.length ? shot.reference_videos : mode === "v2v" && (shot.source_video || shot.input_video) ? [shot.source_video || shot.input_video] : []).map((item) => typeof item === "string" ? { file: item } : item),
    reference_audios: frameOnly && promptTextOnly ? [] : (shot?.reference_audios || []).map((item) => typeof item === "string" ? { file: item } : item),
    first_frame_image: ["i2v","start_end"].includes(mode) ? shot?.first_frame_image : undefined,
    last_frame_image: mode === "start_end" ? shot?.last_frame_image : undefined,
    boundary_frames: mode === "start_end" ? shot?.boundary_frames : undefined,
    multi_prompt: capability.prompt_template === "multi_prompt" && mode === "multi_shot"
      ? [{ prompt: compiledPrompt, duration_sec: duration }]
      : undefined,
  }
  const preflightResult = promptTextOnly
    ? { ok: true, status: "not_required_for_prompt_text", errors: [], checked_at: new Date().toISOString(), profile_id: capability.id }
    : preflight(capability, requestValues)
  if (!promptTextOnly) errors.push(...preflightResult.errors)
  const mapFile = (item) => typeof item === "string" ? item : (item?.file || item?.path || item?.url || "")
  const compiledRequest = mapVendorRequest(capability, {
    ...requestValues,
    reference_images: requestValues.reference_images.map(mapFile),
    reference_videos: requestValues.reference_videos.map(mapFile),
    reference_audios: requestValues.reference_audios.map(mapFile),
    first_frame_image: mapFile(requestValues.first_frame_image),
    last_frame_image: mapFile(requestValues.last_frame_image),
  })
  for (const field of promptTextOnly ? [] : capability.required_request_fields || []) {
    if (compiledRequest[field] === undefined || compiledRequest[field] === null || compiledRequest[field] === "") errors.push(`request missing required field ${field}`)
  }
  for (const field of promptTextOnly ? [] : capability.required_request_sources || []) {
    const source = field === "duration" ? "duration_sec" : field
    if (requestValues[source] === undefined || requestValues[source] === null || requestValues[source] === "") errors.push(`request input missing required field ${source}`)
  }
  if (!promptTextOnly && mode === "i2v" && !requestValues.first_frame_image && !referenceRecords.length) errors.push("i2v 缺少首帧或参考图")
  if (mode === "v2v" && !requestValues.reference_videos.length) errors.push("v2v 缺少来源视频")
  const status = errors.length ? "failed" : "success"
  const requiredBoundaries = mode === "start_end" ? ["start", "end"] : mode === "i2v" ? ["start"] : []
  for (const boundary of requiredBoundaries) {
    const side = boundary === "start" ? "first" : "last"
    const frame = frameFor(boundary)
    const rawFrame = shot[side + "_frame_image"]
    const direct = rawFrame && typeof rawFrame === "object" ? rawFrame : null
    const evidence = frame || direct
    const boundHash = shot[side+"_frame_sha256"] || direct?.sha256
    const approvedFile = frame?.package_file || frame?.file
    if (direct?.boundary && direct.boundary!==(inherited?'end':boundary)) errors.push('首尾帧实际绑定顺序错误')
    if (evidence?.shot_id && String(evidence.shot_id)!==String(inherited?decision.prev_shot_id:shot.shot_id||shot.id)) errors.push('静帧不属于指定镜头')
    if (frame && ((boundHash && frame.sha256!==boundHash) ||
        (approvedFile && rawFrame && approvedFile!==mapFile(rawFrame)) ||
        (!approvedFile && frame.relative_path && rawFrame && !mapFile(rawFrame).replaceAll('\\','/').endsWith('/'+frame.relative_path))))
      errors.push("实际帧与最新审核记录不匹配，须更新引用后重新编译")
    const hash = evidence?.sha256 || shot[side + "_frame_sha256"]
    const statusValue = evidence?.review_status || evidence?.status || shot[side + "_frame_review_status"]
    const approved = statusValue === "approved"
    const version = Number(evidence?.version || shot[side + "_frame_version"])
    if (promptTextOnly) {
      const hasStringFrame = typeof rawFrame === "string" && rawFrame.trim().length > 0
      const hasValidStatus = statusValue ? approved : hasStringFrame
      const hasValidVersion = Number.isSafeInteger(version) ? version >= 1 : hasStringFrame
      const plan = shot[boundary+'_frame_prompt']
      const planned = typeof plan === 'string' ? plan : plan?.prompt || plan?.prompt_zh || plan?.prompt_en
      if (inherited && !evidence && !hasStringFrame && !planned && !plan) continue
      if (evidence?.file_verified===false) errors.push('静帧文件已失效')
      if (!evidence && !hasStringFrame && typeof planned==='string' && planned.trim() && !['failed','blocked','rejected'].includes(plan?.status)) {
        warnings.push(`${boundary==='start'?'首帧':'尾帧'}仅有静帧制作计划，生成视频前须实际出图并审核`)
      } else if ((!evidence && !hasStringFrame) || !hasValidStatus || !hasValidVersion || evidence?.invalidated_at) {
        errors.push((boundary === "start" ? "首帧" : "尾帧") + "编译要求引用已批准且未失效的帧版本")
      }
    } else if (!evidence || !approved || !/^([a-f0-9]{64})$/iu.test(String(hash || ""))
      || evidence.file_verified === false || Number(evidence.bytes || evidence.size_bytes || (typeof rawFrame === "string" ? 1 : 0)) <= 0
      || !Number.isSafeInteger(version) || version < 1 || evidence.invalidated_at) {
      errors.push((boundary === "start" ? "首帧" : "尾帧") + "必须有已批准且通过 SHA-256 完整性校验的版本")
    }
  }
  const requiresTranslation=Boolean(translationErrors.length && !errors.length)
  errors.push(...translationErrors)
  const finalStatus = errors.length ? "failed" : status
  const deliverablePrompt = finalStatus === "success" ? compiledPrompt : ""
  const deliverableRequest = finalStatus === "success" && !promptTextOnly ? compiledRequest : {}
  const request = finalStatus === "success" && !promptTextOnly ? { model: capability.model_id, ...deliverableRequest } : {}
  const result = {
    ...finalized,
    aspect_ratio:aspect,
    audio_mode:silent ? 'silent_for_dubbing' : audioMode,
    requires_translation: requiresTranslation,
    ...(requiresTranslation ? {translation_draft:compiledPrompt} : {}),
    compilation_id: `CMP_${createHash("sha1").update(`${vendor}:${mode}:${shot?.shot_id || ""}:${compiledPrompt}`).digest("hex").slice(0, 10)}`,
    source_prompt_id: shot?.prompt_id || shot?.shot_id || "",
    shot_id: shot?.shot_id || shot?.id || "",
    vendor_id: vendor,
    vendor,
    model_id: capability.model_id,
    status: finalStatus,
    compile_success:compileSuccess && finalStatus==='success',preflight_success:finalStatus==="success",generation_success:false,
    channel:capability.channel,verified_at:capability.verified_at,deliverable:capability.deliverable,
    compiled_prompt: deliverablePrompt,
    prop_counts: shot.prop_counts,
    world_defaults: shot.world_defaults,
    prompt: deliverablePrompt,
    compiled_parameters: {
      ...deliverableRequest,
      mode,
      native_audio:nativeAudio,
    },
    duration_sec: duration,
    modality: mode,
    delivery_kind: promptTextOnly ? "prompt_text" : "api_request_package",
    tone_style: finalized?.tone_style || resolvedToneStyle,
    frame_continuity: finalized?.frame_continuity || {mode:decision.mode,input:decision.input,reason:decision.reason,
      prev_shot_id:decision.prev_shot_id,start_frame_ref:decision.start_frame_ref,end_frame_ref:decision.end_frame_ref},
    negative_prompt: requestValues.negative_prompt || negative.join(", "),
    request,
    text_overlay:shot.text_in_frame ? {text:shot.text_in_frame,delivery:shot.text_delivery} : null,
    asset_manifest: [
      ...["first","last"].flatMap((side,i)=>{
        const file=shot[side+"_frame_image"], sha256=shot[side+"_frame_sha256"]
        return file && sha256 && !requestValues[side+"_frame_image"] ? [{file,sha256,role:i?"end_frame":"start_frame",asset_id:shot.shot_id,archive_only:true}] : []
      }),
      ...(frameOnly && !promptTextOnly && mode!=='t2v' ? requestedMedia.map(r=>({...typeof r==='string'?{file:r}:r,archive_only:true})) : []),
      ...(frameOnly ? [] : referenceRecords).map(item => ({ ...item,file:item.file || item.url })),
      ...["videos","audios"].flatMap(kind => requestValues["reference_"+kind].map((item,i) => ({
        label:kind+" "+(i+1),file:item.file || item.path || item.url,asset_id:item.asset_id,role:item.role || kind,purpose:purposeFor(item)||(kind==='audios'?'voice':'action'),sha256:item.sha256
      }))),
      ...(requestValues.first_frame_image ? [{ label: "First frame", asset_id: shot.shot_id || shot.id || "", file: typeof shot.first_frame_image === "string" ? shot.first_frame_image : shot.first_frame_image.file, role: "start_frame", purpose:"start_frame", source_shot_id:inherited ? decision.prev_shot_id : shot.shot_id, sha256: shot.first_frame_sha256 || frameFor("start")?.sha256 || shot.first_frame_image?.sha256 || "" }] : []),
      ...(requestValues.last_frame_image ? [{ label: "Last frame", asset_id: shot.shot_id || shot.id || "", file: typeof shot.last_frame_image === "string" ? shot.last_frame_image : shot.last_frame_image.file, role: "end_frame", purpose:"end_frame", sha256: shot.last_frame_sha256 || frameFor("end")?.sha256 || shot.last_frame_image?.sha256 || "" }] : []),
    ],
    preflight: { ...preflightResult, ok: promptTextOnly ? finalStatus === "success" : errors.length === 0, status: promptTextOnly ? preflightResult.status : errors.length ? "failed" : "success", errors: [...new Set(promptTextOnly ? errors : [...(preflightResult.errors || []), ...errors])] },
    shot_contract: shotContract,
    prompt_lint: lintResult,
    prompt_measure: { ...promptMeasure,...finalized?.prompt_measure,...stats },
    vendor_evidence: capability.evidence,
    source_version: shot.source_version,
    field_sources: shot.field_sources,
    structured_review:{passed:compileSuccess && finalStatus==='success', missing:missingIntents},
    preserved_intents: Object.keys(requiredIntents).filter((key) => !missingIntents.includes(key)),
    missing_intents: missingIntents,
    transformed_fields: transformed,
    dropped_fields: dropped,
    warnings,
    errors,
    remedies: audioBlocked ? ['更换支持原生音频的模型','显式选择静音（后期配音）'] : errors.length ? ["拆分镜头", "调整动作", "更换模型", "调整生成模式"] : [],
  }
  if (promptTextOnly && (finalStatus==='success' || requiresTranslation)) {
    result.rewrite_source_hash = rewriteFingerprint(original, compiledPrompt, {aspect, audioMode:result.audio_mode, modality:mode, vendor, assets, dialect:result.prompt_dialect, continuity:result.frame_continuity, refs:result.reference_list,
      profile:contentHash(capability), media:result.asset_manifest.map(({asset_id,role,sha256,version,status})=>({asset_id,role,sha256,version,status}))})
    const rewrite = resolvePromptRewrite(original,vendor,mode,result.rewrite_source_hash)
    if (rewrite) return applyPromptRewrite(result, original, rewrite, assets, capability)
  }
  return withExecutability(result, shot)
}

function listLatestFrame(frames, shot, boundary) {
  return (Array.isArray(frames) ? frames : []).filter(frame => String(frame?.shot_id) === String(shot?.shot_id || shot?.id)
    && frame?.boundary === boundary).sort((a,b) => Number(b.version||0)-Number(a.version||0) || String(b.created_at || "").localeCompare(String(a.created_at || "")))[0] || null
}

/** Shared per-shot compiler/cache used by single-shot and batch export paths. */
export function compileCachedShot(shot, options = {}) {
  if(!options.vendor && options.deliveryKind==='prompt_text') options={...options,vendor:shot.selected_vendor_profile || 'seedance25@vercel-gateway'}
  const started = Date.now()
  const profile = capabilityFor(options.vendor, options.catalog)
  if(!options.modality && options.deliveryKind==='prompt_text') options={...options,modality:shot.ai_mode || shot.modality || referenceMode(profile?.modes)}
  const frameSnapshots = (Array.isArray(options.frameImages) ? options.frameImages : [])
    .filter(frame => String(frame?.shot_id) === String(shot?.shot_id || shot?.id || "") || (frame?.boundary==="end" && String(frame.shot_id)===String(options.prevShot?.shot_id || options.prevShot?.id)))
    .map(frame => ({ shot_id:frame.shot_id, verified:frame.file_verified, bytes:frame.bytes, width:frame.width, height:frame.height, created_at:frame.created_at, file:frame.file || frame.relative_path, frame_id: frame.frame_id || "", boundary: frame.boundary || "", version: frame.version || 0, sha256: frame.sha256 || "", review_status: frame.review_status || "", invalidated_at: frame.invalidated_at || null }))
  const referenceSnapshots = [...(shot?.reference_images || []), ...(shot?.reference_assets || [])]
    .map(ref => typeof ref === "string" ? { file: ref } : { asset_id: ref?.asset_id || ref?.id || "", version: ref?.version || 0, sha256: ref?.sha256 || ref?.hash || "", status: ref?.status || "", invalidated_at: ref?.invalidated_at || null })
  const descriptor = {
    project_id: String(options.projectId || ""),
    shot_id: String(shot?.shot_id || shot?.id || ""),
    shot_version: shot?.source_version ?? contentHash(shot || {}),
    source_hash:contentHash(shot),
    previous_hash:contentHash(options.prevShot || null),
    global_style:options.globalStyle || '',
    finalizer_version:7,
    world_defaults:options.world_defaults || null,
    shot_review_status: String(shot?.review_status || ""),
    shot_stale: Boolean(shot?.stale || shot?.invalidated_at),
    vendor_profile_id: String(options.vendor || ""),
    vendor_profile_hash: contentHash(profile || {}),
    modality: normalizeModality(options.modality) || String(options.modality || ""),
    delivery_kind: options.deliveryKind || "api_request_package",
    aspect: options.aspect || shot.aspect_ratio || "16:9",
    audio_mode: clipAudioMode(shot,profile,options.audioMode,Boolean(dialogueContent(shot))),
    tone_style: String(options.toneStyle || shot?.tone_style || shot?.["影调风格"] || "").trim(),
    assets_hash: contentHash(options.assets || {}),
    keyframe_fingerprints: frameSnapshots,
    reference_fingerprints: referenceSnapshots,
    prompt_rewrite_hash: contentHash(shot?.prompt_rewrite || null),
    compiler_version: PROMPT_COMPILER_VERSION,
    rules_version: PRODUCTION_RULES_VERSION,
  }
  const cacheKey = createHash("sha256").update(JSON.stringify(descriptor)).digest("hex")
  const hasLocalReferences = [options.prevShot?.last_frame_image, ...(shot?.reference_images || []), ...(shot?.reference_assets || []), shot?.first_frame_image, shot?.last_frame_image]
    .some(ref => typeof ref === "string" ? Boolean(ref) : Boolean(ref?.file || ref?.path))
  let compiled = !hasLocalReferences ? options.compilationStore?.cachedCompilation?.(cacheKey) || null : null
  const cacheHit = Boolean(compiled)
  if (!compiled) {
    compiled = compileShotPrompt(shot, { ...options, frameImages: options.frameImages || [] })
    compiled = { ...compiled, compiler_version: PROMPT_COMPILER_VERSION, rules_version: PRODUCTION_RULES_VERSION }
    if (!hasLocalReferences && compiled.status === "success"
      && (compiled.preflight?.ok === true || compiled.delivery_kind === "prompt_text")) {
      options.compilationStore?.cacheCompilation?.({ cacheKey, projectId: descriptor.project_id, shotId: descriptor.shot_id, payload: compiled })
    }
  }
  const elapsed = Date.now() - started
  const output = { ...compiled, cache_hit: cacheHit, cache_key: cacheKey, cache_descriptor: descriptor, compile_ms: elapsed }
  options.onCompile?.({ project_id: descriptor.project_id, shot_id: descriptor.shot_id, stage: "compile", vendor: descriptor.vendor_profile_id,
    modality: descriptor.modality, status: output.status, compile_ms: elapsed, input_chars: JSON.stringify(shot || {}).length,
    output_chars: String(output.compiled_prompt || "").length, compile_failed: output.status !== "success", cache_hit: cacheHit })
  return output
}

export function compileProjectPrompts(project, vendor = "", options = {}) {
  if(!vendor && options.deliveryKind==='prompt_text') vendor=project?.meta?.vendors?.[0] || project?.shots?.[0]?.selected_vendor_profile || 'seedance25@vercel-gateway'
  if (!String(vendor || "").trim()) throw Object.assign(new Error("编译前必须通过推荐或用户选择确定厂商"), { code: "VENDOR_REQUIRED", status: 400 })
  const modalityFallback = options.modality === undefined || options.modality === null ? "" : options.modality
  const world_defaults=resolveWorldLock(options.world_defaults,projectWorld(project))
  const normalizedList = (project?.shots || []).map((source) => {
    const nested = !source.field_sources && source?.parameters?.storyboard && typeof source.parameters.storyboard === "object"
      ? source.parameters.storyboard
      : {}
    return {
      ...source,
      ...Object.fromEntries(Object.entries(nested).filter(([, value]) => value !== undefined)),
      shot_id: source?.shot_id || source?.id || nested.shot_id,
      duration_sec: source?.duration_sec ?? source?.duration_seconds ?? nested.duration_sec,
    }
  })
  const placements=spatialSequence(normalizedList,{assets:project.assets?.scenes,cast:project.assets?.characters??project.characters})
  for(const f of placements){
    const row=normalizedList.find(s=>s.shot_id===f.id)
    if(row)row.spatial_errors=[...new Set([...(row.spatial_errors||[]),f.message])]
  }
  const projectToneStyle = String(
    options.toneStyle
    || project?.tone_style
    || project?.["影调风格"]
    || project?.meta?.tone_style
    || project?.storyboard_meta?.tone_style
    || project?.storyboard_settings?.tone_style
    || ""
  ).trim()
  return lockShots(normalizedList,project.assets?.props || project.items).map((shot, idx) => {
    const modality = modalityFallback || shot.ai_mode || shot.modality || project.storyboard_meta?.modalities?.[0] || project.meta?.modalities?.[0]
    const prevShot = idx > 0 ? normalizedList[idx - 1] : null
    const shotToneStyle = String(shot?.tone_style || shot?.["影调风格"] || projectToneStyle || "").trim()
    const compiled = compileCachedShot(shot, {
    world_defaults,
    vendor,
    modality,
    prevShot,
    toneStyle: shotToneStyle,
    audioMode: options.audioMode || project?.storyboard_settings?.audio_mode || project?.storyboard_meta?.audio_mode || project?.meta?.audio_mode,
    aspect: options.aspect || shot.aspect_ratio || project?.storyboard_settings?.aspect_ratio || project?.storyboard_meta?.aspect_ratio || project?.meta?.aspect_ratio || "16:9",
    catalog:options.catalog,globalStyle:options.globalStyle,
    assets: project?.assets || {},
    deliveryKind: options.deliveryKind || "api_request_package",
    projectId: options.projectId || project?.project_id || "",
    frameImages: options.frameImages || project?.storyboard_frame_images || [],
    compilationStore: options.compilationStore,
    onCompile: options.onCompile,
    })
    return compiled
  })
}

/** Pick the accepted LLM rewrite for this exact vendor/modality (never a draft). */
export function resolvePromptRewrite(shot = {}, vendor = "", modality = "", sourceHash = '') {
  const map = shot?.prompt_rewrite
  if (!map || typeof map !== "object") return null
  const bucket = map[modality]
  if (!bucket || typeof bucket !== "object") return null
  const record = bucket[vendor]
  if (!record || record.vendor_id!==vendor || record.modality!==modality || shot.stale || shot.invalidated_at) return null
  if (sourceHash && (record.source_hash!==sourceHash || record.review_hash!==contentHash([sourceHash,record.prompt]))) return null
  if (!record || record.status !== "success" || !String(record.prompt || "").trim()) return null
  return record
}

/** Revalidate the exact final text. Never overwrite an API request, never reuse a draft audit. */
export function applyPromptRewrite(compiled,shot,record,assets,capability) {
  if (compiled.delivery_kind!=='prompt_text' || !compiled.rewrite_source_hash || record.source_hash!==compiled.rewrite_source_hash || record.review_hash!==contentHash([record.source_hash,record.prompt])) return withExecutability(compiled,shot)
  const review=validateRewrittenPrompt({text:record.prompt,segment:compiled,shot,assets,capability,modality:compiled.modality})
  if (!review.ok) return withExecutability({...compiled,warnings:[...compiled.warnings,...review.errors]},shot)
  const {translation_draft,semantic_review,cache_key,cache_descriptor,...base}=compiled
  const prompt=record.prompt
  return withExecutability({...base,compiled_prompt:prompt,prompt,cache_hit:false,requires_translation:false,
    compilation_id:`CMP_${contentHash([record.source_hash,prompt]).slice(0,16)}`,
    tone_style:readStyle(prompt) || compiled.tone_style,
    format_check:review.format_check,prompt_lint:review.prompt_lint,prompt_measure:{...review.prompt_measure,...promptStats(prompt,{final:prompt})},
    status:'success',errors:[],remedies:[],compile_success:true,preflight_success:true,
    structured_review:{passed:true,missing:[]},preflight:{...base.preflight,ok:true,errors:[],checked_at:new Date().toISOString()},
    prompt_rewrite_applied:true,prompt_rewrite:{vendor_id:record.vendor_id,modality:record.modality,rewritten_at:record.rewritten_at,lang:record.lang,template:record.template,review_hash:record.review_hash},
  },shot)
}
