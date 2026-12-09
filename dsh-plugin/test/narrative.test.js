import test from "node:test"
import assert from "node:assert/strict"

import {
  buildNarrativePrompt,
  designNarrative,
  GENRE_MATRIX,
  normalizeNarrative,
  narrativeKnowledge,
  resolveGenre,
} from "../src/narrative.mjs"

test("the genre matrix resolves aliases and keeps subgenre techniques", () => {
  assert.equal(resolveGenre("悬疑").genre, "悬疑惊悚")
  assert.equal(resolveGenre("都市逆袭").matched, true)
  const knowledge = narrativeKnowledge("悬疑推理")
  assert.ok(knowledge.strategy.includes("信息控制"))
  assert.ok(knowledge.techniques.includes("限知叙事"))
  assert.ok(knowledge.subgenres.some((item) => item.name === "密室悬疑"))
  assert.match(buildNarrativePrompt({
    title: "旧琴箱",
    synopsis: "顾言被冤枉偷琴箱。",
    genre: "悬疑",
    episodeCount: 1,
    duration: "90-120 秒",
  }), /限知叙事/)
})

test("every product genre has a narrative strategy and the family genre is constrained", () => {
  assert.equal(Object.keys(GENRE_MATRIX).length, 23)
  const labels = [
    "家庭伦理 / 温情亲情",
    "爽文逆袭 / 战神打脸",
    "虐恋情深 / 现代言情",
    "青春校园 / 治愈日常",
    "正能量励志 / 非遗匠人",
    "悬疑惊悚 / 规则怪谈",
    "搞笑沙雕 / 反转喜剧",
    "热血打斗 / 动作对抗",
    "种草带货 / 产品叙事",
    "知识科普 / 商业拆解",
    "古装权谋 / 宫斗",
    "仙侠 / 玄幻",
    "恐怖 / 灵异",
    "乡村 / 现实生活",
    "穿越 / 重生",
    "科幻 / 末日 / 未来",
    "职场 / 商战",
    "战争 / 军事 / 谍战",
    "医疗 / 医患 / 救援",
    "刑侦 / 警匪",
    "神话 / 民俗 / 志怪",
    "豪门 / 家族 / 继承",
    "无限流 / 生存游戏",
  ]
  for (const label of labels) {
    const knowledge = narrativeKnowledge(label)
    assert.equal(knowledge.matched, true, `${label} must resolve`)
    assert.ok(knowledge.strategy.length > 0, `${label} needs a strategy`)
    assert.ok(knowledge.techniques.length > 0, `${label} needs techniques`)
  }
  const family = narrativeKnowledge("家庭伦理 / 温情亲情")
  assert.equal(family.genre, "家庭伦理")
  assert.ok(family.constraints.length >= 8)
  assert.ok(family.constraints.some((item) => item.includes("不能靠角色集体不说话")))
  assert.ok(family.avoid.includes("强行包饺子大团圆"))
  assert.ok(family.emotional_curve.length >= 4)
})

test("normalizeNarrative fills the ten design fields and keeps model output", () => {
  const result = normalizeNarrative({
    genre: "复仇爽剧",
    sub_genre: "身份复仇",
    narrative_structure: "倒叙 + 单集卡点",
    narrative_strategy: ["目标驱动"],
    narrative_techniques: ["倒叙", "信息差"],
    information_strategy: ["观众知道身份"],
    emotional_strategy: ["先抑后扬"],
    conflict_strategy: ["夺箱"],
    pacing_strategy: ["冷开场"],
    twist_strategy: ["三块钱反杀"],
    suspense_strategy: ["箱底刻字"],
    episode_hooks: [{ episode: 1, hook: "琴箱夹层里的名字" }],
    audience_expectation: "看主角拿回尊严",
  })
  assert.equal(result.genre, "爽文逆袭")
  assert.equal(result.narrative_structure, "倒叙 + 单集卡点")
  assert.deepEqual(result.narrative_techniques, ["倒叙", "信息差"])
  assert.equal(result.episode_hooks[0].hook, "琴箱夹层里的名字")
})

test("designNarrative sends the story and returns the normalized design", async () => {
  const calls = []
  const bridge = {
    current: () => ({ provider: "p", model: "m" }),
    completeJson: async (request) => {
      calls.push(request)
      return {
        genre: "悬疑推理",
        sub_genre: "身份悬疑",
        narrative_structure: "限知叙事 + 双线交汇",
        narrative_techniques: ["限知叙事", "信息差"],
        episode_hooks: [{ episode: 1, hook: "沈聿认出了箱底刻字" }],
      }
    },
  }
  const result = await designNarrative(bridge, {
    title: "旧琴箱",
    synopsis: "顾言被冤枉偷琴箱，沈聿用三块钱买下。",
    genre: "悬疑",
    episodeCount: 1,
  })
  assert.equal(result.genre, "悬疑惊悚")
  assert.equal(result.sub_genre, "身份悬疑")
  assert.equal(calls.length, 1)
  assert.match(calls[0].prompt, /被冤枉偷琴箱/)
  assert.match(calls[0].system, /narrative_structure/)
})