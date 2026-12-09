import test from "node:test"
import assert from "node:assert/strict"

import { LlmBridge } from "../src/llm.mjs"
import {
  buildNarrativePrompt,
  designNarrative,
  GENRE_MATRIX,
  normalizeNarrative,
  narrativeKnowledge,
  parseNarrativeMarkdownFallback,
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

test("designNarrative recovers when a model answers in Markdown instead of JSON", async () => {
  const markdownPlan = [
    "基于您提供的【故事梗概（事实基线）】与【单集3-5分钟】的体量要求，以下为您设计《三块钱的旧琴箱》完整叙事方案。",
    "---",
    "### 一、 题材判定与核心策略定调",
    "1. **题材判定**",
    "* **主题材：** 爽文逆袭（都市底层逆袭 × 职场贵人撑腰）。",
    "* **子题材：** **都市逆袭（低谷—机会—翻盘）**",
    "2. **叙事结构：** 倒叙冷开场 + 双线交汇 + 单集卡点",
    "3. **叙事策略：** 压制后反击、身份隐藏",
    "4. **叙事手法：** 先抑后扬、信息差、连续反转",
    "### 二、 冲突与反转设计",
    "* **冲突策略：** 赵明当众羞辱夺箱；沈聿用三块钱规则反制",
    "* **反转策略：** 第1集三块钱反杀",
    "* **每集钩子：** 第1集：箱底露出旧刻字",
  ].join("\n")

  let calls = 0
  const bridge = new LlmBridge({
    llm: {
      async *stream() {
        calls += 1
        if (calls === 1) {
          yield { type: "text-delta", text: markdownPlan }
        } else {
          yield {
            type: "text-delta",
            text: JSON.stringify({
              genre: "爽文逆袭",
              sub_genre: "都市逆袭",
              narrative_structure: "倒叙冷开场 + 双线交汇 + 单集卡点",
              narrative_strategy: ["压制后反击", "身份隐藏"],
              narrative_techniques: ["先抑后扬", "信息差", "连续反转"],
              episode_hooks: [{ episode: 1, hook: "箱底露出旧刻字" }],
            }),
          }
        }
        yield { type: "finish", reason: { kind: "stop" } }
      },
    },
    defaultSelection: () => ({ provider: "p", model: "m" }),
  })

  const recovered = await designNarrative(bridge, {
    title: "三块钱的旧琴箱",
    synopsis: "顾言被赵明逼着交出旧琴箱，沈聿花三块钱买下。",
    genre: "爽文逆袭",
    episodeCount: 1,
    duration: "3-5分钟",
  })
  assert.equal(calls, 2)
  assert.equal(recovered.genre, "爽文逆袭")
  assert.equal(recovered.sub_genre, "都市逆袭")
  assert.equal(recovered.episode_hooks[0].hook, "箱底露出旧刻字")

  // Even if a stubborn model refuses JSON on the conversion retry too, the
  // Markdown fallback extracts the narrative plan instead of failing.
  const stubbornBridge = new LlmBridge({
    llm: {
      async *stream() {
        yield { type: "text-delta", text: markdownPlan }
        yield { type: "finish", reason: { kind: "stop" } }
      },
    },
    defaultSelection: () => ({ provider: "p", model: "m" }),
  })
  const extracted = await designNarrative(stubbornBridge, {
    title: "三块钱的旧琴箱",
    synopsis: "顾言被赵明逼着交出旧琴箱，沈聿花三块钱买下。",
    genre: "爽文逆袭",
    episodeCount: 1,
  })
  assert.equal(extracted.genre, "爽文逆袭")
  assert.match(extracted.sub_genre, /都市逆袭/)
  assert.match(extracted.narrative_structure, /倒叙冷开场/)
  assert.ok(extracted.narrative_strategy.includes("压制后反击"))
  assert.ok(extracted.narrative_techniques.includes("信息差"))
  assert.equal(extracted.episode_hooks[0].hook, "箱底露出旧刻字")

  // Non-narrative garbage must still reject instead of fabricating a plan.
  assert.equal(parseNarrativeMarkdownFallback("无法处理该请求"), null)
  const garbageBridge = new LlmBridge({
    llm: {
      async *stream() {
        yield { type: "text-delta", text: "抱歉，我现在无法回答。" }
        yield { type: "finish", reason: { kind: "stop" } }
      },
    },
    defaultSelection: () => ({ provider: "p", model: "m" }),
  })
  await assert.rejects(() => designNarrative(garbageBridge, {
    title: "旧琴箱",
    synopsis: "顾言被冤枉偷琴箱。",
    genre: "爽文逆袭",
  }), (error) => error.code === "LLM_BAD_JSON")

  // Real-world stubborn family-drama Markdown proposal (both multi-line and collapsed).
  const familyMarkdown = [
    "### 一、 题材定位与核心立意",
    "* **主题材：** 家庭伦理（以“底层手足照护与尊严守护”为内里核心，职场事件作为外部压力测试）",
    "* **子题材：** 温情亲情（日常细节共情、小善意、有边界的体面与和解）",
    "* **叙事定调：** 虽然梗概中段包含“职场刁难与上司解围”的强冲突，但按本剧题材约束，不走极端打脸路线。",
    "### 二、 叙事结构与每集钩子",
    "* **叙事结构：** 顺叙为主 + 日常细节铺垫 + 双线照应",
    "* **第1集：** 姐姐凌晨赶早班前悄悄把热牛奶放进妹妹书包。",
  ].join("\n")
  const familyExtracted = parseNarrativeMarkdownFallback(familyMarkdown, { genre: "家庭伦理" })
  assert.equal(familyExtracted.genre, "家庭伦理")
  assert.match(familyExtracted.sub_genre, /温情亲情/)
  assert.ok(familyExtracted.narrative_strategy.some((item) => item.includes("职场刁难")))
  assert.match(familyExtracted.narrative_structure, /顺叙为主/)
  assert.equal(familyExtracted.episode_hooks[0].hook, "姐姐凌晨赶早班前悄悄把热牛奶放进妹妹书包。")

  const collapsedFamilyExtracted = parseNarrativeMarkdownFallback(familyMarkdown.replace(/\n/g, " "), { genre: "家庭伦理" })
  assert.equal(collapsedFamilyExtracted.genre, "家庭伦理")
  assert.match(collapsedFamilyExtracted.sub_genre, /温情亲情/)

  // If firstRaw lacked narrative markers but recoveredRaw returned Markdown, fallback still checks recoveredRaw.
  let step = 0
  const recoveredMarkdownBridge = new LlmBridge({
    llm: {
      async *stream() {
        step += 1
        const text = step === 1 ? "好的，我先为您整理一份方案。" : familyMarkdown
        yield { type: "text-delta", text }
        yield { type: "finish", reason: { kind: "stop" } }
      },
    },
    defaultSelection: () => ({ provider: "p", model: "m" }),
  })
  const recoveredFamily = await designNarrative(recoveredMarkdownBridge, {
    title: "早班热牛奶",
    synopsis: "姐姐照顾妹妹上学并在职场守住尊严。",
    genre: "家庭伦理",
  })
  assert.equal(recoveredFamily.genre, "家庭伦理")
  assert.match(recoveredFamily.sub_genre, /温情亲情/)
})