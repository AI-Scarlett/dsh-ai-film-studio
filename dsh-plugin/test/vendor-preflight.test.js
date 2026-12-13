import { removeTempDir as rm } from "./helpers/temp-cleanup.mjs"
import test from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { validShotIR } from "./fixtures/shot-ir.mjs"
import { compileShot } from "../src/storyboard/model-compiler.mjs"
import { mapVendorRequest, preflight, validateVendorProfile } from "../src/storyboard/vendor-preflight.mjs"
import { capabilityFor, vendorCapabilities } from "../src/storyboard/vendor-capabilities.mjs"

test("the same Shot IR compiles with verified HappyWan, H3 and Kling request profiles", async () => {
  const dir = await mkdtemp(join(tmpdir(), "film-vendor-preflight-"))
  const first = join(dir, "first.png")
  const last = join(dir, "last.png")
  try {
    await Promise.all([writeFile(first, "image"), writeFile(last, "image")])
    const sha = "a".repeat(64)
    const shot = validShotIR({
      duration_sec: 8,
      first_frame_image: { file: first, sha256: sha, review_status: "approved", version: 1, bytes: 5 },
      last_frame_image: { file: last, sha256: sha, review_status: "approved", version: 1, bytes: 5 },
    })
    const compiled = [
      compileShot(shot, { vendor: "happywan@replicate", modality: "start_end" }),
      compileShot(shot, { vendor: "minimax-h3@api", modality: "start_end", deliveryKind: "prompt_text" }),
      compileShot(shot, { vendor: "kling30@fal", modality: "t2v" }),
    ]
    assert.ok(compiled.every((item) => item.status === "success" && item.preflight.ok))
    assert.match(compiled[1].compiled_prompt, /subject_definitions:/)
    assert.doesNotMatch(compiled[2].compiled_prompt, /subject_definitions:/)
    assert.notEqual(compiled[1].compiled_prompt, compiled[2].compiled_prompt)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test("vendor preflight validates complete profiles, source verification and exact request field names", () => {
  const profiles = vendorCapabilities()
  const h3 = capabilityFor("minimax-h3@api")
  assert.deepEqual(validateVendorProfile(h3), [])
  assert.ok(validateVendorProfile({ ...h3, prompt_limits: { ...h3.prompt_limits, start_end: undefined } }).some((error) => error.includes("prompt_limits.start_end")))

  const happywan = profiles.find((item) => item.id === "happywan@replicate")
  const valid = preflight(happywan, { mode: "t2v", duration_sec: 4, resolution: "480p", aspect_ratio: "9:16", prompt: "A person opens a door." })
  assert.equal(valid.ok, true, valid.errors.join("; "))
  assert.ok(preflight(happywan, { mode: "t2v", duration_sec: 4, resolution: "480p", aspect_ratio: "9:16", prompt: "test", negative_prompt: "text" }).errors.some((error) => error.includes("negative_prompt is not supported")))
  assert.equal(mapVendorRequest(h3, { duration_sec: 8, prompt: "A person looks up." }).duration, 8)

  const unverified = profiles.find((item) => item.source_verified !== true)
  assert.ok(preflight(unverified, { mode: unverified.modes[0], duration_sec: 5, resolution: unverified.resolutions[0], aspect_ratio: unverified.aspect_ratios[0], prompt: "test" }).errors.some((error) => error.includes("has not been verified")))
})

test("registered frame text is preserved without injecting a contradictory no-text rule", () => {
  assert.equal(compileShot(validShotIR({text_in_frame:"EXIT 12"}), { vendor: "happywan@replicate" }).status,"failed")
  const result = compileShot(validShotIR({ text_in_frame: "EXIT 12", text_delivery: "post", prompt: "show the registered sign" }), { vendor: "happywan@replicate", modality: "t2v" })
  assert.equal(result.status, "success", result.errors.join("; "))
  assert.doesNotMatch(result.compiled_prompt, /EXIT 12/u)
  assert.equal(result.text_overlay.text,"EXIT 12")
  assert.match(result.compiled_prompt, /no (extra )?subtitles|无字幕/iu)
})
