import { removeTempDir as rm } from "./helpers/temp-cleanup.mjs"
import test from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, writeFile } from "node:fs/promises"
import { createHash } from "node:crypto"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { AUDIT_STATUSES, auditGate, shotsFingerprint } from "../src/audit-status.mjs"
import { runProductionPipeline } from "../src/crew/pipeline.mjs"
import { runCrewRole } from "../src/crew/runner.mjs"
import { CrewStore } from "../src/crew/store.mjs"
import { evaluateDeliveryGate, REQUIRED_ROLE_IDS } from "../src/delivery-gate.mjs"
import { validateShotForDelivery } from "../src/storyboard/validate-shot.mjs"
import { countActions, validateCameraMotion } from "../src/storyboard/shot-contract.mjs"
import { compileShotPrompt, checkIntentPreservation } from "../src/storyboard/video-prompt-compiler.mjs"
import { measurePrompt, resolveDuration } from "../src/storyboard/prompt-measure.mjs"
import { capabilityFor, vendorCapabilities } from "../src/storyboard/vendor-capabilities.mjs"
import { inspectReferenceAsset, deriveReferenceRole } from "../src/storyboard/engine.mjs"
import { detectDeterministicFindings } from "../src/production-constraints.mjs"
import { buildSceneRegistry, buildEventCoverageMatrix } from "../src/ai.mjs"
import {
  openProjectDb,
  saveProjectRecord,
  listArtifacts,
  saveArtifact,
  getArtifact,
  saveJobRecord,
  markInterruptedJobs,
  recordGenerationFeedback,
  listGenerationFeedback,
  recordRunMetric,
  summarizeRunMetrics,
} from "../src/project-db.mjs"
import { validShotIR } from "./fixtures/shot-ir.mjs"

import { validBible } from "./fixtures/bible.mjs"

function allPassedCrewAudits() {
  return Object.fromEntries(REQUIRED_ROLE_IDS.map((id) => [id, { status: "passed" }]))
}

function makeFormalProject({ modality = "t2v", shots = null, frameImages = [] } = {}) {
  const shotList = shots || [
    validShotIR({
      shot_id: "SHOT_001",
      scene_id: "SCENE_01",
      beat_id: "B1",
      event_id: "EV_01",
      duration_sec: 3,
      action_phases: [],
      shot_size: "中景",
      angle: "平视",
      camera: "固定机位",
      composition: "三分法构图",
      expression: "神情警惕",
      dialogue: "",
      sfx: "雨声",
      lighting: "室内暖光",
      ai_mode: modality,
      review_status: "approved",
    }),
  ]
  for (const s of shotList) {
    s.source_version="test-version"
    s.field_sources={action:{source_role:"04",source_version:1}}
  }
  const compiled = shotList.map((s) => {
    const item=compileShotPrompt(s,{vendor:"happywan@replicate",modality,frameImages})
    item.semantic_review={status:"passed",fingerprint:"test",model:"mock"}
    item.asset_delivery={ready:true}
    for (const asset of item.asset_manifest) asset.delivery={status:"verified",expires_at:"2099-12-31T00:00:00Z"}
    return item
  })
  const project = {
    project_id: "proj_formal",
    name: "标准测试短剧",
    brief: "三主角两场景五道具十镜头测试",
    delivery_modality: modality,
    story_development: { status: "COMPLETED", bible: validBible(), handoff: { screenwriter: { ready: true } } },
    screenplays: [{ version: 1, title: "第一集", body: "林晚推门进入茶馆。", status: "approved" }],
    analysis_reports: [{ screenplay_version: 1, beats: [{ beat_id: "B1", event_id: "EV_01" }] }],
    assets: {
      characters: [
        { id: "CHAR_001", name: "林晚", status: "approved" },
        { id: "C1", name: "Lin", status: "approved" },
      ],
      scenes: [{ id: "SCENE_01", name: "老茶馆室内", status: "approved" }, { id: "SCENE_02", name: "雨夜巷口", status: "approved" }],
      props: [{ id: "PROP_001", name: "铜壶", status: "approved" }],
    },
    shots: shotList,
    storyboard_frame_images: frameImages,
    constraint_audit: {
      status: "passed",
      screenplay_version: 1,
      shots_fingerprint: shotsFingerprint({ shots: shotList }),
      covered_artifact_ids: ["screenplay", "storyboard"],
    },
    crew_audits: allPassedCrewAudits(),
  }
  return { project, compiled }
}

test("P0-01: auditGate policy matrix covers all 6 statuses", () => {
  assert.deepEqual(AUDIT_STATUSES, ["not_run", "partial", "blocked", "needs_review", "passed_with_warnings", "passed"])
  assert.equal(auditGate(null).status, "not_run")
  assert.equal(auditGate({ status: "unknown_x" }).status, "not_run")
  for (const s of ["not_run", "partial", "blocked"]) {
    assert.equal(auditGate({ status: s }).may_proceed, false)
    assert.equal(auditGate({ status: s }).may_formal_deliver, false)
  }
  assert.equal(auditGate({ status: "needs_review" }).may_proceed, false)
  assert.equal(auditGate({ status: "needs_review" }).may_formal_deliver, false)
  for (const s of ["passed_with_warnings", "passed"]) {
    assert.equal(auditGate({ status: s }).may_proceed, true)
    assert.equal(auditGate({ status: s }).may_formal_deliver, true)
  }
})

test("P0-01: stage-engines & pipeline pause on needs_review, block on partial/not_run, and resume with human approval", async () => {
  const persisted = []
  const bridgeNeedsReview = {
    current: () => ({ provider: "p", model: "m" }),
    completeJson: async (req) => {
      if (String(req.label || "").startsWith("生产约束检查")) {
        return { summary: "需人工确认", findings: [{ category: "logic_consistency", severity: "review", claim: "需确认", evidence: "SHOT_001", suggestion: "确认" }] }
      }
      return { shots: [validShotIR({ shot_id: "SHOT_001" })] }
    },
  }
  const project = { project_id: "p1", screenplay: { version: 1, body: "正文" }, beats: [{ beat_id: "B1" }], shots: [validShotIR()] }
  const paused = await runProductionPipeline({ bridge: bridgeNeedsReview, project, persist: async (e) => persisted.push(e.stage) })
  assert.equal(paused.status, "needs_review")
  assert.equal(paused.pending_stage, "director")
  assert.equal(persisted.length, 0)

  let resumed = paused
  for (const stage of ["director","camera","performance"]) {
    assert.equal(resumed.pending_stage,stage)
    const args={bridge:bridgeNeedsReview,project:resumed.project,start_stage:stage,persist:async e=>persisted.push(e.stage)}
    const approval={approved_by:"producer",reason:"已人工核实"}
    assert.equal((await runProductionPipeline({...args,human_approvals:{[stage]:approval}})).status,"needs_review")
    resumed=await runProductionPipeline({...args,human_approvals:{[stage]:{...approval,fingerprint:resumed.fingerprint}}})
  }
  assert.equal(resumed.status, "completed")
  assert.deepEqual(persisted, ["director", "camera", "performance"])
})

test("P0-01: runner enforces upstream hard gate and recomputes status from postflight audit", async () => {
  const dir = await mkdtemp(join(tmpdir(), "film-runner-p0-"))
  try {
    const store = await new CrewStore({ dataDir: dir }).open()
    const bridge = {
      current: () => ({ provider: "p", model: "m" }),
      complete: async () => JSON.stringify({ status: "APPROVED", summary: "ok", screenplay_text: "[对白] 你竟然这么做" }),
      completeJson: async () => ({ summary: "有阻断", findings: [{ category: "dialogue_diction", severity: "blocker", claim: "书面语", evidence: "竟然", suggestion: "改口语" }] }),
    }
    await assert.rejects(
      () => runCrewRole({ bridge, store, roleId: "02", project: { project_id: "p1", screenplays: [{ version: 1, body: "正文" }] }, enforceUpstream: true }),
      /上游岗位未运行：01/,
    )
    const res = await runCrewRole({ bridge, store, roleId: "01", project: { project_id: "p1", screenplays: [{ version: 1, body: "正文" }] } })
    assert.equal(res.output.status, "REVISION_REQUIRED")
    assert.equal(res.output.audit_status, "blocked")
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test("P0-02 & P0-03: delivery-gate allows formal t2v without keyframes, blocks start_end without keyframes, and blocks unapproved/stale audits", () => {
  const { project, compiled } = makeFormalProject({ modality: "t2v" })
  // This fixture exercises the keyframe and audit gates with one declared
  // event; separate event-coverage tests cover missing and partial evidence.
  project.story_development.bible.visual_events = project.story_development.bible.visual_events.slice(0, 1)
  const t2vGate = evaluateDeliveryGate(project, compiled, { modality: "t2v" })
  assert.equal(t2vGate.status, "ready", JSON.stringify(t2vGate))
  assert.equal(t2vGate.pack_kind, "formal_api_request_package")

  const startEndGate = evaluateDeliveryGate(project, compiled, { modality: "start_end" })
  assert.equal(startEndGate.status, "blocked")
  assert.ok(startEndGate.missing.some((m) => /首帧|尾帧/.test(m)))

  const reviewProject = structuredClone(project)
  reviewProject.constraint_audit.status = "needs_review"
  const reviewGate = evaluateDeliveryGate(reviewProject, compiled, { modality: "t2v" })
  assert.equal(reviewGate.status, "blocked")
  assert.ok(reviewGate.hard_failures.some((f) => /needs_review/.test(f)))

  const oldAuditProject = structuredClone(project)
  delete oldAuditProject.constraint_audit.shots_fingerprint
  const oldAuditGate = evaluateDeliveryGate(oldAuditProject, compiled, { modality: "t2v" })
  assert.equal(oldAuditGate.status, "blocked")
  assert.ok(oldAuditGate.hard_failures.some((f) => /shots_fingerprint/.test(f)))
})

test("P0-04 & 3.1: unified validateShotForDelivery & duration-tiered action_phases", () => {
  const shortShot = validShotIR({ duration_sec: 3, action_phases: [] })
  const shortCompiled = compileShotPrompt(shortShot, { vendor: "happywan@replicate", modality: "t2v" })
  assert.equal(shortCompiled.status, "success", JSON.stringify(shortCompiled.errors))

  const longShot = validShotIR({ duration_sec: 8, action_phases: [] })
  const longCompiled = compileShotPrompt(longShot, { vendor: "happywan@replicate", modality: "t2v" })
  assert.equal(longCompiled.status, "failed")
  assert.ok(longCompiled.errors.some((e) => /action_phases/.test(e)))

  const missingComp = validateShotForDelivery({ ...shortShot, composition: "" }, { durationSec: 3 })
  assert.equal(missingComp.ok, false)
  assert.ok(missingComp.errors.some((e) => /composition/.test(e)))
})

test("P1 (3.2/3.3/3.4): unpunctuated 4-action count, expanded camera moves, and structured intent preservation", () => {
  assert.equal(countActions({ action: "起身拿起杯子转身走开" }), 4)

  const compoundCam = validateCameraMotion({ camera: "环绕+快速推近" })
  assert.ok(compoundCam.length > 0)
  const stabilizerCam = validateCameraMotion({ camera: "手持缓慢推近",camera_motion:{primary:"push",relation:"simultaneous",stabilizer:"handheld"} })
  assert.equal(stabilizerCam.length, 0)

  const intentErrors = checkIntentPreservation(
    {
      actions: [{ action_id: "ACT_1", actor_id: "CHAR_001", verb: "pick_up", body_part: "right_hand", target_id: "PROP_001", target_position: "left_pocket", state_before: "on_table", state_after: "in_pocket" }],
    },
    "林晚拿起铜壶",
    { characters: [{ id: "CHAR_001", name: "林晚" }], props: [{ id: "PROP_001", name: "铜壶" }] },
  )
  assert.ok(intentErrors.some((e) => /right_hand/.test(e)))
  assert.ok(intentErrors.some((e) => /left_pocket/.test(e)))
})

test("P1 (3.5/3.6/4.x): unified prompt measurement, HappyWan -1 & Seedance auto, and offline adapter readiness", () => {
  const unknownTokens = measurePrompt("hello world", "tokens")
  assert.equal(unknownTokens.unknown, true)
  assert.equal(unknownTokens.value, null)

  const hwProfile = capabilityFor("happywan@replicate")
  assert.equal(resolveDuration(hwProfile, "t2v", -1).ok, true)
  assert.equal(resolveDuration(hwProfile, "t2v", -1).special, -1)
  const hwCompiled = compileShotPrompt(validShotIR({ duration_sec: -1, action_phases: [] }), { vendor: "happywan@replicate", modality: "t2v" })
  assert.equal(hwCompiled.status, "success", JSON.stringify(hwCompiled.errors))

  const sdProfile = capabilityFor("seedance20@vercel-gateway")
  assert.equal(resolveDuration(sdProfile, "t2v", "auto").ok, true)
  assert.equal(sdProfile.deliverable, true)
  assert.equal(sdProfile.status_badge, "deliverable")
  assert.equal(sdProfile.prompt_limits.t2v, 4000)
  assert.equal(sdProfile.reference_label_template, "[Image {n}]")

  const sd25 = capabilityFor("seedance25@vercel-gateway")
  assert.equal(sd25.deliverable, true)
  assert.equal(sd25.max_duration_sec, 30)
  assert.equal(sd25.prompt_limits.t2v, 4000)
  assert.equal(sd25.reference_label_template, "[Image {n}]")

  const pv = capabilityFor("pixverse-v7@wavespeed")
  assert.equal(pv.deliverable, true)
  assert.equal(pv.prompt_limits.t2v, 20000)
  assert.equal(pv.max_duration_sec, 60)
  assert.equal(pv.supports_start_end, false)
  assert.equal(pv.timeline_style, "bracket")

  const deliverables = vendorCapabilities().filter((v) => v.deliverable).map((v) => v.id)
  assert.equal(deliverables.length, 8)
  for (const id of ["happywan@replicate", "wan27@aliyun-bailian", "kling30@fal", "seedance20@vercel-gateway", "seedance25@vercel-gateway", "minimax-h3@api", "runway45@magnific", "pixverse-v7@wavespeed"]) {
    assert.ok(deliverables.includes(id), `expected ${id} to be deliverable`)
  }
})

test("P1 (Ch 6): multiview content inspection, view-derived roles, empty lock table warning, same-name scene ambiguity", () => {
  const sheet = inspectReferenceAsset({ asset_id: "A1", asset_type: "reference_image", width: 2560, height: 1024, reference_views: ["front", "side", "back"] })
  assert.equal(sheet.is_multiview, true)
  assert.equal(sheet.split_items.length, 3)
  assert.equal(deriveReferenceRole({ view: "side" }, "char"), "identity_side")
  assert.equal(deriveReferenceRole({}, "char"), "")

  const emptyLocks = detectDeterministicFindings({ stage: "continuity", text: { shots: [{ shot_id: "S1", action: "走" }] }, context: {} })
  assert.ok(emptyLocks.some((f) => f.category === "lock_table_missing" && f.severity === "review"))

  const reg = buildSceneRegistry({
    scenes: [{ id: "SC_1", name: "茶馆" }, { id: "SC_2", name: "茶馆" }],
    shots: [{ shot_id: "S1", scene: "茶馆" }],
  })
  assert.equal(reg.ambiguous_scenes.length, 1)
})

test("P2 (Ch 7): 19 artifact types, recursive invalidation on screenplay v2, dialogueOnly exemption, and EVENT->SHOT coverage", async () => {
  const dir = await mkdtemp(join(tmpdir(), "film-p2-db-"))
  let db
  try {
    db = openProjectDb(dir)
    const { project } = makeFormalProject()
    project.narrative_design = { theme: "trust" }
    project.director_plan = { shots: project.shots }
    project.camera_plan = { shots: project.shots }
    project.performance_plan = { shots: project.shots }
    project.image_prompts = [{ shot_id: "SHOT_001", prompt: "img" }]
    project.video_prompts = [{ shot_id: "SHOT_001", prompt: "vid" }]
    project.compiled_prompts = [{ shot_id: "SHOT_001", prompt: "cmp" }]
    project.delivery_gate_result = { status: "ready" }
    project.production_pack_manifest = { export_id: "exp_1" }

    saveProjectRecord(db, project)
    const types = new Set(listArtifacts(db, "proj_formal").map((a) => a.artifact_type))
    for (const requiredType of ["story_bible", "narrative_design", "screenplay", "beat_sheet", "visual_assets", "storyboard", "director_plan", "camera_plan", "performance_plan", "image_prompts", "video_prompts", "compiled_prompts", "qc_report", "delivery_gate", "production_pack"]) {
      assert.ok(types.has(requiredType), `missing artifact type ${requiredType}`)
    }

    const spV2 = {
      ...getArtifact(db, "proj_formal", "screenplay"),
      version: 2,
      content: { version: 2, body: "改写后的第二版剧本" },
    }
    const saveRes = saveArtifact(db, spV2, { dialogueOnly: true })
    assert.ok(saveRes.invalidated.includes("beat_sheet"))
    assert.ok(saveRes.invalidated.includes("storyboard"))
    assert.equal(getArtifact(db, "proj_formal", "storyboard").status, "stale")
    assert.notEqual(getArtifact(db, "proj_formal", "visual_assets").status, "stale")

    const staleGate = evaluateDeliveryGate(project, [], { artifacts: listArtifacts(db, "proj_formal") })
    assert.equal(staleGate.status, "blocked")
    assert.ok(staleGate.hard_failures.some((f) => /stale/.test(f)))

    const cov = buildEventCoverageMatrix({
      visual_events: validBible().visual_events,
      shots: [{ shot_id: "SHOT_001", event_id: "EV_01", character_ids: ["C1"], scene_id: "SCENE_01", action: "Lin points toward the closed door", start_state: { door: "closed" }, end_state: { door: "closed" } }],
      knownAssets: project.assets,
    })
    assert.equal(cov.ok, false)
    assert.deepEqual(cov.missing_events, ["EV_02"])
  } finally {
    db?.close()
    await rm(dir, { recursive: true, force: true })
  }
})

test("P3 (Ch 8): job interruption recovery, generation feedback loop, extended metrics, and 10-shot 3-mode standard project", async () => {
  const dir = await mkdtemp(join(tmpdir(), "film-p3-"))
  let db
  try {
    db = openProjectDb(dir)
    saveJobRecord(db, { job_id: "job_1", project_id: "p1", kind: "compile", status: "running" })
    assert.equal(markInterruptedJobs(db), 1)

    const fb = recordGenerationFeedback(db, { project_id: "p1", shot_id: "SHOT_003", vendor: "happywan@replicate", modality: "i2v", issue_type: "camera_wrong", notes: "镜头抖动" })
    assert.equal(fb.responsible_role, "05")
    assert.equal(listGenerationFeedback(db, { projectId: "p1", roleId: "05" }).length, 1)

    recordRunMetric(db, { project_id: "p1", stage: "compile", vendor: "happywan@replicate", modality: "t2v", status: "success", input_chars: 1000, output_chars: 500, elapsed_ms: 42, retries: 0, tokens_used: 320, cost_usd: 0.002, compile_ms: 15, compression_ratio: 0.5, formal_passed: true })
    const summary = summarizeRunMetrics(db, { projectId: "p1" })
    assert.equal(summary[0].total_tokens, 320)
    assert.equal(summary[0].formal_delivery_pass_rate, 1)

    const pngBytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 4, 0, 0, 0, 4, 0])
    const sha = createHash("sha256").update(pngBytes).digest("hex")
    const frameFile = join(dir, "frame.png")
    await writeFile(frameFile, pngBytes)

    const tenShots = Array.from({ length: 10 }, (_, idx) => validShotIR({
      shot_id: `SHOT_${String(idx + 1).padStart(3, "0")}`,
      scene_id: idx < 5 ? "SCENE_01" : "SCENE_02",
      beat_id: `B${idx + 1}`,
      event_id: idx < 5 ? "EV_01" : "EV_02",
      duration_sec: 3,
      action_phases: [],
      shot_size: "中景",
      angle: "平视",
      camera: "固定机位",
      composition: "三分法构图",
      expression: "神情自然",
      dialogue: "",
      sfx: "雨声",
      lighting: "室内暖光",
      ai_mode: "t2v",
      review_status: "approved",
      first_frame_image: { file: frameFile },
      last_frame_image: { file: frameFile },
    }))
    for (const shot of tenShots) {
      shot.start_state.characters.C1.right_hand = "pointing at the closed door"
      shot.end_state.characters.C1.right_hand = "pointing at the closed door"
    }
    const frames = tenShots.flatMap((s) => [
      { shot_id: s.shot_id, boundary: "start", version: 1, file: frameFile, sha256: sha, mime_type: "image/png", bytes: pngBytes.length, width: 1024, height: 1024, file_verified: true, review_status: "approved" },
      { shot_id: s.shot_id, boundary: "end", version: 1, file: frameFile, sha256: sha, mime_type: "image/png", bytes: pngBytes.length, width: 1024, height: 1024, file_verified: true, review_status: "approved" },
    ])

    for (const modality of ["t2v", "i2v", "start_end"]) {
      const { project, compiled } = makeFormalProject({ modality, shots: tenShots.map((s) => ({ ...s, ai_mode: modality })), frameImages: modality === "t2v" ? [] : frames })
      const gate = evaluateDeliveryGate(project, compiled, { modality })
      assert.equal(gate.status, "ready", `standard 10-shot project failed for ${modality}: ${JSON.stringify(gate)}`)
      assert.equal(gate.pack_kind, "formal_api_request_package")
    }
  } finally {
    db?.close()
    await rm(dir, { recursive: true, force: true })
  }
})
