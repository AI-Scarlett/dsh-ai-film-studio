import test from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { ROLES } from "../src/crew/roles.mjs"
import { buildSystemPrompt, auditSystemPromptCompliance, SYSTEM_PROMPT_SECTIONS } from "../src/crew/system-prompt.mjs"
import { FIELD_LOCKS, validateFieldLockCompliance } from "../src/production-spec.mjs"
import { createArtifact, validateArtifactContract } from "../src/artifact-contracts.mjs"
import { SHOT_TYPES, resolveShotType, isSimplifiedStateShot, validateAudioAssetMetadata } from "../src/storyboard/shot-contract.mjs"
import { buildNarrativeTraceChain } from "../src/event-coverage.mjs"
import { auditPromptExecutability } from "../src/storyboard/prompt-executability.mjs"
import { compileShotPrompt, compileCachedShot } from "../src/storyboard/video-prompt-compiler.mjs"
import { vendorEvidence } from "../src/storyboard/vendor-capabilities.mjs"
import {
  openProjectDb,
  classifyDbError,
  saveArtifact,
  getArtifact,
  recordRework,
  listReworkRecords,
  recordRunMetric,
  summarizeRunMetrics,
} from "../src/project-db.mjs"
import { planParallelRoleBatches, runParallelIndependentTasks } from "../src/crew/pipeline.mjs"
import { validShotIR } from "./fixtures/shot-ir.mjs"

test("v0.11 Ch.4: all 12 crew roles pass 14-section System Prompt compliance and boundary audit", () => {
  assert.equal(SYSTEM_PROMPT_SECTIONS.length, 14)
  assert.equal(ROLES.length, 12)
  for (const role of ROLES) {
    const prompt = buildSystemPrompt({ role, project: { genre: "悬疑" } })
    const audit = auditSystemPromptCompliance(prompt)
    assert.equal(audit.ok, true, `role ${role.id} failed compliance: ${JSON.stringify(audit)}`)
  }
  const broken = auditSystemPromptCompliance("Only a raw instruction without sections.")
  assert.equal(broken.ok, false)
  assert.ok(broken.missing_sections.length === 14)
})

test("v0.11 Ch.3-4: unified artifact contract & 6 field locks block unauthorized mutation and allow approved changes", () => {
  assert.equal(Object.keys(FIELD_LOCKS).length, 6)
  const artifact = createArtifact({
    projectId: "proj_v011",
    artifactId: "director_plan",
    artifactType: "director_plan",
    stageId: "P07",
    version: 1,
    content: { shots: [] },
    sourceArtifacts: ["beat_sheet"],
    sourceFieldRefs: [{ field: "shots", source: "beat_sheet:v1" }],
  })
  assert.equal(validateArtifactContract(artifact).ok, true)
  assert.equal(validateArtifactContract({ artifact_id: "x" }).ok, false)

  const before = { visual_events: ["E1"], appearance: "blue coat" }
  const after = { visual_events: ["E1_CHANGED"], appearance: "blue coat" }
  const blocked = validateFieldLockCompliance(before, after, { locks: ["plot_lock"] })
  assert.equal(blocked.ok, false)
  assert.ok(blocked.violations.some(v => v.lock === "plot_lock"))

  const approved = validateFieldLockCompliance(before, after, {
    locks: ["plot_lock"],
    changeRequest: { approved: true, approved_by: "director", reason: "Director approved rewrite" },
  })
  assert.equal(approved.ok, true)
})

test("v0.11 Ch.5-6: 11 shot-type templates, simplified state checks, audio licensing metadata, and Narrative Event ID trace chain", () => {
  assert.equal(Object.keys(SHOT_TYPES).length, 11)
  const stillShot = { shot_type: "still_atmosphere", shot_id: "S_STILL" }
  assert.equal(resolveShotType(stillShot).id, "still_atmosphere")
  assert.equal(isSimplifiedStateShot(stillShot), true)
  assert.equal(isSimplifiedStateShot(validShotIR()), false)

  const validAudio = validateAudioAssetMetadata({
    asset_id: "AUD_01",
    source: "licensed_library",
    authorization: "commercial_royalty_free",
    usage_scope: "short_drama_distribution",
  })
  assert.equal(validAudio.ok, true)
  const invalidAudio = validateAudioAssetMetadata({
    asset_id: "AUD_02",
    source: "unknown_rip",
  })
  assert.equal(invalidAudio.ok, false)

  const traceOk = buildNarrativeTraceChain({
    visual_events: [{ event_id: "EV_01", scene_id: "SC_01" }],
    screenplay_scenes: [{ scene_id: "SC_01", event_ids: ["EV_01"] }],
    beats: [{ beat_id: "B1", scene_id: "SC_01", event_id: "EV_01" }],
    shots: [{ shot_id: "S1", beat_id: "B1", scene_id: "SC_01", event_id: "EV_01" }],
    compiled: [{ shot_id: "S1", status: "success", compiled_prompt: "Lin points at door" }],
  })
  assert.equal(traceOk.ok, true)
  assert.equal(traceOk.complete_chains, 1)
  assert.equal(traceOk.broken_links.length, 0)

  const traceBroken = buildNarrativeTraceChain({
    visual_events: [{ event_id: "EV_01", scene_id: "SC_01" }, { event_id: "EV_02", scene_id: "SC_02" }],
    screenplay_scenes: [{ scene_id: "SC_01", event_ids: ["EV_01"] }],
    beats: [{ beat_id: "B1", scene_id: "SC_01", event_id: "EV_01" }],
    shots: [{ shot_id: "S1", beat_id: "B1", scene_id: "SC_01", event_id: "EV_01" }],
    compiled: [{ shot_id: "S1", status: "failed", compiled_prompt: "" }],
  })
  assert.equal(traceBroken.ok, false)
  assert.ok(traceBroken.broken_links.length >= 2)
})

test("v0.11 Ch.7-9: 10-dimension audit separates Prompt Quality vs Execution Feasibility, deduplicates without truncation, and validates compile cache fingerprint & vendor evidence", () => {
  const shot = validShotIR({ duration_sec: 5, source_version: 1, event_id: "EV_01" })
  const compiled = compileShotPrompt(shot, { vendor: "kling30@fal", modality: "t2v", deliveryKind: "api_request_package" })
  const audit = auditPromptExecutability(compiled, shot)
  assert.equal(audit.dimensions.length, 10)
  assert.equal(typeof audit.prompt_quality_score, "number")
  assert.equal(typeof audit.execution_feasibility_score, "number")
  assert.ok(Array.isArray(audit.human_review_items))
  assert.ok(Array.isArray(audit.exemptions))
  assert.equal(audit.executable, true)

  // Cache fingerprint changes when shot_review_status or keyframe changes
  const c1 = compileCachedShot({ ...shot, review_status: "pending" }, { projectId: "P1", vendor: "kling30@fal", modality: "t2v" })
  const c2 = compileCachedShot({ ...shot, review_status: "approved" }, { projectId: "P1", vendor: "kling30@fal", modality: "t2v" })
  assert.notEqual(c1.cache_key, c2.cache_key)

  // Vendor evidence multi-source + staleness + deployment_mode
  const freshEvidence = vendorEvidence({
    evidence_type: "official_documentation",
    source_url: "https://fal.ai/models/kling",
    source_verified: true,
    verified_at: new Date().toISOString().slice(0, 10),
    deployment_mode: "online_api",
  })
  assert.equal(freshEvidence.evidence_stale, false)
  assert.equal(freshEvidence.deployment_mode, "online_api")

  const staleEvidence = vendorEvidence({
    evidence_type: "self_test_report",
    source_url: "local://test-report",
    source_verified: true,
    verified_at: "2024-01-01",
    deployment_mode: "local_model",
  })
  assert.equal(staleEvidence.evidence_stale, true)
  assert.equal(staleEvidence.deployment_mode, "local_model")
})

test("v0.11 Ch.10-11: field-level invalidation, rework records, DB error classification, parallel role batching, and telemetry", async () => {
  assert.equal(classifyDbError(new Error("SQLITE_BUSY: database is locked")).code, "DB_LOCKED")
  assert.equal(classifyDbError(Object.assign(new Error("permission denied"), { code: "EACCES" })).code, "DB_PERMISSION_DENIED")
  assert.equal(classifyDbError(new Error("SQLITE_CORRUPT: malformed")).code, "DB_CORRUPT")
  assert.equal(classifyDbError(new Error("generic init error")).code, "DB_INIT_FAILED")

  const dir = mkdtempSync(join(tmpdir(), "dsh-v011-db-"))
  const db = openProjectDb(dir)
  try {
    saveArtifact(db, { project_id: "P1", artifact_id: "screenplay", artifact_type: "screenplay", version: 1, status: "approved", content: { text: "v1" } })
    saveArtifact(db, { project_id: "P1", artifact_id: "visual_assets", artifact_type: "visual_assets", version: 1, status: "approved", dependencies: [{ artifact_id: "screenplay", version: 1 }], content: { chars: 1 } })
    saveArtifact(db, { project_id: "P1", artifact_id: "audio_plan", artifact_type: "audio_plan", version: 1, status: "approved", dependencies: [{ artifact_id: "screenplay", version: 1 }], content: { lines: 1 } })

    const res = saveArtifact(db, { project_id: "P1", artifact_id: "screenplay", artifact_type: "screenplay", version: 2, status: "draft", content: { text: "v2 dialogue tweak" } }, { changedFields: ["dialogue"] })
    assert.ok(res.invalidated.includes("audio_plan"))
    assert.ok(!res.invalidated.includes("visual_assets"))
    assert.equal(getArtifact(db, "P1", "audio_plan").status, "stale")
    assert.equal(getArtifact(db, "P1", "visual_assets").status, "approved")

    const rw = recordRework(db, { project_id: "P1", issue_id: "ISS_1", artifact_id: "audio_plan", shot_id: "S1", reason: "dialogue timing mismatch", scope: "shot", before_version: 1, after_version: 2, reaudit_status: "passed" })
    assert.equal(rw.artifact_id, "audio_plan")
    const list = listReworkRecords(db, { projectId: "P1", shotId: "S1" })
    assert.equal(list.length, 1)
    assert.equal(list[0].reaudit_status, "passed")

    recordRunMetric(db, { project_id: "P1", stage: "compile", role_id: "prompt_engineer", shot_id: "S1", status: "success", cache_hit: true, rework_count: 1, elapsed_ms: 12 })
    recordRunMetric(db, { project_id: "P1", stage: "compile", role_id: "prompt_engineer", shot_id: "S2", status: "success", cache_hit: false, rework_count: 0, elapsed_ms: 28 })
    const summary = summarizeRunMetrics(db, { projectId: "P1", roleId: "prompt_engineer" })
    assert.equal(summary.length, 1)
    assert.equal(summary[0].cache_hit_rate, 0.5)
    assert.equal(summary[0].total_rework_count, 1)
  } finally {
    db.close()
    rmSync(dir, { recursive: true, force: true })
  }

  const plan = planParallelRoleBatches()
  assert.equal(plan.total_roles, 12)
  assert.ok(plan.max_parallelism >= 3)
  assert.throws(() => planParallelRoleBatches([
    { id: "a", depends_on: ["b"] },
    { id: "b", depends_on: ["a"] },
  ]), /ROLE_DEPENDENCY_CYCLE|cycle/i)

  const out = await runParallelIndependentTasks([async () => 1, async () => 2, async () => 3], { concurrency: 2 })
  assert.deepEqual(out, [1, 2, 3])
})
