import test from "node:test"
import assert from "node:assert/strict"

import {
  buildNarrativePrompt,
  designNarrative,
  normalizeNarrative,
  narrativeKnowledge,
  resolveGenre,
} from "../src/narrative.mjs"

test("the genre matrix resolves aliases and keeps subgenre techniques", () => {
  assert.equal(resolveGenre("悬疑").genre, "悬疑推理")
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
  assert.equal(result.genre, "复仇爽剧")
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
  assert.equal(result.genre, "悬疑推理")
  assert.equal(result.sub_genre, "身份悬疑")
  assert.equal(calls.length, 1)
  assert.match(calls[0].prompt, /被冤枉偷琴箱/)
  assert.match(calls[0].system, /narrative_structure/)
})