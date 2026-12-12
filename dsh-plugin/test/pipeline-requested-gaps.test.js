import { removeTempDir as rm } from "./helpers/temp-cleanup.mjs"
import test from "node:test"
import assert from "node:assert/strict"
import { detectDeterministicFindings } from "../src/production-constraints.mjs"
import { buildAssetPrompt, loadRules } from "../src/storyboard/engine.mjs"
import { ROLES } from "../src/crew/roles.mjs"
import { CrewStore } from "../src/crew/store.mjs"
import { runCrewRole } from "../src/crew/runner.mjs"
import { normalizeAssets } from "../src/storyboard/engine.mjs"
import { compileShotPrompt } from "../src/storyboard/video-prompt-compiler.mjs"
import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

test("structured state tables catch cross-shot costume and prop changes with evidence", () => {
  const artifact = { shots: [
    { shot_id: "S1", action: "林晚站立", start_state: { costume_state: { 林晚: { condition: "干燥" } }, props: { KEY1: { name: "黄铜钥匙", state: "完好" } } }, end_state: { costume_state: { 林晚: { condition: "干燥" } }, props: { KEY1: { name: "黄铜钥匙", state: "完好" } } } },
    { shot_id: "S2", action: "林晚走入雨中", start_state: { costume_state: { 林晚: { condition: "湿透" } }, props: { KEY1: { name: "黄铜钥匙", state: "完好" } } }, end_state: { costume_state: { 林晚: { condition: "湿透" } }, props: { KEY1: { name: "黄铜钥匙", state: "破碎" } } } },
  ] }
  const findings = detectDeterministicFindings({ stage: "continuity", text: artifact, context: { costume_locks: [{ costume_id: "C1", character_id: "林晚", condition: "干燥" }], prop_locks: [{ prop_id: "KEY1", name: "黄铜钥匙", state: "完好" }], environment_locks: [{ scene_id: "S1", weather_medium: "室内无雨" }] } })
  assert.ok(findings.some((item) => item.category === "costume_lock"))
  assert.ok(findings.some((item) => item.category === "prop_lock"))
  assert.ok(findings.every((item) => item.evidence))
})

test("production constraint scan removes money-sleeve and material-specific case rules", () => {
  const findings = detectDeterministicFindings({ stage: "screenplay", text: "她接过钱在袖口上蹭了蹭。透明玻璃杯掉漆。", context: {} })
  assert.equal(findings.some((item) => item.category === "action_object_affordance" || item.category === "material_state"), false)
})

test("asset role and prompt require bilingual quality and a single-angle reference image", () => {
  assert.match(ROLES[6].system, /prompt_en 必须为 40–90 个空格分词/)
  assert.match(ROLES[6].system, /一张只取一个视角/)
  const prompt = buildAssetPrompt({ rules: loadRules(), meta: { vendors: ["hailuo"], modalities: ["t2v"] }, learned: [], scene: { title: "scene", text: "a person" }, existing: {}, known: { characters: [{ name: "Lin", ethnicity: "East Asian", cultural_style: "modern urban" }] } })
  assert.match(prompt.prompt, /prompt_en/)
  assert.match(prompt.prompt, /单人浅灰干净背景|单角度参考/)
})

test("compiled shots carry start and end frame prompts from state locks", async () => {
  const { normalizeShots, resolveAxes } = await import("../src/storyboard/engine.mjs")
  const rules = loadRules()
  const axes = resolveAxes(rules, { vendors: ["hailuo"], modalities: ["t2v"], duration_budget: "3-5s" })
  const normalized = normalizeShots([{ shot_id: "S1", duration_sec: 4, scene_id: "SCENE_001", beat_id: "B1", action: "推门", start_state: "门外站定", end_state: "门内停步", camera: "固定", dialogue: "" }], { axes, assets: { characters: [], scenes: [], props: [] } })
  const shot = normalized.shots[0]
  assert.match(shot.start_frame_prompt.prompt, /门外站定/)
  assert.match(shot.end_frame_prompt.prompt, /门内停步/)
  assert.equal(shot.start_frame_prompt.mode, "keyframe")
})

test("vendor compiler produces hard failure with empty prompt above duration cap", () => {
  const result = compileShotPrompt({ shot_id: "S1", duration_sec: 48, action: "walk", start_state: "outside", end_state: "inside" }, { vendor: "happywan@replicate", modality: "t2v" })
  assert.equal(result.status, "failed")
  assert.equal(result.compiled_prompt, "")
  assert.equal(result.compiled_parameters.duration_sec, undefined)
  assert.match(result.errors.join(" "), /超限.*3秒/)
  assert.deepEqual(result.remedies, ["拆成两镜", "换模型", "缩短动作"])
})

test("crew batch retry persists merged progress and resumes only remaining batches", async () => {
  const dir = await mkdtemp(join(tmpdir(), "film-crew-batch-resume-"))
  try {
    const store = await new CrewStore({ dataDir: dir }).open()
    const shots = Array.from({ length: 10 }, (_, index) => ({ shot_id: `S${index + 1}`, action: `动作${index + 1}` }))
    const project = {
      project_id: "p", name: "x", brief: "x", screenplays: [{ version: 1, body: "script" }],
      analysis_reports: [{ screenplay_version: 1, beats: [{ beat_id: "B1" }] }],
      characters: [{ character_id: "C1", name: "人物1" }], locations: [], shots,
      assets: { characters: [{ asset_id: "C1", name: "人物1" }], scenes: [], props: [] },
      camera_plan: { shots: [] }, performance_plan: { shots: [] },
    }
    let failSecond = true
    const calls = []
    const bridge = { current: () => ({ provider: "p", model: "m" }), complete: async (request) => {
      calls.push(request.label)
      const ids = [...request.prompt.matchAll(/"shot_id":"(S\d+)"/gu)].map((item) => item[1])
      if (request.label.endsWith("2/2") && failSecond) { failSecond = false; throw Object.assign(new Error("temporary network issue"), { code: "LLM_FAILED" }) }
      return JSON.stringify({ shots: ids.map((shot_id) => ({ shot_id, duration_sec: 4, action: `完成${shot_id}` })) })
    } }
    const first = await runCrewRole({ skip_upstream_reason:"独立岗位草稿测试", bridge, store, roleId: "04", project, model: { provider: "p", model: "m" } })
    assert.equal(first.output.status, "REVISION_REQUIRED")
    assert.equal(first.output.delivery_progress.completed_batches, 1)
    assert.equal(first.output.data.shots.length, 8)
    const callsBeforeResume = calls.length
    const resumed = await runCrewRole({ skip_upstream_reason:"独立岗位草稿测试", bridge, store, roleId: "04", project, model: { provider: "p", model: "m" } })
    assert.equal(resumed.output.delivery_progress.complete, true)
    assert.equal(resumed.output.data.shots.length, 10)
    assert.equal(calls.slice(callsBeforeResume).some((label) => label.endsWith("1/2")), false)
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test("crew runner selects semantic audit only for gate roles and caches by content/model/context fingerprint", async () => {
  const dir = await mkdtemp(join(tmpdir(), "film-role-audit-cache-"))
  try {
    const store = await new CrewStore({ dataDir: dir }).open()
    let audits = 0
    const bridge = { current: () => ({ provider: "p", model: "m" }), complete: async () => JSON.stringify({ status: "DRAFT", summary: "ok" }), completeJson: async () => { audits += 1; return { summary: "audit", findings: [] } } }
    const project = { project_id: "p", name: "x", brief: "x", screenplays: [{ version: 1, body: "literal test input" }], analysis_reports: [], characters: [], locations: [], shots: [] }
    await runCrewRole({ skip_upstream_reason:"独立岗位草稿测试", bridge, store, roleId: "03", project, model: { provider: "p", model: "m" } })
    assert.equal(audits, 0)
    await runCrewRole({ skip_upstream_reason:"独立岗位草稿测试", bridge, store, roleId: "01", project, model: { provider: "p", model: "m" } })
    await runCrewRole({ skip_upstream_reason:"独立岗位草稿测试", bridge, store, roleId: "01", project, model: { provider: "p", model: "m" } })
    assert.equal(audits, 1)
    await runCrewRole({ skip_upstream_reason:"独立岗位草稿测试", bridge, store, roleId: "01", project: { ...project, world_defaults: { ethnicity: "East Asian" } }, model: { provider: "p", model: "m" } })
    assert.equal(audits, 2)
  } finally { await rm(dir, { recursive: true, force: true }) }
})
