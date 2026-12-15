/**
 * LLM polish ("LLM 改写") for the final 投喂正文.
 *
 * The deterministic compiler is the source of truth for facts; this pass only
 * rewrites its machine-ish draft into natural, cinematic prose that still
 * satisfies the selected vendor's prompt dialect (language, template shape,
 * reference syntax, time axis, prompt limit).
 *
 * It is opt-in (a tool / storyboard route), never a silent replacement: the
 * draft is kept next to the rewritten prompt, and any validation failure
 * leaves the draft in place.
 */

import { capabilityFor } from "./vendor-capabilities.mjs"
import { promptDialectFor, checkPromptLimit } from "./prompt-dialect.mjs"
import { resolveToneStyle } from "./prompt-linter.mjs"
import {
  buildAssetIndex,
  lintPromptPackSegment,
  referenceListForShot,
} from "../exporters/prompt-pack-markdown.mjs"

const REWRITE_SYSTEM = `你是电影级视频提示词润色师。你不是分镜师：不得新增、删除或改动剧情事实、动作顺序、起止状态、道具、对白、镜头运动与影调风格；只把编译器草稿改写得更自然、更有画面感，使其可以直接整段投喂给指定视频模型。

输出严格 JSON：{"rewrites":[{"shot_id":"…","prompt":"…"}]}。每个 shot_id 恰好一条 prompt，prompt 为纯文本（不要 Markdown、不要代码块、不要解释）。

硬约束（按目标厂商档案执行，不得自行假设）：
- 语言、模板、时间轴、参考图语法、提示词上限全部以给出的厂商约束为准。
- 不得编造未给出的角色、服装、道具、对白或剧情；不得把草稿里的关键动作/状态丢掉。
- 不得写内部资产 ID、shot_id、字段名（如 shot_id/action_id/start_state）或角度枚举。
- 该厂商没有独立负面词字段时，不写“负面提示词：”栏目，也不要求单独 negative 字段。
- 若时间轴必填，必须保留/写出覆盖整镜时长的「0-3s …」式时间码；非时间轴厂商不要写时间码。
- 若为六段式模板，保留六个段标题与换行：subject_definitions / summary / retention_analysis / detailed_description / overall_soundscape / non_diegetic_music。
- 若为编号参考语法（如 @Image1 / <Picture 1> / @Element1），只能使用参考清单给出的槽位，不得改写为 @（人物参考图）。
- 若为非编号厂商，参考图统一写 @（人物参考图）/ @（资产参考图）；承接上一镜首帧写 @（上一镜尾帧）；首尾帧插值写 @（首帧静帧）/@（尾帧静帧）。
- 单段厂商的正文以本厂商的影调风格句收尾（中文：影调风格：……。；英文：Tone & Style: ....），全篇只出现一次。
- 必须满足给出的提示词长度上限；宁短勿长；绝不截断句子。
- 保留对白原文与“说话”动作（口型镜头保留口型/说话提示）。对白原文可保留引号，不得改写台词。
`

function trimPromptForRewrite(shot = {}) {
  const pick = [
    "shot_id", "duration_sec", "duration_seconds", "shot_size", "angle", "camera", "composition",
    "image_description", "action", "expression", "emotion", "lighting", "dialogue", "dialogue_speaker",
    "dialogue_mode", "voice_profile", "tone_style", "actions", "action_phases", "subjects",
    "start_state", "end_state", "refs", "character_ids", "prop_ids", "scene_id", "negative_prompt",
  ]
  const out = {}
  for (const key of pick) if (shot[key] !== undefined && shot[key] !== null && shot[key] !== "") out[key] = shot[key]
  return out
}

export function buildPromptRewriteRequest({ items = [], capability = {}, projectName = "" } = {}) {
  const dialect = promptDialectFor(capability)
  const blocks = items.map((item) => ({
    shot_id: item.shot_id,
    duration_sec: item.duration_sec ?? null,
    title: item.title || "",
    scene: item.scene || "",
    dialogue_display: item.dialogue_display || "",
    reference_list: (item.reference_list || []).map((ref) => ({ id: ref.id, name: ref.name, slot: ref.slot, kind: ref.kind })),
    tone_style: item.tone_style || "",
    compiler_draft: item.draft,
    shot_ir: trimPromptForRewrite(item.shot || {}),
  }))
  const prompt = [
    `项目：${projectName || "未命名项目"}`,
    `目标厂商档案：${capability.vendor_id || capability.id || capability.profile_id || ""}`,
    `厂商提示词约束（必须逐条遵守）：`,
    ...dialect.rules.map((rule, index) => `${index + 1}. ${rule}`),
    `提示词计数方式：${dialect.prompt_counting}；上限：${items[0]?.prompt_limit ?? "未知（按最短可用长度写）"}。`,
    "",
    "下面是每个镜头的编译器草稿与结构化信息。逐镜改写，逐条返回 JSON。",
    JSON.stringify({ shots: blocks }, null, 2).slice(0, 120000),
  ].join("\n")
  return { system: REWRITE_SYSTEM, prompt, dialect }
}

export function validateRewrittenPrompt({ text, segment = {}, capability = {}, dialect = null, modality = "" } = {}) {
  const value = String(text ?? "").trim()
  const errors = []
  if (!value) return { ok: false, errors: ["改写结果为空"] }
  const d = dialect || promptDialectFor(capability)
  if (dialect) {
    const probe = {
      ...segment,
      compiled_prompt: value,
      prompt_dialect: d,
      prompt_measure: checkPromptLimit(value, capability, modality || segment.mode || ""),
    }
    const lint = lintPromptPackSegment(probe)
    errors.push(...(lint.errors || []))
    if (lint.warnings?.length) errors.push(...lint.warnings.filter((w) => /中文/.test(w)))
  }
  return { ok: errors.length === 0, errors: [...new Set(errors)] }
}

function shotIdOf(shot) {
  return String(shot?.shot_id || shot?.id || "")
}

function modalityOf(shot, wanted = "") {
  return String(wanted || shot?.ai_mode || shot?.modality || "t2v")
}

function vendorOf(shot, wanted = "") {
  return String(wanted
    || shot?.selected_vendor_profile
    || Object.keys(shot?.compiled_prompts?.[modalityOf(shot)] || {})[0]
    || Object.keys(shot?.prompts?.[modalityOf(shot)] || {})[0]
    || "")
}

function slotsForRewrite(shot, compilation, assets, assetIndex, dialect) {
  const manifestSlots = new Map()
  for (const entry of compilation?.asset_manifest || []) {
    if (/start_frame|end_frame/iu.test(String(entry.role || ""))) continue
    const id = String(entry.asset_id || entry.id || "").replace(/^@/, "")
    if (id && entry.label) manifestSlots.set(id, String(entry.label))
  }
  return referenceListForShot(shot, compilation || {}, assets, assetIndex).map((ref) => ({
    ...ref,
    slot: dialect.numbered_references ? (manifestSlots.get(ref.id) || ref.label) : ref.label,
  }))
}

/**
 * Rewrite the final 投喂正文 of storyboard shots by LLM.
 * Stores results on `shot.prompt_rewrite[modality][vendor]` and updates
 * `shot.prompts[modality][vendor]` (what the workbench displays/backfills).
 */
export async function rewriteStoryboardPrompts({
  bridge,
  store,
  projectId,
  vendor = "",
  modality = "",
  shotIds = [],
  selection,
  signal,
  toneStyle = "",
  batchSize = 4,
} = {}) {
  if (!bridge) throw Object.assign(new Error("LLM bridge is unavailable"), { code: "LLM_UNAVAILABLE", status: 503 })
  const project = store?.getProject?.(projectId)
  if (!project) throw Object.assign(new Error(`storyboard project ${projectId} not found`), { code: "NOT_FOUND", status: 404 })
  const allShots = Array.isArray(project.shots) ? project.shots : []
  const wanted = new Set((Array.isArray(shotIds) ? shotIds : []).map(String).filter(Boolean))
  const assets = project.assets || {}
  const assetIndex = buildAssetIndex(assets)

  const targets = []
  for (const shot of allShots) {
    const id = shotIdOf(shot)
    if (wanted.size && !wanted.has(id)) continue
    const mode = modalityOf(shot, modality)
    const vid = vendorOf(shot, vendor)
    if (!vid) continue
    const compilation = shot.compiled_prompts?.[mode]?.[vid]
      || shot.compilation_reports?.find?.((r) => r.status === "success" && r.modality === mode && (r.vendor_id === vid || r.vendor === vid))
      || null
    const draft = compilation?.compiled_prompt || shot.prompts?.[mode]?.[vid] || ""
    if (!draft) continue
    const capability = capabilityFor(vid) || capabilityFor(vendor) || {}
    const dialect = promptDialectFor(capability)
    const tone = resolveToneStyle(shot, { lang: dialect.lang, toneStyle: toneStyle || project.meta?.tone_style || "" })
    const refList = slotsForRewrite(shot, compilation, assets, assetIndex, dialect)
    targets.push({ shot, mode, vid, capability, dialect, draft, compilation, tone, refList })
  }
  if (!targets.length) throw Object.assign(new Error("没有找到可改写的分镜提示词（检查 vendor / modality / shot_ids 或先生成提示词）"), { code: "NOTHING_TO_REWRITE", status: 409 })

  // Group by vendor+modality: one LLM call must follow exactly one vendor dialect.
  const groupedTargets = new Map()
  for (const target of targets) {
    const key = `${target.vid}|${target.mode}`
    if (!groupedTargets.has(key)) groupedTargets.set(key, [])
    groupedTargets.get(key).push(target)
  }
  const batches = []
  for (const group of groupedTargets.values()) {
    for (let offset = 0; offset < group.length; offset += Math.max(1, batchSize)) {
      batches.push(group.slice(offset, offset + Math.max(1, batchSize)))
    }
  }
  const results = []
  for (const batch of batches) {
    // Build the same delivery-format view the prompt pack will render.
    const items = batch.map((target) => {
      const { shot, mode, vid, capability, dialect, draft, compilation, tone, refList } = target
      return { shot_id: shotIdOf(shot), duration_sec: shot.duration_sec, title: shot.intent || shot.title || shot.scene_title || "", scene: shot.scene_id || "", dialogue_display: shot.dialogue_speaker ? `${shot.dialogue_speaker}：${shot.dialogue || ""}` : (shot.dialogue || ""), reference_list: refList, tone_style: tone, draft, shot }
    })
    const capability = batch[0].capability
    // Prompt limits differ by modality; expose a conservative one in the request.
    const limits = batch.map((t) => capability.prompt_limits?.[t.mode] ?? capability.limits?.[t.mode]).filter((n) => Number.isFinite(Number(n)) && Number(n) > 0)
    if (limits.length) items[0].prompt_limit = Math.min(...limits.map(Number))
    const request = buildPromptRewriteRequest({ items, capability, projectName: project.title || "" })
    let payload = null
    let failure = ""
    try {
      payload = await bridge.completeJson({
        selection,
        system: request.system,
        prompt: request.prompt,
        signal,
        maxTokens: 12000,
        label: `提示词润色 · ${batch[0].vid} · ${batch[0].mode}`,
      })
    } catch (error) {
      failure = String(error?.message || error)
    }
    const rewrites = new Map()
    for (const row of (payload?.rewrites || payload?.shots || [])) if (row?.shot_id) rewrites.set(String(row.shot_id), String(row.prompt ?? row.text ?? ""))
    for (const target of batch) {
      const { shot, mode, vid, capability, dialect, draft, compilation, tone, refList } = target
      const text = rewrites.get(shotIdOf(shot)) || ""
      const probeSegment = {
        shot_id: shotIdOf(shot),
        mode,
        compiled_prompt: text,
        frame_continuity: compilation?.frame_continuity || null,
        reference_list: refList,
        prompt_dialect: dialect,
        tone_style: tone,
      }
      const validation = text
        ? validateRewrittenPrompt({ text, segment: probeSegment, capability, dialect, modality: mode })
        : { ok: false, errors: [failure || "模型未返回本镜的改写结果"] }
      const record = {
        status: validation.ok ? "success" : "failed",
        prompt: validation.ok ? text.trim() : "",
        draft,
        errors: validation.errors || [],
        vendor_id: vid,
        modality: mode,
        lang: dialect.lang,
        template: dialect.template,
        rewritten_at: new Date().toISOString(),
      }
      if (record.status === "success") {
        const byMode = { ...(shot.prompt_rewrite || {}) }
        byMode[mode] = { ...(byMode[mode] || {}), [vid]: record }
        shot.prompt_rewrite = byMode
        shot.prompts = { ...(shot.prompts || {}) }
        shot.prompts[mode] = { ...(shot.prompts?.[mode] || {}), [vid]: record.prompt }
      } else {
        const byMode = { ...(shot.prompt_rewrite || {}) }
        byMode[mode] = { ...(byMode[mode] || {}), [vid]: record }
        shot.prompt_rewrite = byMode
      }
      results.push({ shot_id: shotIdOf(shot), vendor_id: vid, modality: mode, ...record })
    }
  }
  await store.saveProject({ ...project, shots: allShots })
  return {
    project_id: projectId,
    vendor: vendor || targets[0].vid,
    modality: modality || targets[0].mode,
    total: targets.length,
    succeeded: results.filter((r) => r.status === "success").length,
    failed: results.filter((r) => r.status !== "success").length,
    results,
  }
}
