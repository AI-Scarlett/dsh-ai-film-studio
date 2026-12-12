import test, { after } from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { validShotIR } from "./fixtures/shot-ir.mjs"
import { compileShot } from "../src/storyboard/model-compiler.mjs"
import { preflight } from "../src/storyboard/vendor-preflight.mjs"
import { capabilityFor } from "../src/storyboard/vendor-capabilities.mjs"

const frameDir = await mkdtemp(join(tmpdir(), "film-negative-cases-"))
const firstFrame = join(frameDir, "first.png")
const lastFrame = join(frameDir, "last.png")
const referenceImage = join(frameDir, "reference.png")
await Promise.all([firstFrame, lastFrame, referenceImage].map((path) => writeFile(path, "test image")))
after(() => rm(frameDir, { recursive: true, force: true }))

function fails(result, pattern) {
  assert.equal(result.status, "failed", JSON.stringify(result))
  assert.ok(result.errors.some((error) => pattern.test(error)), result.errors.join("; "))
}

test("a 420-second one-shot request is rejected by the profile duration limit", () => {
  fails(compileShot(validShotIR({ duration_sec: 420 }), { vendor: "happywan@replicate" }), /duration|420/u)
})

test("an H3 prompt over 7000 characters is rejected without truncation", () => {
  const shot = validShotIR({
    duration_sec: 8,
    image_description: "剧场背景细节".repeat(1800),
    first_frame_image: { file: firstFrame },
    last_frame_image: { file: lastFrame },
  })
  fails(compileShot(shot, { vendor: "minimax-h3@api", modality: "start_end" }), /prompt length .* > 7000/u)
})

test("legacy @R reference ids are rejected", () => {
  fails(compileShot(validShotIR({ image_description: "Use the source @R12 image." }), { vendor: "happywan@replicate" }), /@Rxx|legacy @R/u)
})

test("a five-view sheet cannot be passed as one reference image", () => {
  const shot = validShotIR({
    reference_images: [{ asset_id: "sheet-1", role: "identity_face", asset_type: "multiview", file: referenceImage, format: "png", size_mb: 0.01, width: 1024, height: 1024 }],
    subjects: [{ ...validShotIR().subjects[0], reference_ids: ["sheet-1"] }],
  })
  fails(compileShot(shot, { vendor: "happywan@replicate", modality: "i2v" }), /setting sheet/u)
})

test("missing start and end state locks stop the Shot IR", () => {
  const result = compileShot(validShotIR({ start_state: "", end_state: "待定" }), { vendor: "happywan@replicate" })
  fails(result, /start_state|end_state/u)
})

test("a split-screen instruction is rejected inside a single shot", () => {
  fails(compileShot(validShotIR({ action: "人物分屏展示", actions: ["人物分屏展示"] }), { vendor: "happywan@replicate" }), /transition|分屏/u)
})

test("a montage instruction is rejected inside a single shot", () => {
  fails(compileShot(validShotIR({ action: "蒙太奇展示四段回忆", actions: ["蒙太奇展示四段回忆"] }), { vendor: "happywan@replicate" }), /transition|蒙太奇/u)
})

test("registered on-screen text cannot conflict with an explicit no-subtitle instruction", () => {
  fails(compileShot(validShotIR({ text_in_frame: "SALE", prompt: "No subtitles, show SALE." }), { vendor: "happywan@replicate" }), /text_in_frame conflicts/u)
})

test("off-screen dialogue requires its speaker in the declared subjects", () => {
  fails(compileShot(validShotIR({ dialogue: "Stop!", dialogue_speaker: "Off-screen narrator" }), { vendor: "happywan@replicate" }), /dialogue speaker/u)
})

test("a four-second Luma frame request is outside the 5/10-second enum", () => {
  const profile = capabilityFor("luma-ray32@agents")
  const result = preflight(profile, {
    mode: "start_end", duration_sec: 4, resolution: "720p", aspect_ratio: "16:9", prompt: "A person looks up.",
    first_frame_image: { file: firstFrame }, last_frame_image: { file: lastFrame },
  })
  assert.ok(result.errors.some((error) => /duration_sec 4 is not in 5,10/u.test(error)), result.errors.join("; "))
})

test("H3 start/end mode rejects boundary-frame mode mixed with reference images", () => {
  const shot = validShotIR({
    duration_sec: 8,
    first_frame_image: { file: firstFrame },
    last_frame_image: { file: lastFrame },
    boundary_frames: { start: "a person stands", end: "a person sits" },
    reference_images: [{ asset_id: "identity", role: "identity_face", asset_type: "reference_image", file: referenceImage, format: "png", size_mb: 0.01, width: 1024, height: 1024 }],
    subjects: [{ ...validShotIR().subjects[0], reference_ids: ["identity"] }],
  })
  fails(compileShot(shot, { vendor: "minimax-h3@api", modality: "start_end" }), /mutually exclusive fields/u)
})
