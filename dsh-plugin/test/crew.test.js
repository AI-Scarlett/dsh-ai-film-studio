import { removeTempDir as rm } from "./helpers/temp-cleanup.mjs"
import test from "node:test"
import assert from "node:assert/strict"
import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { buildCrewContext, buildCrewPrompt, GLOBAL_RULES, publicRoles, ROLES } from "../src/crew/roles.mjs"
import { CrewStore } from "../src/crew/store.mjs"
import { runCrewRole } from "../src/crew/runner.mjs"

const PROJECT = {
  project_id: "project_1",
  name: "旧琴箱",
  brief: "三块钱买下旧琴箱",
  screenplays: [{
    version: 1,
    title: "第一集",
    status: "approved",
    body: "赵明：这可是乐团首席用过的琴箱！",
  }],
  analysis_reports: [{ screenplay_version: 1, beats: [{ beat_id: "B1", summary: "发现琴箱" }] }],
  characters: [{ character_id: "C1", name: "赵明" }],
  locations: [{ scene_id: "SC1", name: "走廊" }],
  shots: [{ shot_id: "S1", scene_id: "SC1", beat_id: "B1", action: "赵明停下" }],
  assets: { characters: [{ asset_id: "C1", name: "赵明" }], scenes: [], props: [] },
  camera_plan: { shots: [{ shot_id: "S1", camera: "固定" }] },
  performance_plan: { shots: [{ shot_id: "S1", performance: "停下" }] },
}

test("the crew exposes the 12 fixed V2 roles", () => {
  const roles = publicRoles()
  assert.equal(roles.length, 12)
  assert.deepEqual(roles.map((role) => role.id), ["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12"])
  assert.equal(roles[0].name, "首席编剧 / 故事策划")
  assert.equal(roles[11].name, "连续性监制 / 质量审核")
  assert.equal("system" in roles[0], false, "system prompts stay on the Host")
  assert.match(ROLES[0].system, /统一预算/)
  assert.match(ROLES[1].system, /hardTurn/)
  assert.doesNotMatch(GLOBAL_RULES, /先给人类可读/)
  assert.match(ROLES[11].system, /REWORK_ID/)
})

test("the crew prompt carries the project and upstream outputs", () => {
  const prompt = buildCrewPrompt(ROLES[11], {
    project: PROJECT,
    outputs: { 11: { data: { shot_id: "SHOT_001", prompt: "固定机位" } } },
  })
  assert.match(prompt, /旧琴箱/)
  assert.match(prompt, /赵明：这可是乐团首席用过的琴箱/)
  assert.match(prompt, /11 交付/)
})

test("crew contexts resolve an explicit entity scope down to related shot data", () => {
  const project = {
    ...PROJECT,
    shots: [
      { shot_id: "S1", scene_id: "SC1", beat_id: "B1", subjects: [{ asset_id: "C1" }] },
      { shot_id: "S2", scene_id: "SC2", beat_id: "B2", subjects: [{ asset_id: "C2" }] },
    ],
    assets: { characters: [{ asset_id: "C1" }, { asset_id: "C2" }], scenes: [], props: [] },
    camera_plan: { shots: [{ shot_id: "S1" }, { shot_id: "S2" }] },
    performance_plan: { shots: [{ shot_id: "S1" }, { shot_id: "S2" }] },
  }
  const context = buildCrewContext(ROLES.find((role) => role.id === "11"), project, { entityScope: { shot_ids: ["S2"] } })
  assert.equal(context.integrity.status, "complete")
  assert.deepEqual(context.context.shots.map((shot) => shot.shot_id), ["S2"])
  assert.deepEqual(context.context.camera_plan.shots.map((shot) => shot.shot_id), ["S2"])
  assert.deepEqual(context.context.assets.characters.map((asset) => asset.asset_id), ["C2"])
})

test("entity-scoped crew runs cannot be saved as full-project formal deliveries", async () => {
  const dir = await mkdtemp(join(tmpdir(), "film-crew-scoped-formal-"))
  try {
    const store = await new CrewStore({ dataDir: dir }).open()
    const bridge = { current: () => ({ provider: "p", model: "m" }) }
    await assert.rejects(
      runCrewRole({ bridge, store, roleId: "11", project: PROJECT, context_scope: { shot_ids: ["S1"] } }),
      (error) => error.code === "CONTEXT_SCOPE_REVIEW_ONLY",
    )
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test("a crew role output is versioned and stored per project", async () => {
  const dir = await mkdtemp(join(tmpdir(), "film-crew-"))
  try {
    const store = await new CrewStore({ dataDir: dir }).open()
    const bridge = {
      current: () => ({ provider: "p", model: "m" }),
      complete: async () => "```json\n{\"status\":\"DRAFT\",\"shot_id\":\"SHOT_001\",\"prompt\":\"固定机位\"}\n```",
    }
    const first = await runCrewRole({ skip_upstream_reason:"独立岗位草稿测试",
      bridge,
      store,
      roleId: "11",
      project: PROJECT,
      model: { provider: "p", model: "m" },
    })
    assert.equal(first.output.status, "DRAFT")
    assert.equal(first.output.data.shot_id, "SHOT_001")
    assert.equal(first.output.version, 1)
    assert.equal(store.snapshot("project_1")["11"].version, 1)
    const second = await runCrewRole({ skip_upstream_reason:"独立岗位草稿测试",
      bridge,
      store,
      roleId: "11",
      project: PROJECT,
      model: { provider: "p", model: "m" },
    })
    assert.equal(second.output.version, 2)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test("a truncated crew answer is retried with a compact delivery", async () => {
  const dir = await mkdtemp(join(tmpdir(), "film-crew-"))
  try {
    const store = await new CrewStore({ dataDir: dir }).open()
    let calls = 0
    const bridge = {
      current: () => ({ provider: "p", model: "m" }),
      complete: async () => {
        calls += 1
        if (calls === 1) return "{\"issues\": [{\"problem\": \"半截"
        return "```json\n{\"status\":\"REVISION_REQUIRED\",\"summary\":\"本批部分交付\",\"issues\":[{\"severity\":\"A\"}]}\n```"
      },
    }
    const result = await runCrewRole({ skip_upstream_reason:"独立岗位草稿测试",
      bridge,
      store,
      roleId: "02",
      project: PROJECT,
      model: { provider: "p", model: "m" },
    })
    assert.equal(calls, 2)
    assert.equal(result.output.status, "REVISION_REQUIRED")
    assert.equal(result.output.compact_retry, true)
    assert.equal(result.output.data.issues.length, 1)
    assert.match(result.output.summary, /1 条具体问题/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test("a malformed crew answer is kept as raw text with PARSE_ERROR", async () => {
  const dir = await mkdtemp(join(tmpdir(), "film-crew-"))
  try {
    const store = await new CrewStore({ dataDir: dir }).open()
    const bridge = {
      current: () => ({ provider: "p", model: "m" }),
      complete: async () => "这不是 JSON",
    }
    const result = await runCrewRole({ skip_upstream_reason:"独立岗位草稿测试",
      bridge,
      store,
      roleId: "12",
      project: PROJECT,
      model: { provider: "p", model: "m" },
    })
    assert.equal(result.output.status, "PARSE_ERROR")
    assert.equal(result.output.data, null)
    assert.match(result.output.raw, /这不是 JSON/)
    assert.ok(result.output.parse_error)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test("crew role outputs normalize fractional shot durations to integer seconds", async () => {
  const dir = await mkdtemp(join(tmpdir(), "film-crew-duration-"))
  try {
    const store = await new CrewStore({ dataDir: dir }).open()
    const bridge = {
      current: () => ({ provider: "p", model: "m" }),
      complete: async () => JSON.stringify({
        status: "DRAFT",
        shots: [{ shot_id: "SHOT_001", duration_sec: 4.6 }],
      }),
    }
    const result = await runCrewRole({ skip_upstream_reason:"独立岗位草稿测试",
      bridge,
      store,
      roleId: "04",
      project: { ...PROJECT, shots: [{ shot_id: "SHOT_001", scene_id: "SC1",beat_id:"B1", action: "甲抬头" }] },
      model: { provider: "p", model: "m" },
    })
    assert.equal(result.output.data.shots[0].duration_sec, 5)
    assert.equal(Number.isInteger(result.output.data.shots[0].duration_sec), true)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test("three production defenses stay separated from the roles that create the work", () => {
  const byId = new Map(ROLES.map((role) => [role.id, role]))
  assert.match(byId.get("01").system, /你只生产剧本/)
  assert.match(byId.get("02").system, /你不写剧本/)
  assert.match(byId.get("02").system, /洗得发白/)
  assert.match(byId.get("09").system, /不得自审覆盖率/)
  assert.match(byId.get("09").system, /BG_/)
  assert.match(byId.get("04").system, /global_env_lock/)
  assert.match(byId.get("11").system, /I2V_延续帧/)
  assert.match(byId.get("12").system, /你不提取资产/)
  assert.match(byId.get("12").system, /你不写分镜/)
})

test("crew roles 03, 07, 09, 10, 11 enforce orthogonal ethnicity and cultural_style", () => {
  const byId = new Map(ROLES.map((role) => [role.id, role]))
  assert.match(byId.get("03").system, /"ethnicity","cultural_style"/)
  assert.match(byId.get("07").system, /"ethnicity","ethnicity_visual_anchors"/)
  assert.match(byId.get("07").system, /"cultural_style"/)
  assert.match(byId.get("09").system, /cultural_style/)
  assert.match(byId.get("10").system, /ethnicity_visual_anchors/)
  assert.match(byId.get("11").system, /身份锚点/)
  assert.match(byId.get("11").system, /参考图是人物外貌.*唯一视觉来源/s)
  assert.match(byId.get("11").system, /本镜表情、动作、位置/)
  assert.match(byId.get("11").system, /没有绑定人物参考图时，才补最短必要身份锚点/)

  const prompt = buildCrewPrompt(byId.get("07"), {
    project: {
      ...PROJECT,
      world_defaults: { ethnicity: "中东 / 阿拉伯裔", cultural_style: "现代都市商务" },
    },
  })
  assert.match(prompt, /项目默认族裔与文化服饰基调/)
  assert.match(prompt, /中东 \/ 阿拉伯裔/)
  assert.match(prompt, /现代都市商务/)
})
