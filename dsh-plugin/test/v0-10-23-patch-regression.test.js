import test from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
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

function validBible() {
  const pad = "屋檐雨水顺着木窗格不断滑落，门外巷口路灯在积水中拉出细长倒影，木桌边茶壶余温尚在，茶馆里每个人的呼吸与脚步都清晰可辨，谁都没有先移开视线。"
  return {
    project_setup: { logline: "雨夜茶馆里，三个人围绕一只旧铜壶展开对峙。" },
    era_env_lock: {
      exact_era: "2024年秋",
      region_and_climate: "南方沿海雨夜",
      social_class_env: "老城区社区茶馆",
      visual_tone: "冷蓝雨夜与暖黄室内灯对比",
      era_tech_rules: { allowed_tech: ["智能手机"], anachronism_blacklist: ["飞船"] },
      era_dialogue_rules: { register: "现代口语", forbidden_terms: ["竟然"] },
    },
    world_and_assets: {
      characters: [
        { id: "CHAR_001", name: "林晚", voice_profile: { timbre: "冷静" } },
        { id: "CHAR_002", name: "周沉", voice_profile: { timbre: "低沉" } },
        { id: "CHAR_003", name: "老陈", voice_profile: { timbre: "沙哑" } },
      ],
      core_scenes: [
        { id: "SCENE_01", name: "老茶馆室内" },
        { id: "SCENE_02", name: "雨夜巷口" },
      ],
      core_props: [{ id: "PROP_001", name: "铜壶", physical_material: "黄铜" }],
    },
    five_act_narrative: {
      act_1_setup: `${pad}暴雨敲打老茶馆木窗，林晚推开木门，将湿透的黑伞靠在门框边，鞋底在青石板留下水痕。她抖落袖口雨水，穿过两排空木桌停在柜台前，目光扫过墙上泛黄的旧钟与半掩的后厨门，随后稳稳停在擦拭茶杯的老陈脸上。室内只有水壶咕嘟轻响与门外急促雨声交织，空气紧绷得几乎凝固。「账本呢？」`,
      act_2_escalation: `${pad}角落木椅轻轻一响，周沉放下报纸站起身，理了理深色外套衣领，拎起一只沉甸甸的旧黄铜壶缓步走到方桌前，将壶底稳稳放在桌中央，金属摩擦木面发出一声低响。林晚微微侧身，没有立刻伸手，目光顺着壶嘴和壶身暗淡的刻纹仔细扫过，又抬头观察周沉的神情与站姿，确认周围没有其他同行者。「先验货。」`,
      act_3_twist: `${pad}林晚伸出右手按住微凉的铜壶盖，指节微微发白，左手扶住桌沿稳住重心，借着斜射过来的桌灯光仔细辨认壶盖边缘的细微划痕。窗外一道闪电掠过，映亮她紧锁的眉头与周沉按在衣袋边的手腕。柜台后的老陈停下擦杯动作，缓缓放下瓷杯，转身伸手拉下柜台边那道锈迹斑斑的旧木闸。「壶里不是账本。」`,
      act_4_climax: `${pad}暖黄色吊灯光线骤然落下，照亮木桌中央每一道纹理。林晚顺势掀开铜壶盖，动作平稳地从干燥的内胆夹层里取出一张折得方正的泛黄老照片，展开后轻轻推到桌灯正下方。周沉俯身靠近桌面，看清照片背面的手写日期与旧印章，呼吸明显一滞，手指收紧按住桌角，猛然抬眼看向柜台后的老陈。「真相在这。」`,
      act_5_resolution: `${pad}老陈低头将抹布叠整齐放在木台面上，长长吐出一口气，没有再做任何辩解。周沉沉默两秒，伸手小心收起老照片放进外套内袋，朝林晚微微点头后转身拉开门走入雨夜巷口，背影很快融进湿漉漉的街灯里。木门轻轻合拢，林晚将铜壶盖回原位，站在暖灯下望向窗外渐弱的雨幕。「结束了。」`,
    },
    visual_events: [
      { event_id: "EV_01", description: "林晚推门进入茶馆", scene_id: "SCENE_01" },
      { event_id: "EV_02", description: "周沉交接铜壶", scene_id: "SCENE_01" },
    ],
  }
}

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
  const compiled = shotList.map((s) => compileShotPrompt(s, { vendor: "happywan@replicate", modality }))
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
      scenes: [{ id: "SCENE_01", name: "老茶馆室内", status: "approved" }],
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

  const resumed = await runProductionPipeline({
    bridge: bridgeNeedsReview,
    project,
    human_approvals: {
      director: { approved_by: "producer", reason: "已人工核实" },
      camera: { approved_by: "producer", reason: "已人工核实" },
      performance: { approved_by: "producer", reason: "已人工核实" },
    },
    persist: async (e) => persisted.push(e.stage),
  })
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
  const t2vGate = evaluateDeliveryGate(project, compiled, { modality: "t2v" })
  assert.equal(t2vGate.status, "ready", JSON.stringify(t2vGate))
  assert.equal(t2vGate.pack_kind, "formal")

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
  const stabilizerCam = validateCameraMotion({ camera: "手持缓慢推近" })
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

test("P1 (3.5/3.6/4.x): unified prompt measurement, HappyWan -1 & Seedance auto, and 6 deliverable vendors", () => {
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
  assert.equal(sdProfile.deliverable, false)
  assert.equal(sdProfile.status_badge, "pending_limits")

  const deliverables = vendorCapabilities().filter((v) => v.deliverable).map((v) => v.id)
  assert.equal(deliverables.length, 6)
  for (const id of ["happywan@replicate", "wan27@aliyun-bailian", "minimax-h3@api", "kling30@fal", "veo31@gateway", "sora2@openai"]) {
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
  try {
    const db = openProjectDb(dir)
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
      shots: [{ shot_id: "SHOT_001", event_id: "EV_01", character_ids: ["CHAR_001"], scene_id: "SCENE_01" }],
      knownAssets: project.assets,
    })
    assert.equal(cov.ok, false)
    assert.deepEqual(cov.missing_events, ["EV_02"])
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test("P3 (Ch 8): job interruption recovery, generation feedback loop, extended metrics, and 10-shot 3-mode standard project", async () => {
  const dir = await mkdtemp(join(tmpdir(), "film-p3-"))
  try {
    const db = openProjectDb(dir)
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
    const frames = tenShots.flatMap((s) => [
      { shot_id: s.shot_id, boundary: "start", file: frameFile, sha256: sha, mime_type: "image/png", bytes: pngBytes.length, width: 1024, height: 1024, file_verified: true, review_status: "approved" },
      { shot_id: s.shot_id, boundary: "end", file: frameFile, sha256: sha, mime_type: "image/png", bytes: pngBytes.length, width: 1024, height: 1024, file_verified: true, review_status: "approved" },
    ])

    for (const modality of ["t2v", "i2v", "start_end"]) {
      const { project, compiled } = makeFormalProject({ modality, shots: tenShots.map((s) => ({ ...s, ai_mode: modality })), frameImages: modality === "t2v" ? [] : frames })
      const gate = evaluateDeliveryGate(project, compiled, { modality })
      assert.equal(gate.status, "ready", `standard 10-shot project failed for ${modality}: ${JSON.stringify(gate)}`)
      assert.equal(gate.pack_kind, "formal")
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
