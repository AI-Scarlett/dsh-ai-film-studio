/**
 * Vendor-specific prompt dialect: the shape and hard limits of the final
 * "投喂正文" depend on the selected video-model profile, not on one universal
 * template. All facts come from vendors.json (capability) — never hard-coded
 * per brand.
 */

import guides from './prompt-guides.mjs'
import { measurePrompt } from './prompt-measure.mjs'

const TEMPLATE_LABELS = Object.freeze({
  timeline: "时间轴分段",
  h3_six_section: "六段式",
  reference_list: "参考清单",
  multi_prompt: "多镜头分段",
  prose: "自然语言散文",
  sora_cinematics: "Sora 电影化描述",
  runway_motion_only: "仅运动描述",
  keyframe: "关键帧",
  standard: "标准提示词",
  ingredient: "素材图先序",
})

const TEMPLATE_RULES = Object.freeze({
  timeline: [
    "时间轴必填：按 `0-3s …` 这类时间码逐段写动作，覆盖整镜时长。",
    "按动作顺序写主体变化、镜头运动与场景光线，不拆成引用块。",
  ],
  h3_six_section: [
    "六段式输出：subject_definitions / summary / retention_analysis / detailed_description / overall_soundscape / non_diegetic_music，逐段标题换行保留。",
    "summary 末尾必须逐字保留一次「影调风格：」及 tone_style，不得另起第七段。音色、语气、语速和画外音归 overall_soundscape，配乐只写入 non_diegetic_music。",
    "参考图用 <Subject N> / <Picture N> / <Video N> / <Audio N> 语法。",
  ],
  reference_list: [
    "有参考素材时按本渠道的实际标记说明用途，不得虚构未绑定的素材。",
    "按参考清单说明每项素材用途、动作、运镜与声音。",
  ],
  multi_prompt: [
    "多镜头模式按实际段落逐段说明动作与时长，保持总时长；单镜不强行切镜。",
  ],
  prose: [
    "英文自然语言：不写编号参考语法，用散文式动作描写。",
    "动作、引号对白、光影分开写；负面词走单独字段。",
  ],
  sora_cinematics: [
    "英文电影化描述：摄影、动作、对白分开写，焦距、光圈与运镜写进正文，接口配置只写请求字段。",
  ],
  runway_motion_only: [
    "英文以主体与镜头运动为主，简写本镜摄影设计，不复述静态图像里已有的外貌。",
  ],
  keyframe: [
    "关键帧：短句表达连续动作与运镜，首尾帧由请求字段 / 关键帧索引传入。",
  ],
  standard: [
    "标准中文提示词：按镜头动作顺序写主体、动作、镜头与光线。",
  ],
  ingredient: [
    "素材图先序：按素材图顺序（ingredient）引用，不要重写素材静态内容。",
  ],
})

function durationSummary(capability = {}) {
  const duration = capability.duration || {}
  if (Array.isArray(duration.enum) && duration.enum.length) return `时长只允许 ${duration.enum.join("/")} 秒`
  const min = duration.min ?? capability.max_duration_sec
  const max = duration.max ?? capability.max_duration_sec
  if (Number.isFinite(Number(min)) && Number.isFinite(Number(max))) return `时长 ${min}–${max} 秒`
  return ""
}

/**
 * @param {object} capability capabilityFor(vendor) result.
 */
export function promptDialectFor(capability = {}, modality = '') {
  const id = capability.vendor_id || capability.profile_id || capability.id || ''
  const guide = guides[id] || {}
  const named = id === 'pixverse-v7@wavespeed' && modality === 'multi_ref'
  const template = String(capability.prompt_template || "standard")
  const lang = capability.lang === "en" ? "en" : "zh"
  const timelineRequired = capability.timeline === "required"
  // Templates that use the compiler's own numbered reference labels.
  const numberedReferences = ["reference_list", "h3_six_section"].includes(template) || Boolean(capability.reference_label_template)
  const multiline = template === "h3_six_section"
  const negativeField = String(capability.negative_field || "")
  const counting = String(capability.prompt_counting || "characters")
  const timelineStyle = String(capability.timeline_style || "")
  const rules = [
    `语言：${lang === "en" ? "English" : "简体中文"}。`,
    `提示词模板：${TEMPLATE_LABELS[template] || template}。`,
    ...(TEMPLATE_RULES[template] || TEMPLATE_RULES.standard),
    ...(multiline ? [] : [template==='directing' ? '原样保留【世界观】【人物】【风格】【场景】【完整脚本】【负面清单】顺序，影调只写在【风格】，不加末句标签。' : `正文以唯一的 ${lang==='en'?'Tone & Style:':'影调风格：'} 及锁定影调收尾。`]),
    capability.supports_audio ? '原生声音按分镜保留对白、音色、语气、语速、音效和音乐；本镜 silent 优先。' : '静音模型：不加入对白、口型、音效或音乐，声音另行制作。',
    ...(timelineStyle === "bracket" ? ["时间提示写方括号，如 [0s-2s]、[2s-4s]，时间区间连续。"] : []),
    ...(capability.order ? [`厂商说明：${capability.order}`] : []),
    ...(durationSummary(capability) ? [`${durationSummary(capability)}；工作室建议每镜不超过 ${capability.max_actions ?? "?"} 个主动作，不代表平台硬限制。`] : []),
    ...(capability.prompt_limit_note ? [capability.prompt_limit_note] : []),
    ...(modality === 't2v' ? ['纯文生视频：明确可见主体和场景，不写挂图占位符。'] : named ? ['按清单用 @image1 等唯一名称，名称后留空格。'] : numberedReferences
      ? [`参考图语法：${capability.reference_syntax || "厂商编号语法"}；正文必须沿用编译器 asset_manifest 给出的标签，不要改写为 @（人物参考图） 这类描述槽位。`]
      : ["参考图可用 @（人物参考图）/ @（资产参考图） 描述槽位；该厂商没有编号参考语法。"]),
    ...(negativeField ? [`负面词字段：${negativeField}。`] : ["该厂商没有独立负面词字段，负面词只以正向/内联方式约束，不要提交 negative_prompt。"]),
    ...(guide.rules || []).map(rule => `案例建议（以本镜事实与模态为准）：${rule}`),
  ]
  return {
    vendor_id: capability.vendor_id || capability.profile_id || capability.id || "",
    lang,
    template,
    template_label: TEMPLATE_LABELS[template] || template,
    timeline_required: timelineRequired,
    timeline_style: timelineStyle,
    named_references: named,
    archived: guide.archived === true,
    sources: guide.sources || [],
    multiline,
    numbered_references: numberedReferences,
    reference_syntax: String(capability.reference_syntax || ""),
    prompt_counting: counting,
    prompt_limits: capability.prompt_limits || capability.limits || {},
    max_duration_sec: capability.max_duration_sec ?? capability.duration?.max ?? null,
    max_actions: capability.max_actions ?? null,
    supports_audio: capability.supports_audio === true,
    supports_multi_shot: capability.supports_multi_shot === true,
    negative_field: negativeField,
    rules,
    summary: `语言=${lang === "en" ? "English" : "中文"}；${TEMPLATE_LABELS[template] || template}${timelineRequired ? "（时间轴必填）" : ""}；参考语法=${capability.reference_syntax || "无编号语法"}；负面字段=${negativeField || "无"}；计量=${counting}`,
  }
}

/** Measure a 投喂正文 against the vendor prompt limit for one modality. */
export function checkPromptLimit(text, capability = {}, modality = "") {
  const counting = String(capability.prompt_counting || "characters")
  const measured = measurePrompt(text, counting)
  // Explicit null in the current profile means unverified, not permission to
  // inherit a legacy limit from another endpoint.
  const rawLimit = Object.hasOwn(capability.prompt_limits ?? {},modality) ? capability.prompt_limits[modality] : capability.limits?.[modality]
  const limit = ['string','number'].includes(typeof rawLimit) && Number.isSafeInteger(Number(rawLimit)) && Number(rawLimit)>0 ? Number(rawLimit) : null
  const ok = measured.unknown || limit === null ? null : measured.value <= limit
  return {
    counting,
    value: measured.value,
    unknown: measured.unknown,
    limit,
    ok,
    status: measured.unknown || limit===null ? 'unverified' : ok ? 'within_limit' : 'over_limit',
    ...(limit === null ? { note: '当前渠道档案未确认此模态的提示词上限' } : {}),
  }
}

// Use the final text after editing or polishing, not the compiler's draft.
// Known overruns remain hard per-clip errors in lintPromptPackSegment.
export function promptLimitIssues(clips,profile,manualText){
  const groups=new Map(),overruns=[]
  for(const clip of clips){
    if(!clip.prompt?.trim())continue
    const native=checkPromptLimit(clip.prompt,profile,clip.modality)
    clip.promptMeasure=native
    const copy=manualText?.(clip)
    const measure=copy?checkPromptLimit(copy,profile,clip.modality):native
    if(copy){
      clip.copyMeasure=measure
      if(measure.ok===false && native.ok!==false)overruns.push({severity:'error',clipId:clip.id,code:'copy_prompt_over_limit',
        message:'手动投喂正文含挂图标记后超限 '+measure.value+'/'+measure.limit+'，请精简后复核，不截断。'})
    }
    if(measure.status!=='unverified')continue
    const mode=clip.modality
    if(!groups.has(mode))groups.set(mode,{modality:mode,count:0,maxValue:null,longestClipId:null,counting:measure.counting,limit:measure.limit})
    const group=groups.get(mode)
    group.count++
    if(!measure.unknown && (group.maxValue===null || measure.value>group.maxValue)){
      group.maxValue=measure.value;group.longestClipId=clip.id
    }
  }
  const vendor=profile.vendor_id || profile.profile_id || profile.id
  const notes=[...groups.values()].map(group=>{
    const unit=({characters:'字符',words:'词',tokens:'tokens'})[group.counting] || group.counting
    const length=(manualText?'手动投喂稿，':'')+(group.maxValue===null?`缺少 ${unit} 计数器`:`最长 ${group.longestClipId} 为 ${group.maxValue} ${unit}`)
    const limit=group.limit===null?'渠道上限未核实':`档案上限 ${group.limit} ${unit}`
    return {severity:'warning',code:'prompt_limit_unverified',vendor,...group,
      message:`${vendor} / ${group.modality}：${group.count} 段，${length}，${limit}。请在对应渠道核对该模态的计量规则和上限后再提交；尚未判定是否超限。`}
  })
  return overruns.concat(notes)
}
