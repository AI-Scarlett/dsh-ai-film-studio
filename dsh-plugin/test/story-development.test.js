import test from "node:test"
import assert from "node:assert/strict"
import { developStory, narrativeLengthBand, validateStoryBible } from "../src/story-development.mjs"

const bible = {
  project_setup: { logline: "林夏必须在雨停前找到钥匙。", budget_lock: { max_a_tier_characters: 3, max_core_scenes: 2, max_core_props: 2 } },
  world_and_assets: {
    characters: [{ char_id: "CHAR_01", name: "林夏", tier: "A", voice_profile: { education_and_vocab: "中学", sentence_habit: "短句", tone_to_others: {}, forbidden_words: [] } }],
    core_scenes: [{ scene_id: "LOC_01", name: "地铁站" }],
    core_props: [{ prop_id: "PROP_01", name: "钥匙", physical_material: "黄铜" }],
  },
  era_env_lock: {
    exact_era: "1998年秋",
    region_and_climate: "南方城市，梅雨已过",
    social_class_env: "城市工薪",
    visual_tone: "钠灯偏黄，潮湿水泥",
    era_tech_rules: { allowed_tech_and_props: ["BP机", "磁卡"], anachronism_blacklist: ["智能手机"] },
    era_dialogue_rules: { forbidden_modern_slang: ["yyds"] },
  },
  five_act_narrative: {
    act_1_setup: "雨夜的地铁站空无一人。林夏发现一把没有主人的黄铜钥匙，检票闸门却在她面前反复打开。".repeat(2),
    act_2_escalation: "她每次用钥匙都会看见三年前被删除的监控。站长拦住出口，把钥匙换成一把不能打开任何门的仿制品。".repeat(2),
    act_3_twist: "仿制品边缘的裂纹暴露它只是黄铜外壳。真正的钥匙一直挂在林夏自己的工牌上，第一幕的工牌就是伏笔。".repeat(2),
    act_4_climax: "林夏用自己的工牌打开检修门，把被调包的监控交还给站长。两人在关闭的闸门前停下。".repeat(2),
    act_5_resolution: "雨停时闸门终于关闭。最后画面停在工牌反光里的另一双眼睛，留下谁还在看的悬念。".repeat(2),
  },
}

test("story bible precheck blocks screenplay language and illegal budgets", () => {
  assert.equal(validateStoryBible(bible, { episode_count: 1, duration: "60-90 秒" }).ok, true)
  const illegal = structuredClone(bible)
  illegal.five_act_narrative.act_1_setup = "第1场 内景。特写推镜头。"
  assert.equal(validateStoryBible(illegal, { episode_count: 1, duration: "60-90 秒" }).ok, false)
})

test("story development keeps developer and reviewer calls independent and locks the bible", async () => {
  const calls = []
  const bridge = { completeJson: async (request) => {
    calls.push(request.label)
    if (request.label.includes("责编")) {
      return { checks: ["DRAMA_SLOW_OPENING", "DRAMA_TALK_ONLY", "DRAMA_NO_FORESHADOW", "DRAMA_FLAT_ENDING", "AI_BUDGET_EXCEEDED", "AI_PHYSICS_PITFALL", "AI_MATERIAL_LOGIC_ERR", "AI_SAFETY_VIOLATION", "AI_ERA_ANACHRONISM"].map((rule_id) => ({ rule_id, status: "PASS" })), summary_feedback: "通过" }
    }
    if (request.label.includes("节拍")) {
      return { beat_sheet: [{ beat_id: "B01", episode_no: 1, involved_scene_id: "LOC_01", involved_prop_ids: ["PROP_01"], key_event: "林夏打开检修门。", cliffhanger: "工牌里还有一双眼睛。" }], episode_outlines: [{ episode_no: 1, ending_cliffhanger: "谁在看。" }] }
    }
    return structuredClone(bible)
  } }
  const stages = []
  const result = await developStory(bridge, { logline_idea: "雨夜钥匙", episode_count: 1, duration: "60-90 秒" }, { onProgress: (progress) => stages.push(progress.stage) })
  assert.equal(result.status, "COMPLETED")
  assert.equal(result.bible.is_locked, true)
  assert.deepEqual(stages, ["INIT", "DRAFTING_BIBLE", "PRE_CHECK", "GATE0_REVIEW", "STRUCTURING", "COMPLETED"])
  assert.ok(calls.some((label) => label.startsWith("故事策划师")))
  assert.ok(calls.some((label) => label.startsWith("故事责编")))
})

test("five-act length follows the selected episode duration", () => {
  const threeToFive = narrativeLengthBand({ episode_count: 1, duration: "3-5 分钟" })
  assert.equal(threeToFive.targetMin, 1080)
  assert.equal(threeToFive.targetMax, 1800)
  assert.equal(validateStoryBible(bible, { episode_count: 1, duration: "3-5 分钟" }).ok, false)
  const ninety = narrativeLengthBand({ episode_count: 3, duration_per_episode_sec: 90 })
  assert.equal(ninety.targetMin, 1620)
  assert.equal(ninety.targetMax, 1620)
  const short = validateStoryBible(bible, { episode_count: 1, duration: "60-90 秒" })
  assert.equal(short.ok, true)
})

test("story bible rejects a vague era and locked slang", () => {
  const illegal = structuredClone(bible)
  illegal.era_env_lock.exact_era = "现代"
  illegal.five_act_narrative.act_5_resolution = `${illegal.five_act_narrative.act_5_resolution} 弹幕都在刷 yyds。`
  const result = validateStoryBible(illegal, { episode_count: 1, duration: "60-90 秒" })
  assert.equal(result.ok, false)
  assert.ok(result.errors.some((item) => item.code === "VAGUE_ERA"))
  assert.ok(result.errors.some((item) => item.code === "ERA_LEXICON"))
})

test("gate 0 aborts after two failed reviews", async () => {
  let reviews = 0
  const bridge = { completeJson: async (request) => {
    if (request.label.includes("责编")) {
      reviews += 1
      return { checks: [{ rule_id: "DRAMA_FLAT_ENDING", status: "FAIL", evidence: "雨停", fix_instruction: "结尾停在工牌反光里的未知眼睛，不要把闸门关上。" }], summary_feedback: "结尾太平" }
    }
    return structuredClone(bible)
  } }
  const result = await developStory(bridge, { logline_idea: "雨夜钥匙", episode_count: 1, duration: "60-90 秒" })
  assert.equal(result.status, "ABORTED")
  assert.equal(result.reason, "GATE0")
  assert.equal(reviews, 2)
  assert.equal(result.review.checks.length, 9)
  assert.ok(result.review.checks.some((item) => item.rule_id === "AI_ERA_ANACHRONISM" && item.status === "FAIL"))
})
