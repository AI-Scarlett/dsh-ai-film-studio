/**
 * Vendor-specific prompt dialect: the shape and hard limits of the final
 * "投喂正文" depend on the selected video-model profile, not on one universal
 * template. All facts come from vendors.json (capability) — never hard-coded
 * per brand.
 */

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
    "参考图用 <Subject N> / <Picture N> / <Video N> / <Audio N> 语法。",
  ],
  reference_list: [
    "参考清单：正文用 @Image1、@Video1、@Audio1 指代素材，先说明每项素材的用途。",
    "按参考清单说明每项素材用途、动作、运镜与声音。",
  ],
  multi_prompt: [
    "多镜头：multi_shot 模式用 multi_prompt 数组逐段写并保留每段时长；参考物用 @Element1 这类元素语法。",
    "多镜头按数组逐段映射并保持总时长。",
  ],
  prose: [
    "英文自然语言：不写编号参考语法，用散文式动作描写。",
    "动作、引号对白、光影分开写；负面词走单独字段。",
  ],
  sora_cinematics: [
    "英文电影化描述：摄影、动作、对白分开写，参数只写请求字段。",
  ],
  runway_motion_only: [
    "英文、只写运动：仅描述主体与镜头运动，不复述静态图像里已有的内容。",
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
export function promptDialectFor(capability = {}) {
  const template = String(capability.prompt_template || "standard")
  const lang = capability.lang === "en" ? "en" : "zh"
  const timelineRequired = capability.timeline === "required" || capability.supports_timeline === true
  // Templates that use the compiler's own numbered reference labels.
  const numberedReferences = ["reference_list", "h3_six_section", "multi_prompt"].includes(template)
  const multiline = template === "h3_six_section"
  const negativeField = String(capability.negative_field || "")
  const counting = String(capability.prompt_counting || "characters")
  const timelineStyle = String(capability.timeline_style || "")
  const rules = [
    `语言：${lang === "en" ? "English" : "简体中文"}。`,
    `提示词模板：${TEMPLATE_LABELS[template] || template}。`,
    ...(TEMPLATE_RULES[template] || TEMPLATE_RULES.standard),
    ...(timelineStyle === "bracket" ? ["时间提示写方括号：`[0-4s] 动作…`（PixVerse V7 的 `[0.5s]` / `[2s-4s]` 语法）。"] : []),
    ...(capability.order ? [`厂商说明：${capability.order}`] : []),
    ...(durationSummary(capability) ? [`${durationSummary(capability)}；单镜最多 ${capability.max_actions ?? "?"} 个主动作。`] : []),
    ...(numberedReferences
      ? [`参考图语法：${capability.reference_syntax || "厂商编号语法"}；正文必须沿用编译器 asset_manifest 给出的标签，不要改写为 @（人物参考图） 这类描述槽位。`]
      : ["参考图可用 @（人物参考图）/ @（资产参考图） 描述槽位；该厂商没有编号参考语法。"]),
    ...(negativeField ? [`负面词字段：${negativeField}。`] : ["该厂商没有独立负面词字段，负面词只以正向/内联方式约束，不要提交 negative_prompt。"]),
  ]
  return {
    vendor_id: capability.vendor_id || capability.profile_id || capability.id || "",
    lang,
    template,
    template_label: TEMPLATE_LABELS[template] || template,
    timeline_required: timelineRequired,
    timeline_style: timelineStyle,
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
  const measured = measurePromptSafe(text, counting)
  const rawLimit = capability.prompt_limits?.[modality] ?? capability.limits?.[modality] ?? null
  const limit = Number.isFinite(Number(rawLimit)) && Number(rawLimit) > 0 ? Number(rawLimit) : null
  const ok = measured.unknown || limit === null ? true : measured.value <= limit
  return {
    counting,
    value: measured.value,
    unknown: measured.unknown,
    limit,
    ok,
    ...(limit === null ? { note: "该厂商没有公开此模态的提示词字数上限" } : {}),
  }
}

function measurePromptSafe(text, counting) {
  const valueText = String(text ?? "")
  if (counting === "characters") return { value: [...valueText].length, unknown: false }
  if (counting === "words") return { value: valueText.trim() ? valueText.trim().split(/\s+/u).filter(Boolean).length : 0, unknown: false }
  return { value: null, unknown: true }
}
