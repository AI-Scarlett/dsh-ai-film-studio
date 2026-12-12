import { removeTempDir as rm } from "./helpers/temp-cleanup.mjs"
import test from "node:test"
import assert from "node:assert/strict"
import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { StorageManager } from "../src/storyboard/storage.mjs"
import { CrewStore } from "../src/crew/store.mjs"
import { runCrewRole } from "../src/crew/runner.mjs"
import { buildStageContext } from "../src/context-manager.mjs"
import { compileImagePrompt } from "../src/storyboard/image-prompt-compiler.mjs"
import { runProductionPipeline } from "../src/crew/pipeline.mjs"
import { validateScreenplayReview } from "../src/screenplay-review.mjs"
import { compileShotPrompt } from "../src/storyboard/video-prompt-compiler.mjs"
import { validShotIR } from "./fixtures/shot-ir.mjs"

async function tempDir(prefix) { return mkdtemp(join(tmpdir(), prefix)) }

test("SQLite persists artifact versions, marks transitive dependents stale, checkpoints and jobs", async () => {
  const dir = await tempDir("film-artifact-v3-")
  try {
    const store = await new StorageManager({ dataDir: dir }).open()
    await store.saveArtifactFile({ artifactId: "screenplay:p", artifactType: "screenplay", projectId: "p", version: 1, content: { body: "v1" } })
    await store.saveArtifactFile({ artifactId: "storyboard:p", artifactType: "storyboard", projectId: "p", version: 1, dependencies: [{ artifact_id: "screenplay:p", version: 1 }], content: { shots: [] } })
    await store.saveArtifactFile({ artifactId: "pack:p", artifactType: "production_pack", projectId: "p", version: 1, dependencies: [{ artifact_id: "storyboard:p", version: 1 }], content: { prompts: [] } })
    await store.saveArtifactFile({ artifactId: "screenplay:p", artifactType: "screenplay", projectId: "p", version: 2, content: { body: "v2" } })
    assert.equal(store.listArtifacts("p").length, 4)
    assert.equal(store.artifactFreshness("p", "storyboard:p").valid, false)
    assert.equal(store.artifactFreshness("p", "pack:p").valid, false)
    await store.saveCheckpoint({ checkpointId: "cp", projectId: "p", kind: "breakdown", inputHash: "hash1", document: { completed: [1] } })
    assert.deepEqual(store.loadCheckpoint("cp", "hash1"), { completed: [1] })
    assert.equal(store.loadCheckpoint("cp", "other"), null)
    await store.saveJob({ job_id: "j1", project_id: "p", kind: "decompose", status: "running", progress: { done: 1 } })
    assert.deepEqual(store.getJob("j1").progress, { done: 1 })
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test("outcomes join learned genes by prompt mapping and drive smoothed weights", async () => {
  const dir = await tempDir("film-metrics-v3-")
  try {
    const store = await new StorageManager({ dataDir: dir }).open()
    store.recordOutcome({ project_id: "p", prompt_id: "v1", vendor: "kling", genre: "romance", modality: "i2v", outcome: "success" })
    store.recordOutcome({ project_id: "p", prompt_id: "v2", vendor: "kling", genre: "romance", modality: "i2v", outcome: "face_drift" })
    store.recordMetric({ project_id: "p", stage: "video_prompts", vendor: "kling", genre: "romance", modality: "i2v", status: "success", input_chars: 400, output_chars: 250, elapsed_ms: 1200, retries: 1 })
    const learned = await store.addLearned({ taxonomy: { genres: ["romance"], vendor: "kling", modality: "i2v", prompt_ids: ["v1", "v2"] }, genes: ["明确动作起势与落点"], skeleton: "", tags: [] })
    assert.equal(store.outcomeRates({ vendor: "kling" }).success_rate, .5)
    const hints = store.learnedGeneHints({ vendor: "kling", genre: "romance", modality: "i2v", minSamples: 2 })
    assert.equal(hints.eligible, true)
    assert.equal(hints.hints[0].sample_id, learned.sampleId)
    assert.equal(hints.hints[0].success_rate, .5)
    assert.equal(store.summarizeMetrics({ projectId: "p" })[0].count, 1)
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test("context manager enforces stage whitelist and marks required omissions blocked", () => {
  const result = buildStageContext("camera", { project_id: "p", shots: [{ shot_id: "S1" }], screenplay: "should not leak", secret: "x" }, { required: ["assets"] })
  assert.equal(result.status, "blocked")
  assert.ok("shots" in result.context)
  assert.ok(!("screenplay" in result.context))
  assert.ok(!("secret" in result.context))
})

test("image prompt compiler separates asset and keyframe modes and marks missing anchors", () => {
  const asset = compileImagePrompt({ name: "Lin", anchors: ["oval face", "short black hair", "navy coat"], locked_fields: ["face"] }, { mode: "asset" })
  assert.equal(asset.status, "draft")
  assert.match(asset.prompt_en, /Lin/)
  const missing = compileImagePrompt({ subject: "Lin" }, { mode: "keyframe" })
  assert.equal(missing.status, "blocked")
  assert.ok(missing.missing.includes("action"))
})

test("isolated director-camera-performance pipeline blocks missing inputs and serializes stages", async () => {
  const calls = []
  const bridge = {
    current: () => ({ provider: "p", model: "m" }),
    completeJson: async (request) => {
      if (String(request.label || "").startsWith("生产约束检查")) return { summary: "ok", findings: [] }
      calls.push(request.label)
      return { shots: [validShotIR()] }
    },
  }
  const blocked = await runProductionPipeline({ bridge, project: { project_id: "p" } })
  assert.equal(blocked.status, "blocked")
  const baseProject = { project_id: "p", screenplay: { body: "Lin points at the door." }, beats: [{ beat_id: "B1" }], shots: [validShotIR()], assets: { characters: [], scenes: [], props: [] }, characters: [], locations: [] }
  const notRunBlocked = await runProductionPipeline({ bridge, project: structuredClone(baseProject), audit: false })
  assert.equal(notRunBlocked.status, "blocked")
  calls.length = 0
  let result = await runProductionPipeline({ bridge, project: structuredClone(baseProject), audit: true })
  for (const stage of ["director","camera","performance"]) {
    assert.equal(result.pending_stage,stage)
    result=await runProductionPipeline({bridge,project:result.project,start_stage:stage,human_approvals:{[stage]:{fingerprint:result.fingerprint,approved_by:"producer",reason:"verified"}}})
  }
  assert.equal(result.status, "completed")
  assert.deepEqual(calls.slice(0, 3), ["制作流水线 · director", "制作流水线 · camera", "制作流水线 · performance"])
})

test("screenplay reviewer rejects unsupported evidence claims", () => {
  const review = validateScreenplayReview({ issues: [{ issue_id: "I1", severity: "review", evidence: "not in the script", problem: "claim" }] }, { screenplay: "actual text" })
  assert.equal(review.status, "blocked")
  assert.equal(review.hard_failures[0].code, "REVIEW_EVIDENCE_MISSING")
})

test("crew outputs keep historical versions in SQLite", async () => {
  const dir = await tempDir("film-crew-sqlite-")
  try {
    const store = await new CrewStore({ dataDir: dir }).open()
    await store.save("p", "04", { data: { shots: [1] }, updated_at: "2026-01-01" })
    await store.save("p", "04", { data: { shots: [2] }, updated_at: "2026-01-02" })
    assert.deepEqual(store.listVersions("p", "04").map((row) => row.version), [1, 2])
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test("non-gate crew roles use deterministic-only audit; gate roles cache LLM audits by input fingerprint", async () => {
  const dir = await tempDir("film-crew-audit-cache-")
  try {
    const store = await new CrewStore({ dataDir: dir }).open()
    let modelAudits = 0
    const bridge = { current: () => ({ provider: "p", model: "m" }), complete: async () => JSON.stringify({ status: "DRAFT", summary: "done" }), completeJson: async () => { modelAudits += 1; return { summary: "audit", findings: [] } } }
    const project = { project_id: "p", name: "x", brief: "x", screenplays: [{ version: 1, body: "场次" }], analysis_reports: [], characters: [], locations: [], shots: [{ shot_id: "S1" }] }
    await runCrewRole({ skip_upstream_reason:"独立岗位草稿测试", bridge, store, roleId: "03", project, model: { provider: "p", model: "m" } })
    assert.equal(modelAudits, 0)
    await runCrewRole({ skip_upstream_reason:"独立岗位草稿测试", bridge, store, roleId: "01", project, model: { provider: "p", model: "m" } })
    await runCrewRole({ skip_upstream_reason:"独立岗位草稿测试", bridge, store, roleId: "01", project, model: { provider: "p", model: "m" } })
    assert.equal(modelAudits, 1)
    await runCrewRole({ skip_upstream_reason:"独立岗位草稿测试", bridge, store, roleId: "01", project: { ...project, world_defaults: { ethnicity: "东亚裔" } }, model: { provider: "p", model: "m" } })
    assert.equal(modelAudits, 2)
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test("compiler blocks incomplete Shot IR and preserves action intent for a complete shot", () => {
  const incomplete = compileShotPrompt({ shot_id: "S", duration_sec: 4, action: "push the red door open" }, { vendor: "happywan@replicate", modality: "t2v" })
  assert.equal(incomplete.status, "failed")
  assert.ok(incomplete.errors.some((item) => item.includes("subjects")))
  const compiled = compileShotPrompt(validShotIR(), { vendor: "happywan@replicate", modality: "t2v" })
  assert.equal(compiled.status, "success")
  assert.ok(compiled.preserved_intents.includes("action"))
})
