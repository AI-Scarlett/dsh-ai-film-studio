import { removeTempDir as rm } from "./helpers/temp-cleanup.mjs"
import test from "node:test"
import assert from "node:assert/strict"
import { mkdtemp } from "node:fs/promises"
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
    const developed = await backend.callGateway({
      method: "PUT",
      path: "/api/projects/{project_id}",
      args: { project_id: project.project_id },
      body: { story_development: { status: "COMPLETED", bible: { is_locked: true } } },
    })
    assert.equal(developed.story_development.bible.is_locked, true)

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
        screenplay_version: screenplay.version,
        score_report: { total_score: 90, format_passed: true, compliance_veto: false, ai_check_complete: true, score_spread: 0 },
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
    assert.equal(loaded.assets.uploads[0].kind, "image")
    await assert.rejects(() => backend.callGatewayRaw({
      path: "/api/projects/{project_id}/assets/upload",
      args: { project_id: "../escape" },
      query: { kind: "image", filename: "ref.png" },
      body: (async function* () { yield Buffer.from("png") })(),
    }), /not found|unsupported characters/)
    await assert.rejects(() => backend.callGatewayRaw({
      path: "/api/projects/{project_id}/assets/upload",
      args: { project_id: project.project_id },
      query: { kind: "image", filename: "payload.exe" },
      body: (async function* () { yield Buffer.from("exe") })(),
    }), /file type/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test("the embedded backend enforces integer-second shot durations", async () => {
  const dir = await mkdtemp(join(tmpdir(), "film-local-duration-"))
  try {
    const backend = createLocalBackend({ localDataDir: dir })
    const project = await backend.callGateway({ method: "POST", path: "/api/projects", body: { name: "时长约束" } })
    const screenplay = await backend.callGateway({
      method: "PUT",
      path: "/api/projects/{project_id}/screenplay",
      args: { project_id: project.project_id },
      body: { title: "第一稿", body: "第一场\n顾言开门。", author: "user" },
    })
    await backend.callGateway({
      method: "POST",
      path: "/api/reviews",
      args: { project_id: project.project_id },
      body: {
        target_type: "screenplay",
        target_id: screenplay.screenplay_id,
        decision: "approved",
        reviewer: "user",
        screenplay_version: screenplay.version,
        score_report: { total_score: 90, format_passed: true, compliance_veto: false, ai_check_complete: true, score_spread: 0 },
      },
    })
    const imported = await backend.callGateway({
      method: "POST",
      path: "/api/projects/{project_id}/analysis",
      args: { project_id: project.project_id },
      body: {
        project_id: project.project_id,
        source: { kind: "screenplay", screenplay_version: 1 },
        shots: [{ shot_id: "decomp_001", duration_sec: 4.6, start_seconds: 0.4, end_seconds: 5.1, action: "开门" }],
      },
    })
    assert.equal(imported.shots[0].duration_sec, 5)
    assert.equal(imported.shots[0].start_seconds, 0)
    assert.equal(imported.shots[0].end_seconds, 5)

    await assert.rejects(
      () => backend.callGateway({
        method: "PUT",
        path: "/api/projects/{project_id}/shots/{shot_id}",
        args: { project_id: project.project_id, shot_id: "decomp_001" },
        body: { duration_seconds: 4.5 },
      }),
      (error) => error.code === "invalid_payload" && error.status === 400,
    )
    await assert.rejects(
      () => backend.callGateway({
        method: "POST",
        path: "/api/projects/{project_id}/shots/apply",
        args: { project_id: project.project_id },
        body: { shots: [{ shot_id: "decomp_001", duration_seconds: 3.2 }] },
      }),
      (error) => error.code === "invalid_payload" && error.status === 400,
    )
    const updated = await backend.callGateway({
      method: "PUT",
      path: "/api/projects/{project_id}/shots/{shot_id}",
      args: { project_id: project.project_id, shot_id: "decomp_001" },
      body: { duration_seconds: 5 },
    })
    assert.equal(updated.duration_seconds, 5)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test("the embedded backend persists project world_defaults and character ethnicity/cultural_style", async () => {
  const dir = await mkdtemp(join(tmpdir(), "film-local-world-"))
  try {
    const backend = createLocalBackend({ localDataDir: dir })
    const project = await backend.callGateway({
      method: "POST",
      path: "/api/projects",
      body: {
        name: "跨国商战",
        world_defaults: { ethnicity: "东亚裔 / 黄种人", cultural_style: "现代都市商务" },
      },
    })
    assert.deepEqual(project.world_defaults, {
      ethnicity: "东亚裔 / 黄种人",
      cultural_style: "现代都市商务",
    })

    const savedCast = await backend.callGateway({
      method: "PUT",
      path: "/api/projects/{project_id}/characters",
      args: { project_id: project.project_id },
      body: {
        items: [
          { name: "林晚", ethnicity: "东亚裔 / 黄种人", cultural_style: "现代都市商务" },
          { name: "塔里克", ethnicity: " 中东 / 阿拉伯裔 ", cultural_style: " 现代街头休闲 " },
        ],
      },
    })
    assert.equal(savedCast.characters[1].ethnicity, "中东 / 阿拉伯裔")
    assert.equal(savedCast.characters[1].cultural_style, "现代街头休闲")

    const patched = await backend.callGateway({
      method: "PUT",
      path: "/api/projects/{project_id}",
      args: { project_id: project.project_id },
      body: { world_defaults: { cultural_style: "赛博朋克 / 未来机能风" } },
    })
    assert.deepEqual(patched.world_defaults, {
      ethnicity: "东亚裔 / 黄种人",
      cultural_style: "赛博朋克 / 未来机能风",
    })
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
