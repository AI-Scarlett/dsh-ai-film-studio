import test from "node:test"
import assert from "node:assert/strict"
import { buildUrl, callGateway, toolCatalog } from "../src/gateway-client.mjs"

test("catalog covers the planned business tools", () => {
  const names = toolCatalog().map((tool) => tool.name)
  assert.ok(names.includes("film.render_shot"))
  assert.ok(names.includes("gpu.enter_maintenance"))
  assert.equal(names.includes("comfy.update_nodes"), false)
})

test("gateway client rejects non-local addresses", () => {
  assert.throws(() => buildUrl("http://example.com", "/api/projects"), /localhost/)
})

test("gateway client sends bearer token and parses JSON", async () => {
  const seen = {}
  const result = await callGateway({
    baseUrl: "http://127.0.0.1:8780",
    token: "secret",
    method: "GET",
    path: "/api/projects/{project_id}",
    args: { project_id: "project_001" },
    fetchImpl: async (url, options) => {
      seen.url = url
      seen.authorization = options.headers.authorization
      return { ok: true, text: async () => JSON.stringify({ project_id: "project_001" }) }
    },
  })
  assert.equal(result.project_id, "project_001")
  assert.equal(seen.authorization, "Bearer secret")
  assert.match(seen.url, /project_001/)
})
