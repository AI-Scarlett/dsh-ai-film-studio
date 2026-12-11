import test from "node:test"
import assert from "node:assert/strict"
import { assertToolName, buildUrl, callGateway, timeoutForTool, TOOL_NAME_PATTERN, toolCatalog } from "../src/gateway-client.mjs"

test("catalog covers the screenplay-to-storyboard business tools only", () => {
  const names = toolCatalog().map((tool) => tool.name)
  assert.ok(names.includes("film_import_analysis"))
  assert.ok(names.includes("film_apply_shot_prompts"))
  assert.equal(names.includes("film_submit_analysis"), false)
  assert.equal(names.includes("film_render_shot"), false)
  assert.equal(names.includes("gpu_enter_maintenance"), false)
  assert.equal(names.includes("comfy_update_nodes"), false)
})

test("every tool name is API-safe", () => {
  const names = toolCatalog().map((tool) => tool.name)
  assert.ok(names.length > 0)
  for (const name of names) {
    assert.match(name, TOOL_NAME_PATTERN, `tool name "${name}" is rejected by the model API`)
  }
  assert.equal(new Set(names).size, names.length, "tool names must stay unique")
})

test("long project operations use the same 180-second deadline as LLM work", () => {
  assert.equal(timeoutForTool("film_export_project"), 180_000)
  assert.equal(timeoutForTool("film_import_analysis", { timeoutMs: 45_000, longTimeoutMs: 240_000 }), 240_000)
  assert.equal(timeoutForTool("film_get_project"), 30_000)
})

test("a dotted tool name is rejected before registration", () => {
  assert.throws(() => assertToolName("film.create_project"), (error) => error.code === "TOOL_NAME_INVALID")
  assert.equal(assertToolName("film_create_project"), "film_create_project")
})

test("gateway client rejects non-local addresses", () => {
  assert.throws(() => buildUrl("http://example.com", "/api/projects"), /localhost/)
})

test("remote gateway requires explicit opt-in", () => {
  assert.throws(
    () => buildUrl("http://192.168.1.50:8780", "/api/projects"),
    (error) => error.code === "GATEWAY_NOT_LOCAL",
  )
})

test("remote gateway honours the host allowlist", () => {
  const options = { allowRemote: true, allowedHosts: ["192.168.1.50"] }
  assert.equal(
    buildUrl("http://192.168.1.50:8780", "/api/projects", {}, options),
    "http://192.168.1.50:8780/api/projects",
  )
  assert.throws(
    () => buildUrl("http://10.0.0.9:8780", "/api/projects", {}, options),
    (error) => error.code === "GATEWAY_HOST_NOT_ALLOWED",
  )
})

test("remote gateway accepts https and rejects credentials in the URL", () => {
  const options = { allowRemote: true }
  assert.equal(
    buildUrl("https://film-gpu.lan:8780", "/health", {}, options),
    "https://film-gpu.lan:8780/health",
  )
  assert.throws(
    () => buildUrl("http://user:pass@film-gpu.lan:8780", "/health", {}, options),
    (error) => error.code === "GATEWAY_CREDENTIALS_IN_URL",
  )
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
