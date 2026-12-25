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

test("Markdown dialogue, consecutive turns and inline lock coverage",()=>{
  const line="你说过今天晚上一定会回来，现在又要什么时候才肯回来呢？"
  const r=precheckScript('* 乙（低声）：“'+line+'” LOCKED #20\n* **乙**：“等你。” “再见。”\n* （动作）一声“响”。',{lockedDialogueLines:[20]})
  assert.equal(r.dialogueCount,3)
  assert.equal(r.lockedCount,1)
  assert.equal(r.warnings.length,1)
  assert.equal(r.ok,true)
  assert.equal(precheckScript("一段未解析的剧本").ok,false)
  assert.equal(precheckScript("无对白",{allowSilent:true}).ok,true)
  assert.equal(precheckScript("甲：[对白] 嗯。",{lockedDialogueLines:[3]}).ok,false)
})

test("flat inventory does not certify a core-prop budget or an unreadable bible",()=>{
  const r=precheckStoryBible({characters:[{id:"A"}],scenes:[{id:"hall"}],props:["A","B","C"],era_env_lock:"秋天"})
  assert.equal(r.ok,false)
  assert.deepEqual(r.counts,{characters:1,scenes:1,props:0})
  assert.equal(r.inventoryProps,3)
  for(const k of ["CORE_PROPS_UNMAPPED","ERA_LOCK_SHAPE","NARRATIVE_UNREADABLE"])assert.ok(r.failures.some(f=>f.rule===k))
})

test("use declared episode duration when no explicit timing option was supplied",()=>{
  const source=bible()
  source.project_setup.duration_per_episode_sec=180
  assert.ok(precheckStoryBible(source).failures.some(f=>f.rule==="WORD_COUNT"))
  assert.ok(precheckStoryBible(source,{durationSec:source.five_act_narrative.body.length/12}).ok)
  source.project_setup.duration_per_episode_sec=0
  assert.ok(precheckStoryBible(source).failures.some(f=>f.rule==="INVALID_DURATION"))
})

import { readFileSync } from "node:fs"
test("producer and Gate 0 follow duration rather than a fixed narrative word limit",()=>{
  for(const skill of ['story-developer','gate0-reviewer']){
    const rules=readFileSync(new URL('./'+skill+'/SKILL.md',import.meta.url),'utf8')
    assert.match(rules,/估算时长.*±15%.*duration_per_episode_sec.*episode_count/u)
    assert.doesNotMatch(rules,/300\s*[-–—~至]\s*600|1500\s*[-–—~至]\s*3000/u)
  }
  const review=readFileSync(new URL('./gate0-reviewer/SKILL.md',import.meta.url),'utf8')
  assert.match(review,/只计 world_and_assets\.core_props.*props 是全量清单/u)
  for(const count of [120,1200]){
    const source=bible()
    source.five_act_narrative={body:'雨'.repeat(count),word_count:count}
    source.project_setup.duration_per_episode_sec=count/12
    assert.ok(precheckStoryBible(source).ok)
    source.project_setup.duration_per_episode_sec*=2
    assert.ok(precheckStoryBible(source).failures.some(f=>f.rule==='WORD_COUNT'))
  }
})

test('spoken lines count locked voiceovers separately and exclude SFX and QA references',()=>{
  const result=precheckScript('甲：[对白] 车来了。\n[OS/画外音] 乙：我到了。 LOCKED\n[音效/SFX] 风声。\n- 统计 \x60[对白]\x60 行')
  assert.equal(result.ok,true)
  assert.equal(result.dialogueCount,1)
  assert.equal(result.voiceOverCount,1)
  assert.equal(result.speechCount,2)
  assert.equal(result.lockedCount,1)
})
test('named five-act input is timed and incomplete sections are reported',()=>{
  const one=bible()
  const text=one.five_act_narrative.body
  one.five_act_narrative=Object.fromEntries(['act_1_setup','act_2_escalation','act_3_twist','act_4_climax','act_5_resolution'].map(k=>[k,text]))
  const r=precheckStoryBible(one)
  assert.ok(r.ok && r.estimatedSeconds>0 && r.missingProjectFields.includes('visual_events'))
  delete one.five_act_narrative.act_4_climax
  assert.ok(!precheckStoryBible(one).ok)
})
