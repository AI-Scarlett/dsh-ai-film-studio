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
import { Readable } from "node:stream"

import { callGateway, callGatewayRaw, findTool, toolCatalog } from "./gateway-client.mjs"

/** Absolute path prefix this plugin owns. */
export const ROUTE_PREFIX = "/film-studio"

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
export function gatewayState(baseUrl, token, { allowRemote = false, allowedHosts = [] } = {}) {
  let remote = false
  try {
    const host = new URL(baseUrl).hostname.toLowerCase()
    remote = !LOCAL_HOSTS.has(host)
  } catch {
    remote = false
  }
  return {
    gatewayBaseUrl: baseUrl,
    remote,
    allowRemote,
    allowedHosts,
    tokenConfigured: Boolean(token),
    tools: toolCatalog().length,
  }
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

/**
 * ComfyUI runs beside the gateway on port 8188. By default it is reached on
 * the gateway host, so a LAN-only plugin configuration also reaches ComfyUI
 * over the LAN; an explicit `comfyuiBaseUrl` overrides that.
 */
export function resolveComfyBaseUrl(configured, gatewayBaseUrl) {
  const explicit = typeof configured === "string" ? configured.trim() : ""
  const candidate = explicit || (() => {
    const url = new URL(gatewayBaseUrl)
    url.port = "8188"
    url.pathname = "/"
    url.search = ""
    url.hash = ""
    return url.toString()
  })()
  const url = new URL(candidate)
  if (!["http:", "https:"].includes(url.protocol)) {
    throw new Error("comfyui URL must use http or https")
  }
  if (url.username || url.password) {
    throw new Error("comfyui URL must not embed credentials")
  }
  return url.toString().replace(/\/+$/, "")
}

/** Reduce one ComfyUI queue tuple to the fields the workbench displays. */
export function summarizeComfyItem(item) {
  if (!Array.isArray(item)) return { number: null, promptId: null, kinds: [] }
  const prompt = item[2] && typeof item[2] === "object" ? item[2] : {}
  const kinds = []
  for (const node of Object.values(prompt)) {
    const kind = node && typeof node === "object" ? node.class_type : undefined
    if (typeof kind === "string" && !kinds.includes(kind)) kinds.push(kind)
  }
  return { number: item[0] ?? null, promptId: item[1] ?? null, kinds: kinds.slice(0, 8) }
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
  logger,
  fetchImpl = fetch,
  timeoutMs = 30000,
} = {}) {
  const baseUrl = config.gatewayBaseUrl || "http://127.0.0.1:8780"
  const options = {
    allowRemote: config.allowRemoteGateway === true,
    allowedHosts: Array.isArray(config.allowedGatewayHosts) ? config.allowedGatewayHosts : [],
  }
  const comfyBaseUrl = resolveComfyBaseUrl(config.comfyuiBaseUrl, baseUrl)
  const token = () => (typeof resolveToken === "function" ? resolveToken(config) : "")

  async function requireToken(res) {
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

  function authorized(req, res) {
    if (!connection || typeof connection.requestRejection !== "function") {
      fail(res, 503, "CONNECTION_UNAVAILABLE", "This Host has no browser Connection, so the workbench route is unavailable.")
      return false
    }
    const rejection = connection.requestRejection(req)
    if (rejection !== undefined) {
      json(res, rejection, { ok: false, error: { code: "UNAUTHORIZED", message: "Request is not an authenticated same-origin call." } })
      return false
    }
    return true
  }

  async function handleComfyQueue(res) {
    if (!comfyBaseUrl) {
      fail(res, 503, "COMFYUI_UNCONFIGURED", "ComfyUI is not configured for this host.")
      return
    }
    try {
      const [queueResponse, statsResponse] = await Promise.all([
        fetchImpl(`${comfyBaseUrl}/queue`, { signal: AbortSignal.timeout(5000) }),
        fetchImpl(`${comfyBaseUrl}/system_stats`, { signal: AbortSignal.timeout(5000) }).catch(() => null),
      ])
      if (!queueResponse.ok) {
        fail(res, 502, "COMFYUI_UNAVAILABLE", `ComfyUI answered ${queueResponse.status}`)
        return
      }
      const queue = await queueResponse.json()
      let version = null
      if (statsResponse && statsResponse.ok) {
        try {
          const stats = await statsResponse.json()
          version = stats?.system?.comfyui_version ?? null
        } catch { /* version is optional */ }
      }
      const running = Array.isArray(queue.queue_running) ? queue.queue_running : []
      const pending = Array.isArray(queue.queue_pending) ? queue.queue_pending : []
      json(res, 200, {
        ok: true,
        result: {
          baseUrl: comfyBaseUrl,
          version,
          running: running.slice(0, 20).map(summarizeComfyItem),
          pending: pending.slice(0, 20).map(summarizeComfyItem),
        },
      })
    } catch (error) {
      logger?.warn?.(`film-studio proxy: ComfyUI queue failed: ${error?.message || error}`)
      fail(res, 502, "COMFYUI_UNAVAILABLE", String(error?.message || error))
    }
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
      const result = await gateway.callGateway({
        baseUrl, token: bearer, method: tool.method, path: tool.path, args, body, options, timeoutMs,
      })
      json(res, 200, { ok: true, result })
    } catch (error) {
      const code = error?.code || "GATEWAY_ERROR"
      const status = typeof error?.status === "number" ? error.status : 502
      logger?.warn?.(`film-studio proxy: ${tool.name} failed: ${error?.message || error}`)
      json(res, 200, { ok: false, error: { code, message: String(error?.message || error), status } })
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
        json(res, 200, { ok: false, error: { code: error.code || "UPLOAD_FAILED", message: error.message || `gateway returned ${upstream.status}`, status: upstream.status } })
        return
      }
      json(res, 200, { ok: true, result: parsed })
    } catch (error) {
      logger?.warn?.(`film-studio proxy: upload failed: ${error?.message || error}`)
      fail(res, 502, error?.code || "UPLOAD_FAILED", String(error?.message || error))
    }
  }

  async function handleView(req, res, url) {
    const filename = url.searchParams.get("filename") || ""
    const subfolder = url.searchParams.get("subfolder") || ""
    const type = url.searchParams.get("type") || "output"
    if (!filename) {
      fail(res, 400, "INVALID_FILENAME", "A rendered filename is required.")
      return
    }
    const bearer = await requireToken(res)
    if (bearer === undefined) return
    try {
      const upstream = await gateway.callGatewayRaw({
        baseUrl, token: bearer, method: "GET", path: "/api/comfy/view",
        query: { filename, subfolder, type }, options, timeoutMs: 120000,
      })
      if (!upstream.ok) {
        const text = await upstream.text()
        let message = `gateway returned ${upstream.status}`
        try {
          message = JSON.parse(text)?.error?.message || message
        } catch { /* keep the status message */ }
        fail(res, 502, "VIEW_FAILED", message)
        return
      }
      const headers = {
        "content-type": upstream.headers.get("content-type") || "application/octet-stream",
        "cache-control": "no-store",
      }
      const length = upstream.headers.get("content-length")
      if (length) headers["content-length"] = length
      res.writeHead(200, headers)
      if (!upstream.body) {
        res.end()
        return
      }
      const stream = Readable.fromWeb(upstream.body)
      stream.on("error", () => res.destroy())
      stream.pipe(res)
    } catch (error) {
      logger?.warn?.(`film-studio proxy: preview failed: ${error?.message || error}`)
      fail(res, 502, error?.code || "VIEW_FAILED", String(error?.message || error))
    }
  }

  return async function handle(req, res) {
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
        if (route === "/api/state") {
          if (!authorized(req, res)) return
          json(res, 200, { ok: true, result: gatewayState(baseUrl, token(), options) })
          return
        }
        if (route === "/api/comfy") {
          if (!authorized(req, res)) return
          await handleComfyQueue(res)
          return
        }
        if (route === "/view") {
          if (!authorized(req, res)) return
          await handleView(req, res, url)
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
        if (!authorized(req, res)) return
        await handleCall(req, res)
        return
      }
      if (route === "/upload") {
        if (!authorized(req, res)) return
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
