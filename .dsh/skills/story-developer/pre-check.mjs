/**
 * Stage 1 PRE_CHECK for StoryBible.
 * Returns { ok, failures[] }. Callers reject before invoking gate0-reviewer.
 */

const SHOT_LEAK = /第\d+场|内景|外景|内\/外|特写|全景|运镜|推镜头/

const VAGUE_ERA = /^(现代|古代|某年|当代|近世)$/

export function countHanAndWords(text) {
  const raw = String(text ?? "")
  const han = (raw.match(/[\u4e00-\u9fff]/g) ?? []).length
  const latin = (raw.match(/[A-Za-z0-9]+/g) ?? []).length
  return han + latin
}

export function budgetCaps(formatType) {
  return formatType === "serial"
    ? { characters: 5, scenes: 4, props: 2 }
    : { characters: 3, scenes: 2, props: 2 }
}

export const STORY_TIME = {
  actionCharsPerSecond: 12,
  dialogueCharsPerSecond: 4.2,
  monologueCharsPerSecond: 3.6,
}

function listOf(value) {
  return Array.isArray(value) ? value : []
}

function narrativeText(bible) {
  const narrative = bible?.five_act_narrative
  if (typeof narrative === "string") return narrative
  if (narrative && typeof narrative.body === "string") return narrative.body
  if (narrative && Array.isArray(narrative.acts)) {
    return narrative.acts.map((act) => act?.body ?? act?.text ?? "").join("\n")
  }
  return ""
}

/**
 * @param {object} bible StoryBible JSON
 * @param {{ formatType?: "single"|"serial" }} [options]
 */
export function precheckStoryBible(bible, options = {}) {
  const failures = []
  const formatType = options.formatType
    ?? bible?.project_setup?.format_type
    ?? "single"
  const caps = budgetCaps(formatType)
  const lock = bible?.project_setup?.budget_lock ?? {}
  const assets = bible?.world_and_assets ?? {}
  const characters = listOf(assets.characters ?? assets.a_tier_characters)
  const scenes = listOf(assets.core_scenes)
  const props = listOf(assets.core_props)

  const counts = {
    characters: characters.length,
    scenes: scenes.length,
    props: props.length,
  }
  if (counts.characters > (lock.a_tier_characters ?? caps.characters)) {
    failures.push({ rule: "BUDGET_CHARACTERS", detail: `${counts.characters} 超过 A 级人物上限` })
  }
  if (counts.scenes > (lock.core_scenes ?? caps.scenes)) {
    failures.push({ rule: "BUDGET_SCENES", detail: `${counts.scenes} 超过核心场景上限` })
  }
  if (counts.props > (lock.core_props ?? caps.props) || counts.props < 1) {
    failures.push({ rule: "BUDGET_PROPS", detail: `核心道具 ${counts.props} 件，必须是 1–2 件` })
  }

  const text = narrativeText(bible)
  const dialogue = [...text.matchAll(/「([^」]*)」/g)].map((item) => item[1]).join("").replace(/\s/g, "").length
  const monologue = [...text.matchAll(/『([^』]*)』/g)].map((item) => item[1]).join("").replace(/\s/g, "").length
  const action = text.replace(/「[^」]*」/g, "").replace(/『[^』]*』/g, "").replace(/\s/g, "").length
  const seconds = action / STORY_TIME.actionCharsPerSecond
    + dialogue / STORY_TIME.dialogueCharsPerSecond
    + monologue / STORY_TIME.monologueCharsPerSecond
  const perEpisode = Number(options.durationSec ?? options.duration_per_episode_sec)
  const episodes = Math.max(1, Number(options.episodeCount ?? options.episode_count) || 1)
  if ((Number.isFinite(perEpisode) && perEpisode > 0) || options.checkDuration) {
    const target = (Number.isFinite(perEpisode) && perEpisode > 0 ? perEpisode : 90) * episodes
    if (seconds < target * 0.85 || seconds > target * 1.15) {
      failures.push({ rule: "WORD_COUNT", detail: `估算 ${Math.round(seconds)} 秒，目标 ${Math.round(target * 0.85)}–${Math.round(target * 1.15)} 秒` })
    }
  }

  if (SHOT_LEAK.test(text)) {
    failures.push({ rule: "SHOT_VOCAB", detail: "正文出现场次号、内外景或景别运镜词" })
  }

  const era = String(bible?.era_env_lock?.exact_era ?? "").trim()
  if (!era || VAGUE_ERA.test(era) || /现代|古代/.test(era)) {
    failures.push({ rule: "VAGUE_ERA", detail: `exact_era=${era || "空"}` })
  }

  const tech = bible?.era_env_lock?.era_tech_rules ?? {}
  const dialogueRules = bible?.era_env_lock?.era_dialogue_rules ?? {}
  const blacklist = listOf(tech.anachronism_blacklist)
  const slang = listOf(dialogueRules.forbidden_modern_slang)
  const hit = [...blacklist, ...slang].filter((word) => word && text.includes(word))
  if (hit.length) {
    failures.push({ rule: "ERA_LEXICON", detail: `命中 ${hit.join("、")}` })
  }

  return { ok: failures.length === 0, failures, counts }
}
