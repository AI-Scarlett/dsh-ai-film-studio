import { removeTempDir as rm } from "./helpers/temp-cleanup.mjs"
import test from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, readFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  CONSTRAINT_STAGES,
  ProductionAuditStore,
  auditProductionArtifact,
  detectDeterministicFindings,
} from "../src/production-constraints.mjs"

const knownContext = {
  characters: [{ name: "林晚", costume: "洗得发白的雨衣" }],
  costumes: [{ costume_id: "COSTUME_01", character_id: "林晚", description: "洗得发白的雨衣" }],
  world_defaults: { ethnicity: "东亚裔", cultural_style: "现代都市" },
}

test("explicit costume, prop and environment state tables detect transitions with evidence", () => {
  const shots = [
    { shot_id: "S1", scene_id: "LOC1", action: "林晚推门进入，钥匙仍在右手", start_state: { costume_state: { 林晚: { condition: "干燥" } }, props: { KEY1: { holder: "林晚", hand: "右手", condition: "完好" } } }, end_state: { costume_state: { 林晚: { condition: "干燥" } }, props: { KEY1: { holder: "林晚", hand: "右手", condition: "完好" } } } },
    { shot_id: "S2", scene_id: "LOC1", action: "林晚把钥匙摔碎，外套湿透", start_state: { costume_state: { 林晚: { condition: "湿透" } }, props: { KEY1: { holder: "林晚", hand: "右手", condition: "完好" } } }, end_state: { costume_state: { 林晚: { condition: "湿透" } }, props: { KEY1: { holder: "地面", condition: "破碎" } } } },
  ]
  const findings = detectDeterministicFindings({ stage: "continuity", text: { shots }, context: { costume_locks: [{ costume_id: "C1", character_id: "林晚", condition: "干燥" }], prop_locks: [{ prop_id: "KEY1", name: "钥匙", state: "完好" }], environment_locks: [{ scene_id: "LOC1", weather_medium: "室内无雨" }] } })
  assert.ok(findings.some((item) => item.category === "costume_lock"))
  assert.ok(findings.some((item) => item.category === "prop_lock"))
  assert.ok(findings.every((item) => item.evidence))
  const environment = detectDeterministicFindings({ stage: "continuity", text: { shots: [{ shot_id: "S1", scene_id: "LOC1", action: "林晚推门", start_state: { environment: { weather_medium: "暴雨" } }, end_state: { environment: { weather_medium: "暴雨" } } }] }, context: { environment_locks: [{ scene_id: "LOC1", weather_medium: "室内无雨" }] } })
  assert.ok(environment.some((item) => item.category === "environment_lock" && item.severity === "blocker"))
})

test("narrow example-specific tripwires are removed in favor of declared state locks", () => {
  const legacyExamples = detectDeterministicFindings({ stage: "screenplay", text: "她接过钱在袖口上蹭了蹭。透明玻璃杯掉漆。", context: {} })
  assert.equal(legacyExamples.some((item) => ["action_object_affordance", "material_state"].includes(item.category)), false)
  const locked = detectDeterministicFindings({ stage: "continuity", text: { shots: [{ shot_id: "S1", action: "她把透明玻璃杯摔碎", start_state: { props: { P1: { state: "完好" } } }, end_state: { props: { P1: { state: "碎裂" } } } }] }, context: { prop_locks: [{ prop_id: "P1", name: "透明玻璃杯", state: "完整" }] } })
  assert.ok(locked.some((item) => item.category === "prop_lock"))
})

test("defense one flags literary and overlong dialogue lines", () => {
  const text = "林晚：[对白] 你竟然把这件事说得宛如不可理喻，我实在不禁要问你究竟想怎样。"
  const findings = detectDeterministicFindings({ stage: "screenplay", text, context: { characters: [] } })
  assert.ok(findings.some((item) => item.category === "dialogue_diction" && item.severity === "blocker"))
  assert.ok(findings.some((item) => item.category === "dialogue_length"))
  const spoken = detectDeterministicFindings({ stage: "screenplay", text: "林晚：[对白] 欠条在这。", context: { characters: [] } })
  assert.equal(spoken.some((item) => item.category === "dialogue_diction" || item.category === "dialogue_length"), false)
})

test("known wardrobe evidence suppresses only the unresolved-reference candidate", () => {
  const findings = detectDeterministicFindings({
    stage: "screenplay",
    text: "林晚穿着那件洗得发白的雨衣等车。",
    context: knownContext,
  })
  assert.equal(findings.some((item) => item.category === "wardrobe_reference"), false)
})

test("audit accepts only exact model evidence and degrades to explicit partial status on model failure", async () => {
  const text = "她接过钱在袖口上蹭了蹭。"
  const valid = await auditProductionArtifact({
    stage: "screenplay",
    text,
    bridge: { current: () => ({ provider: "p", model: "m" }), completeJson: async () => ({ summary: "检查完毕", findings: [
      { category: "state_continuity", severity: "review", claim: "需核对状态更新", evidence: "她接过钱在袖口上蹭了蹭。", suggestion: "关联相应服装和道具状态锁" },
      { category: "other", severity: "blocker", claim: "无证据的编造发现", evidence: "文本中不存在", suggestion: "no-op" },
    ] }) },
  })
  assert.equal(valid.model_checked, true)
  assert.equal(valid.findings.filter((item) => item.source === "model" || item.source === "rule+model").length, 1)
  assert.equal(valid.findings[0].evidence, text)

  const partial = await auditProductionArtifact({
    stage: "screenplay",
    text,
    bridge: { current: () => ({ provider: "p", model: "m" }), completeJson: async () => { throw Object.assign(new Error("offline"), { code: "LLM_FAILED" }) } },
  })
  assert.equal(partial.status, "partial")
  assert.equal(partial.model_checked, false)
  assert.equal(partial.errors.length, 1)
})

test("unconfigured audit explicitly reports deterministic-only status", async () => {
  const result = await auditProductionArtifact({ stage: "screenplay", text: "她接过钱在袖口上蹭了蹭。" })
  assert.equal(result.model_checked, false)
  assert.equal(result.status, "partial")
  assert.equal(result.model_checked, false)
  assert.ok(result.errors.includes("LLM_UNAVAILABLE"))
  assert.equal(result.findings.some((item) => item.category === "action_object_affordance"), false)
})

test("audit history is bounded, deduplicated by fingerprint and persists in a disposable directory", async () => {
  const dir = await mkdtemp(join(tmpdir(), "film-audit-store-"))
  try {
    const store = await new ProductionAuditStore({ dataDir: dir }).open()
    const fingerprint = ProductionAuditStore.fingerprint("screenplay", "雨衣")
    const first = await store.save({ projectId: "project_1", fingerprint, audit: { version: 1, stage: "screenplay", findings: [] } })
    const replacement = await store.save({ projectId: "project_1", fingerprint, audit: { version: 1, stage: "screenplay", findings: [{ id: "x" }] } })
    assert.equal(first.id, replacement.id)
    assert.equal(store.list("project_1").length, 1)
    const reloaded = await new ProductionAuditStore({ dataDir: dir }).open()
    assert.equal(reloaded.list("project_1")[0].findings[0].id, "x")
    const decided = await reloaded.decide({ projectId: "project_1", auditId: replacement.id, findingId: "x", state: "intentional", note: "导演有意设计" })
    assert.equal(decided.decisions.x.state, "intentional")
    assert.equal((await new ProductionAuditStore({ dataDir: dir }).open()).list("project_1")[0].decisions.x.note, "导演有意设计")
    const refreshed = await reloaded.save({ projectId: "project_1", fingerprint, audit: { version: 1, stage: "screenplay", findings: [{ id: "x" }] } })
    assert.equal(refreshed.id, replacement.id)
    assert.equal(reloaded.list("project_1")[0].decisions.x.state, "intentional")
    const persisted = JSON.parse(await readFile(join(dir, "audits.json"), "utf8"))
    assert.equal(persisted.version, 1)
    assert.ok(CONSTRAINT_STAGES.includes("continuity"))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
