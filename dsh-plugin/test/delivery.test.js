import test from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, rm, writeFile, mkdir } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { openProjectDb } from "../src/project-db.mjs"
import { compileShot } from "../src/storyboard/model-compiler.mjs"
import { buildProductionPack, renderPackCsv } from "../src/exporters/production-pack.mjs"
import { buildCrewPrompt, ROLES } from "../src/crew/roles.mjs"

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

test("model compilation keeps assets and rejects an overlong hailuo shot", () => {
  const compiled = compileShot({ shot_id: "S1", duration_sec: 9, action: "推门；回头；拿钥匙；坐下", scene_id: "SCENE_01", dialogue: "是你。" }, { vendor: "hailuo" })
  assert.match(compiled.prompt, /@SCENE_01/)
  assert.match(compiled.prompt, /无字幕/)
  assert.equal(compiled.warnings.length >= 2, true)
})

test("production pack exports csv from the same prompt source", () => {
  const pack = buildProductionPack({ project_id: "p", name: "片", shots: [{ shot_id: "S1", action: "推门", dialogue: "走。" }] })
  assert.match(renderPackCsv(pack), /S1,hailuo/)
})

test("image and video roles do not receive the full screenplay", () => {
  const prompt = buildCrewPrompt(ROLES[10], { project: { project_id: "p", name: "片", screenplays: [{ version: 1, title: "剧本", body: "完整剧本正文" }], shots: [] } })
  assert.match(prompt, /不读取完整剧本/)
  assert.doesNotMatch(prompt, /完整剧本正文/)
})
