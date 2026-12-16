import { removeTempDir as rm } from "./helpers/temp-cleanup.mjs"
import test from "node:test"
import assert from "node:assert/strict"
import { Readable } from "node:stream"
import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  buildAssetPrompt,
  buildPlannedShotsPrompt,
  buildShotRedrawPrompt,
  buildShotsPrompt,
  loadRules,
  normalizeAssets,
  normalizePlannedShots,
  normalizeShots,
  resolveAxes,
} from "../src/storyboard/engine.mjs"
import { StorageManager } from "../src/storyboard/storage.mjs"
import { createStoryboardHandler, generateStoryboard } from "../src/storyboard-routes.mjs"
import { validShotIR } from "./fixtures/shot-ir.mjs"

const rules = loadRules()

function firstIds() {
  const genre = rules.genres.items[0].id
  const style = rules.styles.items[0].id
  const vendor = rules.vendors.items.find((item) => (item.modes || []).includes("t2v")) || rules.vendors.items[0]
  return { genre, style, vendor: vendor.id }
}

function meta() {
  const ids = firstIds()
  return {
    genres: [ids.genre],
    style: ids.style,
    duration_budget: "3-5s",
    aspect_ratio: "9:16",
    audio_mode: "silent_for_dubbing",
    vendors: [ids.vendor],
    modalities: ["t2v"],
    title: "测试分镜",
  }
}

function fakeStore() {
  return {
    lockedAssetLists: () => ({ characters: [], scenes: [], props: [] }),
    enabledLearned: () => [],
    getProject: () => null,
    snapshot: () => ({ projects: {}, assets: { characters: [], scenes: [], props: [] }, learned: [] }),
    saveProject: async (input) => ({ ...input, id: input.id || "saved_project" }),
  }
}

function fakeBridge() {
  const calls = []
  return {
    calls,
    current: () => ({ provider: "p", model: "m" }),
    listProviders: () => [{ id: "p", name: "P" }],
    listModels: async () => [{ id: "m", name: "M" }],
    completeJson: async (request) => {
      calls.push({ label: request.label, selection: request.selection, prompt: request.prompt })
      if (request.label.startsWith("生产约束检查")) return { summary: "逻辑检查完成", findings: [], generation_contract: "保持雨衣状态连续" }
      if (request.label === "视觉资产") {
        return {
          characters: [{ name: "人物1", anchors: ["短发", "黑色外套"], prompt: "四视图，写实" }],
          scenes: [{ name: "火锅店", lighting_tag: "暖光", prompt: "16:9，火锅店夜景" }],
          props: [],
        }
      }
      return {
        beats: [{ beat_id: "B1", event_id: "E1", scene_id: "SCENE_001", summary: "人物抬头" }],
        shots: [validShotIR({ shot_id: "SHOT_0001", beat_id: "B1", event_id: "E1", scene_id: "SCENE_001", camera: "固定机位", action: "人物1抬头", actions: ["人物1抬头"], action_phases: [{ ...validShotIR().action_phases[0], actor: "人物1", moving_parts: ["头部"], motion: "人物1从低头转为抬头", still_parts: ["躯干保持静止"] }], start_state: "人物在桌边低头", end_state: "人物看向门口", subjects: [{ id: "char_01", name: "人物1", count: 1 }] })],
      }
    },
  }
}

test("asset prompt English quality fails closed without requiring five views", () => {
  const rules = loadRules()
  const normalized = normalizeAssets({ characters: [{ name: "林夏", ethnicity: "East Asian", cultural_style: "modern urban business", anchors: ["dark eyes", "black hair", "high cheekbones"], prompt: "中文提示", prompt_en: "short English", layout: { front_full_body: true } }], scenes: [], props: [] }, { characters: [], scenes: [], props: [] }, { worldDefaults: {} })
  const character = normalized.characters[0]
  assert.equal(character.prompt_quality.valid, false)
  assert.equal(character.prompt, "")
  assert.equal(character.prompt_zh_withheld, "中文提示")
  assert.equal(character.prompt_en, "")
  assert.ok(character.prompt_quality.issues.some((item) => item.includes("anatomy anchors")))
  assert.ok(!character.prompt_quality.issues.some((item) => item.includes("multiview")))
})

test("generation uses a different model for the asset and shot stages", async () => {
  const bridge = fakeBridge()
  const result = await generateStoryboard({
    bridge,
    store: fakeStore(),
    rules,
    script: "第一场：火锅店\n人物1独自吃火锅。",
    meta: meta(),
    selectionAssets: { provider: "p", model: "asset-model" },
    selectionShots: { provider: "q", model: "shot-model" },
  })
  assert.ok(bridge.calls.length >= 2)
  assert.ok(bridge.calls.some((call) => call.label === "视觉资产" && call.selection.model === "asset-model"))
  assert.ok(bridge.calls.filter((call) => call.label.startsWith("分镜")).every((call) => call.selection.model === "shot-model"))
  assert.equal(result.assets.characters.length, 1)
  assert.equal(result.shots.length, 1)
  assert.ok(result.project.id)
  assert.equal(result.counts.shots, 1)
})

test("generation refuses an empty script and defaults to Seedance 2.5", async () => {
  const bridge = fakeBridge()
  await assert.rejects(
    () => generateStoryboard({ bridge, store: fakeStore(), rules, script: " ", meta: meta() }),
    (error) => error.code === "BAD_REQUEST",
  )
  const result=await generateStoryboard({
      bridge,
      store: fakeStore(),
      rules,
      script: "第一场：x\n人物1。",
      meta: { ...meta(), vendors: [] },
    })
  assert.deepEqual(result.project.meta.vendors,['seedance25@vercel-gateway'])
})

function fakeRes() {
  return {
    statusCode: 0,
    headers: {},
    chunks: [],
    ended: false,
    writableEnded: false,
    writeHead(status, headers) {
      this.statusCode = status
      this.headers = headers
    },
    flushHeaders() {},
    write(chunk) { this.chunks.push(String(chunk)) },
    end(text) {
      if (text) this.chunks.push(String(text))
      this.ended = true
      this.writableEnded = true
    },
    on() {},
    json() { return JSON.parse(this.chunks.join("")) },
    events() { return this.chunks.join("").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line)) },
  }
}

function fakeReq({ method = "GET", url = "/film-studio/storyboard/bootstrap", body } = {}) {
  const stream = body === undefined ? Readable.from([]) : Readable.from([Buffer.from(JSON.stringify(body))])
  stream.method = method
  stream.url = url
  return stream
}

test("the storyboard route serves rules and streams generation events", async () => {
  const bridge = fakeBridge()
  const audits = []
  const handler = createStoryboardHandler({
    audit: {
      selection: () => bridge.current(),
      save: async (record) => { audits.push(record); return record },
      list: () => audits,
    },
    bridge,
    connection: { requestRejection: () => undefined },
    rules,
    store: fakeStore(),
    ready: Promise.resolve(),
    config: {},
  })

  const bootstrapRes = fakeRes()
  await handler(fakeReq(), bootstrapRes)
  assert.equal(bootstrapRes.statusCode, 200)
  assert.equal(bootstrapRes.json().rules.genres.length, 23)
  assert.match(bootstrapRes.json().rules.genres[0].story, /家庭/)

  const generateRes = fakeRes()
  await handler(fakeReq({
    method: "POST",
    url: "/film-studio/storyboard/generate",
    body: {
      script: "第一场：火锅店\n人物1独自吃火锅。",
      meta: meta(),
      selectionAssets: { provider: "p", model: "asset-model" },
      selectionShots: { provider: "q", model: "shot-model" },
    },
  }), generateRes)
  assert.equal(generateRes.statusCode, 200)
  const events = generateRes.events()
  assert.ok(events.some((event) => event.type === "assets"))
  assert.ok(events.some((event) => event.type === "shot"))
  assert.ok(events.some((event) => event.type === "done"))
  assert.ok(events.some((event) => event.type === "constraint-preflight"))
  assert.ok(events.some((event) => event.type === "constraint-audit"))
  assert.equal(events.find((event) => event.type === "done").constraint_audit.model_checked, true)
  assert.equal(events.find((event) => event.type === "done").constraint_audit.status, "passed")
  assert.ok(audits.length >= 1)
  assert.equal(generateRes.ended, true)
})

test("projects, locked assets and learned samples persist through the route", async () => {
  const dir = await mkdtemp(join(tmpdir(), "film-storyboard-"))
  try {
    const store = new StorageManager({ dataDir: dir })
    await store.open()
    const bridge = fakeBridge()
    const original = bridge.completeJson
    bridge.completeJson = async (request) => {
      if (request.label === "基因提炼") return { genes: ["基因一", "基因二"], skeleton: "<角色>…", tags: ["tag"] }
      if (request.label === "黄金法则") return { golden: ["法则一"] }
      return original(request)
    }
    const handler = createStoryboardHandler({
      bridge,
      connection: { requestRejection: () => undefined },
      rules,
      store,
      ready: Promise.resolve(),
      config: {},
    })

    const saveRes = fakeRes()
    await handler(fakeReq({
      method: "POST",
      url: "/film-studio/storyboard/project",
      body: {
        title: "项目A",
        script: "第一场：x\n人物1。",
        meta: meta(),
        assets: { characters: [], scenes: [], props: [] },
        shots: [],
      },
    }), saveRes)
    assert.equal(saveRes.statusCode, 200)
    const projectId = saveRes.json().result.project.id

    const getRes = fakeRes()
    await handler(fakeReq({ method: "GET", url: `/film-studio/storyboard/project?id=${projectId}` }), getRes)
    assert.equal(getRes.json().result.project.title, "项目A")

    const lockRes = fakeRes()
    await handler(fakeReq({
      method: "POST",
      url: "/film-studio/storyboard/asset",
      body: { kind: "characters", asset: { id: "c1", name: "人物A", prompt: "p" } },
    }), lockRes)
    assert.equal(lockRes.json().result.assets.characters.length, 1)

    const unlockRes = fakeRes()
    await handler(fakeReq({
      method: "POST",
      url: "/film-studio/storyboard/asset",
      body: { action: "unlock", kind: "characters", name: "人物A" },
    }), unlockRes)
    assert.equal(unlockRes.json().result.assets.characters.length, 0)

    const learnRes = fakeRes()
    await handler(fakeReq({
      method: "POST",
      url: "/film-studio/storyboard/learn",
      body: {
        taxonomy: { genres: [firstIds().genre], style: firstIds().style },
        sample: "这是一条足够长的提示词样本，用来提取可复用的基因。",
        selection: { provider: "p", model: "m" },
      },
    }), learnRes)
    assert.equal(learnRes.statusCode, 200)
    const learned = learnRes.json().result.learned
    assert.equal(learned.length, 1)
    const sampleId = learned[0].samples[0].id

    const updateRes = fakeRes()
    await handler(fakeReq({
      method: "POST",
      url: "/film-studio/storyboard/learned",
      body: { key: learned[0].key, sampleId, patch: { enabled: false } },
    }), updateRes)
    assert.equal(updateRes.json().result.learned[0].samples[0].enabled, false)

    const deleteRes = fakeRes()
    await handler(fakeReq({ method: "POST", url: "/film-studio/storyboard/project/delete", body: { id: projectId } }), deleteRes)
    assert.equal(deleteRes.json().result.removed, true)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test("storyboard manual audit route validates, persists, and returns evidence-backed results", async () => {
  const bridge = fakeBridge()
  const saved = []
  const handler = createStoryboardHandler({
    bridge,
    connection: { requestRejection: () => undefined },
    rules,
    store: fakeStore(),
    ready: Promise.resolve(),
    audit: {
      selection: () => bridge.current(),
      save: async ({ stage, text: sourceText, audit, projectId }) => {
        const record = { ...audit, id: `audit_${saved.length + 1}`, stage, fingerprint: `${stage}:${sourceText}`, project_id: projectId || "" }
        saved.push(record)
        return record
      },
      list: () => saved,
    },
  })
  const bad = fakeRes()
  await handler(fakeReq({ method: "POST", url: "/film-studio/storyboard/audit", body: { stage: "continuity", text: "" } }), bad)
  assert.equal(bad.statusCode, 400, bad.chunks.join(""))

  const text = "第一场：林晚穿着那件洗得发白的雨衣走进会议室。"
  const auditRes = fakeRes()
  await handler(fakeReq({ method: "POST", url: "/film-studio/storyboard/audit", body: { stage: "continuity", text } }), auditRes)
  assert.equal(auditRes.statusCode, 200, auditRes.chunks.join(""))
  assert.ok(auditRes.json().result.findings.some((item) => item.category === "wardrobe_reference"))
  assert.equal(auditRes.json().result.findings[0].evidence.includes("那件洗得发白的雨衣"), true)
  assert.equal(saved.length, 1)
})

test("the storyboard route rejects unauthenticated requests", async () => {
  const handler = createStoryboardHandler({
    bridge: fakeBridge(),
    connection: { requestRejection: () => 401 },
    rules,
    store: fakeStore(),
    ready: Promise.resolve(),
    config: {},
  })
  const res = fakeRes()
  await handler(fakeReq(), res)
  assert.equal(res.statusCode, 401)
  assert.equal(res.json().error.code, "UNAUTHORIZED")
})

test("plan shots mode writes prompts for exactly the planned shots in one batch", async () => {
  const calls = []
  const bridge = {
    current: () => ({ provider: "p", model: "m" }),
    completeJson: async (request) => {
      calls.push({ label: request.label, prompt: request.prompt })
      if (request.label === "视觉资产") {
        return {
          characters: [{ name: "人物1", anchors: ["黑色短发", "深灰风衣"], prompt: "四视图" }],
          scenes: [],
          props: [],
        }
      }
      return {
        shots: [
          validShotIR({ index: 1, beat_id: "B1", event_id: "E1", duration_sec: 3, action: "人物1抬头", actions: ["人物1抬头"], action_phases: [{ ...validShotIR().action_phases[0], t: "0-3s", actor: "人物1", moving_parts: ["头部"], motion: "人物1抬头看向门口", still_parts: ["躯干保持静止"] }], start_state: "低头在桌边", end_state: "抬头看门口", subjects: [{ id: "char_01", name: "人物1", count: 1 }], dialogue_speaker: "人物1" }),
          validShotIR({ index: 2, beat_id: "B2", event_id: "E2", duration_sec: 4, action: "人物1低头", actions: ["人物1低头"], action_phases: [{ ...validShotIR().action_phases[0], actor: "人物1", moving_parts: ["头部"], motion: "人物1低头看向桌面", still_parts: ["躯干保持静止"] }], start_state: "抬头看门口", end_state: "低头看桌面", subjects: [{ id: "char_01", name: "人物1", count: 1 }], dialogue_speaker: "人物1" }),
        ],
      }
    },
  }
  const plan = [
    { shot_id: 1, time_range: "00:00 - 00:03", duration_sec: 3, camera: "推近", action: "人物1抬头", dialogue: "你来了", dialogue_speaker: "人物1", scene: "火锅店", connect_prev: false },
    { shot_id: 2, time_range: "00:03 - 00:07", duration_sec: 4, camera: "固定机位", action: "人物1低头", dialogue: "嗯", dialogue_speaker: "人物1", scene: "火锅店", connect_prev: true },
  ]
  const result = await generateStoryboard({
    bridge,
    store: fakeStore(),
    rules,
    script: "第一场：火锅店\n人物1独自吃火锅。",
    meta: { ...meta(), audio_mode: "native_sync" },
    planShots: plan,
  })

  assert.ok(calls.length >= 2)
  assert.equal(calls[0].label, "视觉资产")
  const shotCalls = calls.filter((call) => call.label.startsWith("拆解镜头提示词"))
  assert.equal(shotCalls.length, 1)
  assert.equal(shotCalls[0].label, "拆解镜头提示词")
  assert.match(shotCalls[0].prompt, /#1｜00:00 - 00:03｜3｜推近｜人物1抬头｜你来了｜火锅店｜false/)
  assert.match(shotCalls[0].prompt, /#2｜00:03 - 00:07｜4｜固定机位｜人物1低头｜嗯｜火锅店｜true/)
  assert.match(shotCalls[0].prompt, /必须输出 2 个 shot 对象，index 依次为 1、2/)
  assert.match(shotCalls[0].prompt, /camera、action、dialogue、duration_sec、time_range、connect_prev 已由拆解固定/)

  assert.equal(result.shots.length, 2)
  assert.deepEqual(result.shots.map((shot) => shot.camera), ["推近", "固定机位"])
  assert.deepEqual(result.shots.map((shot) => shot.action), ["人物1抬头", "人物1低头"])
  assert.deepEqual(result.shots.map((shot) => shot.dialogue), ["你来了", "嗯"])
  assert.deepEqual(result.shots.map((shot) => shot.connect_prev), [false, true])
  assert.deepEqual(result.shots.map((shot) => shot.time_range), ["00:00 - 00:03", "00:03 - 00:07"])
  for (const shot of result.shots) {
    assert.deepEqual(shot.prompts,{})
    assert.equal(shot.generation_status,"blocked")
  }
  assert.deepEqual(result.shots[0].ref_mapping, {})
  assert.deepEqual(result.counts, { shots: 2, scenes: 1 })
  assert.ok(result.project.id)
  assert.equal(result.project.shots.length, 2)
})

test("known assets are demanded in the asset prompt and omissions are covered", async () => {
  const prompts = []
  const bridge = {
    current: () => ({ provider: "p", model: "m" }),
    completeJson: async (request) => {
      if (request.label === "视觉资产") {
        prompts.push(request.prompt)
        return {
          characters: [
            { name: "林默", anchors: ["黑色短发", "深灰风衣"], prompt: "四视图" },
            { name: "苏晚", anchors: ["红色长发", "白色连衣裙"], prompt: "四视图" },
          ],
          scenes: [{ name: "老码头", lighting_tag: "冷蓝夜光", prompt: "16:9" }],
          props: [],
        }
      }
      return {
        shots: [{
          duration_sec: 4,
          camera: "固定机位",
          action: "林默看向码头",
          dialogue: "",
          refs: [],
          prompts: { t2v: { hailuo: "固定机位，林默看向码头" } },
        }],
      }
    },
  }
  const knownAssets = {
    characters: [
      { name: "林默", description: "28 岁，黑色短发，深灰风衣" },
      { name: "苏晚", description: "红色长发，白色连衣裙" },
    ],
    scenes: [{ name: "老码头", description: "废弃货运码头，冷蓝夜光" }],
    props: [{ name: "旧怀表", description: "黄铜表壳，表盘有裂痕" }],
  }
  const result = await generateStoryboard({
    bridge,
    store: fakeStore(),
    rules,
    script: "第一场：老码头\n林默站在码头边。",
    meta: meta(),
    knownAssets,
  })

  assert.equal(prompts.length, 1)
  const prompt = prompts[0]
  assert.match(prompt, /【剧本拆解已识别的实体（必须逐一输出，名称保持一致）】/)
  assert.match(prompt, /char｜林默｜28 岁，黑色短发，深灰风衣/)
  assert.match(prompt, /char｜苏晚｜红色长发，白色连衣裙/)
  assert.match(prompt, /scene｜老码头｜废弃货运码头，冷蓝夜光/)
  assert.match(prompt, /prop｜旧怀表｜黄铜表壳，表盘有裂痕/)
  assert.match(prompt, /以上实体必须逐一出现在输出 JSON 的对应数组里/)
  assert.match(prompt, /name 与上表完全一致/)

  assert.deepEqual(result.assets.characters.map((item) => item.name), ["林默", "苏晚"])
  assert.deepEqual(result.assets.scenes.map((item) => item.name), ["老码头"])
  const missing = result.assets.props.find((item) => item.name === "旧怀表")
  assert.ok(missing)
  assert.equal(missing.id, "prop_known_1")
  assert.equal(missing.is_existing, false)
  assert.equal(missing.prompt, "")
  assert.equal(missing.description, "黄铜表壳，表盘有裂痕")
  assert.ok(result.notices.includes("拆解实体「旧怀表」没有生成提示词"))
  assert.equal(result.notices.some((notice) => notice.includes("拆解实体「林默」")), false)
})

test("planned shot normalization keeps one shot per plan item and flags missing prompts", () => {
  const axes = resolveAxes(rules, meta())
  const plan = [
    { shot_id: 1, duration_sec: 4, camera: "推近", action: "甲抬头", dialogue: "", connect_prev: false },
    { shot_id: 2, duration_sec: 4, camera: "固定机位", action: "乙低头", dialogue: "", connect_prev: true },
  ]
  const { shots, notices } = normalizePlannedShots(
    { shots: [{ index: 1, refs: [], prompts: { t2v: { hailuo: "固定机位，甲抬头" } } }] },
    { axes, assets: { characters: [], scenes: [], props: [] }, plan, startAt: 0, shotOffset: 0 },
  )
  assert.equal(shots.length, 2)
  assert.deepEqual(shots.map((shot) => shot.camera), ["推近", "固定机位"])
  assert.deepEqual(shots.map((shot) => shot.time_range), ["00:00 - 00:04", "00:04 - 00:08"])
  assert.equal(shots[1].generation_status, "blocked")
  assert.equal(shots[1].ir_status, "blocked")
  assert.deepEqual(shots[1].prompts, {})
  assert.ok(notices.some((notice) => notice.includes("Shot IR缺失字段")))
})

test("each storyboard stage has its own fixed persona", () => {
  const emptyAssets = { characters: [], scenes: [], props: [] }
  const scene = { title: "测试场", text: "顾言走进走廊。" }
  const asset = buildAssetPrompt({ rules, meta: meta(), learned: [], scene, existing: emptyAssets, known: null })
  assert.match(asset.system, /视觉资产设定师/)
  assert.doesNotMatch(asset.system, /分镜提示词工程师/)
  const shots = buildShotsPrompt({ rules, meta: meta(), learned: [], scene, assets: emptyAssets, maxShots: 6 })
  assert.match(shots.system, /分镜导演/)
  assert.match(shots.system, /导演台四要素/)
  assert.match(shots.prompt, /遵守项目影调与场景光源/)
  assert.doesNotMatch(shots.prompt, /午后自然光|画面默认写实电影/)
  const plan = buildPlannedShotsPrompt({ rules, meta: meta(), learned: [], assets: emptyAssets, plan: [] })
  assert.match(plan.system, /分镜 Shot IR 执行师/)
  const redraw = buildShotRedrawPrompt({
    rules,
    meta: meta(),
    learned: [],
    assets: emptyAssets,
    shot: { shot_id: 1, duration_sec: 4, prompts: {}, refs: [] },
  })
  assert.match(redraw.system, /单镜重绘师/)
})

test("auto duration keeps a long planned shot instead of clamping it to 3-5s", () => {
  const axes = resolveAxes(rules, { ...meta(), duration_budget: "auto", duration_max: 15 })
  assert.equal(axes.budget.max, 15)
  const assets = { characters: [], scenes: [], props: [] }
  const shot = {
    duration_sec: 10,
    scene_id: "SCENE_001",
    shot_size: "中景",
    angle: "平视",
    camera: "固定",
    composition: "三分法",
    image_description: "顾言在仓库里缝琴箱",
    action: "顾言压紧箱角",
    expression: "克制",
    dialogue: "顾言：三块钱，我买了。",
    sfx: "灯管电流声",
    lighting: "冷窗光",
    transition: "硬切",
    ai_mode: "i2v",
    connect_prev: false,
    refs: [],
    prompts: {},
  }
  const normalized = normalizeShots([shot], { axes, assets, preserveDuration: true })
  assert.equal(normalized.shots[0].duration_sec, 10)
  assert.equal(normalized.shots[0].timing_warning, false)
})

test("the 15-field storyboard contract is checked per shot", () => {
  const axes = resolveAxes(rules, meta())
  const assets = { characters: [], scenes: [], props: [] }
  const full = {
    duration_sec: 4,
    scene_id: "SCENE_001",
    shot_size: "中景",
    angle: "平视",
    camera: "固定",
    composition: "三分法",
    image_description: "顾言蹲在杂物间，琴箱在画面下三分线",
    action: "顾言用拇指压紧箱角",
    expression: "克制，眉心收紧",
    dialogue: "顾言：三块钱，我买了。",
    sfx: "灯管电流声",
    lighting: "左后侧冷窗光，5600K",
    transition: "硬切",
    ai_mode: "i2v",
    emotion: "压抑",
    language_reason: "近景+低机位强化顾言的克制",
    source_text: "顾言把三块钱的收据攥在手心。",
    connect_prev: false,
    refs: [],
    prompts: { i2v: { hailuo: "固定机位，顾言压紧箱角\n\n" + "无任何字幕、文字、水印、台标或分屏。" } },
  }
  const normalized = normalizeShots([full], { axes, assets })
  assert.deepEqual(normalized.shots[0].missing_fields, [])
  assert.equal(normalized.shots[0].field_check.length, 15)
  assert.equal(normalized.shots[0].emotion, "压抑")
  assert.equal(normalized.shots[0].source_text, "顾言把三块钱的收据攥在手心。")
  assert.match(normalized.shots[0].language_reason, /低机位/)
  const partial = {
    duration_sec: 4,
    camera: "固定",
    action: "顾言抬头",
    dialogue: "",
    connect_prev: false,
    refs: [],
    prompts: {},
  }
  const missing = normalizeShots([partial], { axes, assets })
  assert.ok(missing.shots[0].missing_fields.includes("景别"))
  assert.ok(missing.shots[0].missing_fields.includes("拍摄角度"))
  assert.ok(missing.shots[0].missing_fields.includes("构图"))
  assert.ok(missing.shots[0].missing_fields.includes("光影"))
  assert.ok(!missing.shots[0].missing_fields.includes("转场"))
  const prompt = buildShotsPrompt({
    rules,
    meta: meta(),
    learned: [],
    scene: { title: "测试场", text: "顾言走进走廊。" },
    assets,
    maxShots: 1,
    languageBrief: "【题材视觉基线｜复仇】景别基线=特写/中近景；情绪→镜头映射：愤怒→近景、低机位、快速推进",
  })
  assert.match(prompt.prompt, /景别/)
  assert.match(prompt.prompt, /拍摄角度/)
  assert.match(prompt.prompt, /构图/)
  assert.match(prompt.prompt, /光影/)
  assert.match(prompt.prompt, /转场/)
  assert.match(prompt.prompt, /AI 生成方式/)
  assert.match(prompt.prompt, /题材视觉基线/)
  assert.match(prompt.prompt, /emotion/)
  assert.match(prompt.prompt, /language_reason/)
  assert.match(prompt.prompt, /script_anchor/)
  assert.match(prompt.prompt, /beat_type/)
  assert.doesNotMatch(prompt.prompt, /第 1 镜必须直接拍本段剧本前 3 秒的强钩子/)
})

test("upstream crew delivery is injected into asset and shot prompts", () => {
  const emptyAssets = { characters: [], scenes: [], props: [] }
  const scene = { title: "测试场", text: "顾言走进走廊。" }
  const crewBrief = "【05 摄影指导】轴线：顾言画左朝右；主光：左后侧冷窗光"
  const asset = buildAssetPrompt({ rules, meta: meta(), learned: [], scene, existing: emptyAssets, known: null, crewBrief })
  assert.match(asset.prompt, /上游剧组交付/)
  assert.match(asset.prompt, /顾言画左朝右/)
  const shots = buildShotsPrompt({ rules, meta: meta(), learned: [], scene, assets: emptyAssets, maxShots: 6, crewBrief })
  assert.match(shots.prompt, /顾言画左朝右/)
  const plan = buildPlannedShotsPrompt({ rules, meta: meta(), learned: [], assets: emptyAssets, plan: [], crewBrief })
  assert.match(plan.prompt, /顾言画左朝右/)
})

test("silent mode keeps the dubbing dialogue on the shot record", async () => {
  const bridge = {
    current: () => ({ provider: "p", model: "m" }),
    completeJson: async (request) => {
      if (request.label === "视觉资产") return { characters: [], scenes: [], props: [] }
      return {
        shots: [{
          index: 1,
          refs: [],
          prompts: { t2v: { hailuo: "固定机位，人物抬头，无对白" } },
          negative_prompt: "",
        }],
      }
    },
  }
  const result = await generateStoryboard({
    bridge,
    store: fakeStore(),
    rules,
    script: "第一场 走廊\n顾言：你来了。",
    meta: { ...meta(), audio_mode: "silent_for_dubbing" },
    planShots: [{
      time_range: "00:00 - 00:04",
      duration_sec: 4,
      camera: "固定机位",
      action: "顾言抬头",
      dialogue: "顾言：你来了。",
      scene: "走廊",
      connect_prev: false,
    }],
  })
  assert.equal(result.shots[0].dialogue, "顾言：你来了。")
  assert.equal(result.shots[0].audio_mode, "silent_for_dubbing")
})

test("generated shots grow or warn to fit the spoken dialogue", async () => {
  const bridge = {
    current: () => ({ provider: "p", model: "m" }),
    completeJson: async (request) => {
      if (request.label === "视觉资产") return { characters: [], scenes: [], props: [] }
      return {
        shots: [{
          duration_sec: 3,
          camera: "中景",
          action: "赵明夺过琴箱",
          dialogue: "赵明：这可是乐团首席当年用过的定制琴箱，德国进口胡桃木的，你一个打杂的实习生敢偷公司资产？",
          refs: [],
          prompts: { t2v: { hailuo: "中景，赵明夺过琴箱" } },
        }],
      }
    },
  }
  const result = await generateStoryboard({
    bridge,
    store: fakeStore(),
    rules,
    script: "第一场 杂物间\n赵明夺过琴箱。",
    meta: meta(),
  })
  assert.equal(result.shots[0].duration_sec, 5)
  assert.equal(result.shots[0].timing_warning, true)
  assert.ok(result.notices.some((notice) => notice.includes("台词约需")))
})

test("a truncated planned batch is retried one shot at a time", async () => {
  let batchCalls = 0
  let singleCalls = 0
  const bridge = {
    current: () => ({ provider: "p", model: "m" }),
    completeJson: async (request) => {
      if (request.label === "视觉资产") {
        return { characters: [], scenes: [], props: [] }
      }
      if (String(request.label).includes("单镜")) {
        singleCalls += 1
        return { shots: [validShotIR({ index: 1, shot_id: `SHOT_${batchCalls}_${singleCalls}`, beat_id: `B${singleCalls}`, event_id: `E${singleCalls}` })] }
      }
      batchCalls += 1
      if (batchCalls === 1) throw Object.assign(new Error("截断"), { code: "LLM_BAD_JSON" })
      return {
        shots: Array.from({ length: 4 }, (_, index) => validShotIR({ index: index + 1, shot_id: `BATCH_${batchCalls}_${index + 1}`, beat_id: `B${index + 1}`, event_id: `E${index + 1}` })),
      }
    },
  }
  const plan = Array.from({ length: 8 }, (_, index) => ({
    time_range: `${String(index * 4).padStart(2, "0")}:00 - ${String(index * 4 + 4).padStart(2, "0")}:00`,
    duration_sec: 4,
    camera: "中景",
    action: `动作 ${index + 1}`,
    dialogue: "",
    scene: "指挥室",
    connect_prev: index > 0,
  }))
  const result = await generateStoryboard({
    bridge,
    store: fakeStore(),
    rules,
    script: "第一场 指挥室\n军官按下按钮。",
    meta: meta(),
    planShots: plan,
  })
  assert.equal(result.shots.length, 8)
  assert.ok(result.notices.some((notice) => notice.includes("逐镜重试")))
  assert.equal(singleCalls, 3)
  assert.equal(result.shots.filter((shot) => shot.compilation_reports.some((report) => report.status === "success")).length, 8)
})

test("a truncated normal scene falls back to one shot instead of failing the whole job", async () => {
  const bridge = {
    current: () => ({ provider: "p", model: "m" }),
    completeJson: async (request) => {
      if (request.label === "视觉资产") return { characters: [], scenes: [], props: [] }
      if (String(request.label).includes("单镜降级")) {
        return {
          shots: [{
            scene_id: "SCENE_001",
            duration_sec: 4,
            shot_size: "中景",
            angle: "平视",
            camera: "固定",
            composition: "三分法",
            image_description: "顾言冲进指挥室",
            action: "顾言推门冲入",
            expression: "紧张",
            dialogue: "",
            sfx: "门响",
            lighting: "冷白顶光",
            transition: "硬切",
            ai_mode: "i2v",
          }],
        }
      }
      throw Object.assign(new Error("截断"), { code: "LLM_BAD_JSON" })
    },
  }
  const result = await generateStoryboard({
    bridge,
    store: fakeStore(),
    rules,
    script: "第一场 指挥室\n顾言冲进来。",
    meta: meta(),
  })
  assert.equal(result.shots.length, 1)
  assert.ok(result.notices.some((notice) => notice.includes("单镜重试") || notice.includes("单镜降级")))
})

test("shot durations are constrained to integer seconds across prompts and normalization", () => {
  const axes = resolveAxes(rules, meta())
  const assets = { characters: [], scenes: [], props: [] }
  const prompt = buildShotsPrompt({
    rules,
    meta: meta(),
    learned: [],
    scene: { title: "第一场", text: "顾言推门。" },
    assets,
    maxShots: 2,
  })
  assert.match(prompt.system, /整数/)
  assert.match(prompt.prompt, /整数秒/)

  const normalized = normalizeShots([
    { duration_sec: 4.4, camera: "固定", action: "甲抬头", dialogue: "", connect_prev: false, refs: [], prompts: {} },
    { duration_sec: "3.6s", camera: "推近", action: "乙转身", dialogue: "", connect_prev: true, refs: [], prompts: {} },
  ], { axes, assets })
  assert.equal(normalized.shots[0].duration_sec, 4)
  assert.equal(normalized.shots[1].duration_sec, 4)
  assert.equal(Number.isInteger(normalized.shots[0].duration_sec), true)
  assert.equal(Number.isInteger(normalized.shots[1].duration_sec), true)
  assert.equal(normalized.shots[0].time_range, "00:00 - 00:04")
  assert.equal(normalized.shots[1].time_range, "00:04 - 00:08")
  assert.ok(normalized.notices.some((notice) => notice.includes("整数秒")))

  const planned = normalizePlannedShots([
    { index: 1, refs: [], prompts: {} },
  ], {
    axes,
    assets,
    plan: [{ shot_id: 1, duration_sec: 4.5, camera: "固定", action: "甲抬头", dialogue: "", connect_prev: false }],
  })
  assert.equal(planned.shots[0].duration_sec, 5)
  assert.equal(Number.isInteger(planned.shots[0].duration_sec), true)
})

test("storyboard engine separates biological ethnicity and cultural attire across asset and shot stages", () => {
  const worldMeta = {
    ...meta(),
    world_defaults: { ethnicity: "东亚裔 / 黄种人", cultural_style: "现代都市商务" },
  }
  const known = {
    characters: [
      { name: "林晚", description: "冷静干练" },
      { name: "塔里克", ethnicity: "中东 / 阿拉伯裔", cultural_style: "现代都市商务", description: "商业投资人" },
    ],
    scenes: [],
    props: [],
  }
  const assetReq = buildAssetPrompt({
    rules,
    meta: worldMeta,
    learned: [],
    scene: { title: "第一场", text: "林晚与塔里克在会议室会面。" },
    existing: { characters: [], scenes: [], props: [] },
    known,
  })
  assert.match(assetReq.system, /生物族裔与文化服饰分离规范/)
  assert.match(assetReq.prompt, /项目世界观与角色默认设定/)
  assert.match(assetReq.prompt, /char｜林晚｜族裔=东亚裔 \/ 黄种人｜文化服饰=现代都市商务/)
  assert.match(assetReq.prompt, /char｜塔里克｜族裔=中东 \/ 阿拉伯裔｜文化服饰=现代都市商务/)
  assert.match(assetReq.prompt, /"ethnicity"/)
  assert.match(assetReq.prompt, /"cultural_style"/)

  const shotsReq = buildShotsPrompt({
    rules,
    meta: worldMeta,
    learned: [],
    scene: { title: "第一场", text: "塔里克推门进入。" },
    assets: {
      characters: [
        { id: "char_01", name: "林晚", anchors: ["黑直发", "深灰西装"] },
        { id: "char_02", name: "塔里克", ethnicity: "中东 / 阿拉伯裔", cultural_style: "现代都市商务", anchors: ["小麦色皮肤", "深色风衣"] },
      ],
      scenes: [],
      props: [],
    },
    maxShots: 3,
  })
  assert.match(shotsReq.system, /生物族群与文化服饰防漂移准则/)
  assert.match(shotsReq.prompt, /char_01｜角色｜林晚｜族裔=东亚裔 \/ 黄种人｜文化服饰=现代都市商务/)
  assert.match(shotsReq.prompt, /char_02｜角色｜塔里克｜族裔=中东 \/ 阿拉伯裔｜文化服饰=现代都市商务/)
})
