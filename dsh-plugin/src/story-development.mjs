const SCENE_BOUNDARY = /第\s*\d+\s*场|内景|外景|特写|全景|运镜|推镜头/u
const ACT_KEYS = ["act_1_setup", "act_2_escalation", "act_3_twist", "act_4_climax", "act_5_resolution"]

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

function textLength(value) {
  return String(value || "").replace(/\s/g, "").length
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
  const count = ACT_KEYS.reduce((sum, key) => sum + textLength(acts[key]), 0)
  const [minimum, maximum] = storyBudget(input).series ? [1275, 3450] : [255, 1200]
  if (count < minimum || count > maximum) errors.push({ code: "LENGTH", message: `正文字数 ${count} 不在 ${minimum}-${maximum}` })
  if (SCENE_BOUNDARY.test(ACT_KEYS.map((key) => acts[key]).join("\n"))) errors.push({ code: "BOUNDARY", message: "正文含场次或镜头词" })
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
    duration_per_episode_sec: Number(request.duration_per_episode_sec) || 90,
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

const BIBLE_SYSTEM = "你是独立的故事策划师，只输出故事圣经 JSON。禁止场次号、景别、运镜和剧本体对白。情绪必须变成行为和道具事件。遵守 budget_lock。单集正文 300-600 字，多集 1500-3000 字。第一幕前两句抛出困境，反转必须先埋伏笔。道具写明物理材质且外观符合材质。禁止精细手部、混战、高频换装和直接血腥。角色用 CHAR_ID 且 tier=A，场景 LOC_ID，道具 PROP_ID。"
const REVIEW_SYSTEM = "你是独立故事责编，不能看到策划师的思考过程，只审查结果。8 条红线任一 FAIL 则 passed=false：DRAMA_SLOW_OPENING、DRAMA_TALK_ONLY、DRAMA_NO_FORESHADOW、DRAMA_FLAT_ENDING、AI_BUDGET_EXCEEDED、AI_PHYSICS_PITFALL、AI_MATERIAL_LOGIC_ERR、AI_SAFETY_VIOLATION。FAIL 必须摘录 evidence 并给可替换 fix_instruction。输出全部 8 项 checks。"
const STRUCTURE_SYSTEM = "你是故事策划师，当前只做结构化拆解。不得新增锁定圣经之外的人物、场景、道具，不得改材质和结局。每个节拍必须改变处境，并绑定已有 LOC_ID 与 PROP_ID。每集最后节拍必须有 cliffhanger。禁止场次号和景别。"

export async function developStory(bridge, request = {}, { onProgress } = {}) {
  const input = developmentInput(request)
  if (!input.logline_idea) throw Object.assign(new Error("故事灵感为空"), { code: "BAD_REQUEST" })
  const budget = storyBudget(input)
  let bible = null
  let review = null
  const report = (stage, extra = {}) => onProgress?.({ stage, ...extra })
  report("INIT")
  for (let round = 1; round <= 3; round += 1) {
    report("DRAFTING_BIBLE", { round })
    bible = normalizeBible(await completeObject(bridge, {
      selection: request.model,
      system: BIBLE_SYSTEM,
      prompt: `输入：${JSON.stringify({ ...input, budget_lock: budget })}\n${review ? `只修改这些问题：${JSON.stringify(review)}` : "首次创作。"}`,
      signal: request.signal,
      label: `故事策划师 · 圣经${round}`,
    }), input)
    report("PRE_CHECK", { round })
    const precheck = validateStoryBible(bible, input)
    if (!precheck.ok) {
      review = { passed: false, retry_round: round, checks: precheck.errors.map((item) => ({ rule_id: item.code, status: "FAIL", fix_instruction: item.message })), summary_feedback: "先通过代码硬校验。" }
      if (round === 3) return { status: "ABORTED", input, bible, review, reason: "PRE_CHECK" }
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
    review = { passed: checks.length === 8 && checks.every((item) => item.status === "PASS"), retry_round: round, checks, summary_feedback: String(rawReview?.summary_feedback || "") }
    if (review.passed) break
    if (round === 3) return { status: "ABORTED", input, bible, review, reason: "GATE0" }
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
