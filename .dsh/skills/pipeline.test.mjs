import assert from "node:assert/strict"
import test from "node:test"
import { precheckStoryBible } from "./story-developer/pre-check.mjs"
import { precheckScript } from "./script-qc/pre-check.mjs"

void precheckStoryBible
void precheckScript

function bible(overrides = {}) {
  const body = "雨夜债主堵门，林晚把尼龙雨衣扣到领口。她推开生锈铁门，把欠条拍在桌上。".repeat(12)
  return {
    project_setup: { format_type: "single", budget_lock: { a_tier_characters: 3, core_scenes: 2, core_props: 2 } },
    era_env_lock: {
      exact_era: "1998年秋",
      era_tech_rules: { anachronism_blacklist: ["智能手机"] },
      era_dialogue_rules: { forbidden_modern_slang: ["yyds"] },
    },
    world_and_assets: {
      characters: [{ id: "CHAR_01" }, { id: "CHAR_02" }],
      core_scenes: [{ id: "SCENE_01" }],
      core_props: [{ id: "PROP_01", physical_material: "尼龙" }],
    },
    five_act_narrative: { body, word_count: body.length },
    ...overrides,
  }
}

test("story bible within locks passes", () => {
  const result = precheckStoryBible(bible())
  assert.equal(result.ok, true, JSON.stringify(result.failures))
})

test("vague era, shot vocabulary, slang and extra cast fail", () => {
  const source = bible()
  source.era_env_lock.exact_era = "现代"
  source.world_and_assets.characters.push({ id: "CHAR_03" }, { id: "CHAR_04" })
  source.five_act_narrative.body = `第1场 特写。他掏出智能手机，弹幕都在刷 yyds。${source.five_act_narrative.body}`
  const result = precheckStoryBible(source)
  const rules = result.failures.map((item) => item.rule)
  for (const rule of ["BUDGET_CHARACTERS", "SHOT_VOCAB", "VAGUE_ERA", "ERA_LEXICON"]) {
    assert.ok(rules.includes(rule), rules.join(","))
  }
})

test("silent action and marked speech are timed separately", () => {
  const source = bible()
  source.five_act_narrative.body = `${"雨夜债主堵门，林晚把尼龙雨衣扣到领口。".repeat(8)}林晚：「欠条在这。」林晚：『不能认。』`
  const fitted = precheckStoryBible(source, { durationSec: 16, episodeCount: 1 })
  assert.equal(fitted.ok, true, JSON.stringify(fitted.failures))
  const tooShort = precheckStoryBible(source, { durationSec: 180, episodeCount: 1 })
  assert.ok(tooShort.failures.some((item) => item.rule === "WORD_COUNT"))
})

test("script dialogue length, diction and blacklist fail closed", () => {
  const script = [
    "第1场 | 内 | 堂屋 | 夜 | 煤油灯",
    "阿妈：[对白] 你竟然拿着智能手机回来，这件事显而易见不可理喻到了极点。",
    "[音效/SFX] 雨打瓦。",
  ].join("\n")
  const result = precheckScript(script, {
    anachronismBlacklist: ["智能手机"],
    forbiddenSlang: ["yyds"],
  })
  const rules = result.failures.map((item) => item.rule)
  for (const rule of ["DIALOGUE_TOO_LONG", "LITERARY_DICTION", "ANACHRONISM"]) {
    assert.ok(rules.includes(rule), rules.join(","))
  }
})

test("short spoken line passes", () => {
  const result = precheckScript("林晚：[对白] 欠条在这。\n[音效/SFX] 纸拍上桌。", {
    anachronismBlacklist: ["智能手机"],
    forbiddenSlang: [],
  })
  assert.equal(result.ok, true, JSON.stringify(result.failures))
})

test("locked dialogue keeps its wording and is flagged for performance review without bypassing world locks", () => {
  const script = "父亲：[对白] 你竟然拿着智能手机回来，这件事显而易见不可理喻到了极点。"
  const locks = { lockedDialogueLines: [1] }
  const result = precheckScript(script, locks)
  assert.equal(result.ok, true)
  assert.deepEqual(result.warnings.map(r=>r.rule), ["DIALOGUE_TOO_LONG", "LITERARY_DICTION"])
  assert.equal(precheckScript(script, {...locks, anachronismBlacklist:["智能手机"]}).ok, false)
})
