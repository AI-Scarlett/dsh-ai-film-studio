import assert from "node:assert/strict"
import test from "node:test"
import { createClientTransport } from "../client-src/client-transport.mjs"

test("client transport uses the same-origin bridge and returns its canonical result", async () => {
  const requests = []
  const transport = createClientTransport({
    fetchImpl: async (url, options) => {
      requests.push({ url, options })
      return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true, result: { project_id: "p1" } }) }
    },
    storage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    namespace: "filmStudio",
    storageKey: "film-studio-project",
    desktop: false,
  })

  assert.deepEqual(await transport.apiCall("film_get_project", { project_id: "p1" }), { project_id: "p1" })
  assert.equal(requests.length, 1)
  assert.equal(requests[0].url, "/film-studio/api/call")
  assert.equal(requests[0].options.method, "POST")
  assert.equal(requests[0].options.headers["content-type"], "application/json")
  assert.deepEqual(JSON.parse(requests[0].options.body), { tool: "film_get_project", args: { project_id: "p1" } })
})

test("client transport preserves bridge error codes for callers", async () => {
  const transport = createClientTransport({
    fetchImpl: async () => ({ ok: false, status: 409, text: async () => JSON.stringify({ ok: false, error: { code: "STAGE_BLOCKED", message: "Review is required." } }) }),
    storage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  })
  await assert.rejects(transport.apiCall("film_decompose_screenplay"), (error) => {
    assert.equal(error.code, "STAGE_BLOCKED")
    assert.match(error.message, /Review is required/u)
    return true
  })
})

test("standalone handoff supports prose, JSON and prompt-only video profiles", () => {
  const { parseStageInput, promptProfile } = createClientTransport()
  assert.equal(parseStageInput("[0s-4s] 女孩举起木盒"), "[0s-4s] 女孩举起木盒")
  assert.deepEqual(parseStageInput('```json\n[{"id":"a"}]\n```'), [{ id: "a" }])
  assert.throws(() => parseStageInput('{"shots":'), /JSON/)
  const target = promptProfile({ vendors: [{id:"v",deliverable:false,modes:["multi_ref"],duration:{min:3,max:60}}],modalities:[{id:"t2v"},{id:"multi_ref"}] }, "v", "t2v")
  assert.equal(target.modality, "multi_ref")
  assert.equal(target.max, 60)
})

test("storyboard backfill binds by ID, retains shot IR and refuses fallback text or merged shots", () => {
  const { storyboardPatches } = createClientTransport()
  const targets = [{ shot_id: "A", parameters: { seed: 7 } }, { shot_id: "B" }]
  const shots = ["B", "A"].map(shot_id => ({ shot_id, event_id: "E1", duration_sec: 6, action: "动作不是提示词", prompts: {multi_ref:{v:`正文${shot_id}`}} }))
  const meta = { vendors:["v"], modalities:["multi_ref"] }
  const result = storyboardPatches(targets, shots, meta)
  assert.equal(result[1].prompt, "正文A")
  assert.equal(result[1].parameters.seed, 7)
  assert.equal(result[1].parameters.storyboard.event_id, "E1")
  assert.throws(() => storyboardPatches(targets, [shots[0], shots[0]], meta), /重复/)
  assert.throws(() => storyboardPatches(targets, shots, { ...meta, vendors:["other"] }), /未回填/)
  assert.throws(() => storyboardPatches(targets, [shots[0], {...shots[1],source_shot_ids:["A","B"]}], meta), /来源不符/)
})
