import test from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { createLocalBackend } from "../src/local-backend.mjs"

test("the embedded backend runs the project -> screenplay -> breakdown flow without a token", async () => {
  const dir = await mkdtemp(join(tmpdir(), "film-local-"))
  try {
    const backend = createLocalBackend({ localDataDir: dir })
    await backend.open()

    const project = await backend.callGateway({
      method: "POST",
      path: "/api/projects",
      body: { name: "旧琴箱", brief: "顾言被冤枉偷琴箱。" },
    })
    assert.equal(project.name, "旧琴箱")
    assert.equal(project.narrative_design, null)

    const updated = await backend.callGateway({
      method: "PUT",
      path: "/api/projects/{project_id}",
      args: { project_id: project.project_id },
      body: { narrative: { genre: "家庭伦理", narrative_structure: "先抑后扬" } },
    })
    assert.equal(updated.narrative_design.genre, "家庭伦理")

    const screenplay = await backend.callGateway({
      method: "PUT",
      path: "/api/projects/{project_id}/screenplay",
      args: { project_id: project.project_id },
      body: { title: "第一稿", body: "第一场\n顾言在杂物间修琴箱。", author: "user" },
    })
    assert.equal(screenplay.version, 1)

    await backend.callGateway({
      method: "POST",
      path: "/api/reviews",
      args: { project_id: project.project_id },
      body: {
        target_type: "screenplay",
        target_id: screenplay.screenplay_id,
        decision: "approved",
        reviewer: "user",
      },
    })

    const document = {
      project_id: project.project_id,
      source: { kind: "screenplay", screenplay_version: 1 },
      analysis: { summary: "拆解" },
      characters: [{ name: "顾言" }],
      scenes: [{ name: "杂物间" }],
      shots: [{ shot_id: "decomp_001", scene: "杂物间", action: "修琴箱" }],
      dialogues: [],
    }
    const imported = await backend.callGateway({
      method: "POST",
      path: "/api/projects/{project_id}/analysis",
      args: { project_id: project.project_id },
      body: document,
    })
    assert.equal(imported.analysis_version, 1)

    const loaded = await backend.callGateway({
      method: "GET",
      path: "/api/projects/{project_id}",
      args: { project_id: project.project_id },
    })
    assert.equal(loaded.characters[0].name, "顾言")
    assert.equal(loaded.shots.length, 1)
    assert.equal(loaded.screenplays[0].status, "approved")

    const revisions = await backend.callGateway({
      method: "GET",
      path: "/api/projects/{project_id}/revisions",
      args: { project_id: project.project_id },
    })
    assert.ok(revisions.revisions.length >= 4)
    assert.ok(revisions.revisions.some((item) => item.event === "analysis_imported"))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test("the embedded backend uploads an asset and returns a normal response", async () => {
  const dir = await mkdtemp(join(tmpdir(), "film-local-upload-"))
  try {
    const backend = createLocalBackend({ localDataDir: dir })
    const project = await backend.callGateway({ method: "POST", path: "/api/projects", body: { name: "上传" } })
    const response = await backend.callGatewayRaw({
      path: "/api/projects/{project_id}/assets/upload",
      args: { project_id: project.project_id },
      query: { kind: "image", filename: "ref.png" },
      body: (async function* () { yield Buffer.from("png") })(),
    })
    const asset = JSON.parse(await response.text())
    assert.equal(asset.kind, "image")
    assert.equal(asset.bytes, 3)
    const loaded = await backend.callGateway({
      method: "GET",
      path: "/api/projects/{project_id}",
      args: { project_id: project.project_id },
    })
    assert.equal(loaded.assets[0].kind, "image")
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})