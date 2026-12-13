import { removeTempDir as rm } from "./helpers/temp-cleanup.mjs"
import test from "node:test"
import assert from "node:assert/strict"
import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createArtifact } from "../src/artifact-contracts.mjs"
import { productionIssue, PRODUCTION_SPEC_VERSION } from "../src/production-spec.mjs"
import { buildStageContext } from "../src/context-manager.mjs"
import { buildEventCoverageMatrix } from "../src/event-coverage.mjs"
import { checkContinuityStates } from "../src/continuity-state.mjs"
import { evaluateDeliveryGate } from "../src/delivery-gate.mjs"
import { modelCapability } from "../src/storyboard/vendor-capabilities.mjs"
import { vendorCapabilities } from "../src/storyboard/vendor-capabilities.mjs"
import { openProjectDb, recordRunMetric, summarizeRunMetrics } from "../src/project-db.mjs"
import { StorageManager } from "../src/storyboard/storage.mjs"
import { timelinePolicyForDuration } from "../src/storyboard/validate-shot.mjs"
import { validateCameraMotion } from "../src/storyboard/shot-contract.mjs"
import { CrewStore } from "../src/crew/store.mjs"
import { compileShotPrompt } from "../src/storyboard/video-prompt-compiler.mjs"
import { validShotIR } from "./fixtures/shot-ir.mjs"
import { buildProductionPack } from "../src/exporters/production-pack.mjs"
import { recommendVendorProfiles } from "../src/storyboard/vendor-selector.mjs"

test("artifacts carry a versioned spec contract and content hash", () => {
  const content = { logline: "A child finds a letter" }
  const artifact = createArtifact({ artifactId: "A1", artifactType: "story_bible", projectId: "p1", content })
  assert.equal(artifact.spec_version, PRODUCTION_SPEC_VERSION)
  assert.match(artifact.content_hash, /^[a-f0-9]{64}$/u)
  assert.notEqual(artifact.content_hash, createArtifact({ artifactId: "A2", artifactType: "story_bible", projectId: "p1", content: { logline: "Different" } }).content_hash)
})

test("production issues normalize severity, evidence, and stable identity", () => {
  const first = productionIssue({ stage: "storyboard", severity: "blocker", shot_id: "S1", message: "missing action" })
  const second = productionIssue({ stage: "storyboard", severity: "BLOCKER", shot_id: "S1", message: "missing action" })
  assert.equal(first.severity, "BLOCKER")
  assert.equal(first.issue_id, second.issue_id)
  assert.equal(first.resolution_status, "open")
})

test("stage context includes the shared contract and never invents a token count", () => {
  const result = buildStageContext("director", { project_id: "p1", screenplay: { body: "story" }, beats: [{ beat_id: "B1" }] }, { required: ["screenplay", "beats"] })
  assert.equal(result.integrity.status, "complete")
  assert.equal(result.context.production_contract.spec_version, PRODUCTION_SPEC_VERSION)
  assert.equal(result.token_estimate, null)
  assert.equal(result.token_estimate_status, "unknown_tokenizer")
})

test("stage context loads only requested shot entities and their related assets", () => {
  const source = {
    project_id: "p1", screenplay: { body: "story" },
    shots: [
      { shot_id: "S1", scene_id: "SC1", beat_id: "B1", subjects: [{ asset_id: "C1" }] },
      { shot_id: "S2", scene_id: "SC2", beat_id: "B2", subjects: [{ asset_id: "C2" }], asset_refs: ["P2"] },
    ],
    beats: [{ beat_id: "B1" }, { beat_id: "B2" }],
    characters: [{ character_id: "C1" }, { character_id: "C2" }],
    locations: [{ scene_id: "SC1" }, { scene_id: "SC2" }],
    assets: {
      characters: [{ asset_id: "C1" }, { asset_id: "C2" }],
      scenes: [{ asset_id: "SC1" }, { asset_id: "SC2" }],
      props: [{ asset_id: "P1" }, { asset_id: "P2" }],
    },
  }
  const result = buildStageContext("storyboard", source, { required: ["shots"], entityScope: { shot_ids: ["S2"] } })
  assert.equal(result.integrity.status, "complete")
  assert.deepEqual(result.context.shots.map((row) => row.shot_id), ["S2"])
  assert.deepEqual(result.context.beats.map((row) => row.beat_id), ["B2"])
  assert.deepEqual(result.context.characters.map((row) => row.character_id), ["C2"])
  assert.deepEqual(result.context.locations.map((row) => row.scene_id), ["SC2"])
  assert.deepEqual(result.context.assets.props.map((row) => row.asset_id), ["P2"])
  assert.deepEqual(result.integrity.included_entities.shots, ["S2"])
})

test("entity context rejects unknown IDs and reports entities omitted by the byte budget", () => {
  const missing = buildStageContext("director", { project_id: "p1", shots: [{ shot_id: "S1" }] }, { entityScope: { shot_ids: ["S404"] } })
  assert.equal(missing.integrity.status, "blocked")
  assert.deepEqual(missing.integrity.missing, ["shot:S404"])
  assert.throws(() => buildStageContext("director", {}, { entityScope: { shot_ids: ["S1"], typo: ["x"] } }), (error) => error.code === "CONTEXT_SCOPE_INVALID")

  const crowded = buildStageContext("director", { project_id: "p1", shots: [{ shot_id: "S1", detail: "x".repeat(600) }, { shot_id: "S2" }] }, {
    maxBytes: 260, required: ["shots"], entityScope: { shot_ids: ["S1", "S2"] },
  })
  assert.equal(crowded.integrity.status, "blocked")
  assert.ok(crowded.integrity.truncated.includes("shots:S1"))
  assert.deepEqual(crowded.context.shots.map((row) => row.shot_id), ["S2"])
})

test("event coverage requires every declared visual proof and preserves ordered mapping", () => {
  const visual_events = [{ event_id: "EV1", description: "The grandmother gives the bowl", required_visual_evidence: ["bowl moves from grandmother to child", "child receives the bowl"] }]
  const incomplete = buildEventCoverageMatrix({ visual_events, shots: [{ shot_id: "S1", event_id: "EV1", action: "Grandmother holds a bowl" }] })
  assert.equal(incomplete.ok, false)
  assert.equal(incomplete.missing_evidence.length, 2)
  const complete = buildEventCoverageMatrix({ visual_events, shots: [{ shot_id: "S1", event_id: "EV1", action: "bowl moves from grandmother to child and child receives the bowl" }] })
  assert.equal(complete.ok, true)
  assert.deepEqual(complete.coverage[0].shot_ids, ["S1"])
})

test("event coverage rejects missing evidence and wrong scene bindings", () => {
  const visual_events = [{ event_id: "EV1", description: "A handoff", scene_id: "SCENE_1", required_visual_evidence: ["the child receives the bowl"] }]
  const missing = buildEventCoverageMatrix({ visual_events, shots: [{ shot_id: "S1", scene_id: "SCENE_1", event_id: "EV1", action: "The bowl is on the table" }] })
  assert.equal(missing.ok, false)
  const wrongScene = buildEventCoverageMatrix({ visual_events, shots: [{ shot_id: "S1", scene_id: "SCENE_2", event_id: "EV1", action: "the child receives the bowl" }] })
  assert.equal(wrongScene.ok, false)
  assert.equal(wrongScene.coverage[0].covered, false)
})

test("structured continuity compares explicit character and prop state and honors scene cuts", () => {
  const shots = [
    { shot_id: "S1", scene_id: "A", end_state: { characters: { C1: { posture: "sitting" } }, props: { P1: { holder: "C1" } } } },
    { shot_id: "S2", scene_id: "A", start_state: { characters: { C1: { posture: "standing" } }, props: { P1: { holder: "C2" } } } },
  ]
  const report = checkContinuityStates(shots)
  assert.equal(report.ok, false)
  assert.deepEqual(report.issues.map((item) => item.field), ["posture", "holder"])
  assert.equal(checkContinuityStates([{ ...shots[0], scene_id: "A" }, { ...shots[1], scene_id: "B" }]).ok, true)
  assert.equal(checkContinuityStates([
    { end_state: { characters: { C1: { posture: "sitting", position: "left" } } } },
    { start_state: { characters: { C1: { position: "left", posture: "sitting" } } } },
  ]).ok, true)
})

test("delivery gate rejects unknown modality instead of requiring start/end frames", () => {
  const result = evaluateDeliveryGate({ project_id: "p1", name: "x", brief: "x", shots: [{ shot_id: "S1" }] }, [], { modality: "mystery_mode" })
  assert.ok(result.hard_failures.some((item) => item.includes("未知生成模式")))
})

test("prompt text delivery does not require API frame upload evidence", () => {
  const project = { project_id: "p1", name: "x", brief: "x", shots: [{ shot_id: "S1" }] }
  const profile = { id: "h3", capability: { deliverables: ["prompt_text"] } }
  const textGate = evaluateDeliveryGate(project, [], { modality: "i2v", vendorProfile: profile, deliveryKind: "prompt_text" })
  const apiGate = evaluateDeliveryGate(project, [], { modality: "i2v", vendorProfile: profile })
  assert.equal(textGate.hard_failures.some((item) => item.includes("首帧")), false)
  assert.ok(apiGate.hard_failures.some((item) => item.includes("首帧")))
})

test("vendor recommendations can return prompt-only L1 profiles", () => {
  const base = vendorCapabilities().find((item) => item.id === "minimax-h3@api")
  const profile = { ...base, source_verified: true, prompt_template: "H3 prompt template" }
  const result = recommendVendorProfiles({ ...validShotIR(), first_frame_image: "/tmp/start.png", last_frame_image: "/tmp/end.png" }, { modality: "start_end", deliveryKind: "prompt_text", catalog: { version: 2, profiles: [profile] } })
  assert.equal(result.compatible_count, 1, JSON.stringify(result.rejected))
  assert.equal(result.recommended.delivery_kind, "prompt_text")
  assert.deepEqual(result.recommended.request, {})
  assert.equal(recommendVendorProfiles({ ...validShotIR(), first_frame_image: "/tmp/start.png", last_frame_image: "/tmp/end.png" }, { modality: "start_end", catalog: { version: 2, profiles: [profile] } }).compatible_count, 0)
  assert.equal(recommendVendorProfiles(validShotIR(), { modality: "t2v", deliveryKind: "mystery" }).compatible_count, 0)
})

test("continuity rejects string states and missing entities", () => {
  assert.equal(checkContinuityStates([{ end_state: "老人坐在椅子上" }, { shot_id: "S2", start_state: "老人坐在椅子上" }]).ok, false)
  const result = checkContinuityStates([
    { shot_id: "S1", end_state: { characters: { C1: { posture: "sitting" } } } },
    { shot_id: "S2", start_state: { characters: {} } },
  ])
  assert.ok(result.issues.some((issue) => issue.field === "<missing>"))
})

test("complex action always requires a timeline and camera motion recognizes production moves", () => {
  assert.equal(timelinePolicyForDuration(3, { actions: [{}, {}] }).mode, "required")
  assert.equal(timelinePolicyForDuration(3, { handoff: {} }).minPhases, 2)
  assert.deepEqual(validateCameraMotion({ camera: "无人机快速推近", camera_motion: { primary: "drone", secondary: "fast_push", relation: "simultaneous" } }), [])
  assert.deepEqual(validateCameraMotion({ camera: "滑轨向左移动", camera_motion: { primary: "slider", relation: "simultaneous" } }), [])
})

test("delivery blocks unmapped shots and unknown asset references even without story events", () => {
  const result = evaluateDeliveryGate({
    project_id: "p1", name: "test", brief: "test", shots: [{ shot_id: "S1", character_ids: ["CHAR_MISSING"] }],
    story_development: { status: "ABORTED" },
  })
  assert.ok(result.hard_failures.some((item) => item.includes("未登记资产 CHAR_MISSING")))
})

test("formal delivery blocks missing event coverage and emits structured issues", () => {
  const result = evaluateDeliveryGate({
    project_id: "p1",
    name: "test",
    brief: "test",
    story_development: { status: "ABORTED", bible: { visual_events: [{ event_id: "EV1", description: "critical turn" }] } },
    shots: [],
  })
  assert.equal(result.status, "blocked")
  assert.ok(result.hard_failures.some((item) => item.includes("核心剧情事件 EV1")))
  assert.ok(result.issues.some((item) => item.severity === "BLOCKER"))
})

test("model capability levels require evidence for each delivery tier", () => {
  const base = vendorCapabilities().find((item) => item.id === "minimax-h3@api")
  const catalog = { version: 2, profiles: [base] }
  const promptProfile = { ...base, source_verified: true, prompt_template: "H3 prompt template" }
  assert.equal(modelCapability(promptProfile, catalog).level, "L1")
  assert.deepEqual(modelCapability(promptProfile, catalog).deliverables, ["prompt_text"])
  const l3 = modelCapability({ ...promptProfile, provider_verification: { status: "accepted", verified_at: "2026-12-12", evidence_url: "https://vendor.example/test" } }, catalog)
  assert.equal(l3.level, "L3")
  const l4 = modelCapability({ ...promptProfile, generation_verification: { status: "validated", sample_count: 3, verified_at: "2026-12-12", evidence_url: "https://vendor.example/samples", quality_standard: "benchmark-v1" } }, catalog)
  assert.equal(l4.level, "L4")
})

test("L1 models compile formal prompt text without creating an API request", () => {
  const text = compileShotPrompt({ ...validShotIR(), first_frame_image: "/tmp/first.png", last_frame_image: "/tmp/last.png" }, {
    vendor: "minimax-h3@api", modality: "start_end", deliveryKind: "prompt_text",
  })
  assert.equal(text.status, "success", JSON.stringify(text.errors))
  assert.ok(text.compiled_prompt.length > 0)
  assert.deepEqual(text.request, {})
  const api = compileShotPrompt({ ...validShotIR(), first_frame_image: "/tmp/first.png", last_frame_image: "/tmp/last.png" }, {
    vendor: "minimax-h3@api", modality: "start_end", deliveryKind: "api_request_package",
  })
  assert.equal(api.status, "failed")
  assert.deepEqual(api.request, {})
})

test("production pack gate separates H3 prompt text from API package delivery", () => {
  const project = { project_id: "p1", name: "demo", brief: "demo", shots: [{ ...validShotIR(), first_frame_image: "/tmp/first.png", last_frame_image: "/tmp/last.png" }] }
  const promptPack = buildProductionPack(project, "minimax-h3@api", { modality: "start_end", deliveryKind: "prompt_text" })
  assert.equal(promptPack.delivery_kind, "prompt_text")
  assert.equal(promptPack.delivery_claims.api_request_package, false)
  assert.deepEqual(promptPack.prompts[0].request, {})
  assert.ok(promptPack.prompts[0].compiled_prompt.length > 0)
  assert.ok(!promptPack.delivery_gate.hard_failures.some((item) => item.includes("不允许正式交付提示词文本")))
  const apiPack = buildProductionPack(project, "minimax-h3@api", { modality: "start_end" })
  assert.ok(apiPack.delivery_gate.hard_failures.some((item) => item.includes("不允许正式交付 API 请求包")))
})

test("crew outputs are registered in the shared artifact table", async () => {
  const dir = await mkdtemp(join(tmpdir(), "film-crew-registry-"))
  try {
    const store = await new CrewStore({ dataDir: dir }).open()
    await store.save("p1", "01", { status: "REVIEW", data: { summary: "ready" }, source_ids: { upstream: [] } }, 0)
    const row = store.db.prepare("SELECT artifact_type,status,version FROM artifacts WHERE project_id=? AND artifact_id=?").get("p1", "crew:p1:01")
    assert.deepEqual({ ...row }, { artifact_type: "crew_role_output", status: "pending_review", version: 1 })
    store.db.close()
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test("crew SQLite is authoritative after one-time JSON migration", async () => {
  const dir = await mkdtemp(join(tmpdir(), "film-crew-json-migration-"))
  try {
    const fs = await import("node:fs/promises")
    const legacy = { version: 1, projects: { p1: { roles: { "01": { version: 2, status: "DRAFT", data: { summary: "migrated" } } } } } }
    await fs.writeFile(join(dir, "crew.json"), JSON.stringify(legacy))
    const store = await new CrewStore({ dataDir: dir }).open()
    assert.equal(store.get("p1", "01").data.summary, "migrated")
    await fs.writeFile(join(dir, "crew.json"), JSON.stringify({ version: 2, projects: {} }))
    assert.equal(store.get("p1", "01").data.summary, "migrated")
    await store.save("p1", "01", { status: "DRAFT", data: { summary: "sqlite" } }, 2)
    store.db.close()
    const reopened = await new CrewStore({ dataDir: dir }).open()
    assert.equal(reopened.get("p1", "01").data.summary, "sqlite")
    reopened.db.close()
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test("token and cost metrics distinguish unknown from observed values", async () => {
  const dir = await mkdtemp(join(tmpdir(), "film-usage-evidence-"))
  try {
    const db = openProjectDb(dir)
    recordRunMetric(db, { project_id: "p1", stage: "screenplay", status: "success", input_chars: 100, output_chars: 80 })
    recordRunMetric(db, { project_id: "p1", stage: "prompt_compile", status: "success", tokens_used: 17, cost_usd: 0.002 })
    const rows = summarizeRunMetrics(db, { projectId: "p1" })
    const unknown = rows.find((row) => row.stage === "screenplay")
    const observed = rows.find((row) => row.stage === "prompt_compile")
    assert.equal(unknown.unknown_token_runs, 1)
    assert.equal(unknown.observed_tokens, null)
    assert.equal(observed.observed_tokens, 17)
    assert.equal(observed.observed_cost_usd, 0.002)
    db.close()
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test("prompt compilation cache persists and retrieves by fingerprint", async () => {
  const dir = await mkdtemp(join(tmpdir(), "film-compile-cache-"))
  try {
    const first = await new StorageManager({ dataDir: dir }).open()
    first.cacheCompilation({ cacheKey: "fingerprint-1", projectId: "p1", shotId: "S1", payload: { status: "success", compiled_prompt: "A child receives a bowl." } })
    const second = await new StorageManager({ dataDir: dir }).open()
    assert.deepEqual(second.cachedCompilation("fingerprint-1"), { status: "success", compiled_prompt: "A child receives a bowl." })
    second.db.close()
    first.db.close()
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
