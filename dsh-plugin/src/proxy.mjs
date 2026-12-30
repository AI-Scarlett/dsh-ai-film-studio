/**
 * Host-side HTTP bridge between the browser workbench and the Film Integration
 * Gateway.
 *
 * The panel runs in the browser process, where the gateway token must never
 * live, so every operation goes through this same-origin route: the browser
 * asks for a catalog tool (or an upload/preview), the Host attaches the bearer
 * token and answers with JSON. Requests reuse Connection's Host/Origin fence and
 * browser-session authentication, and only catalog entries can be reached, so
 * the route is a closed allowlist rather than an open proxy.
 */

import { callGateway, callGatewayRaw, findTool, toolCatalog, timeoutForTool } from "./gateway-client.mjs"
import {
  createManagedPluginUpdatePlan,
  DEFAULT_UPDATE_REPO,
  executeManagedPluginUpdate,
  readPluginVersion,
  resolveLatestUpdate,
} from "./updater.mjs"
import { authorizeOwnerRequest } from "./request-auth.mjs"

// Version of the code actually running in Host memory. Re-reading package.json
// for diskVersion lets the panel spot an updated disk copy awaiting reload.
const LOADED_VERSION = readPluginVersion()

/** Absolute path prefix this plugin owns. */
export const ROUTE_PREFIX = "/film-studio"

/** Authenticated DSH Connection Fetch route for cross-platform plugin updates. */
export const UPDATE_FETCH_ROUTE = "/api/dsh-ai-film-studio/update"

/** Largest JSON command body accepted from the page. */
export const MAX_JSON_BYTES = 4 * 1024 * 1024

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "::1"])
const PROJECT_ID_PATTERN = /^[A-Za-z0-9_-]{1,80}$/
// Any printable file name, including CJK: path separators and Windows-reserved
// characters stay out so the value cannot escape the ingest directory. The
// gateway sanitizes the name again before writing the file.
const FILENAME_PATTERN = /^[^\u0000-\u001f\\/:*?"<>|]{1,200}$/

function json(res, status, value) {
  const body = JSON.stringify(value)
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
    "cache-control": "no-store",
  })
  res.end(body)
}

function fail(res, status, code, message) {
  json(res, status, { ok: false, error: { code, message } })
}

/** Read one JSON request body, refusing anything above the size cap. */
export function readJsonBody(req, limit = MAX_JSON_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on("data", (chunk) => {
      size += chunk.length
      if (size > limit) {
        reject(Object.assign(new Error("request body is too large"), { code: "BODY_TOO_LARGE" }))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on("end", () => {
      if (chunks.length === 0) {
        resolve({})
        return
      }
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"))
        resolve(parsed && typeof parsed === "object" ? parsed : {})
      } catch {
        reject(Object.assign(new Error("request body is not valid JSON"), { code: "BAD_JSON" }))
      }
    })
    req.on("error", reject)
  })
}

/** Report the configured gateway without revealing the token itself. */
export function gatewayState(baseUrl, token, { allowRemote = false, allowedHosts = [] } = {}, local = false) {
  let remote = false
  try {
    const host = new URL(baseUrl).hostname.toLowerCase()
    remote = !LOCAL_HOSTS.has(host)
  } catch {
    remote = false
  }
  return {
    gatewayBaseUrl: local ? "local" : baseUrl,
    local,
    remote: local ? false : remote,
    allowRemote,
    allowedHosts,
    tokenConfigured: local ? true : Boolean(token),
    tools: toolCatalog().length,
  }
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

/**
 * Build the route handler.
 *
 * @param options - gateway address, token resolver, and the Connection service
 *   used for authentication. `gateway` is injectable for tests.
 */
export function createProxyHandler({
  config = {},
  resolveToken,
  connection,
  gateway = { callGateway, callGatewayRaw },
  localMode = false,
  logger,
  fetchImpl = fetch,
  timeoutMs = 30000,
  longTimeoutMs = 180000,
  readVersion = readPluginVersion,
  loadedVersion = LOADED_VERSION,
  lookupRelease = resolveLatestUpdate,
  pluginManager,
  getPluginManager = () => pluginManager,
  updatePlugin,
  createUpdatePlan,
} = {}) {
  const planUpdate = createUpdatePlan || createManagedPluginUpdatePlan
  const applyUpdate = updatePlugin || executeManagedPluginUpdate
  const baseUrl = localMode ? "local" : (config.gatewayBaseUrl || "http://127.0.0.1:8780")
  const options = {
    allowRemote: config.allowRemoteGateway === true,
    allowedHosts: Array.isArray(config.allowedGatewayHosts) ? config.allowedGatewayHosts : [],
  }
  const token = () => (typeof resolveToken === "function" ? resolveToken(config) : "")
  const pendingUpdatePlans = new Map()

  // Status is local. This preview never supplies the plan or commit used
  // to install an update. Keep one lookup in flight per mounted handler.
  let preview, checking = false, expiresAt = 0
  function releasePreview(diskVersion) {
    if (preview?.versionKey === diskVersion && Date.now() < expiresAt) return preview.value
    if (!checking) {
      checking = true
      Promise.resolve().then(() => lookupRelease({ fetchImpl, currentVersion: diskVersion }))
        .then(value => {
          preview = { versionKey: diskVersion, value }
          expiresAt = Date.now() + 300_000
        }, error => {
          preview = { versionKey: diskVersion, value: { available: false, error: error?.code || "RELEASE_LOOKUP_FAILED" } }
          expiresAt = Date.now() + 30_000
        }).finally(() => { checking = false })
    }
    return { pending: true }
  }

  async function requireToken(res) {
    if (localMode) return "local"
    const value = token()
    if (!value) {
      fail(
        res,
        503,
        "GATEWAY_TOKEN_MISSING",
        `Film Studio token is not configured. Put it in ${config.gatewayTokenFile || "~/.dsh/film-studio.token"} or set ${config.gatewayTokenEnv || "FILM_STUDIO_API_TOKEN"}.`,
      )
      return undefined
    }
    return value
  }

  function authorized(req, res, peer) {
    const admission = authorizeOwnerRequest({ connection, req, peer })
    if (!admission.ok && admission.code === "CONNECTION_UNAVAILABLE") {
      fail(res, 503, "CONNECTION_UNAVAILABLE", "This Host has no browser Connection, so the workbench route is unavailable.")
      return false
    }
    if (!admission.ok) {
      json(res, admission.status, { ok: false, error: { code: admission.code, message: "Request is not an authenticated owner call." } })
      return false
    }
    return true
  }

  async function handleCall(req, res) {
    let payload
    try {
      payload = await readJsonBody(req)
    } catch (error) {
      const status = error.code === "BODY_TOO_LARGE" ? 413 : 400
      fail(res, status, error.code || "BAD_BODY", error.message)
      return
    }
    const toolName = payload.tool
    const tool = typeof toolName === "string" ? findTool(toolName) : undefined
    if (!tool) {
      fail(res, 400, "UNKNOWN_TOOL", `Unknown Film Studio operation: ${String(toolName)}`)
      return
    }
    const args = isPlainObject(payload.args) ? payload.args : {}
    const body = tool.method === "GET" ? undefined : (payload.body ?? args)
    const bearer = await requireToken(res)
    if (bearer === undefined) return
    try {
      const controller = new AbortController()
      res.once?.("close",()=>{ if (!res.writableEnded) controller.abort() })
      const result = await gateway.callGateway({
        signal:controller.signal,
        baseUrl, token: bearer, method: tool.method, path: tool.path, args, body, options,
        timeoutMs: timeoutForTool(tool.name, { timeoutMs, longTimeoutMs }),
      })
      json(res, 200, { ok: true, result })
    } catch (error) {
      const code = error?.code || "GATEWAY_ERROR"
      const status = typeof error?.status === "number" ? error.status : 502
      logger?.warn?.(`film-studio proxy: ${tool.name} failed: ${error?.message || error}`)
      json(res, status, { ok: false, error: { code, message: String(error?.message || error), status } })
    }
  }

  async function handleUpload(req, res, url) {
    const projectId = url.searchParams.get("project_id") || ""
    const kind = url.searchParams.get("kind") || "video"
    const filename = url.searchParams.get("filename") || "upload.bin"
    if (!PROJECT_ID_PATTERN.test(projectId)) {
      fail(res, 400, "INVALID_PROJECT_ID", "A valid project_id is required.")
      return
    }
    if (!PROJECT_ID_PATTERN.test(kind)) {
      fail(res, 400, "INVALID_KIND", "A valid asset kind is required.")
      return
    }
    if (!FILENAME_PATTERN.test(filename)) {
      fail(res, 400, "INVALID_FILENAME", "The file name is not accepted.")
      return
    }
    const bearer = await requireToken(res)
    if (bearer === undefined) return
    try {
      const upstream = await gateway.callGatewayRaw({
        baseUrl, token: bearer, method: "POST",
        path: "/api/projects/{project_id}/assets/upload",
        args: { project_id: projectId },
        query: { kind, filename },
        body: req,
        headers: { "content-type": req.headers["content-type"] || "application/octet-stream" },
        options,
        timeoutMs: 10 * 60 * 1000,
      })
      const text = await upstream.text()
      const parsed = text ? JSON.parse(text) : {}
      if (!upstream.ok) {
        const error = parsed?.error || {}
        json(res, upstream.status || 502, { ok: false, error: { code: error.code || "UPLOAD_FAILED", message: error.message || `gateway returned ${upstream.status}`, status: upstream.status } })
        return
      }
      json(res, 200, { ok: true, result: parsed })
    } catch (error) {
      logger?.warn?.(`film-studio proxy: upload failed: ${error?.message || error}`)
      fail(res, 502, error?.code || "UPLOAD_FAILED", String(error?.message || error))
    }
  }

  async function handleUpdatePlugin(req, res) {
    let payload
    try {
      payload = await readJsonBody(req, 16 * 1024)
    } catch (error) {
      fail(res, error.code === "BODY_TOO_LARGE" ? 413 : 400, error.code || "BAD_BODY", error.message)
      return
    }
    if (payload.confirm !== true) {
      fail(res, 409, "CONFIRMATION_REQUIRED", "The plugin update requires an explicit confirm=true request.")
      return
    }
    const planId = typeof payload.planId === "string" ? payload.planId : ""
    const plan = pendingUpdatePlans.get(planId)
    pendingUpdatePlans.delete(planId)
    if (!plan || plan.expiresAt <= Date.now()) {
      fail(res, 409, "UPDATE_PLAN_NOT_FOUND", "该更新计划已用过或已过期，请重新检查版本并确认。")
      return
    }
    try {
      const result = await applyUpdate({ plan, fetchImpl, pluginManager: getPluginManager() })
      json(res, 200, { ok: true, result })
    } catch (error) {
      logger?.warn?.(`film-studio proxy: plugin update failed: ${error?.message || error}`)
      json(res, 502, { ok: false, error: { code: error?.code || "UPDATE_FAILED", message: String(error?.message || error) } })
    }
  }

  return async function handle(req, res, peer) {
    try {
      const url = new URL(req.url || "/", "http://film-studio.invalid")
      if (!url.pathname.startsWith(ROUTE_PREFIX)) {
        fail(res, 404, "NOT_FOUND", "Unknown Film Studio route.")
        return
      }
      const route = url.pathname.slice(ROUTE_PREFIX.length)
      const method = (req.method || "GET").toUpperCase()
      const isRead = method === "GET" || method === "HEAD"
      if (isRead) {
        if (route === "/api/update-plan") {
          if (!authorized(req, res, peer)) return
          try {
            const now = Date.now()
            for (const [id, plan] of pendingUpdatePlans) if (plan.expiresAt <= now) pendingUpdatePlans.delete(id)
            const plan = await planUpdate({ repoSpec: config.updateRepo || "", fetchImpl, pluginManager: getPluginManager() })
            if (plan.id && !plan.summary?.upToDate && !plan.summary?.manual) pendingUpdatePlans.set(plan.id, plan)
            while (pendingUpdatePlans.size > 8) pendingUpdatePlans.delete(pendingUpdatePlans.keys().next().value)
            json(res, 200, { ok: true, result: plan.summary })
          } catch (error) {
            const code = error?.code || "UPDATE_PLAN_FAILED"
            const status = code === "UPDATE_RECOVERY_REQUIRED" || code === "UPDATE_BUSY" ? 409 : 502
            json(res, status, { ok: false, error: { code, message: String(error?.message || error) } })
          }
          return
        }
        if (route === "/api/state") {
          if (!authorized(req, res, peer)) return
          const diskVersion = readVersion()
          json(res, 200, {
            ok: true,
            result: {
              ...gatewayState(baseUrl, token(), options, localMode),
              pluginVersion: loadedVersion,
              diskVersion,
              updateRepo: config.updateRepo || DEFAULT_UPDATE_REPO,
              updateTargetPolicy: config.updateRepo ? "configured-pinned-source-required" : "resolve-github-latest-release-tag-before-confirmation",
              ...(config.updateRepo ? {} : { latestRelease: releasePreview(diskVersion) }),
            },
          })
          return
        }
        fail(res, 404, "NOT_FOUND", "Unknown Film Studio route.")
        return
      }
      if (method !== "POST") {
        json(res, 405, { ok: false, error: { code: "METHOD_NOT_ALLOWED", message: "Only GET, HEAD and POST are supported." } })
        return
      }
      if (route === "/api/call") {
        if (!authorized(req, res, peer)) return
        await handleCall(req, res)
        return
      }
      if (route === "/api/update-plugin") {
        if (!authorized(req, res, peer)) return
        await handleUpdatePlugin(req, res)
        return
      }
      if (route === "/upload") {
        if (!authorized(req, res, peer)) return
        await handleUpload(req, res, url)
        return
      }
      fail(res, 404, "NOT_FOUND", "Unknown Film Studio route.")
    } catch (error) {
      logger?.warn?.(`film-studio proxy: unhandled failure: ${error?.stack || error}`)
      if (!res.headersSent) fail(res, 500, "PROXY_FAILURE", "The Film Studio bridge failed to answer.")
      else res.destroy()
    }
  }
}

/**
 * Update route over DSH's authenticated Connection Fetch API. Unlike the
 * legacy webServer route, this works when a host does not expose the browser
 * Connection requestRejection method (notably some Desktop/Web host builds).
 * Authentication is performed by Connection before this handler is called.
 */
export function createPluginUpdateFetchHandler({
  config = {},
  pluginManager,
  getPluginManager = () => pluginManager,
  fetchImpl = fetch,
  logger,
  createUpdatePlan,
  updatePlugin,
  now = Date.now,
} = {}) {
  const planUpdate = createUpdatePlan || createManagedPluginUpdatePlan
  const applyUpdate = updatePlugin || executeManagedPluginUpdate
  const pendingUpdatePlans = new Map()
  const headers = {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
  }
  const respond = (status, payload) => new Response(JSON.stringify(payload), { status, headers })

  return async function handleUpdateRequest(request) {
    const method = String(request?.method || "GET").toUpperCase()
    if (method === "GET") {
      try {
        const timestamp = now()
        for (const [id, plan] of pendingUpdatePlans) {
          if (plan.expiresAt <= timestamp) pendingUpdatePlans.delete(id)
        }
        const plan = await planUpdate({ repoSpec: config.updateRepo || "", fetchImpl, pluginManager: getPluginManager() })
        if (plan.id && !plan.summary?.upToDate && !plan.summary?.manual) pendingUpdatePlans.set(plan.id, plan)
        while (pendingUpdatePlans.size > 8) pendingUpdatePlans.delete(pendingUpdatePlans.keys().next().value)
        return respond(200, { ok: true, result: plan.summary })
      } catch (error) {
        const code = error?.code || "UPDATE_PLAN_FAILED"
        const status = code === "UPDATE_RECOVERY_REQUIRED" || code === "UPDATE_BUSY" ? 409 : 502
        logger?.warn?.(`film-studio updater: plan failed: ${error?.message || error}`)
        return respond(status, { ok: false, error: { code, message: String(error?.message || error).slice(0, 500) } })
      }
    }
    if (method !== "POST") {
      return respond(405, { ok: false, error: { code: "METHOD_NOT_ALLOWED", message: "Only GET and POST are supported." } })
    }
    const contentType = request?.headers?.get?.("content-type") || ""
    if (!/^application\/json(?:\s*;|$)/iu.test(contentType)) {
      return respond(415, { ok: false, error: { code: "UNSUPPORTED_MEDIA_TYPE", message: "The update request must use application/json." } })
    }
    let payload
    try {
      const body = await request.arrayBuffer()
      if (body.byteLength > 16 * 1024) {
        return respond(413, { ok: false, error: { code: "BODY_TOO_LARGE", message: "The update request is too large." } })
      }
      payload = JSON.parse(new TextDecoder().decode(body))
      if (!payload || typeof payload !== "object" || Array.isArray(payload)) payload = {}
    } catch {
      return respond(400, { ok: false, error: { code: "BAD_JSON", message: "The update request is not valid JSON." } })
    }
    if (payload.confirm !== true) {
      return respond(409, { ok: false, error: { code: "CONFIRMATION_REQUIRED", message: "The plugin update requires an explicit confirmation." } })
    }
    const planId = typeof payload.planId === "string" ? payload.planId : ""
    const plan = pendingUpdatePlans.get(planId)
    pendingUpdatePlans.delete(planId)
    if (!plan || plan.expiresAt <= now()) {
      return respond(409, { ok: false, error: { code: "UPDATE_PLAN_NOT_FOUND", message: "该更新计划已用过或已过期，请重新检查版本并确认。" } })
    }
    try {
      const result = await applyUpdate({ plan, fetchImpl, pluginManager: getPluginManager() })
      return respond(200, { ok: true, result })
    } catch (error) {
      logger?.warn?.(`film-studio updater: install failed: ${error?.message || error}`)
      return respond(502, { ok: false, error: { code: error?.code || "UPDATE_FAILED", message: String(error?.message || error).slice(0, 500) } })
    }
  }
}
