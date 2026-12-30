import test from "node:test"
import assert from "node:assert/strict"
import { Readable, Writable } from "node:stream"

import { createProxyHandler, gatewayState, readJsonBody, ROUTE_PREFIX } from "../src/proxy.mjs"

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
    lookupRelease: async () => ({ available: false }),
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

test("long running project operations receive the configured long timeout", async () => {
  const seen = {}
  const res = new FakeResponse()
  const longHandler = createProxyHandler({
    config: { gatewayBaseUrl: "http://127.0.0.1:8780" },
    connection,
    resolveToken: () => "secret-token",
    lookupRelease: async () => ({ available: false }),
    timeoutMs: 30_000,
    longTimeoutMs: 210_000,
    gateway: { callGateway: async (input) => { Object.assign(seen, input); return { export_id: "e1" } } },
  })
  await longHandler(fakeRequest({
    method: "POST",
    url: `${ROUTE_PREFIX}/api/call`,
    body: { tool: "film_export_project", args: { project_id: "project_1" }, body: {} },
  }), res)
  await settle(res)
  assert.equal(seen.timeoutMs, 210_000)
})

test("a gateway failure is reported as a structured envelope", async () => {
  const res = new FakeResponse()
  const error = Object.assign(new Error("project not found"), { code: "not_found", status: 404 })
  await handler({ gateway: { callGateway: async () => { throw error } } })(
    fakeRequest({ method: "POST", url: `${ROUTE_PREFIX}/api/call`, body: { tool: "film_get_project", args: { project_id: "x" } } }), res)
  await settle(res)
  assert.equal(res.status, 404)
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
  assert.equal(gatewayState("http://100.106.208.57:8780", "t").tools >= 15, true)
})

test("local mode needs no token and reports itself as configured", async () => {
  assert.equal(gatewayState("local", "", {}, true).tokenConfigured, true)
  const calls = []
  const localGateway = {
    callGateway: async (input) => {
      calls.push(input)
      return { project_id: "project_local" }
    },
    callGatewayRaw: async () => new Response("{}", { status: 200 }),
  }
  const localHandler = createProxyHandler({
    config: { gatewayBaseUrl: "local" },
    localMode: true,
    lookupRelease: async () => ({ available: false }),
    gateway: localGateway,
    connection,
    resolveToken: () => "",
    logger: { warn: () => {} },
  })
  const stateRes = new FakeResponse()
  await localHandler(fakeRequest({ method: "GET", url: `${ROUTE_PREFIX}/api/state` }), stateRes)
  await settle(stateRes)
  assert.equal(stateRes.json().result.tokenConfigured, true)
  assert.equal(stateRes.json().result.local, true)

  const callRes = new FakeResponse()
  await localHandler(fakeRequest({
    method: "POST",
    url: `${ROUTE_PREFIX}/api/call`,
    body: { tool: "film_list_projects", args: {} },
  }), callRes)
  await settle(callRes)
  assert.equal(callRes.json().ok, true)
  assert.equal(calls.length, 1)
})

test("readJsonBody parses a JSON object and rejects malformed input", async () => {
  assert.deepEqual(await readJsonBody(Readable.from([Buffer.from('{"a":1}')])), { a: 1 })
  await assert.rejects(() => readJsonBody(Readable.from([Buffer.from("{oops")])), (error) => error.code === "BAD_JSON")
})

test("state reports running and disk plugin versions and update-plugin invokes the updater", async () => {
  const seen = []
  const plan = {
    id: "plan-1",
    expiresAt: Date.now() + 60_000,
    summary: { planId: "plan-1", version: "0.10.2", tag: "v0.10.2", commit: "a".repeat(40), profiles: [{ name: "desktop", currentVersion: "0.10.1" }] },
  }
  const h = handler({
    loadedVersion: "0.10.1",
    readVersion: () => "0.10.2",
    createUpdatePlan: async () => plan,
    updatePlugin: async (opts) => {
      seen.push(opts)
      return { success: true, results: [{ profile: "desktop", updatedVersion: "0.10.2", commit: "abcdef1" }] }
    },
  })

  const stateRes = new FakeResponse()
  await h(fakeRequest({ method: "GET", url: `${ROUTE_PREFIX}/api/state` }), stateRes)
  await settle(stateRes)
  assert.equal(stateRes.status, 200)
  const state = stateRes.json()
  assert.equal(state.ok, true)
  assert.equal(state.result.pluginVersion, "0.10.1")
  assert.equal(state.result.diskVersion, "0.10.2")
  assert.equal(state.result.updateRepo, "github:AI-Scarlett/dsh-ai-film-studio")

  const updatePlanRes = new FakeResponse()
  await h(fakeRequest({ method: "GET", url: `${ROUTE_PREFIX}/api/update-plan` }), updatePlanRes)
  await settle(updatePlanRes)
  assert.equal(updatePlanRes.status, 200)
  assert.equal(updatePlanRes.json().result.planId, "plan-1")

  const rejected = new FakeResponse()
  await handler({ connection: { requestRejection: () => 403 }, updatePlugin: async () => ({}) })(
    fakeRequest({ method: "POST", url: `${ROUTE_PREFIX}/api/update-plugin`, body: {} }), rejected)
  await settle(rejected)
  assert.equal(rejected.status, 403)

  const updateRes = new FakeResponse()
  const missingConfirm = new FakeResponse()
  await h(fakeRequest({ method: "POST", url: `${ROUTE_PREFIX}/api/update-plugin`, body: {} }), missingConfirm)
  await settle(missingConfirm)
  assert.equal(missingConfirm.status, 409)
  assert.equal(missingConfirm.json().error.code, "CONFIRMATION_REQUIRED")
  assert.equal(seen.length, 0)

  await h(fakeRequest({ method: "POST", url: `${ROUTE_PREFIX}/api/update-plugin`, body: { confirm: true, planId: "plan-1" } }), updateRes)
  await settle(updateRes)
  assert.equal(updateRes.status, 200)
  assert.equal(seen.length, 1)
  assert.equal(seen[0].plan.id, "plan-1")
  assert.equal(typeof seen[0].fetchImpl, "function")
  assert.equal(updateRes.json().ok, true)
  assert.equal(updateRes.json().result.results[0].updatedVersion, "0.10.2")

  const replayRes = new FakeResponse()
  await h(fakeRequest({ method: "POST", url: `${ROUTE_PREFIX}/api/update-plugin`, body: { confirm: true, planId: "plan-1" } }), replayRes)
  await settle(replayRes)
  assert.equal(replayRes.status, 409)
  assert.equal(replayRes.json().error.code, "UPDATE_PLAN_NOT_FOUND")

  const failingHandler = handler({
    createUpdatePlan: async () => ({ ...plan, id: "plan-2", summary: { ...plan.summary, planId: "plan-2" } }),
    updatePlugin: async () => {
      throw new Error("network unreachable")
    },
  })
  const failRes = new FakeResponse()
  const failPlanRes = new FakeResponse()
  await failingHandler(fakeRequest({ method: "GET", url: `${ROUTE_PREFIX}/api/update-plan` }), failPlanRes)
  await settle(failPlanRes)
  await failingHandler(fakeRequest({ method: "POST", url: `${ROUTE_PREFIX}/api/update-plugin`, body: { confirm: true, planId: "plan-2" } }), failRes)
  await settle(failRes)
  assert.equal(failRes.status, 502)
  assert.equal(failRes.json().ok, false)
  assert.match(failRes.json().error.message, /network unreachable/)
})

test("update plan and execution routes enforce both authentication failures", async () => {
  for (const status of [401, 403]) {
    const h = handler({ connection: { requestRejection: () => status }, createUpdatePlan: async () => { throw new Error("must not run") }, updatePlugin: async () => { throw new Error("must not run") } })
    const planRes = new FakeResponse()
    await h(fakeRequest({ method: "GET", url: `${ROUTE_PREFIX}/api/update-plan` }), planRes)
    await settle(planRes)
    assert.equal(planRes.status, status)
    const updateRes = new FakeResponse()
    await h(fakeRequest({ method: "POST", url: `${ROUTE_PREFIX}/api/update-plugin`, body: { confirm: true, planId: "guess" } }), updateRes)
    await settle(updateRes)
    assert.equal(updateRes.status, status)
  }
})



async function readState(h) {
  const res = new FakeResponse()
  await h(fakeRequest({ url: ROUTE_PREFIX + "/api/state" }),res)
  await settle(res)
  return res.json().result
}

test("状态查询不等待远程版本，合并并发请求，磁盘版本变化重新取值", async () => {
  let calls = 0, finish, version = "0.18.20"
  const h = handler({
    readVersion: () => version,
    lookupRelease: async ({currentVersion}) => {
      calls++
      assert.equal(currentVersion,version)
      return new Promise(resolve => { finish = resolve })
    },
  })
  const results = await Promise.all([readState(h),readState(h)])
  assert.ok(results.every(r => r.latestRelease.pending && r.diskVersion===version))
  assert.equal(calls,1)
  finish({available:true,tag:"v0.18.21"})
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal((await readState(h)).latestRelease.tag,"v0.18.21")
  assert.equal(calls,1)
  version = "0.18.21"
  assert.ok((await readState(h)).latestRelease.pending)
  assert.equal(calls,2)
  finish({available:false})
})
test("版本服务离线不阻塞本机状态，配置固定源不访问默认仓库",async()=>{
  let calls=0
  const lookupRelease = async()=>{ calls++;throw Error("offline") }
  const h=handler({lookupRelease})
  assert.ok((await readState(h)).latestRelease.pending)
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal((await readState(h)).latestRelease.error,"RELEASE_LOOKUP_FAILED")
  assert.equal((await readState(handler({config:{updateRepo:"pinned"},lookupRelease}))).latestRelease,undefined)
  assert.equal(calls,1)
})
