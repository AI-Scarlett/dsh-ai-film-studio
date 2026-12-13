import { removeTempDir as rm } from "./helpers/temp-cleanup.mjs"
import test from "node:test"
import assert from "node:assert/strict"
import { Readable } from "node:stream"
import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createCrewHandler } from "../src/crew-routes.mjs"
import { CrewStore } from "../src/crew/store.mjs"

function fakeResponse() {
  return {
    statusCode: 0,
    headers: {},
    body: "",
    headersSent: false,
    writableEnded: false,
    writeHead(status, headers) {
      this.statusCode = status
      this.headers = headers
      this.headersSent = true
    },
    end(text = "") {
      this.body = text
      this.writableEnded = true
    },
    json() {
      return JSON.parse(this.body)
    },
  }
}

function fakeRequest({ method = "GET", url = "/film-studio/crew/state", body } = {}) {
  const stream = body === undefined ? Readable.from([]) : Readable.from([Buffer.from(JSON.stringify(body))])
  stream.method = method
  stream.url = url
  return stream
}

const PROJECT = {
  project_id: "project_1",
  name: "旧琴箱",
  brief: "赵明追回旧琴箱。",
  screenplays: [{ version: 1, title: "第一集", body: "赵明：站住。" }],
  analysis_reports: [{ screenplay_version: 1, beats: [{ beat_id: "B1", summary: "追回琴箱" }] }],
  shots: [{ shot_id: "S1", scene_id: "SC1", beat_id: "B1", action: "赵明停下" }],
  assets: { characters: [{ asset_id: "C1", name: "赵明" }], scenes: [], props: [] },
  camera_plan: { shots: [{ shot_id: "S1", camera: "固定" }] },
  performance_plan: { shots: [{ shot_id: "S1", performance: "停下" }] },
}

test("the crew route runs a role and returns the stored state", async () => {
  const dir = await mkdtemp(join(tmpdir(), "film-crew-route-"))
  try {
    const store = await new CrewStore({ dataDir: dir }).open()
    const bridge = {
      current: () => ({ provider: "p", model: "m" }),
      complete: async () => "{\"status\":\"DRAFT\",\"summary\":\"ok\",\"screenplay_text\":\"赵明：站住。\"}",
      completeJson: async () => ({ summary: "ok", findings: [] }),
    }
    const handler = createCrewHandler({
      connection: { requestRejection: () => undefined },
      bridge,
      store,
      ready: Promise.resolve(),
      readProject: async () => PROJECT,
    })
    const runRes = fakeResponse()
    await handler(fakeRequest({
      method: "POST",
      url: "/film-studio/crew/run",
      body: { project_id: "project_1", role_id: "01", model: { provider: "p", model: "m" }, project: PROJECT },
    }), runRes)
    assert.equal(runRes.statusCode, 200)
    assert.equal(runRes.json().ok, true)
    assert.equal(runRes.json().result.state["01"].data.summary, "ok")

    const stateRes = fakeResponse()
    await handler(fakeRequest({ url: "/film-studio/crew/state?project_id=project_1" }), stateRes)
    assert.equal(stateRes.statusCode, 200)
    assert.equal(stateRes.json().result.roles.length, 12)
    assert.equal(stateRes.json().result.outputs["01"].status, "REVIEW")
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test("the crew route rejects unauthenticated calls", async () => {
  const handler = createCrewHandler({
    connection: { requestRejection: () => "cross-origin" },
    bridge: { current: () => ({ provider: "p", model: "m" }) },
    store: null,
    ready: Promise.resolve(),
  })
  const res = fakeResponse()
  await handler(fakeRequest(), res)
  assert.equal(res.statusCode, 401)
})
