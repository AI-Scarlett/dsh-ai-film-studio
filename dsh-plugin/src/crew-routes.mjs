/**
 * Host HTTP route for the 12-role virtual crew.
 *
 *   GET  /film-studio/crew/state?project_id=...
 *   POST /film-studio/crew/run   { project_id, role_id, model, input, project }
 *
 * The route never exposes the gateway token or provider keys; it only runs the
 * Host LLM bridge and persists role outputs in CrewStore.
 */
import { LlmBridgeError } from "./llm.mjs"
import { readJsonBody } from "./proxy.mjs"
import { publicRoles } from "./crew/roles.mjs"
import { runCrewRole } from "./crew/runner.mjs"

function sendJson(res, status, payload) {
  const text = JSON.stringify(payload)
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" })
  res.end(text)
}

export function createCrewHandler({ connection, bridge, store, ready, auditStore = null, logger }) {
  const authorized = (req) => {
    if (!connection || typeof connection.requestRejection !== "function") return false
    return connection.requestRejection(req) === undefined
  }

  return async function handle(req, res) {
    if (!authorized(req)) {
      sendJson(res, 401, { ok: false, error: { code: "UNAUTHORIZED", message: "Request is not an authenticated same-origin call." } })
      return
    }
    if (!bridge) {
      sendJson(res, 503, { ok: false, error: { code: "LLM_UNAVAILABLE", message: "This Host has no llm service." } })
      return
    }
    if (!store) {
      sendJson(res, 503, { ok: false, error: { code: "STORE_UNAVAILABLE", message: "The crew data directory is unavailable." } })
      return
    }
    try {
      await ready
      const url = new URL(String(req.url), "http://film-studio.invalid")
      const path = url.pathname.replace(/^\/film-studio\/crew/, "") || "/"
      if (req.method === "GET" && path === "/state") {
        const projectId = String(url.searchParams.get("project_id") || "")
        sendJson(res, 200, {
          ok: true,
          result: {
            roles: publicRoles(),
            outputs: projectId ? store.snapshot(projectId) : {},
          },
        })
        return
      }
      if (req.method === "POST" && path === "/run") {
        const body = await readJsonBody(req, 4 * 1024 * 1024)
        const project = body?.project && typeof body.project === "object" ? body.project : null
        const projectId = String(body?.project_id || project?.project_id || "")
        if (!projectId) {
          sendJson(res, 400, { ok: false, error: { code: "BAD_REQUEST", message: "project_id is required" } })
          return
        }
        const run = () => runCrewRole({
          bridge,
          store,
          roleId: body?.role_id,
          project: project || { project_id: projectId },
          model: body?.model,
          input: typeof body?.input === "string" ? body.input : "",
          auditStore,
        })
        const result = typeof bridge.withContext === "function"
          ? await bridge.withContext({ projectId, stage: `crew:${body?.role_id || "unknown"}`, budgetChars: body?.budget_chars }, run)
          : await run()
        sendJson(res, 200, { ok: true, result })
        return
      }
      sendJson(res, 404, { ok: false, error: { code: "NOT_FOUND", message: `未知接口：${path}` } })
    } catch (error) {
      const status = Number(error?.status) || (error instanceof LlmBridgeError
        ? (error.code === "LLM_NO_MODEL" ? 409 : error.code === "BAD_REQUEST" ? 400 : 502)
        : 500)
      if (!res.headersSent) {
        sendJson(res, status, { ok: false, error: { code: error?.code ?? "INTERNAL", message: String(error?.message ?? error) } })
      } else if (!res.writableEnded) {
        res.end()
      }
      logger?.warn?.(`film-studio crew: ${req.method} ${req.url} failed: ${error?.message || error}`)
    }
  }
}
