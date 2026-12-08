import test from "node:test"
import assert from "node:assert/strict"
import { Readable, Writable } from "node:stream"

import { createProxyHandler, gatewayState, readJsonBody, resolveComfyBaseUrl, ROUTE_PREFIX } from "../src/proxy.mjs"

function fakeRequest({ method = "GET", url = "/", headers = {}, body } = {}) {
  const source = Readable.from(body === undefined ? [] : [Buffer.from(typeof body === "string" ? body : JSON.stringify(body))])
  source.method = method
  source.url = url
  source.headers = headers
  return source
}

class FakeResponse extends Writable {
  constructor() {
    super()
    this.status = 0
    this.headers = {}
    this.chunks = []
    this.headersSent = false
  }
  writeHead(status, headers) {
    this.status = status
    this.headers = headers || {}
    this.headersSent = true
    return this
  }
  _write(chunk, _encoding, callback) {
    this.chunks.push(Buffer.from(chunk))
    callback()
  }
  get body() {
    return Buffer.concat(this.chunks).toString("utf8")
  }
  json() {
    return JSON.parse(this.body)
  }
  end(chunk, encoding, callback) {
    if (chunk !== undefined && chunk !== null) this.chunks.push(Buffer.from(chunk, typeof encoding === "string" ? encoding : undefined))
    return super.end(undefined, undefined, callback)
  }
}

function settle(response) {
  return new Promise((resolve) => {
    response.on("finish", () => resolve(response))
    response.on("close", () => resolve(response))
  })
}

const connection = { requestRejection: () => undefined }
const noToken = { requestRejection: () => undefined }

function handler(overrides = {}) {
  return createProxyHandler({
    config: { gatewayBaseUrl: "http://100.106.208.57:8780", allowRemoteGateway: true, allowedGatewayHosts: ["100.106.208.57"] },
    resolveToken: () => "secret-token",
    connection,
    logger: { warn() {} },
    ...overrides,
  })
}

test("state route reports the gateway without leaking the token", async () => {
  const res = new FakeResponse()
  await handler()(fakeRequest({ method: "GET", url: `${ROUTE_PREFIX}/api/state` }), res)
  await settle(res)
  assert.equal(res.status, 200)
  const payload = res.json()
  assert.equal(payload.ok, true)
  assert.equal(payload.result.gatewayBaseUrl, "http://100.106.208.57:8780")
  assert.equal(payload.result.remote, true)
  assert.equal(payload.result.tokenConfigured, true)
  assert.equal(res.body.includes("secret-token"), false)
})

test("a rejected browser request is refused before any gateway call", async () => {
  let called = false
  const res = new FakeResponse()
  await handler({
    connection: { requestRejection: () => 403 },
    gateway: { callGateway: async () => { called = true; return {} } },
  })(fakeRequest({ method: "GET", url: `${ROUTE_PREFIX}/api/state` }), res)
  await settle(res)
  assert.equal(res.status, 403)
  assert.equal(called, false)
})

test("an unknown operation is refused and no gateway request is made", async () => {
  let called = false
  const res = new FakeResponse()
  await handler({ gateway: { callGateway: async () => { called = true; return {} } } })(
    fakeRequest({ method: "POST", url: `${ROUTE_PREFIX}/api/call`, body: { tool: "film_drop_database" } }), res)
  await settle(res)
  assert.equal(res.status, 400)
  assert.equal(res.json().error.code, "UNKNOWN_TOOL")
  assert.equal(called, false)
})

test("an allowlisted call is forwarded with the bearer token and returns its result", async () => {
  const seen = {}
  const res = new FakeResponse()
  await handler({
    gateway: {
      callGateway: async (input) => {
        Object.assign(seen, input)
        return { project_id: "project_1" }
      },
    },
  })(fakeRequest({
    method: "POST",
    url: `${ROUTE_PREFIX}/api/call`,
    body: { tool: "film_get_project", args: { project_id: "project_1" } },
  }), res)
  await settle(res)
  assert.equal(seen.method, "GET")
  assert.equal(seen.path, "/api/projects/{project_id}")
  assert.equal(seen.token, "secret-token")
  assert.deepEqual(seen.args, { project_id: "project_1" })
  assert.deepEqual(res.json(), { ok: true, result: { project_id: "project_1" } })
})

test("a gateway failure is reported as a structured envelope", async () => {
  const res = new FakeResponse()
  const error = Object.assign(new Error("project not found"), { code: "not_found", status: 404 })
  await handler({ gateway: { callGateway: async () => { throw error } } })(
    fakeRequest({ method: "POST", url: `${ROUTE_PREFIX}/api/call`, body: { tool: "film_get_project", args: { project_id: "x" } } }), res)
  await settle(res)
  assert.equal(res.status, 200)
  assert.deepEqual(res.json(), {
    ok: false,
    error: { code: "not_found", message: "project not found", status: 404 },
  })
})

test("a missing token is a 503 that names the token source", async () => {
  const res = new FakeResponse()
  await handler({ resolveToken: () => "" })(
    fakeRequest({ method: "POST", url: `${ROUTE_PREFIX}/api/call`, body: { tool: "film_list_projects" } }), res)
  await settle(res)
  assert.equal(res.status, 503)
  assert.equal(res.json().error.code, "GATEWAY_TOKEN_MISSING")
})

test("an oversized JSON body is refused", async () => {
  const res = new FakeResponse()
  await handler()(fakeRequest({
    method: "POST",
    url: `${ROUTE_PREFIX}/api/call`,
    body: { tool: "film_list_projects", args: { padding: "x".repeat(5 * 1024 * 1024) } },
  }), res)
  await settle(res)
  assert.equal(res.status, 413)
  assert.equal(res.json().error.code, "BODY_TOO_LARGE")
})

test("upload streams the browser body to the gateway ingest endpoint", async () => {
  const seen = {}
  const res = new FakeResponse()
  const upstream = new Response(JSON.stringify({ asset_id: "asset_1", path: "/data/in.mp4" }), {
    status: 200, headers: { "content-type": "application/json" },
  })
  const request = fakeRequest({ method: "POST", url: `${ROUTE_PREFIX}/upload?project_id=project_1&kind=video&filename=clip.mp4`, body: "video-bytes" })
  await handler({
    gateway: {
      callGatewayRaw: async (input) => {
        Object.assign(seen, input)
        return upstream
      },
    },
  })(request, res)
  await settle(res)
  assert.equal(seen.path, "/api/projects/{project_id}/assets/upload")
  assert.deepEqual(seen.args, { project_id: "project_1" })
  assert.deepEqual(seen.query, { kind: "video", filename: "clip.mp4" })
  assert.equal(seen.body, request)
  assert.deepEqual(res.json(), { ok: true, result: { asset_id: "asset_1", path: "/data/in.mp4" } })
})

test("upload rejects an unsafe project id or filename", async () => {
  for (const url of [
    `${ROUTE_PREFIX}/upload?project_id=../../etc&filename=a.mp4`,
    `${ROUTE_PREFIX}/upload?project_id=project_1&filename=..%2Fevil`,
    `${ROUTE_PREFIX}/upload?project_id=project_1&filename=a%5Cb.mp4`,
  ]) {
    const res = new FakeResponse()
    await handler()(fakeRequest({ method: "POST", url, body: "x" }), res)
    await settle(res)
    assert.equal(res.status, 400)
  }
})

test("upload accepts a CJK file name and lets the gateway sanitize it", async () => {
  const seen = {}
  const res = new FakeResponse()
  const upstream = new Response(JSON.stringify({ asset_id: "asset_2" }), { status: 200 })
  const name = encodeURIComponent("沙漠片段 第一集.mp4")
  await handler({
    gateway: {
      callGatewayRaw: async (input) => {
        Object.assign(seen, input)
        return upstream
      },
    },
  })(fakeRequest({ method: "POST", url: `${ROUTE_PREFIX}/upload?project_id=project_1&kind=video&filename=${name}`, body: "bytes" }), res)
  await settle(res)
  assert.equal(res.status, 200)
  assert.equal(seen.query.filename, "沙漠片段 第一集.mp4")
  assert.equal(res.json().ok, true)
})

test("render preview streams the upstream bytes through the bridge", async () => {
  const res = new FakeResponse()
  const upstream = new Response(Buffer.from("png-bytes"), {
    status: 200, headers: { "content-type": "image/png", "content-length": "9" },
  })
  const seen = {}
  await handler({
    gateway: {
      callGatewayRaw: async (input) => {
        Object.assign(seen, input)
        return upstream
      },
    },
  })(fakeRequest({
    method: "GET",
    url: `${ROUTE_PREFIX}/view?filename=out.png&subfolder=&type=output`,
  }), res)
  await settle(res)
  assert.equal(res.status, 200)
  assert.equal(res.headers["content-type"], "image/png")
  assert.equal(res.body, "png-bytes")
  assert.equal(seen.path, "/api/comfy/view")
})

test("unknown routes and methods are answered explicitly", async () => {
  const notFound = new FakeResponse()
  await handler()(fakeRequest({ method: "GET", url: `${ROUTE_PREFIX}/nope` }), notFound)
  await settle(notFound)
  assert.equal(notFound.status, 404)

  const notAllowed = new FakeResponse()
  await handler()(fakeRequest({ method: "DELETE", url: `${ROUTE_PREFIX}/api/call` }), notAllowed)
  await settle(notAllowed)
  assert.equal(notAllowed.status, 405)
})

test("gatewayState reports remote mode from the configured host", () => {
  assert.equal(gatewayState("http://127.0.0.1:8780", "t").remote, false)
  assert.equal(gatewayState("http://100.106.208.57:8780", "t").remote, true)
  assert.equal(gatewayState("http://127.0.0.1:8780", "").tokenConfigured, false)
  assert.equal(gatewayState("http://100.106.208.57:8780", "t").tools >= 20, true)
})

test("readJsonBody parses a JSON object and rejects malformed input", async () => {
  assert.deepEqual(await readJsonBody(Readable.from([Buffer.from('{"a":1}')])), { a: 1 })
  await assert.rejects(() => readJsonBody(Readable.from([Buffer.from("{oops")])), (error) => error.code === "BAD_JSON")
})

test("the ComfyUI queue is read on the gateway host and summarized", async () => {
  const res = new FakeResponse()
  const calls = []
  await handler({
    fetchImpl: async (url) => {
      calls.push(String(url))
      if (String(url).endsWith("/queue")) {
        return new Response(JSON.stringify({
          queue_running: [[1, "prompt_1", { "3": { class_type: "KSampler" }, "9": { class_type: "SaveVideo" } }]],
          queue_pending: [[2, "prompt_2", { "4": { class_type: "LoadImage" } }]],
        }), { status: 200, headers: { "content-type": "application/json" } })
      }
      return new Response(JSON.stringify({ system: { comfyui_version: "0.46.0" } }), {
        status: 200, headers: { "content-type": "application/json" },
      })
    },
  })(fakeRequest({ method: "GET", url: `${ROUTE_PREFIX}/api/comfy` }), res)
  await settle(res)
  const payload = res.json()
  assert.equal(payload.ok, true)
  assert.equal(payload.result.version, "0.46.0")
  assert.equal(payload.result.running.length, 1)
  assert.equal(payload.result.running[0].promptId, "prompt_1")
  assert.deepEqual(payload.result.running[0].kinds, ["KSampler", "SaveVideo"])
  assert.equal(payload.result.pending[0].promptId, "prompt_2")
  assert.ok(calls.some((url) => url.includes("100.106.208.57:8188/queue")), "queue URL is derived from the gateway host")
})

test("ComfyUI queue failures are reported, not thrown", async () => {
  const res = new FakeResponse()
  await handler({
    fetchImpl: async () => { throw new Error("connect ECONNREFUSED") },
  })(fakeRequest({ method: "GET", url: `${ROUTE_PREFIX}/api/comfy` }), res)
  await settle(res)
  assert.equal(res.status, 502)
  assert.equal(res.json().error.code, "COMFYUI_UNAVAILABLE")
})

test("the ComfyUI address defaults beside the gateway and honours an override", () => {
  assert.equal(resolveComfyBaseUrl(undefined, "http://192.168.3.26:8780"), "http://192.168.3.26:8188")
  assert.equal(resolveComfyBaseUrl("http://10.0.0.5:8188/", "http://100.1.1.1:8780"), "http://10.0.0.5:8188")
  assert.throws(() => resolveComfyBaseUrl("ftp://10.0.0.5", "http://127.0.0.1:8780"))
})

