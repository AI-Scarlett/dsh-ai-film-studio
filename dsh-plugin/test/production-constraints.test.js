import test from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, readFile, rm } from "node:fs/promises"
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

test("production rules scan wardrobe references, physical action, state resets and weather mismatch as evidence candidates", () => {
  const text = "林晚穿着那件洗得发白的雨衣。她接过钱在袖口上蹭了蹭。下一秒衣服干爽如新，窗外仍是倾盆大雨，地面干燥。"
  const findings = detectDeterministicFindings({ stage: "screenplay", text, context: { characters: [] } })
  const categories = new Set(findings.map((item) => item.category))
  assert.ok(categories.has("wardrobe_reference"))
  assert.ok(categories.has("action_object_affordance"))
  assert.ok(categories.has("state_reset"))
  assert.ok(categories.has("weather_environment"))
  for (const finding of findings) assert.ok(text.includes(finding.evidence), "every rule finding has a verbatim evidence excerpt")
})

test("defense one blocks illegal material and environment combinations without flagging legal fabric wear", () => {
  const illegal = "她穿着那件洗得发白的塑料雨衣。密闭室内，衣角狂飘。暴雨中她站在室外，衣服干爽。"
  const findings = detectDeterministicFindings({ stage: "screenplay", text: illegal, context: { characters: [] } })
  assert.equal(findings.filter((item) => item.severity === "blocker").length >= 3, true)
  assert.ok(findings.some((item) => item.category === "material_state" && illegal.includes(item.evidence)))
  const legal = detectDeterministicFindings({ stage: "screenplay", text: "旧棉外套洗得发白，袖口起球。", context: { characters: [] } })
  assert.equal(legal.some((item) => item.category === "material_state"), false)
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
      { category: "action_object_affordance", severity: "review", claim: "检查擦拭后状态", evidence: "她接过钱在袖口上蹭了蹭。", suggestion: "说明动作意图并跟踪袖口状态" },
      { category: "other", severity: "blocker", claim: "无证据的编造发现", evidence: "文本中不存在", suggestion: "no-op" },
    ] }) },
  })
  assert.equal(valid.model_checked, true)
  assert.equal(valid.findings.filter((item) => item.source === "rule+model").length, 1)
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
  assert.ok(result.findings.some((item) => item.category === "action_object_affordance"))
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
