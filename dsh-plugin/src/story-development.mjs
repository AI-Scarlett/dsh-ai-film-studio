const SCENE_BOUNDARY = /第\s*\d+\s*场|内景|外景|特写|全景|运镜|推镜头/u
const VAGUE_ERA = /现代|古代|当代|某年/
const ACT_KEYS = ["act_1_setup", "act_2_escalation", "act_3_twist", "act_4_climax", "act_5_resolution"]
const GATE0_RULES = [
  "DRAMA_SLOW_OPENING",
  "DRAMA_TALK_ONLY",
  "DRAMA_NO_FORESHADOW",
  "DRAMA_FLAT_ENDING",
  "AI_BUDGET_EXCEEDED",
  "AI_PHYSICS_PITFALL",
  "AI_MATERIAL_LOGIC_ERR",
  "AI_SAFETY_VIOLATION",
  "AI_ERA_ANACHRONISM",
]
const MAX_GATE0_ROUNDS = 2

export function storyBudget(input = {}) {
  const episodes = Math.max(1, Number(input.episode_count) || 1)
  const series = input.format_type === "series" || episodes > 1
  const custom = input.custom_budget_override || {}
  return {
    max_a_tier_characters: positive(custom.max_a_tier_characters, series ? 5 : 3),
    max_core_scenes: positive(custom.max_core_scenes, series ? 4 : 2),
    max_core_props: positive(custom.max_core_props, 2),
    episodes,
    series,
  }
}

function positive(value, fallback) {
  const parsed = Number(value)
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback
}

/** Five-act prose density, aligned with a shootable Chinese short-drama page. */
export const NARRATIVE_CHARS_PER_SECOND = 6

/** "3-5 分钟" / "90-120 秒" / "4分钟" → seconds. Defaults to one 90-second episode. */
export function parseDurationRange(value, fallbackSec = 90) {
  const text = String(value ?? "").trim()
  const numbers = [...text.matchAll(/(\d+(?:\.\d+)?)/g)].map((item) => Number(item[1])).filter((item) => item > 0)
  if (!numbers.length) return { minSec: fallbackSec, maxSec: fallbackSec, label: `${fallbackSec} 秒` }
  const unit = /分钟|分/.test(text) ? 60 : 1
  const minSec = Math.round(Math.min(...numbers) * unit)
  const maxSec = Math.round(Math.max(...numbers) * unit)
  return { minSec, maxSec, label: text }
}

/** Per-episode duration × episode count. A range uses its lower and upper ends. */
export function narrativeLengthBand(input = {}) {
  const episodes = Math.max(1, Number(input.episode_count) || 1)
  const range = input.duration || input.duration_label
    ? parseDurationRange(input.duration || input.duration_label)
    : null
  const point = Number(input.duration_per_episode_sec)
  const minSec = range?.minSec || (Number.isFinite(point) && point > 0 ? Math.round(point) : 90)
  const maxSec = range?.maxSec || minSec
  const targetMin = minSec * NARRATIVE_CHARS_PER_SECOND * episodes
  const targetMax = maxSec * NARRATIVE_CHARS_PER_SECOND * episodes
  return {
    min: Math.floor(targetMin * 0.85),
    max: Math.ceil(targetMax * 1.15),
    targetMin,
    targetMax,
    minSec,
    maxSec,
    episodes,
    charsPerSecond: NARRATIVE_CHARS_PER_SECOND,
    label: range?.label || `${minSec} 秒`,
  }
}

function textLength(value) {
  return String(value || "").replace(/\s/g, "").length
}

function narrativeText(acts) {
  return ACT_KEYS.map((key) => acts?.[key] || "").join("\n")
}

function stringList(value) {
  return Array.isArray(value) ? value.map((item) => String(item || "").trim()).filter(Boolean) : []
}

export function validateStoryBible(bible, input = {}) {
  const errors = []
  const budget = bible?.project_setup?.budget_lock || storyBudget(input)
  const assets = bible?.world_and_assets || {}
  const characters = Array.isArray(assets.characters) ? assets.characters : []
  const scenes = Array.isArray(assets.core_scenes) ? assets.core_scenes : []
  const props = Array.isArray(assets.core_props) ? assets.core_props : []
  const acts = bible?.five_act_narrative || {}
  if (!bible?.project_setup?.logline) errors.push({ code: "SCHEMA", message: "缺少 logline" })
  if (ACT_KEYS.some((key) => !String(acts[key] || "").trim())) errors.push({ code: "SCHEMA", message: "五幕正文不完整" })
  if (characters.length > Number(budget.max_a_tier_characters)) errors.push({ code: "AI_BUDGET_EXCEEDED", message: `A级人物 ${characters.length} 超过 ${budget.max_a_tier_characters}` })
  if (scenes.length > Number(budget.max_core_scenes)) errors.push({ code: "AI_BUDGET_EXCEEDED", message: `核心场景 ${scenes.length} 超过 ${budget.max_core_scenes}` })
  if (props.length > Number(budget.max_core_props)) errors.push({ code: "AI_BUDGET_EXCEEDED", message: `核心道具 ${props.length} 超过 ${budget.max_core_props}` })
  const body = narrativeText(acts)
  const count = textLength(body)
  const band = narrativeLengthBand(input)
  if (count < band.min || count > band.max) {
    errors.push({ code: "LENGTH", message: `正文字数 ${count} 不在 ${band.min}-${band.max}。本次 ${band.episodes} 集 × 每集 ${band.minSec}-${band.maxSec} 秒 × ${band.charsPerSecond} 字/秒` })
  }
  if (SCENE_BOUNDARY.test(body)) errors.push({ code: "BOUNDARY", message: "正文含场次或镜头词" })
  const era = bible?.era_env_lock || {}
  const exactEra = String(era.exact_era || "").trim()
  if (!exactEra || VAGUE_ERA.test(exactEra)) errors.push({ code: "VAGUE_ERA", message: "exact_era 必须是具体年份和季节，禁止现代、古代、当代、某年" })
  const hits = [...stringList(era.era_tech_rules?.anachronism_blacklist), ...stringList(era.era_dialogue_rules?.forbidden_modern_slang)]
    .filter((word) => body.includes(word))
  if (hits.length) errors.push({ code: "ERA_LEXICON", message: `正文命中年代或台词禁词：${hits.join("、")}` })
  const voices = characters.map((item) => item?.voice_profile).filter(Boolean)
  if (characters.length && voices.length !== characters.length) errors.push({ code: "SCHEMA", message: "每个 A 级人物都要有 voice_profile" })
  return { ok: errors.length === 0, errors, char_count: count }
}

export function validateStoryStructure(structure, bible) {
  const beats = Array.isArray(structure?.beat_sheet) ? structure.beat_sheet : []
  const errors = []
  if (!beats.length) errors.push({ code: "SCHEMA", message: "缺少节拍" })
  const sceneIds = new Set((bible?.world_and_assets?.core_scenes || []).map((item) => item.scene_id))
  const propIds = new Set((bible?.world_and_assets?.core_props || []).map((item) => item.prop_id))
  for (const beat of beats) {
    if (!sceneIds.has(beat.involved_scene_id)) errors.push({ code: "LOCK", message: `未知场景 ${beat.involved_scene_id || ""}` })
    for (const propId of beat.involved_prop_ids || []) if (!propIds.has(propId)) errors.push({ code: "LOCK", message: `未知道具 ${propId}` })
    if (SCENE_BOUNDARY.test(`${beat.key_event || ""}\n${beat.cliffhanger || ""}`)) errors.push({ code: "BOUNDARY", message: "节拍含场次或镜头词" })
  }
  for (const episode of new Set(beats.map((item) => Number(item.episode_no)))) {
    const last = [...beats].reverse().find((item) => Number(item.episode_no) === episode)
    if (!String(last?.cliffhanger || "").trim()) errors.push({ code: "HOOK", message: `第 ${episode} 集最后节拍缺少卡点` })
  }
  return { ok: errors.length === 0, errors }
}

function parseJsonObject(raw) {
  const text = String(raw || "").replace(/^```(?:json)?\s*|```$/g, "").trim()
  const start = text.indexOf("{")
  const end = text.lastIndexOf("}")
  if (start < 0 || end <= start) throw Object.assign(new Error("故事开发没有返回 JSON"), { code: "BAD_JSON" })
  return JSON.parse(text.slice(start, end + 1))
}

async function completeObject(bridge, request) {
  if (typeof bridge.completeJson === "function") return bridge.completeJson({ ...request, maxTokens: 8192 })
  return parseJsonObject(await bridge.complete({ ...request, maxTokens: 8192 }))
}

function developmentInput(request = {}) {
  const episodes = Math.max(1, Number(request.episode_count || request.episodeCount) || 1)
  return {
    project_id: String(request.project_id || request.projectId || ""),
    logline_idea: String(request.logline_idea || request.seed || request.synopsis || "").trim(),
    genre_keywords: Array.isArray(request.genre_keywords) ? request.genre_keywords : [request.genre].filter(Boolean),
    target_audience: String(request.target_audience || "短剧观众"),
    format_type: request.format_type || (episodes > 1 ? "series" : "single"),
    episode_count: episodes,
    duration: String(request.duration || request.duration_label || "").trim(),
    duration_per_episode_sec: Number(request.duration_per_episode_sec || request.durationPerEpisodeSec) || null,
    custom_budget_override: request.custom_budget_override || {},
  }
}

function normalizeBible(raw, input) {
  const bible = raw && typeof raw === "object" ? raw : {}
  bible.version = String(bible.version || "v1")
  bible.is_locked = false
  bible.project_setup = { ...(bible.project_setup || {}), budget_lock: { ...storyBudget(input), ...(bible.project_setup?.budget_lock || {}) } }
  bible.world_and_assets = bible.world_and_assets || {}
  for (const key of ["characters", "core_scenes", "core_props"]) bible.world_and_assets[key] = Array.isArray(bible.world_and_assets[key]) ? bible.world_and_assets[key] : []
  bible.five_act_narrative = bible.five_act_narrative || {}
  bible.five_act_narrative.total_char_count = ACT_KEYS.reduce((sum, key) => sum + textLength(bible.five_act_narrative[key]), 0)
  return bible
}

function bibleSystem(input) {
  const band = narrativeLengthBand(input)
  return `你是独立的故事策划师，只输出故事圣经 JSON。禁止场次号、景别、运镜和剧本体对白。情绪必须变成行为和道具事件。遵守 budget_lock。五幕正文按成片时长写：每秒 ${band.charsPerSecond} 个汉字。本次 ${band.episodes} 集，每集 ${band.label}（${band.minSec}-${band.maxSec} 秒），正文合计 ${band.targetMin}-${band.targetMax} 字，允许 ${band.min}-${band.max}。禁止使用固定的 300-600 或 1500-3000。第一幕前两句抛出困境，反转必须先埋伏笔。道具写明物理材质且外观符合材质。禁止精细手部、混战、高频换装和直接血腥。角色用 CHAR_ID 且 tier=A，场景 LOC_ID，道具 PROP_ID。必须输出 era_env_lock：exact_era 写具体年份和季节，禁止现代、古代、当代、某年；包含 region_and_climate、social_class_env、visual_tone、era_tech_rules.allowed_tech_and_props、era_tech_rules.anachronism_blacklist、era_dialogue_rules.forbidden_modern_slang。每个 A 级人物必须有 voice_profile：education_and_vocab、sentence_habit、tone_to_others、forbidden_words。收到打回报告时只改 FAIL 项，不改已通过的设定和结局。`
}
const REVIEW_SYSTEM = "你是独立故事责编，不能看到策划师的思考过程，只审查结果。9 条红线任一 FAIL 则 passed=false：DRAMA_SLOW_OPENING、DRAMA_TALK_ONLY、DRAMA_NO_FORESHADOW、DRAMA_FLAT_ENDING、AI_BUDGET_EXCEEDED、AI_PHYSICS_PITFALL、AI_MATERIAL_LOGIC_ERR、AI_SAFETY_VIOLATION、AI_ERA_ANACHRONISM。AI_ERA_ANACHRONISM 检查解法、物品、称呼、气候是否违背 era_env_lock 的具体年份、地域和阶层。FAIL 必须摘录 evidence 并给可直接替换的 fix_instruction，禁止加强冲突、优化节奏这类空话。输出全部 9 项 checks。"
const STRUCTURE_SYSTEM = "你是故事策划师，当前只做结构化拆解。不得新增锁定圣经之外的人物、场景、道具，不得改材质、voice_profile、era_env_lock 和结局。每个节拍必须改变处境，并绑定已有 LOC_ID 与 PROP_ID。每集最后节拍必须有 cliffhanger。禁止场次号和景别。"

export async function developStory(bridge, request = {}, { onProgress } = {}) {
  const input = developmentInput(request)
  if (!input.logline_idea) throw Object.assign(new Error("故事灵感为空"), { code: "BAD_REQUEST" })
  const budget = storyBudget(input)
  let bible = null
  let review = null
  const report = (stage, extra = {}) => onProgress?.({ stage, ...extra })
  report("INIT")
  for (let round = 1; round <= MAX_GATE0_ROUNDS; round += 1) {
    report("DRAFTING_BIBLE", { round })
    bible = normalizeBible(await completeObject(bridge, {
      selection: request.model,
      system: bibleSystem(input),
      prompt: `输入：${JSON.stringify({ ...input, budget_lock: budget, narrative_length: narrativeLengthBand(input) })}\n${review ? `只修改这些问题：${JSON.stringify(review)}` : "首次创作。"}`,
      signal: request.signal,
      label: `故事策划师 · 圣经${round}`,
    }), input)
    report("PRE_CHECK", { round })
    const precheck = validateStoryBible(bible, input)
    if (!precheck.ok) {
      review = { passed: false, retry_round: round, checks: precheck.errors.map((item) => ({ rule_id: item.code, status: "FAIL", fix_instruction: item.message })), summary_feedback: "先通过代码硬校验。" }
      if (round === MAX_GATE0_ROUNDS) return { status: "ABORTED", input, bible, review, reason: "PRE_CHECK" }
      continue
    }
    report("GATE0_REVIEW", { round })
    const rawReview = await completeObject(bridge, {
      selection: request.model,
      system: REVIEW_SYSTEM,
      prompt: `独立审查这份圣经：\n${JSON.stringify(bible)}`,
      signal: request.signal,
      label: `故事责编 · Gate0 第${round}轮`,
    })
    const checks = Array.isArray(rawReview?.checks) ? rawReview.checks : []
    const byRule = new Map(checks.map((item) => [item?.rule_id, item]))
    review = {
      passed: GATE0_RULES.every((rule) => byRule.get(rule)?.status === "PASS"),
      retry_round: round,
      checks: GATE0_RULES.map((rule) => byRule.get(rule) || { rule_id: rule, status: "FAIL", evidence: "", fix_instruction: "责编漏审，必须补这一项的原文证据和明确结论。" }),
      summary_feedback: String(rawReview?.summary_feedback || ""),
    }
    if (review.passed) break
    if (round === MAX_GATE0_ROUNDS) return { status: "ABORTED", input, bible, review, reason: "GATE0" }
    report("REVISION", { round })
  }
  bible.version = "vFinal"
  bible.is_locked = true
  report("STRUCTURING")
  let structure = null
  let structureCheck = null
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    structure = await completeObject(bridge, {
      selection: request.model,
      system: STRUCTURE_SYSTEM,
      prompt: `锁定圣经：${JSON.stringify(bible)}\n${structureCheck?.ok === false ? `修复：${JSON.stringify(structureCheck.errors)}` : ""}`,
      signal: request.signal,
      label: `故事策划师 · 节拍第${attempt}次`,
    })
    structureCheck = validateStoryStructure(structure, bible)
    if (structureCheck.ok) break
  }
  if (!structureCheck?.ok) return { status: "ABORTED", input, bible, review, structure, structure_check: structureCheck, reason: "STRUCTURE" }
  report("COMPLETED")
  return {
    status: "COMPLETED",
    input,
    bible,
    review,
    structure,
    structure_check: structureCheck,
    handoff: {
      screenwriter: { bible, beat_sheet: structure.beat_sheet, episode_outlines: structure.episode_outlines, readonly: ["characters", "physical_material", "ending"] },
      asset_lead: bible.world_and_assets,
    },
  }
}
