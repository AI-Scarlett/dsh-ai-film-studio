import { resolveDialogueBudget } from "./rules-config.mjs"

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

/**
 * Story time is not one character rate.
 * Silent action occupies screen time without speech.
 * Dialogue is spoken at normal pace; monologue is slower.
 */
export const STORY_TIME = {
  actionCharsPerSecond: 12,
  dialogueCharsPerSecond: 4.2,
  monologueCharsPerSecond: 3.6,
  dialogueShare: [0.25, 0.55],
  monologueShare: [0, 0.2],
  maxTurnChars: 15,
  maxExchangeChars: 30,
  hardTurnChars: 40,
}

/** Genre changes how long a turn may be. Plot and what the audience can see decide the rest. */
export function dialogueRoom(input = {}) {
  const genre = Array.isArray(input.genre_keywords) ? input.genre_keywords.join(" ") : (input.genre || "")
  const budget = resolveDialogueBudget(genre)
  return {
    genre: budget.genre,
    turn: budget.targetTurn,
    exchange: budget.maxExchange,
    hardTurn: budget.hardTurn,
  }
}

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

function durationBounds(input = {}) {
  const episodes = Math.max(1, Number(input.episode_count) || 1)
  const range = input.duration || input.duration_label
    ? parseDurationRange(input.duration || input.duration_label)
    : null
  const point = Number(input.duration_per_episode_sec)
  const minSec = range?.minSec || (Number.isFinite(point) && point > 0 ? Math.round(point) : 90)
  const maxSec = range?.maxSec || minSec
  return {
    episodes,
    minSec,
    maxSec,
    minTotal: minSec * episodes,
    maxTotal: maxSec * episodes,
    label: range?.label || `${minSec} 秒`,
  }
}

function shareBudget(totalSeconds, [low, high], charsPerSecond) {
  return {
    min: Math.round(totalSeconds * low * charsPerSecond),
    max: Math.round(totalSeconds * high * charsPerSecond),
  }
}

/** Planning budget before the model writes. Speech shares are planning bounds, not a fixed template. */
export function narrativeLengthBand(input = {}) {
  const duration = durationBounds(input)
  const dialogue = {
    min: shareBudget(duration.minTotal, STORY_TIME.dialogueShare, STORY_TIME.dialogueCharsPerSecond).min,
    max: shareBudget(duration.maxTotal, STORY_TIME.dialogueShare, STORY_TIME.dialogueCharsPerSecond).max,
  }
  const monologue = {
    min: shareBudget(duration.minTotal, STORY_TIME.monologueShare, STORY_TIME.monologueCharsPerSecond).min,
    max: shareBudget(duration.maxTotal, STORY_TIME.monologueShare, STORY_TIME.monologueCharsPerSecond).max,
  }
  const silentFloor = duration.minTotal * (1 - STORY_TIME.dialogueShare[1] - STORY_TIME.monologueShare[1])
  const silentCeiling = duration.maxTotal
  return {
    ...duration,
    dialogue,
    monologue,
    action: {
      min: Math.round(silentFloor * STORY_TIME.actionCharsPerSecond),
      max: Math.round(silentCeiling * STORY_TIME.actionCharsPerSecond),
    },
    min: dialogue.min,
    max: dialogue.max + monologue.max + Math.round(silentCeiling * STORY_TIME.actionCharsPerSecond),
    rates: STORY_TIME,
  }
}

function quoteBodies(text, pattern) {
  return [...String(text || "").matchAll(pattern)].map((item) => item[1] || "")
}

const REDUNDANT_SIGHT = /(?:我看见|我看到|你看|看见你|看着你).{0,12}(?:手里|拿着|站着|坐着|脸色|衣服|门|窗|雨|灯)/

function compactSpeech(value) {
  return String(value || "").replace(/\s/g, "")
}

/** Split finished prose into action, spoken dialogue and monologue. */
export function classifyStoryTime(text) {
  const source = String(text || "")
  const turns = quoteBodies(source, /「([^」]*)」/g).map(compactSpeech).filter(Boolean)
  const monologueTurns = quoteBodies(source, /『([^』]*)』/g).map(compactSpeech).filter(Boolean)
  const marked = source
    .replace(/「[^」]*」/g, "")
    .replace(/『[^』]*』/g, "")
  return {
    action: marked.replace(/\s/g, "").length,
    dialogue: turns.join("").length,
    monologue: monologueTurns.join("").length,
    turns,
    monologueTurns,
  }
}

/**
 * Length is genre-relative. Only a line that retells what the audience can already see is redundant.
 * Phone calls, hidden objects, past events and lies may mention things the audience cannot see.
 */
export function inspectDialogueTurns(turns, input = {}) {
  const room = dialogueRoom(input)
  const lines = Array.isArray(turns) ? turns.map(compactSpeech).filter(Boolean) : []
  const longTurns = lines.filter((line) => line.length > room.turn && line.length <= room.hardTurn)
  const hardTurns = lines.filter((line) => line.length > room.hardTurn)
  const longExchanges = []
  for (let index = 0; index < lines.length - 1; index += 1) {
    const chars = lines[index].length + lines[index + 1].length
    if (chars > room.exchange) longExchanges.push({ index, chars, text: `${lines[index]} / ${lines[index + 1]}` })
  }
  const redundantSight = lines.filter((line) => REDUNDANT_SIGHT.test(line))
  return { room, longTurns, hardTurns, longExchanges, redundantSight }
}

/** Reverse the three clocks. Action, dialogue and monologue each consume screen seconds. */
export function estimateStorySeconds(parts) {
  const action = Math.max(0, Number(parts?.action) || 0)
  const dialogue = Math.max(0, Number(parts?.dialogue) || 0)
  const monologue = Math.max(0, Number(parts?.monologue) || 0)
  const actionSeconds = action / STORY_TIME.actionCharsPerSecond
  const dialogueSeconds = dialogue / STORY_TIME.dialogueCharsPerSecond
  const monologueSeconds = monologue / STORY_TIME.monologueCharsPerSecond
  return {
    action,
    dialogue,
    monologue,
    actionSeconds,
    dialogueSeconds,
    monologueSeconds,
    totalSeconds: actionSeconds + dialogueSeconds + monologueSeconds,
    turns: parts?.turns || [],
    monologueTurns: parts?.monologueTurns || [],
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
  const timing = estimateStorySeconds(classifyStoryTime(body))
  const unmarkedSpeech = /[“"][^“”"]+[”"]/.test(body)
  if (unmarkedSpeech) errors.push({ code: "SPEECH_MARKUP", message: "对白必须用「」，独白必须用『』。弯引号和英文引号无法区分语速。" })
  if (!timing.action || (!timing.dialogue && !timing.monologue)) {
    errors.push({ code: "SPEECH_MARKUP", message: "五幕必须同时有动作正文，以及用「」或『』标出的对白或独白。" })
  }
  if (timing.totalSeconds < band.minTotal * 0.85 || timing.totalSeconds > band.maxTotal * 1.15) {
    errors.push({
      code: "LENGTH",
      message: `估算成片 ${Math.round(timing.totalSeconds)} 秒，不在 ${band.minTotal}-${band.maxTotal} 秒的 85%-115%。动作 ${timing.action} 字/${Math.round(timing.actionSeconds)} 秒，对白 ${timing.dialogue} 字/${Math.round(timing.dialogueSeconds)} 秒，独白 ${timing.monologue} 字/${Math.round(timing.monologueSeconds)} 秒。`,
    })
  }
  if (timing.dialogue > band.dialogue.max) {
    errors.push({ code: "DIALOGUE_LENGTH", message: `对白 ${timing.dialogue} 字，超过本次上限 ${band.dialogue.max} 字。对白可以少，但不能靠说话把成片撑满。` })
  }
  if (timing.monologue > band.monologue.max) {
    errors.push({ code: "MONOLOGUE_LENGTH", message: `独白 ${timing.monologue} 字，超过 ${band.monologue.max} 字。` })
  }
  const speech = inspectDialogueTurns([...(timing.turns || []), ...(timing.monologueTurns || [])], input)
  if (speech.hardTurns.length) {
    errors.push({ code: "TURN_TOO_LONG", message: `单句超过任何题材的 ${speech.room.hardTurn} 字上限：${speech.hardTurns.slice(0, 2).join("；")}` })
  }
  if (speech.redundantSight.length) {
    errors.push({ code: "VISUAL_SPEECH", message: `这句在复述观众此刻已经看见的动作或物件：${speech.redundantSight.slice(0, 2).join("；")}。电话、画外、过去和角色不知道的事可以提画面。` })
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
  return { ok: errors.length === 0, errors, char_count: count, timing }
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
  const room = dialogueRoom(input)
  return `你是独立的故事策划师，只输出故事圣经 JSON。禁止场次号、景别和运镜。情绪必须变成行为和道具事件。遵守 budget_lock。动作和场景用普通句子写，不限总字数，但要能拍。对白只用「」，独白只用『』，禁止“”和英文引号。对白长短由题材、这一拍的情节和当下环境决定，不使用固定 15 字。本次题材「${room.genre}」的常用上限是一句 ${room.turn} 字、一轮 ${room.exchange} 字；争吵、审讯、密谈可以更密，动作和喜剧更短。任何题材单句不超过 ${room.hardTurn} 字。只有观众此刻已经看得见的动作、物件或天气，台词才不要再说一遍。电话、画外、黑暗、回忆、谎言和角色还没看见的信息，允许说出来。对白不超过 ${band.dialogue.max} 字，可以更少；独白不超过 ${band.monologue.max} 字。计时只供自检：动作 ${STORY_TIME.actionCharsPerSecond} 字/秒，对白 ${STORY_TIME.dialogueCharsPerSecond} 字/秒，独白 ${STORY_TIME.monologueCharsPerSecond} 字/秒，合计对上 ${band.minTotal}-${band.maxTotal} 秒。第一幕前两句抛出困境，反转必须先埋伏笔。道具写明物理材质且外观符合材质。禁止精细手部、混战、高频换装和直接血腥。角色用 CHAR_ID 且 tier=A，场景 LOC_ID，道具 PROP_ID。必须输出 era_env_lock：exact_era 写具体年份和季节，禁止现代、古代、当代、某年；包含 region_and_climate、social_class_env、visual_tone、era_tech_rules.allowed_tech_and_props、era_tech_rules.anachronism_blacklist、era_dialogue_rules.forbidden_modern_slang。每个 A 级人物必须有 voice_profile：education_and_vocab、sentence_habit、tone_to_others、forbidden_words。重要剧情事件必须写成可观察动作链：参与人物、参与道具、发生场景、具体动作、可见变化、事件前后状态、戏剧意义。收到打回报告时只改 FAIL 项，不改已通过的设定和结局。
输出 JSON 模板：{"version":"v1","project_setup":{"logline":"","budget_lock":{"max_a_tier_characters":3,"max_core_scenes":2,"max_core_props":2}},"world_and_assets":{"characters":[{"char_id":"CHAR_01","name":"","tier":"A","voice_profile":{"education_and_vocab":"","sentence_habit":"","tone_to_others":{},"forbidden_words":[]}}],"core_scenes":[{"scene_id":"LOC_01","name":""}],"core_props":[{"prop_id":"PROP_01","name":"","physical_material":""}]},"era_env_lock":{"exact_era":"1998年秋","region_and_climate":"","social_class_env":"","visual_tone":"","era_tech_rules":{"allowed_tech_and_props":[],"anachronism_blacklist":[]},"era_dialogue_rules":{"forbidden_modern_slang":[]}},"five_act_narrative":{"act_1_setup":"","act_2_escalation":"","act_3_twist":"","act_4_climax":"","act_5_resolution":""},"visual_events":[{"event_id":"EV01","characters":[],"props":[],"scene_id":"LOC_01","observable_actions":[],"before_state":"","after_state":"","dramatic_purpose":""}]}`
}
const REVIEW_SYSTEM = "你是独立故事责编，不能看到策划师的思考过程，只审查结果。9 条红线任一 FAIL 则 passed=false：DRAMA_SLOW_OPENING、DRAMA_TALK_ONLY、DRAMA_NO_FORESHADOW、DRAMA_FLAT_ENDING、AI_BUDGET_EXCEEDED、AI_PHYSICS_PITFALL、AI_MATERIAL_LOGIC_ERR、AI_SAFETY_VIOLATION、AI_ERA_ANACHRONISM。AI_ERA_ANACHRONISM 检查解法、物品、称呼、气候是否违背 era_env_lock 的具体年份、地域和阶层。FAIL 必须摘录 evidence 并给可直接替换的 fix_instruction，禁止加强冲突、优化节奏这类空话。输出全部 9 项 checks。输出 JSON：{\"passed\":true,\"checks\":[{\"rule_id\":\"DRAMA_SLOW_OPENING\",\"status\":\"PASS\",\"evidence\":\"\",\"fix_instruction\":\"\"}],\"summary_feedback\":\"\"}"
const STRUCTURE_SYSTEM = "你是故事策划师，当前只做结构化拆解。不得新增锁定圣经之外的人物、场景、道具，不得改材质、voice_profile、era_env_lock 和结局。每个节拍必须改变处境，并绑定已有 LOC_ID 与 PROP_ID。每集最后节拍必须有 cliffhanger。禁止场次号和景别。输出 JSON：{\"beat_sheet\":[{\"beat_id\":\"B01\",\"episode_no\":1,\"involved_scene_id\":\"LOC_01\",\"involved_prop_ids\":[\"PROP_01\"],\"key_event\":\"\",\"cliffhanger\":\"\"}],\"episode_outlines\":[{\"episode_no\":1,\"goal\":\"\",\"opening_hook\":\"\",\"main_conflict\":\"\",\"beats\":[],\"emotion_curve\":\"\",\"ending_cliffhanger\":\"\",\"duration_sec\":90}]}"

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
      if (round === MAX_GATE0_ROUNDS) return { status: "ABORTED", input, bible, review, reason: "PRE_CHECK", draft: true, passed_items: [], failed_items: precheck.errors }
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
    if (round === MAX_GATE0_ROUNDS) return { status: "ABORTED", input, bible, review, reason: "GATE0", draft: true, passed_items: review.checks.filter((item) => item.status === "PASS"), failed_items: review.checks.filter((item) => item.status !== "PASS") }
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
