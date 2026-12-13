import { readFileSync } from "node:fs"

const registry = JSON.parse(readFileSync(new URL("./data/gateway-tools.json", import.meta.url), "utf8"))
const TOOLS = registry.tools

// Model-facing names become function names, and the API rejects anything
// outside this set with a 400 that aborts the whole request. A dot (as in the
// earlier film.create_project spelling) broke every turn, so the catalog is
// checked before registration.
export const TOOL_NAME_PATTERN = /^[A-Za-z0-9_-]+$/

export function assertToolName(name) {
  if (!TOOL_NAME_PATTERN.test(name)) {
    const error = new Error(
      `tool name "${name}" is not API-safe; use only A-Z, a-z, 0-9, "_" and "-"`,
    )
    error.code = "TOOL_NAME_INVALID"
    throw error
  }
  return name
}

export function toolCatalog() {
  return TOOLS.map(({ name, method, path, long_running }) => ({ name: assertToolName(name), method, path, long_running: long_running === true }))
}

export const LONG_RUNNING_TOOLS = new Set(TOOLS.filter((tool) => tool.long_running).map((tool) => tool.name))

/** Keep long project operations aligned with the Host LLM's 180-second deadline. */
export function timeoutForTool(name, { timeoutMs = 30_000, longTimeoutMs = 180_000 } = {}) {
  const normal = Number(timeoutMs)
  const long = Number(longTimeoutMs)
  const safeNormal = Number.isFinite(normal) && normal > 0 ? normal : 30_000
  const safeLong = Number.isFinite(long) && long > 0 ? long : 180_000
  return LONG_RUNNING_TOOLS.has(String(name)) ? Math.max(safeNormal, safeLong) : safeNormal
}

/** Look one catalog tool up by its registered name. */
export function findTool(name) {
  return toolCatalog().find((tool) => tool.name === name)
}

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "::1"])

/**
 * Validate the gateway address.
 *
 * The default stays localhost-only. A reviewed LAN deployment opts in with
 * `allowRemote: true` and, preferably, `allowedHosts: ["film-gpu.lan"]` so a
 * mistyped or hijacked config cannot silently ship a bearer token to another
 * machine.
 */
export function resolveBaseUrl(baseUrl, { allowRemote = false, allowedHosts = [] } = {}) {
  const base = new URL(baseUrl)
  if (!["http:", "https:"].includes(base.protocol)) {
    const error = new Error("film gateway URL must use http or https")
    error.code = "GATEWAY_BAD_PROTOCOL"
    throw error
  }
  if (base.username || base.password) {
    const error = new Error("film gateway URL must not embed credentials")
    error.code = "GATEWAY_CREDENTIALS_IN_URL"
    throw error
  }
  const host = base.hostname.toLowerCase()
  if (!LOCAL_HOSTS.has(host)) {
    if (!allowRemote) {
      const error = new Error("film gateway must stay on localhost unless a reviewed remote deployment is configured")
      error.code = "GATEWAY_NOT_LOCAL"
      throw error
    }
    const allowed = (allowedHosts || []).map((item) => String(item).toLowerCase())
    if (allowed.length > 0 && !allowed.includes(host)) {
      const error = new Error(`film gateway host ${host} is not listed in allowedGatewayHosts`)
      error.code = "GATEWAY_HOST_NOT_ALLOWED"
      throw error
    }
  }
  return base
}

export function buildUrl(baseUrl, template, args = {}, options = {}) {
  const base = resolveBaseUrl(baseUrl, options)
  let path = template
  for (const [key, value] of Object.entries(args)) {
    if (value === undefined || value === null) continue
    path = path.replaceAll(`{${key}}`, encodeURIComponent(String(value)))
  }
  if (path.includes("{")) {
    const error = new Error("missing path parameter")
    error.code = "MISSING_PARAMETER"
    throw error
  }
  return new URL(path, base).toString()
}

export async function callGateway({ baseUrl, token, method, path, args = {}, body, options = {}, fetchImpl = fetch, timeoutMs = 30000 }) {
  const url = buildUrl(baseUrl, path, args, options)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetchImpl(url, {
      method,
      headers: {
        "content-type": "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    })
    const text = await response.text()
    const parsed = text ? JSON.parse(text) : {}
    if (!response.ok) {
      const error = new Error(parsed?.error?.message || `gateway returned ${response.status}`)
      error.code = parsed?.error?.code || "GATEWAY_ERROR"
      error.status = response.status
      throw error
    }
    return parsed
  } finally {
    clearTimeout(timer)
  }
}

/** Append query parameters that are present, leaving undefined/null/"" out. */
export function withQuery(url, query = {}) {
  const parsed = new URL(url)
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === "") continue
    parsed.searchParams.set(key, String(value))
  }
  return parsed.toString()
}

/**
 * Issue a gateway request whose response must stay a stream (asset upload,
 * rendered-file download) instead of a parsed JSON body. The caller owns the
 * returned Response and must cancel or consume its body.
 */
export async function callGatewayRaw({
  baseUrl, token, method, path, args = {}, query = {}, body, headers = {},
  options = {}, fetchImpl = fetch, timeoutMs = 120000,
}) {
  const url = withQuery(buildUrl(baseUrl, path, args, options), query)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetchImpl(url, {
      method,
      headers: {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body,
      signal: controller.signal,
      // Node's fetch streams a request body only in half-duplex mode; browsers
      // ignore the extra field.
      ...(body === undefined ? {} : { duplex: "half" }),
    })
    clearTimeout(timer)
    return response
  } catch (error) {
    clearTimeout(timer)
    throw error
  }
}
