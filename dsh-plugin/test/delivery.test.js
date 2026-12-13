import { removeTempDir as rm } from "./helpers/temp-cleanup.mjs"
import test from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, writeFile, mkdir } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { openProjectDb } from "../src/project-db.mjs"
import { compileShot } from "../src/storyboard/model-compiler.mjs"
import { buildProductionPack, renderPackCsv } from "../src/exporters/production-pack.mjs"
import { buildCrewPrompt, ROLES } from "../src/crew/roles.mjs"
import { validShotIR } from "./fixtures/shot-ir.mjs"

test("existing JSON projects are imported into sqlite without removing the source", async () => {
  const dir = await mkdtemp(join(tmpdir(), "film-db-"))
  try {
    const projectDir = join(dir, "projects", "project_demo")
    await mkdir(projectDir, { recursive: true })
    await writeFile(join(projectDir, "project.json"), JSON.stringify({ project_id: "project_demo", name: "旧项目", updated_at: "2026-01-01T00:00:00Z" }))
    const db = openProjectDb(dir)
    const row = db.prepare("SELECT name FROM projects WHERE project_id = ?").get("project_demo")
    assert.equal(row.name, "旧项目")
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test("model compilation keeps reference assets and blocks an unsupported duration", async () => {
  const dir = await mkdtemp(join(tmpdir(), "film-reference-"))
  const image = join(dir, "lin.png")
  try {
    await writeFile(image, "test image")
    const shot = validShotIR({
      duration_sec: 8,
      reference_images: [{
        asset_id: "C1", role: "identity_face", asset_type: "reference_image", file: image,
        format: "png", size_mb: 0.01, width: 1024, height: 1024,
      }],
      subjects: [{ ...validShotIR().subjects[0], reference_ids: ["C1"] }],
    })
    const compiled = compileShot(shot, { vendor: "veo31@gateway", modality: "i2v" })
    assert.equal(compiled.status, "failed")
    assert.ok(compiled.errors.some(e=>/first_frame_image|首帧/.test(e)))
    assert.equal(compiled.asset_manifest[0].asset_id, "C1")
    assert.equal(compiled.prompt,"")

    const overlong = compileShot(validShotIR({ duration_sec: 9 }), { vendor: "veo31@gateway" })
    assert.equal(overlong.status, "failed")
    assert.ok(overlong.errors.some((error) => /duration_sec 9|时长超限/u.test(error)))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test("production pack exports csv from the same prompt source", () => {
  const pack = buildProductionPack({ project_id: "p", name: "片", shots: [{ shot_id: "S1", action: "推门", dialogue: "走。" }] }, "happywan@replicate", { modality: "t2v" })
  const csv = renderPackCsv(pack)
  assert.match(csv, /S1,,t2v,happywan@replicate/)
  assert.doesNotMatch(csv, /NaN/)
})

test("image and video roles do not receive the full screenplay", () => {
  const prompt = buildCrewPrompt(ROLES[10], { project: { project_id: "p", name: "片", screenplays: [{ version: 1, title: "剧本", body: "完整剧本正文" }], shots: [] } })
  assert.match(prompt, /不读取完整剧本/)
  assert.doesNotMatch(prompt, /完整剧本正文/)
})
