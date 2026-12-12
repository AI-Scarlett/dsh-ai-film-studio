import { removeTempDir as rm } from "./helpers/temp-cleanup.mjs"
import test from "node:test"
import assert from "node:assert/strict"
import { Readable } from "node:stream"
import {
  DEFAULT_CRITERIA,
  SCREENPLAY_QUALITY_STANDARDS,
  createAiHandler,
  decomposeScreenplay,
  listModelCatalog,
  normalizeDecomposition,
  normalizeModels,
  normalizeScore,
  normalizeSelection,
  optimizeScreenplay,
  scoreScreenplay,
  auditScreenplayStructure,
  auditRewritePreservation,
  auditDecompositionCoverage,
  applyScreenplayPatches,
  extractSceneStateLocks,
  chunkRelayHeader,
  repairDialogueCoverage,
  splitDecompositionChunks,
  writeScreenplay,
  writeStorySynopsis,
} from "../src/ai.mjs"
import { LlmBridgeError } from "../src/llm.mjs"
import { ProductionAuditStore } from "../src/production-constraints.mjs"

function selection() {
  return { provider: "p", model: "m" }
}

const BREAKDOWN_GATE = {
  breakdown_gate: true,
  screenplay_status: "approved",
  screenplay_version: 1,
  current_screenplay_version: 1,
}

test("selections accept objects and provider/model strings", () => {
  assert.deepEqual(normalizeSelection("p/m"), { provider: "p", model: "m" })
  assert.equal(normalizeSelection("broken"), undefined)
  assert.deepEqual(normalizeModels([selection(), "p/m", "q/n"]), [
    { provider: "p", model: "m" },
    { provider: "q", model: "n" },
  ])
})

test("one model answer is normalized into the scoring contract", () => {
  const result = normalizeScore({
    score: 86,
    dimensions: { structure: 90, pacing: "80", 人物: 70 },
    strengths: ["开场快"],
    problems: "中段拖",
    suggestions: ["删掉重复解释"],
    summary: "整体可用",
    structure_check: [
      { module: "项目信息", required: true, present: true, evidence: "剧名/题材/1集/100秒" },
      { module: "故事梗概", required: true, present: true, evidence: "开头梗概" },
      { module: "人物设定", required: true, present: false, issue: "只有对白，没有人物小传" },
      { module: "音效提示", required: false, present: false },
    ],
  })
  assert.equal(result.score, 86)
  assert.equal(result.dimensions.structure, 90)
  assert.equal(result.dimensions.pacing, 80)
  assert.equal(result.dimensions.character, 70)
  assert.equal(result.dimensions.dialogue, null)
  assert.deepEqual(result.strengths, ["开场快"])
  assert.deepEqual(result.problems, ["中段拖"])
  assert.deepEqual(result.suggestions, ["删掉重复解释"])
  assert.equal(result.structure_check.length, 4)
  assert.equal(result.structure_check[0].present, true)
  assert.deepEqual(result.missing_modules, ["人物设定"])
})

test("the quality standard weights 13 dimensions and compliance vetoes pass", () => {
  assert.equal(SCREENPLAY_QUALITY_STANDARDS.length, 13)
  const dimensions = Object.fromEntries(SCREENPLAY_QUALITY_STANDARDS.map((item) => [item.key, 80]))
  const normal = normalizeScore({
    dimensions,
    ai_check: {
      character_generability: true,
      scene_generability: true,
      action_executability: true,
      shot_decomposability: true,
      visual_continuity: true,
    },
    structure_check: [{ module: "项目信息", required: true, present: true }],
  })
  assert.equal(normal.score, 80)
  assert.equal(normal.dimensions_missing.length, 0)
  assert.equal(normal.ai_check_complete, true)
  assert.equal(normal.passed, true)
  const vetoed = normalizeScore({ dimensions, compliance_veto: true, compliance_check: { veto: true, issues: ["侵权"] } })
  assert.equal(vetoed.compliance_veto, true)
  assert.equal(vetoed.passed, false)
})

test("scoring runs every selected model and averages the successful ones", async () => {
  const calls = []
  const bridge = {
    current: () => ({ provider: "p", model: "m" }),
    completeJson: async (request) => {
      calls.push(request)
      if (request.selection.model === "bad") throw new Error("model refused")
      return {
        score: request.selection.model === "m" ? 80 : 90,
        dimensions: { structure: 80, pacing: 80, character: 80, dialogue: 80, producibility: 80 },
        suggestions: ["tighten act two"],
      }
    },
  }
  const result = await scoreScreenplay(bridge, {
    title: "测试剧本",
    body: "第一场\n【状态锁】时间：深夜；地点：仓库；天气：阴雨；服装：赵明=灰外套；手持物：赵明=空手",
    models: [{ provider: "p", model: "m" }, { provider: "p", model: "bad" }, { provider: "q", model: "n" }],
  })
  assert.equal(calls.length, 3)
  assert.match(calls[0].system, /题材叙事策略/)
  assert.match(calls[0].system, /结尾留未完成抉择/)
  assert.match(calls[0].system, /项目信息/)
  assert.match(calls[0].system, /故事梗概/)
  assert.match(calls[0].system, /structure_check/)
  assert.equal(result.results.filter((item) => item.ok).length, 2)
  assert.equal(result.average, 85)
  assert.equal(result.dimensionAverages.structure, 80)
  assert.equal(result.results.find((item) => item.model === "bad").error.message, "model refused")
  assert.equal(result.criteria, DEFAULT_CRITERIA)
})

test("scoring without a selection falls back to the default model", async () => {
  const bridge = {
    current: () => ({ provider: "p", model: "m" }),
    completeJson: async () => ({ score: 70 }),
  }
  const result = await scoreScreenplay(bridge, { body: "abc" })
  assert.equal(result.results.length, 1)
  assert.equal(result.average, 70)
})

test("optimization parses a JSON rewrite and keeps the raw answer as fallback", async () => {
  let system = ""
  const bridge = {
    current: () => ({ provider: "p", model: "m" }),
    complete: async (request) => {
      system = request.system
      return "```json\n{\"title\":\"新标题\",\"body\":\"新正文\",\"changes\":[\"加了钩子\"]}\n```"
    },
  }
  const result = await optimizeScreenplay(bridge, {
    title: "旧标题",
    body: "旧正文",
    model: { provider: "p", model: "m" },
    requirement: "更快",
    opinions: ["开场慢"],
  })
  assert.equal(result.title, "新标题")
  assert.equal(result.body, "新正文")
  assert.deepEqual(result.changes, ["加了钩子"])
  assert.equal(result.edit_mode, "full_rewrite_fallback")
  assert.match(system, /剧本医生/)
  assert.match(system, /AI 短剧编剧/)

  const rawBridge = {
    current: () => ({ provider: "p", model: "m" }),
    complete: async () => "直接给一段新正文",
  }
  const raw = await optimizeScreenplay(rawBridge, { title: "旧", body: "旧", model: { provider: "p", model: "m" } })
  assert.equal(raw.body, "直接给一段新正文")
  assert.deepEqual(raw.changes, [])
})

test("the model catalog lists providers with their models and the default", async () => {
  const bridge = {
    listProviders: () => [{ id: "p", name: "Provider" }, "q"],
    listModels: async (provider) => provider === "p" ? [{ id: "m1", name: "Model One" }] : [{ id: "m2" }],
    current: () => ({ provider: "p", model: "m1" }),
  }
  const catalog = await listModelCatalog(bridge)
  assert.equal(catalog.providers.length, 2)
  assert.deepEqual(catalog.providers[0].models, [{ id: "m1", name: "Model One" }])
  assert.deepEqual(catalog.providers[1].models, [{ id: "m2", name: "m2" }])
  assert.deepEqual(catalog.default, { provider: "p", model: "m1" })
})

test("a screenplay decomposition keeps dialogue, cast, items, scenes and connected shots", () => {
  const document = normalizeDecomposition({
    screenplay: { title: "测试剧", body: "第一场……" },
    dialogues: [{ speaker: "人物1", at: "00:00", text: "开场" }],
    characters: [{ name: "人物1", description: "短发" }],
    items: [{ name: "手机", description: "亮屏" }],
    scenes: [{ name: "火锅店", description: "夜晚" }],
    shots: [
      { duration_sec: 4, camera: "中景", action: "坐下", connect_prev: false },
      { duration_sec: 3, camera: "特写", action: "抬头", connect_prev: true },
    ],
  }, { title: "测试剧", body: "第一场……", model: "p/m" })
  assert.equal(document.screenplay.title, "测试剧")
  assert.equal(document.dialogues.length, 1)
  assert.equal(document.characters.length, 1)
  assert.equal(document.items.length, 1)
  assert.equal(document.scenes.length, 1)
  assert.equal(document.shots.length, 2)
  assert.equal(document.shots[0].time_range, "00:00 - 00:04")
  assert.equal(document.shots[1].connect_prev, true)
  assert.equal(document.shots[1].attributes["景别"], "特写")
  assert.equal(document.decomposition.shots, 2)
})

test("decomposition keeps the 15 storyboard fields", () => {
  const document = normalizeDecomposition({
    screenplay: { title: "字段", body: "第一场" },
    shots: [{
      duration_sec: 4,
      scene_id: "SCENE_001",
      shot_size: "中景",
      angle: "平视",
      camera: "固定",
      composition: "三分法",
      image_description: "顾言蹲在杂物间",
      action: "顾言压紧箱角",
      expression: "克制",
      dialogue: "顾言：三块钱。",
      sfx: "灯管电流声",
      lighting: "左后侧冷窗光",
      transition: "硬切",
      ai_mode: "i2v",
      emotion: "愤怒",
      language_reason: "低机位+近景强化压迫",
    }],
  }, { title: "字段", body: "第一场", model: "p/m" })
  const shot = document.shots[0]
  assert.equal(shot.scene_id, "SCENE_001")
  assert.equal(shot.shot_size, "中景")
  assert.equal(shot.angle, "平视")
  assert.equal(shot.composition, "三分法")
  assert.equal(shot.image_description, "顾言蹲在杂物间")
  assert.equal(shot.expression, "克制")
  assert.equal(shot.sfx, "灯管电流声")
  assert.equal(shot.lighting, "左后侧冷窗光")
  assert.equal(shot.transition, "硬切")
  assert.equal(shot.ai_mode, "i2v")
  assert.equal(shot.emotion, "愤怒")
  assert.match(shot.language_reason, /低机位/)
})

test("decomposition extends a shot to fit a long line and flags over-budget timing", () => {
  const document = normalizeDecomposition({
    screenplay: { title: "节奏", body: "第一场" },
    shots: [{
      duration_sec: 3,
      camera: "中景",
      action: "赵明夺过琴箱",
      dialogue: `赵明：${"这可是乐团首席当年用过的定制琴箱，德国进口胡桃木的，你一个打杂的实习生敢偷公司资产？".repeat(3)}`,
    }],
  }, { title: "节奏", body: "第一场", model: "p/m" })
  assert.ok(document.shots[0].duration_sec > 3)
  assert.equal(document.shots[0].timing_warning, true)
  assert.ok(document.shots[0].timing_needed_sec > 10)
})

test("the structure audit recognizes Markdown-formatted dialogue lines", () => {
  const body = `# 一、项目信息
剧名：《旧琴箱》
题材：都市
集数：1 集
单集时长：100 秒

# 二、故事梗概
顾言买下旧琴箱。

# 三、人物设定
顾言：22 岁。

# 四、故事大纲
第 1 集：顾言被诬陷。

# 五、场次正文
## 场 1｜内景 仓库 日
**【场景描述】** 灯管忽明忽暗。
**【人物动作】** 赵明揪住顾言衣领。
赵明（怒，咬牙）：**三块钱？你偷东西还讨价还价！**
顾言（平静）：这不是偷。`
  const check = auditScreenplayStructure(body)
  const dialogue = check.find((entry) => entry.module === "人物对白")
  assert.equal(dialogue.present, true)
  assert.deepEqual(check.filter((entry) => entry.required && !entry.present).map((entry) => entry.module), ["场次状态锁"])
})

test("a rewrite that drops a scene or key lines is flagged", () => {
  const original = `## 场 1｜仓库 日
赵明：三块钱就想搬走？
顾言：废品单上有沈总签字。

## 场 2｜仓库角落 日
沈聿：这是你修的？
顾言：随便弄的。`
  const revised = `## 场 1｜仓库 日
赵明：三块钱就想搬走？
顾言：废品单上有沈总签字。`
  const audit = auditRewritePreservation(original, revised)
  assert.equal(audit.missing_scenes.length, 1)
  assert.ok(audit.missing_scenes[0].includes("场2"))
  assert.ok(audit.lost_dialogue_count >= 2)
  assert.equal(audit.damage, true)
  assert.equal(audit.ok, false)
})

test("story remix can change or rewrite the seed instead of using it directly", async () => {
  let request = null
  const bridge = {
    current: () => ({ provider: "p", model: "m" }),
    complete: async (input) => {
      request = input
      return "```json\n{\"title\":\"新的雨夜\",\"synopsis\":\"林夏在停运的地铁站发现一把没有主人的钥匙，钥匙打开的不是门，而是她三年前亲手删掉的那段监控。\"}\n```"
    },
  }
  const changed = await writeStorySynopsis(bridge, { mode: "change", seed: "雨夜旧案", genre: "悬疑" })
  assert.match(request.label, /改编/)
  assert.match(request.prompt, /雨夜旧案/)
  assert.equal(changed.title, "新的雨夜")
  assert.match(changed.synopsis, /没有主人的钥匙/)
  const rewritten = await writeStorySynopsis(bridge, { mode: "rewrite", seed: "雨夜旧案" })
  assert.match(request.label, /重写/)
  assert.equal(rewritten.mode, "rewrite")
})

test("the AI screenwriter expands a synopsis into a first episode", async () => {
  let request
  const bridge = {
    current: () => selection(),
    complete: async (input) => {
      request = input
      return "【场景】走廊\n【时间】夜\n【人物】顾言\n【台词】顾言：“你来了。”\n"
    },
    completeJson: async (input) => {
      prompts.push(input.prompt)
      return { summary: "清楚", findings: [], generation_contract: "保持时空与服装状态连续" }
    },
  }
  const result = await writeScreenplay(bridge, {
    mode: "create",
    title: "旧琴箱",
    synopsis: "实习生顾言用三块钱买下旧琴箱，反杀看不起他的人。",
    genre: "都市逆袭",
    episodeCount: 1,
    narrative: {
      narrative_structure: "倒叙 + 单集卡点",
      narrative_techniques: ["倒叙", "信息差"],
      constraints: ["爽点必须由主角行动兑现"],
    },
    model: { provider: "p", model: "m" },
  })
  assert.match(request.system, /AI 短剧编剧/)
  assert.match(request.prompt, /叙事设计/)
  assert.match(request.system, /服装与人物外貌连续/)
  assert.match(request.prompt, /项目信息里必须写明叙事方法/)
  assert.match(request.prompt, /倒叙 \+ 单集卡点/)
  assert.match(result.body, /项目信息/)
  assert.match(result.body, /叙事结构/)
  assert.match(result.body, /核心叙事手法/)
  assert.match(request.system, /项目信息/)
  assert.match(request.prompt, /题材叙事策略/)
  assert.match(request.prompt, /场次状态锁/)
  assert.match(request.prompt, /实习生顾言/)
  assert.match(request.prompt, /单集短剧/)
  assert.match(request.prompt, /不得只写前半段/)
  assert.doesNotMatch(request.prompt, /600-800 字/)
  assert.match(request.prompt, /故事梗概/)
  assert.match(request.prompt, /人物设定/)
  assert.match(request.prompt, /故事大纲/)
  assert.match(request.prompt, /场次正文/)
  assert.match(request.prompt, /状态锁/)
  assert.equal(result.mode, "create")
  assert.match(result.body, /顾言/)
  assert.ok(!result.missing_modules.includes("项目信息"))
  assert.match(result.body, /叙事结构/)
  assert.ok(result.missing_modules.includes("故事梗概"))
})

test("scene Patch edits exactly one scene and rejects ambiguous or locked-field targets", () => {
  const body = "第1场 内景\n林夏：「原台词一。」\n第2场 外景\n林夏：「原台词二。」"
  const patched = applyScreenplayPatches(body, [{ scene_id: "SCENE_001", op: "replace", field: "dialogue", field_value: "原台词一。", value: "新台词。" }])
  assert.match(patched, /林夏：「新台词。」/)
  assert.match(patched, /第2场 外景[\s\S]*原台词/)
  const multiple = applyScreenplayPatches(body, [{ scene_id: "SCENE_001", op: "replace", field: "dialogue", field_value: "原台词一。", value: "新台词。" }, { scene_id: "SCENE_001", op: "insert", field: "action", value: "林夏把钥匙放进包里。" }])
  assert.ok(multiple.indexOf("新台词。") < multiple.indexOf("林夏把钥匙放进包里。"))
  assert.ok(multiple.indexOf("林夏把钥匙放进包里。") < multiple.indexOf("第2场 外景"))
  assert.throws(() => applyScreenplayPatches(body, [{ scene_id: "SCENE_001", op: "replace", field: "project_info", field_value: "原台词一。", value: "新台词。" }]), /locked scene patch/)
})

test("scene state lock extraction returns ordered explicit fields and handoff validity", () => {
  const screenplay = "第1场 内景\n【状态锁】时间：夜晚；地点：站台；天气：雨；服装：林夏=灰外套；手持物：林夏=黄铜钥匙\n林夏查看钥匙。\n第2场 外景\n【状态锁】时间：深夜；地点：出口；天气：雨；服装：林夏=灰外套；手持物：林夏=黄铜钥匙\n承接上一场状态；仅地点变化。"
  const locks = extractSceneStateLocks(screenplay)
  assert.equal(locks.length, 2)
  assert.equal(locks[0].valid, true)
  assert.equal(locks[1].valid, true)
  assert.equal(locks[1].location, "出口")
  assert.equal(locks[1].handoff, true)
})

test("scene relay keeps every scene id in appearance order even when the budget is tight", () => {
  const merged = { scenes: Array.from({ length: 12 }, (_, index) => ({ id: `SC_${index + 1}`, name: `场景${index + 1}`, opening_anchor: { location: `地点${index + 1}` } })), characters: [{ id: "C1", name: "林夏" }], shots: [{ shot_id: "S1", scene_id: "SC_1", character_ids: ["C1"], end_state: "门内" }, { shot_id: "S2", scene_id: "SC_12", end_state: "出口" }] }
  const relay = chunkRelayHeader(merged, 12000)
  assert.match(relay.header, /SC_1｜场景1/)
  assert.match(relay.header, /SC_12｜场景12/)
  assert.match(relay.header, /最后状态:出口/)
  const tight = chunkRelayHeader(merged, 120)
  const ids = [...tight.header.matchAll(/SC_\d+/g)].map((item) => item[0])
  assert.deepEqual([...new Set(ids)].slice(0, 12), Array.from({ length: 12 }, (_, index) => `SC_${index + 1}`))
  assert.ok(tight.header.indexOf("SC_1") < tight.header.indexOf("SC_12"))
  assert.equal(tight.over_budget, true, "the relay reports when mandatory IDs exceed the requested budget")
})

test("the AI screenwriter revises with review and doctor input", async () => {
  let request
  const bridge = {
    current: () => selection(),
    complete: async (input) => {
      request = input
      return "【场景】走廊\n【时间】夜\n顾言：“这次我不会再退。”\n"
    },
    completeJson: async () => ({ summary: "清楚", findings: [] }),
  }
  const result = await writeScreenplay(bridge, {
    mode: "revise",
    title: "旧琴箱",
    body: "旧版剧本",
    review: { average: 62, results: [{ label: "评审A", score: 60, problems: ["开场太慢"], suggestions: ["前3秒加耳光"] }] },
    doctor: { body: "医生稿：把开场改成赵明抢琴箱。" },
    requirement: "结尾钩子再狠一点",
    model: { provider: "p", model: "m" },
  })
  assert.match(request.system, /AI 短剧编剧/)
  assert.match(request.prompt, /开场太慢/)
  assert.match(request.prompt, /医生稿：把开场改成赵明抢琴箱/)
  assert.match(request.system, /服装与人物外貌连续/)
  assert.match(request.prompt, /结尾钩子再狠一点/)
  assert.match(request.system, /动作和物理交互连续/)
  assert.equal(result.mode, "revise")
})

test("decomposeScreenplay calls the chosen model and returns the document", async () => {
  const calls = []
  const bridge = {
    current: () => ({ provider: "p", model: "m" }),
    completeJson: async (request) => {
      calls.push(request)
      if (request.label?.startsWith("生产约束检查")) {
        return { summary: "暂无候选问题", findings: [] }
      }
      return {
        dialogues: [{ speaker: "人物1", at: "00:00", text: "hi" }],
        shots: [{ duration_sec: 5, camera: "中景", action: "推门", connect_prev: false, source_text: "赵明推门冲进来。" }],
      }
    },
  }
  const document = await decomposeScreenplay(bridge, {
    ...BREAKDOWN_GATE,
    title: "t",
    body: "第一场\n【状态锁】时间：深夜；地点：仓库；天气：阴雨；服装：顾言=灰外套；手持物：顾言=空手",
    model: { provider: "q", model: "n" },
    genres: ["02_revenge_slap"],
    style: "01_modern_urban",
    duration_budget: "3-5s",
  })
  assert.deepEqual(calls[0].selection, { provider: "q", model: "n" })
  assert.match(calls[0].prompt, /题材视觉基线/)
  assert.match(calls[0].prompt, /全流程生产硬约束/)
  assert.match(calls[0].prompt, /单镜时长区间.*3-5 秒/)
  assert.match(calls[0].prompt, /开场硬约束/)
  assert.match(calls[0].prompt, /script_anchor/)
  assert.match(calls[0].prompt, /beat_type/)
  assert.match(calls[0].prompt, /opening_anchor/)
  assert.match(calls[0].prompt, /language_reason/)
  assert.equal(document.shots.length, 1)
  assert.equal(document.shots[0].source_text, "赵明推门冲进来。")
  assert.equal(document.shots[0].time_range, "00:00 - 00:05")
  assert.equal(document.constraint_preflight.stage, "breakdown")
  assert.equal(document.constraint_audit.model_checked, true)
})

test("decomposition coverage requires every dialogue line, shot anchor and scene opening anchor", () => {
  const good = auditDecompositionCoverage({
    dialogues: [{ speaker: "赵明", text: "偷公司资产？" }],
    scenes: [{ name: "杂物间", opening_anchor: { time: "夜", location: "杂物间", core_state: "赵明夺箱" } }],
    shots: [{ shot_id: 1, dialogue: "赵明：偷公司资产？", script_anchor: "赵明一把夺过琴箱，喝问偷公司资产。", beat_type: "剧本节拍" }],
  })
  assert.equal(good.ok, true)
  const bad = auditDecompositionCoverage({
    dialogues: [{ speaker: "赵明", text: "偷公司资产？" }, { speaker: "顾言", text: "这是我自己的衣服。" }],
    scenes: [{ name: "杂物间" }],
    shots: [{ shot_id: 2, dialogue: "赵明：偷公司资产？", script_anchor: "", beat_type: "视觉补镜" }],
  })
  assert.equal(bad.ok, false)
  assert.equal(bad.missing_dialogue.length, 1)
  assert.deepEqual(bad.unanchored_shots, [2])
  assert.deepEqual(bad.scenes_missing_anchor, ["杂物间"])
})

test("coverage accepts one dialogue line split across several shots", () => {
  const document = {
    dialogues: [{
      speaker: "顾言",
      text: "普通合板贴皮也敢吹进口货……下个月就是省残联汇演了，小念眼睛看不见，有了这层旧棉袄内胆和防雨布，再也不用拿蛇皮袋裹琴淋雨了。",
    }],
    scenes: [{ name: "杂物间", opening_anchor: { time: "夜", location: "杂物间", core_state: "顾言修琴箱" } }],
    shots: [
      { shot_id: "s1", dialogue: "普通合板贴皮也敢吹进口货", script_anchor: "赵明吹嘘进口货", beat_type: "剧本节拍" },
      { shot_id: "s2", dialogue: "下个月就是省残联汇演了", script_anchor: "顾言想到妹妹汇演", beat_type: "剧本节拍" },
      { shot_id: "s3", dialogue: "小念眼睛看不见，有了这层旧棉袄内胆和防雨布", script_anchor: "顾言缝内胆", beat_type: "剧本节拍" },
      { shot_id: "s4", dialogue: "再也不用拿蛇皮袋裹琴淋雨了", script_anchor: "顾言看着修好的琴箱", beat_type: "剧本节拍" },
    ],
  }
  const covered = auditDecompositionCoverage(document)
  assert.equal(covered.ok, true)
  assert.equal(covered.missing_dialogue.length, 0)

  document.shots = document.shots.slice(0, 3)
  const missing = auditDecompositionCoverage(document)
  assert.equal(missing.ok, false)
  assert.equal(missing.missing_dialogue.length, 1)
})

test("a genuinely missing line is attached to the closest shot instead of forcing a full retry", () => {
  const document = {
    dialogues: [{ speaker: "顾言", text: "这是我自己的衣服" }],
    scenes: [{ name: "杂物间", opening_anchor: { time: "夜", location: "杂物间", core_state: "顾言护着衣服" } }],
    shots: [{
      shot_id: "s1",
      dialogue: "",
      action: "顾言抱着湿透的衣服解释",
      script_anchor: "顾言拿着湿透的衣服解释",
      beat_type: "剧本节拍",
    }],
  }
  const coverage = repairDialogueCoverage(document)
  assert.equal(coverage.ok, true)
  assert.equal(coverage.repaired_count, 1)
  assert.match(document.shots[0].dialogue, /这是我自己的衣服/)
  assert.match(document.shots[0].script_anchor, /这是我自己的衣服/)
})

test("a long screenplay is decomposed in chunks and merged", async () => {
  const paragraph = "顾言在走廊里缝琴箱，针脚密密麻麻。".repeat(40)
  const body = [paragraph, paragraph, paragraph].join("\n\n")
  assert.ok(splitDecompositionChunks(body).length >= 3)
  let calls = 0
  const bridge = {
    current: () => selection(),
    completeJson: async (input) => {
      if (input.label?.startsWith("生产约束检查")) return { summary: "ok", findings: [] }
      calls += 1
      return {
        dialogues: [{ speaker: "顾言", at: "00:00", text: "这一段" }],
        characters: [{ name: "顾言", description: "实习生" }],
        items: [{ name: "旧琴箱", description: "胡桃木" }],
        scenes: [{ name: "走廊", description: "昏黄灯" }],
        shots: [{ duration_sec: 4, camera: "中景", action: "缝琴箱", dialogue: "", scene: "走廊" }],
      }
    },
  }
  const document = await decomposeScreenplay(bridge, { ...BREAKDOWN_GATE, title: "长剧本", body })
  assert.equal(calls, 3)
  assert.equal(document.shots.length, 3)
  assert.equal(document.dialogues.length, 3)
  assert.equal(document.characters.length, 1, "the same name is merged across chunks")
  assert.equal(document.items.length, 1)
  assert.equal(document.scenes.length, 1)
  assert.deepEqual(document.shots.map((shot) => shot.time_range), ["00:00 - 00:04", "00:04 - 00:08", "00:08 - 00:12"])
})

test("a dense chunk is split and merged when both answers are malformed", async () => {
  const paragraph = "顾言蹲在杂物间缝琴箱，针脚密密麻麻。".repeat(10)
  const body = `${paragraph}\n\n${paragraph}`
  let calls = 0
  const bridge = {
    current: () => selection(),
    completeJson: async (input) => {
      if (input.label?.startsWith("生产约束检查")) return { summary: "ok", findings: [] }
      calls += 1
      if (calls <= 2) throw new LlmBridgeError("模型返回的 JSON 无法解析", "LLM_BAD_JSON")
      return {
        dialogues: [{ speaker: "顾言", at: "00:00", text: "这一段" }],
        shots: [{ duration_sec: 4, camera: "中景", action: "缝琴箱", dialogue: "", scene: "杂物间" }],
      }
    },
  }
  const document = await decomposeScreenplay(bridge, { ...BREAKDOWN_GATE, title: "再分段", body })
  assert.equal(calls, 4)
  assert.equal(document.dialogues.length, 2)
  assert.equal(document.shots.length, 2)
})

test("a malformed chunk is retried once with the compact prompt", async () => {
  let calls = 0
  const bridge = {
    current: () => selection(),
    completeJson: async (input) => {
      if (input.label?.startsWith("生产约束检查")) return { summary: "ok", findings: [] }
      calls += 1
      if (calls === 1) throw new LlmBridgeError("模型返回的 JSON 无法解析", "LLM_BAD_JSON")
      return {
        dialogues: [{ speaker: "顾言", at: "00:00", text: "hi" }],
        shots: [{ duration_sec: 4, camera: "中景", action: "推门", dialogue: "", scene: "走廊" }],
      }
    },
  }
  const document = await decomposeScreenplay(bridge, { ...BREAKDOWN_GATE, title: "重试", body: "第一场……" })
  assert.equal(calls, 2)
  assert.equal(document.shots.length, 1)
})

test("decomposition reports chunk progress with shot counts", async () => {
  const progress = []
  const bridge = {
    current: () => selection(),
    completeJson: async (input) => input.label?.startsWith("生产约束检查")
      ? ({ summary: "ok", findings: [] })
      : ({ dialogues: [{ speaker: "顾言", at: "00:00", text: "hi" }], shots: [{ duration_sec: 4, camera: "中景", action: "推门", dialogue: "hi", scene: "走廊" }] }),
  }
  await decomposeScreenplay(bridge, {
    ...BREAKDOWN_GATE,
    title: "进度",
    body: "第一场\n【状态锁】时间：夜；地点：仓库；天气：阴；服装：灰外套；手持物：无",
    model: { provider: "p", model: "m" },
    onProgress: (item) => progress.push(item),
  })
  assert.ok(progress.some((item) => item.stage === "prepare"))
  assert.ok(progress.some((item) => item.stage === "chunk" && item.index === 1 && item.total === 1))
  assert.ok(progress.some((item) => item.stage === "chunkDone" && item.shots === 1))
  assert.ok(progress.some((item) => item.stage === "coverage"))
})

test("an empty chunk is retried with the compact prompt instead of failing the whole breakdown", async () => {
  let calls = 0
  const bridge = {
    current: () => selection(),
    completeJson: async (input) => {
      if (input.label?.startsWith("生产约束检查")) return { summary: "ok", findings: [] }
      calls += 1
      if (calls === 1) throw new LlmBridgeError("剧本拆解 1/3 没有返回文本", "LLM_EMPTY")
      return {
        dialogues: [{ speaker: "顾言", at: "00:00", text: "hi" }],
        shots: [{ duration_sec: 4, camera: "中景", action: "推门", dialogue: "", scene: "走廊" }],
      }
    },
  }
  const document = await decomposeScreenplay(bridge, { ...BREAKDOWN_GATE, title: "空返回", body: "第一场……" })
  assert.equal(calls, 2)
  assert.equal(document.shots.length, 1)
})

test("AI score jobs run in the background and keep their result", async () => {
  const bridge = {
    current: () => ({ provider: "p", model: "m" }),
    completeJson: async () => ({ score: 90, dimensions: { structure: 90 } }),
  }
  const handler = createAiHandler({ connection: { requestRejection: () => undefined }, bridge })

  const startRes = fakeResponse()
  await handler(fakeRequest({
    method: "POST",
    url: "/film-studio/ai/jobs",
    body: { kind: "score", body: "abc", models: [{ provider: "p", model: "m" }] },
  }), startRes)
  assert.equal(startRes.statusCode, 202)
  const jobId = startRes.json().result.job_id
  assert.ok(jobId)

  await new Promise((resolve) => setTimeout(resolve, 5))

  const statusRes = fakeResponse()
  await handler(fakeRequest({ method: "GET", url: `/film-studio/ai/jobs/${jobId}` }), statusRes)
  assert.equal(statusRes.statusCode, 200)
  assert.equal(statusRes.json().result.status, "done")
  assert.equal(statusRes.json().result.result.average, 90)

  const missingRes = fakeResponse()
  await handler(fakeRequest({ method: "GET", url: "/film-studio/ai/jobs/ai_job_missing" }), missingRes)
  assert.equal(missingRes.statusCode, 404)

  const badRes = fakeResponse()
  await handler(fakeRequest({ method: "POST", url: "/film-studio/ai/jobs", body: { kind: "nope" } }), badRes)
  assert.equal(badRes.statusCode, 400)
  assert.equal(badRes.json().error.code, "BAD_REQUEST")
})

test("a screenplay decomposition also runs as a background job", async () => {
  const bridge = {
    current: () => ({ provider: "p", model: "m" }),
    completeJson: async () => ({
      dialogues: [{ speaker: "人物1", at: "00:00", text: "hi" }],
      scenes: [{ name: "火锅店" }],
      shots: [{ duration_sec: 4, camera: "中景", action: "坐下", connect_prev: false }],
    }),
  }
  const handler = createAiHandler({
    connection: { requestRejection: () => undefined },
    bridge,
    readProject: async () => ({ screenplays: [{ version: 1, status: "approved", body: "第一场……" }] }),
  })
  const startRes = fakeResponse()
  await handler(fakeRequest({
    method: "POST",
    url: "/film-studio/ai/jobs",
    body: { kind: "decompose", project_id: "project_1", screenplay_version: 1, title: "t", body: "第一场……", model: { provider: "p", model: "m" } },
  }), startRes)
  assert.equal(startRes.statusCode, 202)
  const jobId = startRes.json().result.job_id
  await new Promise((resolve) => setTimeout(resolve, 5))
  const statusRes = fakeResponse()
  await handler(fakeRequest({ method: "GET", url: `/film-studio/ai/jobs/${jobId}` }), statusRes)
  assert.equal(statusRes.json().result.status, "done")
  assert.equal(statusRes.json().result.result.decomposition.shots, 1)
  assert.equal(statusRes.json().result.result.shots[0].action, "坐下")
})

test("automatic screenplay postflight audit is persisted by project before the job completes", async () => {
  const { mkdtemp, readFile } = await import("node:fs/promises")
  const { join } = await import("node:path")
  const { tmpdir } = await import("node:os")
  const dir = await mkdtemp(join(tmpdir(), "film-ai-audit-job-"))
  try {
    const auditStore = await new ProductionAuditStore({ dataDir: dir }).open()
    const bridge = {
      current: () => ({ provider: "p", model: "m" }),
      complete: async () => "【场景】走廊\n顾言：“你来了。”\n",
      completeJson: async (request) => request.label?.startsWith("生产约束检查") ? { summary: "语义后审完成", findings: [] } : {},
    }
    const handler = createAiHandler({ connection: { requestRejection: () => undefined }, bridge, auditStore })
    const startRes = fakeResponse()
    await handler(fakeRequest({ method: "POST", url: "/film-studio/ai/jobs", body: {
      kind: "writer", mode: "create", project_id: "project_42", title: "审计剧本",
      synopsis: "顾言在走廊遇见旧友。", model: { provider: "p", model: "m" },
    } }), startRes)
    const jobId = startRes.json().result.job_id
    let job
    for (let i = 0; i < 30; i += 1) {
      const statusRes = fakeResponse()
      await handler(fakeRequest({ method: "GET", url: `/film-studio/ai/jobs/${jobId}` }), statusRes)
      job = statusRes.json().result
      if (job.status !== "running") break
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    assert.equal(job.status, "done")
    assert.ok(job.result.constraint_audit_record.id)
    const rows = auditStore.list("project_42")
    assert.equal(rows.length, 1)
    assert.equal(rows[0].source_type, "auto")
    assert.match(rows[0].source_id, /writer:create/)
    // A subsequent equivalent automatic pass must preserve a prior decision.
    const finding = { id: "manual-finding", severity: "review" }
    const manualRecord = await auditStore.save({
      projectId: "project_42",
      fingerprint: "stable-human-decision",
      audit: { stage: "screenplay", findings: [finding] },
      sourceType: "manual",
    })
    await auditStore.decide({ projectId: "project_42", auditId: manualRecord.id, findingId: finding.id, state: "intentional", note: "导演确认" })
    await auditStore.save({ projectId: "project_42", fingerprint: "stable-human-decision", audit: { stage: "screenplay", findings: [finding] }, sourceType: "auto" })
    assert.equal(auditStore.list("project_42").find((item) => item.fingerprint === "stable-human-decision").decisions[finding.id].state, "intentional")
    const persisted = JSON.parse(await readFile(join(dir, "audits.json"), "utf8"))
    assert.equal(persisted.audits.project_42.length, 2)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test("an AI screenwriter job runs in the background", async () => {
  const bridge = {
    current: () => ({ provider: "p", model: "m" }),
    complete: async () => "【场景】走廊\n顾言：“你来了。”\n",
  }
  const handler = createAiHandler({ connection: { requestRejection: () => undefined }, bridge })
  const startRes = fakeResponse()
  await handler(fakeRequest({
    method: "POST",
    url: "/film-studio/ai/jobs",
    body: {
      kind: "writer",
      mode: "create",
      title: "旧琴箱",
      synopsis: "顾言用三块钱买下旧琴箱。",
      model: { provider: "p", model: "m" },
    },
  }), startRes)
  assert.equal(startRes.statusCode, 202)
  assert.equal(startRes.json().result.kind, "writer")
  const jobId = startRes.json().result.job_id
  await new Promise((resolve) => setTimeout(resolve, 5))
  const statusRes = fakeResponse()
  await handler(fakeRequest({ method: "GET", url: `/film-studio/ai/jobs/${jobId}` }), statusRes)
  assert.equal(statusRes.json().result.status, "done")
  assert.match(statusRes.json().result.result.body, /顾言/)
})

function fakeResponse() {
  return {
    statusCode: 0,
    headers: {},
    body: "",
    writeHead(status, headers) {
      this.statusCode = status
      this.headers = headers
    },
    end(text) {
      this.body = text
    },
    json() {
      return JSON.parse(this.body)
    },
  }
}

function fakeRequest({ method = "GET", url = "/film-studio/ai/models", body } = {}) {
  const stream = body === undefined ? Readable.from([]) : Readable.from([Buffer.from(JSON.stringify(body))])
  stream.method = method
  stream.url = url
  return stream
}

test("the AI route lists models and runs scoring over authorized requests", async () => {
  const bridge = {
    listProviders: () => [{ id: "p", name: "Provider" }],
    listModels: async () => [{ id: "m", name: "Model" }],
    current: () => ({ provider: "p", model: "m" }),
    completeJson: async () => ({ score: 88, dimensions: { structure: 88 } }),
  }
  const handler = createAiHandler({ connection: { requestRejection: () => undefined }, bridge })

  const modelsRes = fakeResponse()
  await handler(fakeRequest(), modelsRes)
  assert.equal(modelsRes.statusCode, 200)
  assert.equal(modelsRes.json().result.providers[0].models[0].id, "m")

  const scoreRes = fakeResponse()
  await handler(fakeRequest({ method: "POST", url: "/film-studio/ai/score", body: { title: "t", body: "b", models: [{ provider: "p", model: "m" }] } }), scoreRes)
  assert.equal(scoreRes.statusCode, 200)
  assert.equal(scoreRes.json().result.average, 88)
})

test("the AI route rejects unauthenticated calls and bad bodies", async () => {
  const bridge = { current: () => ({ provider: "p", model: "m" }) }
  const denied = createAiHandler({ connection: { requestRejection: () => new Error("no") }, bridge })
  const deniedRes = fakeResponse()
  await denied(fakeRequest(), deniedRes)
  assert.equal(deniedRes.statusCode, 401)

  const handler = createAiHandler({ connection: { requestRejection: () => undefined }, bridge })
  const badRes = fakeResponse()
  await handler(fakeRequest({ method: "POST", url: "/film-studio/ai/score", body: undefined }), badRes)
  assert.equal(badRes.statusCode, 400)
  assert.equal(badRes.json().error.code, "BAD_REQUEST")
})

test("decomposition constrains fractional shot durations and timestamps to integer seconds", () => {
  const document = normalizeDecomposition({
    screenplay: { title: "整数时长", body: "第一场" },
    shots: [
      { duration_sec: 4.4, start_seconds: 0.4, end_seconds: 4.7, camera: "中景", action: "坐下" },
      { duration_sec: "3.6s", camera: "特写", action: "抬头" },
    ],
  }, { title: "整数时长", body: "第一场", model: "p/m" })
  assert.equal(document.shots[0].start_seconds, 0)
  assert.equal(document.shots[0].end_seconds, 5)
  assert.equal(document.shots[0].duration_sec, 5)
  assert.equal(document.shots[1].start_seconds, 5)
  assert.equal(document.shots[1].end_seconds, 9)
  assert.equal(document.shots[1].duration_sec, 4)
  for (const shot of document.shots) {
    assert.equal(Number.isInteger(shot.duration_sec), true)
    assert.equal(Number.isInteger(shot.start_seconds), true)
    assert.equal(Number.isInteger(shot.end_seconds), true)
  }
})

test("screenplay writer and decomposition preserve orthogonal ethnicity and cultural_style", async () => {
  const prompts = []
  const bridge = {
    current: () => selection(),
    complete: async (request) => {
      prompts.push(request.prompt)
      return "一、项目信息\n剧名：跨国谈判\n二、故事梗概\n商战。\n三、人物设定\n塔里克\n四、故事大纲\n第一集。\n五、场次正文\n第一场\n塔里克推门。"
    },
    completeJson: async (request) => {
      prompts.push(`${request.system || ""}\n${request.prompt || ""}`)
      if (request.label?.startsWith("生产约束检查")) return { summary: "检查完毕", findings: [] }
      return {
        dialogues: [{ speaker: "塔里克", at: "00:00", text: "签字吧。" }],
        characters: [{ name: "塔里克", ethnicity: "中东 / 阿拉伯裔", cultural_style: "现代都市商务", description: "小麦色皮肤，炭灰风衣" }],
        items: [],
        scenes: [{ name: "会议室", description: "现代玻璃幕墙", opening_anchor: { time: "上午", location: "会议室", core_state: "谈判开始" } }],
        shots: [{ scene_id: "SCENE_001", duration_sec: 4, camera: "中景", action: "塔里克递出合同", dialogue: "签字吧。", script_anchor: "签字吧。", scene: "会议室" }],
      }
    },
  }
  const world_defaults = { ethnicity: "东亚裔 / 黄种人", cultural_style: "现代都市商务" }
  await writeScreenplay(bridge, { mode: "create", title: "跨国谈判", synopsis: "商战", world_defaults })
  assert.match(prompts[0], /世界观默认族裔与文化服饰基调/)
  assert.match(prompts[1], /世界观默认族裔与文化服饰基调/)
  assert.match(prompts[0], /生物族裔\/物种、文化\/时代服饰风格/)

  await writeScreenplay(bridge, { mode: "revise", title: "跨国谈判", body: "第一场\n塔里克推门。", world_defaults })
  assert.match(prompts[2], /世界观默认族裔与文化服饰基调/)
  assert.match(prompts[0], /全流程生产硬约束/)
  assert.match(prompts.map((item) => String(item)).join("\n"), /动作和物理交互连续|动作与物理交互连续/)

  const decomp = await decomposeScreenplay(bridge, { ...BREAKDOWN_GATE, title: "跨国谈判", body: "第一场\n【状态锁】时间：上午；地点：会议室；天气：阴；服装：炭灰风衣；手持物：合同\n塔里克：签字吧。", world_defaults })
  assert.match(prompts.map((item) => String(item)).join("\n"), /项目默认族裔与文化服饰基调/)
  assert.equal(decomp.characters[0].ethnicity, "中东 / 阿拉伯裔")
  assert.equal(decomp.characters[0].cultural_style, "现代都市商务")
})
