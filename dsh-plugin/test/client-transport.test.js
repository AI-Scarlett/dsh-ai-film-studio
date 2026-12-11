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
