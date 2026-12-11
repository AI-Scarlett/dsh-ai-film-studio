import test from "node:test"
import assert from "node:assert/strict"
import { createArtifact } from "../src/artifact-contracts.mjs"
import { evaluateDeliveryGate, markDraftFilename } from "../src/delivery-gate.mjs"
import { loadRules, normalizeKnownAssets, normalizeShots, resolveAxes } from "../src/storyboard/engine.mjs"
import { vendorCapabilities } from "../src/storyboard/vendor-capabilities.mjs"
import { compileShotPrompt } from "../src/storyboard/video-prompt-compiler.mjs"

const rules = loadRules()

test("artifact envelope is typed and exposes versioned production state", () => {
  const artifact = createArtifact({ artifactId: "ART1", artifactType: "story_bible", projectId: "p1", content: { logline: "A" } })
  assert.equal(artifact.artifact_id, "ART1")
  assert.equal(artifact.artifact_type, "story_bible")
  assert.equal(artifact.status, "draft")
  assert.deepEqual(artifact.input_completeness.missing, [])
})

test("vendor capabilities describe six new modes without guessing unsupported features", () => {
  const capabilities = vendorCapabilities()
  const kling = capabilities.find((item) => item.vendor_id === "kling")
  assert.ok(kling.supported_modalities.includes("ref_video"))
  assert.ok(kling.supported_modalities.includes("start_end"))
  assert.ok(kling.supported_modalities.includes("multi_ref"))
  assert.equal(capabilities.find((item) => item.vendor_id === "sora").supports_multi_shot, true)
  assert.equal(capabilities.find((item) => item.vendor_id === "unknown"), undefined)
})

test("compiler preserves purity, asset IDs, vendor negatives and refuses unsupported modality", () => {
  const shot = { shot_id: "S1", duration_sec: 4, scene_id: "SCENE_01", character_ids: ["CHAR_1"], action: "推门；停步", expression: "眉头收紧", start_state: "门外", end_state: "门内" }
  const compiled = compileShotPrompt(shot, { vendor: "hailuo", modality: "t2v" })
  assert.equal(compiled.status, "success")
  assert.match(compiled.compiled_prompt, /@SCENE_01/)
  assert.match(compiled.compiled_prompt, /无字幕/)
  assert.match(compiled.negative_prompt, /模糊/)
  const overDuration = compileShotPrompt({ ...shot, duration_sec: 7 }, { vendor: "hailuo", modality: "t2v" })
  assert.equal(overDuration.status, "failed")
  assert.equal(overDuration.compiled_prompt, "")
  assert.equal(overDuration.compiled_parameters.duration_sec, undefined)
  assert.match(overDuration.errors.join(" "), /超限.*1秒/)
  assert.ok(overDuration.remedies.includes("拆成两镜"))
  const unsupported = compileShotPrompt(shot, { vendor: "hailuo", modality: "multi_shot" })
  assert.equal(unsupported.status, "failed")
  assert.match(unsupported.errors.join(" "), /不支持模态/)
})

test("delivery gate blocks empty prompts and names preview files explicitly", () => {
  const gate = evaluateDeliveryGate({ project_id: "p1", shots: [{ shot_id: "S1", prompts: {} }] }, [])
  assert.equal(gate.status, "blocked")
  assert.equal(gate.pack_kind, "draft_preview")
  assert.ok(gate.hard_failures.some((item) => item.includes("空提示词")))
  assert.equal(markDraftFilename("production-pack.json", gate), "production-pack.DRAFT.json")
})

test("known assets report overflow instead of silently discarding entities", () => {
  const known = normalizeKnownAssets({ characters: Array.from({ length: 33 }, (_, i) => `C${i}`) })
  assert.equal(known.characters.length, 30)
  assert.equal(known.overflow[0].extra, 3)
  assert.deepEqual(known.overflow[0].names, ["C30", "C31", "C32"])
})

test("shot normalization applies vendor-specific negatives and modality slots", () => {
  const axes = resolveAxes(rules, {
    vendors: ["hailuo", "sora"],
    modalities: ["t2v", "ref_video", "start_end", "multi_ref", "multi_shot"],
  })
  assert.ok(axes.modalities.includes("ref_video"))
  assert.ok(axes.modalities.includes("start_end"))
  assert.equal(axes.vendors.length, 2)
})
