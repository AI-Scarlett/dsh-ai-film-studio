const TOOLS = [
  ["film.create_project", "POST", "/api/projects"],
  ["film.get_project", "GET", "/api/projects/{project_id}"],
  ["film.list_projects", "GET", "/api/projects"],
  ["film.import_analysis", "POST", "/api/projects/{project_id}/analysis"],
  ["film.update_screenplay", "PUT", "/api/projects/{project_id}/screenplay"],
  ["film.update_cast", "PUT", "/api/projects/{project_id}/characters"],
  ["film.update_locations", "PUT", "/api/projects/{project_id}/scenes"],
  ["film.create_storyboard", "POST", "/api/projects/{project_id}/storyboards"],
  ["film.create_shot", "POST", "/api/shots?project_id={project_id}"],
  ["film.render_shot", "POST", "/api/shots/{shot_id}/render?project_id={project_id}"],
  ["film.get_render_status", "GET", "/api/shots/{shot_id}/renders?project_id={project_id}"],
  ["film.review_shot", "POST", "/api/reviews?project_id={project_id}"],
  ["film.export_project", "POST", "/api/projects/{project_id}/export"],
  ["gpu.get_status", "GET", "/api/gpu/status"],
  ["gpu.get_queue", "GET", "/api/gpu/queue"],
  ["gpu.submit_task", "POST", "/api/gpu/tasks"],
  ["gpu.cancel_task", "POST", "/api/gpu/tasks/{task_id}/cancel"],
  ["gpu.enter_maintenance", "POST", "/api/gpu/maintenance"],
  ["gpu.exit_maintenance", "POST", "/api/gpu/maintenance/exit"],
]

export function toolCatalog() {
  return TOOLS.map(([name, method, path]) => ({ name, method, path }))
}

export function buildUrl(baseUrl, template, args = {}) {
  const base = new URL(baseUrl)
  if (base.protocol !== "http:" || !["127.0.0.1", "localhost"].includes(base.hostname)) {
    const error = new Error("film gateway must stay on localhost unless a reviewed remote deployment is configured")
    error.code = "GATEWAY_NOT_LOCAL"
    throw error
  }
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

export async function callGateway({ baseUrl, token, method, path, args = {}, body, fetchImpl = fetch, timeoutMs = 15000 }) {
  const url = buildUrl(baseUrl, path, args)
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

export function presentResult(result) {
  const status = result?.system_status || result?.status || result?.project_id || "ok"
  return {
    render: `Film Studio: ${status}`,
    presentationMeta: { status: String(status).slice(0, 80) },
  }
}
