import test from "node:test"
import assert from "node:assert/strict"
import { developStory, validateStoryBible } from "../src/story-development.mjs"

const bible = {
  project_setup: { logline: "林夏必须在雨停前找到钥匙。", budget_lock: { max_a_tier_characters: 3, max_core_scenes: 2, max_core_props: 2 } },
  world_and_assets: {
    characters: [{ char_id: "CHAR_01", name: "林夏", tier: "A" }],
    core_scenes: [{ scene_id: "LOC_01", name: "地铁站" }],
    core_props: [{ prop_id: "PROP_01", name: "钥匙", physical_material: "黄铜" }],
  },
  five_act_narrative: {
    act_1_setup: "雨夜的地铁站空无一人。林夏发现一把没有主人的黄铜钥匙，检票闸门却在她面前反复打开。".repeat(4),
    act_2_escalation: "她每次用钥匙都会看见三年前被删除的监控。站长拦住出口，把钥匙换成一把不能打开任何门的仿制品。".repeat(4),
    act_3_twist: "仿制品边缘的裂纹暴露它只是黄铜外壳。真正的钥匙一直挂在林夏自己的工牌上，第一幕的工牌就是伏笔。".repeat(4),
    act_4_climax: "林夏用自己的工牌打开检修门，把被调包的监控交还给站长。两人在关闭的闸门前停下。".repeat(4),
    act_5_resolution: "雨停时闸门终于关闭。最后画面停在工牌反光里的另一双眼睛，留下谁还在看的悬念。".repeat(4),
  },
}

test("story bible precheck blocks screenplay language and illegal budgets", () => {
  assert.equal(validateStoryBible(bible, { episode_count: 1 }).ok, true)
  const illegal = structuredClone(bible)
  illegal.five_act_narrative.act_1_setup = "第1场 内景。特写推镜头。"
  assert.equal(validateStoryBible(illegal, { episode_count: 1 }).ok, false)
})

test("story development keeps developer and reviewer calls independent and locks the bible", async () => {
  const calls = []
  const bridge = { completeJson: async (request) => {
    calls.push(request.label)
    if (request.label.includes("责编")) {
      return { checks: ["DRAMA_SLOW_OPENING", "DRAMA_TALK_ONLY", "DRAMA_NO_FORESHADOW", "DRAMA_FLAT_ENDING", "AI_BUDGET_EXCEEDED", "AI_PHYSICS_PITFALL", "AI_MATERIAL_LOGIC_ERR", "AI_SAFETY_VIOLATION"].map((rule_id) => ({ rule_id, status: "PASS" })), summary_feedback: "通过" }
    }
    if (request.label.includes("节拍")) {
      return { beat_sheet: [{ beat_id: "B01", episode_no: 1, involved_scene_id: "LOC_01", involved_prop_ids: ["PROP_01"], key_event: "林夏打开检修门。", cliffhanger: "工牌里还有一双眼睛。" }], episode_outlines: [{ episode_no: 1, ending_cliffhanger: "谁在看。" }] }
    }
    return structuredClone(bible)
  } }
  const stages = []
  const result = await developStory(bridge, { logline_idea: "雨夜钥匙", episode_count: 1 }, { onProgress: (progress) => stages.push(progress.stage) })
  assert.equal(result.status, "COMPLETED")
  assert.equal(result.bible.is_locked, true)
  assert.deepEqual(stages, ["INIT", "DRAFTING_BIBLE", "PRE_CHECK", "GATE0_REVIEW", "STRUCTURING", "COMPLETED"])
  assert.ok(calls.some((label) => label.startsWith("故事策划师")))
  assert.ok(calls.some((label) => label.startsWith("故事责编")))
})
