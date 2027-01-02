import {readProject,isReading} from './reading-pack.mjs'
import {ACT_KEYS,validActArray,hasShotVocabulary,vagueEra,shortYearHint,storyParts} from './story-acts.mjs'
/**
 * Stage 1 PRE_CHECK for StoryBible.
 * Returns { ok, failures[] }. Callers reject before invoking gate0-reviewer.
 */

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
  if (narrative && ACT_KEYS.some(k=>Object.hasOwn(narrative,k)))return ACT_KEYS.map(k=>narrative[k]||'').join('\n')
  if (narrative && Array.isArray(narrative.acts)) {
    return narrative.acts.map((act) => act?.body ?? act?.text ?? "").join("\n")
  }
  return typeof narrative?.body==="string"?narrative.body:""
}

/**
 * @param {object} bible StoryBible JSON
 * @param {{ formatType?: "single"|"serial", approvedBudget?: {characters?:number, scenes?:number, props?:number} }} [options]
 */
export function precheckStoryBible(bible, options = {}) {
  const failures = [],warnings=[]
  const formatType = options.formatType
    ?? bible?.project_setup?.format_type
    ?? "single"
  const caps=budgetCaps(formatType)
  for(const key of Object.keys(caps)){
    const override=options.approvedBudget?.[key]
    if(Number.isInteger(override) && override>=0)caps[key]=override
  }
  const lock = bible?.project_setup?.budget_lock ?? {}
  for(const [field,key] of [['a_tier_characters','characters'],['core_scenes','scenes'],['core_props','props']]){
    if(lock[field]!=null && (!Number.isInteger(lock[field]) || lock[field]<0 || lock[field]>caps[key]))
      failures.push({rule:'BUDGET_LOCK',detail:field+' 非法或超过授权上限 '+caps[key]})
  }
  const assets = bible?.world_and_assets ?? {}
  const characters = listOf(assets.characters ?? assets.a_tier_characters ?? bible?.characters)
  const scenes = listOf(assets.core_scenes ?? bible?.core_scenes ?? bible?.scenes)
  const props = listOf(assets.core_props ?? bible?.core_props)
  const inventory=listOf(assets.props ?? bible?.props)
  if (!props.length && inventory.length) failures.push({rule:"CORE_PROPS_UNMAPPED",detail:"全量道具 "+inventory.length+" 件，需列出 core_props，不能用总数代替核心道具预算"})
  if (!scenes.length) failures.push({rule:"SCENE_UNREADABLE",detail:"未识别场景清单"})
  if (typeof bible?.era_env_lock==="string") failures.push({rule:"ERA_LOCK_SHAPE",detail:"时代锁需提供 exact_era，不能用说明文字代替"})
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
  const acts=bible?.five_act_narrative
  if(acts && Object.hasOwn(acts,'acts') && !validActArray(acts.acts))
    failures.push({rule:'NARRATIVE_INCOMPLETE',detail:'acts 需恰有五幕非空正文，标号时须按 1 至 5 连续排列'})
  if(acts && ACT_KEYS.some(k=>Object.hasOwn(acts,k)) && ACT_KEYS.some(k=>!String(acts[k]||'').trim()))
    failures.push({rule:'NARRATIVE_INCOMPLETE',detail:'五幕缺少正文'})
  if (!text.trim()) failures.push({rule:"NARRATIVE_UNREADABLE",detail:"缺少五幕正文，无法核验叙事与时长"})
  const {action,dialogue,monologue} = storyParts(text)
  const seconds = action / STORY_TIME.actionCharsPerSecond
    + dialogue / STORY_TIME.dialogueCharsPerSecond
    + monologue / STORY_TIME.monologueCharsPerSecond
  const setup=bible?.project_setup ?? {}
  const declared=options.durationSec ?? options.duration_per_episode_sec ?? setup.duration_per_episode_sec
  const perEpisode = Number(declared)
  const episodes = Math.max(1, Number(options.episodeCount ?? options.episode_count ?? setup.episode_count) || 1)
  if (declared!=null && (!Number.isFinite(perEpisode) || perEpisode<=0))
    failures.push({rule:"INVALID_DURATION",detail:"单集秒数必须为正数"})
  if ((Number.isFinite(perEpisode) && perEpisode > 0) || options.checkDuration) {
    const target = (Number.isFinite(perEpisode) && perEpisode > 0 ? perEpisode : 90) * episodes
    if (seconds < target * 0.85 || seconds > target * 1.15) {
      const structured=acts&&(validActArray(acts.acts)||ACT_KEYS.every(k=>String(acts[k]||'').trim()))
      const timingIssues=structured&&!options.strictDuration?warnings:failures
      timingIssues.push({ rule: "WORD_COUNT", detail: `估算 ${Math.round(seconds)} 秒，目标 ${Math.round(target * 0.85)}–${Math.round(target * 1.15)} 秒` })
    }
  }

  if (hasShotVocabulary(text)) {
    failures.push({ rule: "SHOT_VOCAB", detail: "正文出现场次号、内外景或景别运镜词" })
  }

  const era = String(bible?.era_env_lock?.exact_era ?? "").trim()
  if (vagueEra(era)) {
    failures.push({ rule: "VAGUE_ERA", detail: [`exact_era=${era || "空"}`, shortYearHint(era)].filter(Boolean).join("。") })
  }

  const tech = bible?.era_env_lock?.era_tech_rules ?? {}
  const dialogueRules = bible?.era_env_lock?.era_dialogue_rules ?? {}
  const blacklist = listOf(tech.anachronism_blacklist)
  const slang = listOf(dialogueRules.forbidden_modern_slang)
  const hit = [...blacklist, ...slang].filter((word) => word && text.includes(word))
  if (hit.length) {
    failures.push({ rule: "ERA_LEXICON", detail: `命中 ${hit.join("、")}` })
  }

  const missingProjectFields=['version','visual_events','asset_bible','character_bios'].filter(k=>bible?.[k]==null)
  return { ok: failures.length === 0, failures, warnings, counts, inventoryProps:inventory.length, estimatedSeconds:seconds, missingProjectFields }
}

export function findBible(text){
  if(isReading(text))return readProject(text).bible
  for(const block of text.matchAll(/^ {0,3}\x60{3}json[ \t]*\r?\n([\s\S]*?)^ {0,3}\x60{3}[ \t]*\r?$/gimu)){
    try{
      const obj=JSON.parse(block[1])
      if(obj?.five_act_narrative)return obj
    }catch{ /* Ignore unrelated samples. A missing bible is reported below. */ }
  }
}
export function scriptLocks(bible){
  const era=bible?.era_env_lock
  return {
    character_bios:bible?.character_bios,
    anachronismBlacklist:era?.era_tech_rules?.anachronism_blacklist,
    forbiddenSlang:era?.era_dialogue_rules?.forbidden_modern_slang??era?.era_dialogue_rules?.forbidden_terms,
  }
}
