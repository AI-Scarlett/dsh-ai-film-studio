/**
 * Embedded project backend.
 *
 * The DSH plugin is a single install: no separate FastAPI gateway, no token and
 * no second service to start. This module implements the small project API the
 * workbench needs, backed by JSON files under the plugin's own data directory.
 *
 * Remote mode still exists for people who deliberately point at another
 * gateway; `gatewayBaseUrl` + `mode: "remote"` keeps the old HTTP path.
 */

import { randomUUID } from "node:crypto"
import { existsSync } from "node:fs"
import { mkdir, readFile, readdir, unlink, writeFile, rename } from "node:fs/promises"
import { homedir } from "node:os"
import { join } from "node:path"
import { parseDurationInteger } from "./storyboard/timing.mjs"
import { normalizeWorldDefaults } from "./character-profile.mjs"
import { openProjectDb, saveProjectRecord } from "./project-db.mjs"
import { writeProductionPack } from "./exporters/production-pack.mjs"

const now = () => new Date().toISOString()
const newId = (prefix) => `${prefix}_${randomUUID().replaceAll("-", "").slice(0, 12)}`

function normalizeImportedShotDurations(shot) {
  if (!shot || typeof shot !== "object") return
  for (const key of ["duration_sec", "duration_seconds"]) {
    if (shot[key] !== undefined && shot[key] !== null && shot[key] !== "") {
      const parsed = parseDurationInteger(shot[key])
      if (Number.isFinite(parsed) && parsed > 0) shot[key] = Math.max(1, parsed)
    }
  }
  for (const key of ["start_seconds", "end_seconds"]) {
    if (shot[key] !== undefined && shot[key] !== null && shot[key] !== "") {
      const num = Number(shot[key])
      if (Number.isFinite(num)) shot[key] = Math.max(0, Math.round(num))
    }
  }
}

function parsePositiveIntegerSeconds(value) {
  const num = typeof value === "number" ? value : Number(String(value ?? "").trim())
  if (!Number.isFinite(num) || !Number.isInteger(num) || num <= 0) {
    throw localError("invalid_payload", "duration_seconds must be a positive integer", 400)
  }
  return num
}

function localError(code, message, status = 400) {
  const error = new Error(message)
  error.code = code
  error.status = status
  return error
}

function clone(value) {
  return JSON.parse(JSON.stringify(value))
}

function projectCounts(project) {
  return {
    assets: Array.isArray(project.assets) ? project.assets.length : 0,
    shots: Array.isArray(project.shots) ? project.shots.length : 0,
    screenplays: Array.isArray(project.screenplays) ? project.screenplays.length : 0,
    reports: Array.isArray(project.analysis_reports) ? project.analysis_reports.length : 0,
  }
}

function normalizeCharacterItems(items) {
  if (!Array.isArray(items)) return []
  return items.map((raw) => {
    const item = clone(raw && typeof raw === "object" ? raw : { name: String(raw ?? "") })
    if (item.ethnicity !== undefined && item.ethnicity !== null) {
      item.ethnicity = String(item.ethnicity).trim()
    }
    if (item.cultural_style !== undefined && item.cultural_style !== null) {
      item.cultural_style = String(item.cultural_style).trim()
    }
    return item
  })
}

function summary(project) {
  return {
    project_id: project.project_id,
    name: project.name,
    brief: project.brief || "",
    stage: project.stage || "created",
    status: project.status || "draft",
    updated_at: project.updated_at,
    created_at: project.created_at,
    counts: projectCounts(project),
    narrative_design: project.narrative_design || null,
    story_development: project.story_development || null,
    world_defaults: project.world_defaults || { ethnicity: "", cultural_style: "" },
  }
}

export function resolveDataDir(config = {}) {
  const configured = typeof config.localDataDir === "string" ? config.localDataDir.trim() : ""
  if (configured) return configured
  const home = process.env.DSH_HOME || join(homedir(), ".dsh")
  return join(home, "film-studio-data")
}

export const PROJECT_ID_PATTERN = /^[A-Za-z0-9_-]{1,80}$/
export const MAX_UPLOAD_BYTES = 200 * 1024 * 1024
const UPLOAD_EXTENSIONS = new Set(["png", "jpg", "jpeg", "webp", "gif", "mp4", "webm", "mov", "mp3", "wav", "json", "txt", "md"])

export function assertProjectId(projectId) {
  const value = String(projectId || "")
  if (!PROJECT_ID_PATTERN.test(value)) {
    throw localError("invalid_project_id", "project_id contains unsupported characters", 400)
  }
  return value
}

export function createLocalBackend(config = {}) {
  const dataDir = resolveDataDir(config)
  const db = openProjectDb(dataDir)
  const projectsRoot = join(dataDir, "projects")

  const projectDir = (projectId) => join(projectsRoot, assertProjectId(projectId))
  const projectFile = (projectId) => join(projectDir(projectId), "project.json")
  const revisionsDir = (projectId) => join(projectDir(projectId), "revisions")

  let opened = null
  async function open() {
    if (!opened) {
      opened = (async () => {
        await mkdir(projectsRoot, { recursive: true })
        return dataDir
      })()
    }
    return opened
  }

  async function readProject(projectId) {
    try {
      return JSON.parse(await readFile(projectFile(projectId), "utf8"))
    } catch {
      throw localError("not_found", `project ${projectId} not found`, 404)
    }
  }

  const writeQueues = new Map()
  const MAX_REVISIONS = 50
  async function withProjectWrite(projectId, task) {
    const key = String(projectId || "_global")
    const previous = writeQueues.get(key) || Promise.resolve()
    const current = previous.catch(() => {}).then(task)
    writeQueues.set(key, current)
    try {
      return await current
    } finally {
      if (writeQueues.get(key) === current) writeQueues.delete(key)
    }
  }

  async function atomicWrite(target, content) {
    const temporary = `${target}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`
    await writeFile(temporary, content, typeof content === "string" ? "utf8" : undefined)
    await rename(temporary, target)
  }

  async function pruneRevisions(projectId) {
    const directory = revisionsDir(projectId)
    let names = []
    try {
      names = (await readdir(directory)).filter((name) => /^\d+\.json$/.test(name))
    } catch {
      return
    }
    const ordered = names.sort((left, right) => Number.parseInt(left, 10) - Number.parseInt(right, 10))
    for (const stale of ordered.slice(0, Math.max(0, ordered.length - MAX_REVISIONS))) {
      await unlink(join(directory, stale)).catch(() => {})
    }
  }

  async function persist(project, event) {
      await open()
      const revision = Number(project.revision || 0) + 1
      project.revision = revision
      project.updated_at = now()
      await mkdir(projectDir(project.project_id), { recursive: true })
      await atomicWrite(projectFile(project.project_id), JSON.stringify(project, null, 2))
      await mkdir(revisionsDir(project.project_id), { recursive: true })
      const snapshot = { revision, event, at: project.updated_at, counts: projectCounts(project), project: clone(project) }
      await atomicWrite(join(revisionsDir(project.project_id), `${revision}.json`), JSON.stringify(snapshot, null, 2))
      await pruneRevisions(project.project_id)
      saveProjectRecord(db, project)
      return project
  }

  async function listProjects() {
    await open()
    let entries = []
    try {
      entries = await readdir(projectsRoot, { withFileTypes: true })
    } catch {
      return []
    }
    const result = []
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      try {
        result.push(summary(await readProject(entry.name)))
      } catch { /* ignore a half-written project */ }
    }
    return result.sort((left, right) => String(right.updated_at).localeCompare(String(left.updated_at)))
  }

  async function listRevisions(projectId) {
    await open()
    let names = []
    try {
      names = (await readdir(revisionsDir(projectId))).filter((name) => /^\d+\.json$/.test(name))
    } catch {
      throw localError("not_found", `project ${projectId} not found`, 404)
    }
    const revisions = []
    for (const name of names) {
      try {
        const item = JSON.parse(await readFile(join(revisionsDir(projectId), name), "utf8"))
        revisions.push({ revision: item.revision, event: item.event, at: item.at, counts: item.counts || {} })
      } catch { /* skip malformed */ }
    }
    return revisions.sort((left, right) => Number(left.revision) - Number(right.revision))
  }

  function route(path) {
    return new URL(path, "http://film-studio.local")
  }

  async function mutateProject(projectId, event, change) {
    return withProjectWrite(projectId, async () => {
      const project = await readProject(projectId)
      const result = await change(project)
      await persist(project, event)
      return result === undefined ? project : result
    })
  }

  async function callGateway({ method, path, args = {}, body } = {}) {
    await open()
    let resolvedPath = String(path || "")
    for (const [key, value] of Object.entries(args)) {
      if (value === undefined || value === null) continue
      resolvedPath = resolvedPath.replaceAll(`{${key}}`, encodeURIComponent(String(value)))
    }
    const url = route(resolvedPath)
    const query = url.searchParams
    const projectId = args.project_id || query.get("project_id") || ""
    const methodName = String(method || "GET").toUpperCase()

    if (url.pathname === "/api/projects" && methodName === "POST") {
      const name = String(body?.name ?? "").trim()
      if (!name) throw localError("invalid_payload", "project name is required", 400)
      const project = {
        project_id: newId("project"),
        name,
        brief: String(body?.brief ?? ""),
        narrative_design: null,
        story_development: null,
        world_defaults: normalizeWorldDefaults(body?.world_defaults ?? body),
        owner: null,
        status: "draft",
        stage: "created",
        created_at: now(),
        updated_at: now(),
        assets: [],
        analysis_reports: [],
        characters: [],
        locations: [],
        screenplays: [],
        storyboards: [],
        shots: [],
        reviews: [],
        exports: [],
        events: [],
        skipped_stages: [],
        revision: 0,
      }
      await persist(project, "project_created")
      return project
    }
    if (url.pathname === "/api/projects" && methodName === "GET") {
      return { projects: await listProjects() }
    }
    if (!projectId) throw localError("invalid_payload", "project_id is required", 400)

    if (url.pathname === `/api/projects/${projectId}` && methodName === "GET") {
      return readProject(projectId)
    }
    if (url.pathname === `/api/projects/${projectId}` && methodName === "PUT") {
      return mutateProject(projectId, "project_updated", async (project) => {
      if (body?.name !== undefined) {
        if (!String(body.name).trim()) throw localError("invalid_payload", "project name is required", 400)
        project.name = String(body.name).trim()
      }
      if (body?.brief !== undefined) project.brief = String(body.brief)
      if (body?.story_development !== undefined) {
        if (!body.story_development || typeof body.story_development !== "object") throw localError("invalid_payload", "story_development must be an object", 400)
        project.story_development = body.story_development
      }
      if (body?.narrative !== undefined) {
        if (!body.narrative || typeof body.narrative !== "object") throw localError("invalid_payload", "narrative must be an object", 400)
        project.narrative_design = body.narrative
      }
      if (body?.world_defaults !== undefined || body?.default_ethnicity !== undefined || body?.default_cultural_style !== undefined) {
        if (body?.world_defaults !== undefined && (!body.world_defaults || typeof body.world_defaults !== "object")) {
          throw localError("invalid_payload", "world_defaults must be an object", 400)
        }
        project.world_defaults = normalizeWorldDefaults({
          ...(project.world_defaults || {}),
          ...(body?.world_defaults || {}),
          ...(body?.default_ethnicity !== undefined ? { ethnicity: body.default_ethnicity } : {}),
          ...(body?.default_cultural_style !== undefined ? { cultural_style: body.default_cultural_style } : {}),
        })
      }
      return project
      })
    }

    if (url.pathname === `/api/projects/${projectId}/analysis` && methodName === "POST") {
      return mutateProject(projectId, "analysis_imported", async (project) => {
      const latest = project.screenplays[project.screenplays.length - 1]
      if (!latest) throw localError("screenplay_required", "save a screenplay before importing its breakdown", 409)
      if (!["approved", "locked"].includes(latest.status)) throw localError("screenplay_review_required", "approve or lock the screenplay before importing its breakdown", 409)
      const declared = body?.screenplay_version ?? body?.source?.screenplay_version
      if (declared !== undefined && Number(declared) !== Number(latest.version)) {
        throw localError("screenplay_version_mismatch", "breakdown does not match the latest screenplay version", 409)
      }
      if (!body || typeof body !== "object") throw localError("invalid_payload", "analysis document is required", 400)
      const document = clone(body)
      document.project_id = projectId
      document.analysis_version = Number(document.analysis_version || project.analysis_reports.length + 1)
      document.status = document.status || "draft"
      if (Array.isArray(document.shots)) {
        for (const shot of document.shots) normalizeImportedShotDurations(shot)
      }
      project.analysis_reports.push(document)
      if (Array.isArray(document.characters)) project.characters = normalizeCharacterItems(document.characters)
      if (Array.isArray(document.scenes)) project.locations = clone(document.scenes)
      project.shots = (project.shots || []).filter((shot) => shot.source !== "decomposition" && !String(shot.shot_id || shot.id || "").startsWith("decomp_"))
      if (Array.isArray(document.shots)) {
        for (const shot of document.shots) {
          const item = clone(shot)
          normalizeImportedShotDurations(item)
          item.shot_id = item.shot_id || newId("decomp")
          item.source = "decomposition"
          item.screenplay_version = latest.version
          item.status = item.status || "draft"
          project.shots.push(item)
        }
      }
      project.stage = "analysis_imported"
      return document
      })
    }

    if (url.pathname === `/api/projects/${projectId}/screenplay` && methodName === "PUT") {
      return mutateProject(projectId, "screenplay_saved", async (project) => {
      const current = project.screenplays[project.screenplays.length - 1]
      if (current?.status === "locked") throw localError("locked", "locked screenplay cannot be overwritten", 409)
      if (current?.status === "approved" && body?.revision_request !== true) {
        throw localError("confirmation_required", "approved screenplay cannot be overwritten without an explicit revision request", 409)
      }
      const item = {
        screenplay_id: newId("screenplay"),
        version: (current?.version || 0) + 1,
        title: String(body?.title || "未命名剧本"),
        body: String(body?.body || ""),
        author: String(body?.author || "user"),
        status: "draft",
        created_at: now(),
      }
      if (!item.body.trim()) throw localError("invalid_payload", "screenplay body is required", 400)
      project.screenplays.push(item)
      project.stage = "screenplay"
      return item
      })
    }

    if (url.pathname === `/api/projects/${projectId}/characters` && methodName === "PUT") {
      return mutateProject(projectId, "characters_saved", async (project) => {
        project.characters = normalizeCharacterItems(body?.items)
        return { characters: project.characters }
      })
    }
    if (url.pathname === `/api/projects/${projectId}/scenes` && methodName === "PUT") {
      return mutateProject(projectId, "locations_saved", async (project) => {
        project.locations = Array.isArray(body?.items) ? clone(body.items) : []
        return { locations: project.locations }
      })
    }
    if (url.pathname === `/api/projects/${projectId}/storyboards` && methodName === "POST") {
      return mutateProject(projectId, "storyboard_created", async (project) => {
      const item = {
        storyboard_id: newId("storyboard"),
        title: String(body?.title || "分镜表"),
        shot_ids: Array.isArray(body?.shot_ids) ? body.shot_ids.map(String) : [],
        created_at: now(),
      }
      project.storyboards.push(item)
      project.stage = "storyboard"
      return item
      })
    }
    if (url.pathname === `/api/projects/${projectId}/shots/apply` && methodName === "POST") {
      return mutateProject(projectId, "shot_prompts_applied", async (project) => {
      const patches = Array.isArray(body?.shots) ? body.shots : []
      if (patches.length === 0) throw localError("invalid_payload", "shots must not be empty", 400)
      const editable = new Set(["prompt", "negative_prompt", "reference_assets", "parameters", "duration_seconds", "seed", "scene_id"])
      const resolved = patches.map((patch) => {
        const shot = project.shots.find((item) => item.shot_id === patch.shot_id || item.id === patch.shot_id)
        if (!shot) throw localError("not_found", `shot ${patch.shot_id} not found`, 404)
        if (patch.duration_seconds !== undefined && patch.duration_seconds !== null) {
          parsePositiveIntegerSeconds(patch.duration_seconds)
        }
        return [shot, patch]
      })
      for (const [shot, patch] of resolved) {
        for (const [key, value] of Object.entries(patch)) {
          if (key === "shot_id" || !editable.has(key)) continue
          shot[key] = key === "duration_seconds" && value !== undefined && value !== null
            ? parsePositiveIntegerSeconds(value)
            : value
        }
        shot.updated_at = now()
      }
      return resolved.map(([shot]) => shot)
      })
    }
    const shotMatch = url.pathname.match(new RegExp(`^/api/projects/${projectId}/shots/([^/]+)$`))
    if (shotMatch && methodName === "PUT") {
      return mutateProject(projectId, "shot_updated", async (project) => {
      const shot = project.shots.find((item) => item.shot_id === decodeURIComponent(shotMatch[1]) || item.id === decodeURIComponent(shotMatch[1]))
      if (!shot) throw localError("not_found", "shot not found", 404)
      if (body?.duration_seconds !== undefined && body?.duration_seconds !== null) {
        parsePositiveIntegerSeconds(body.duration_seconds)
      }
      const editable = new Set(["prompt", "negative_prompt", "reference_assets", "parameters", "duration_seconds", "seed", "scene_id"])
      for (const [key, value] of Object.entries(body || {})) {
        if (!editable.has(key)) continue
        shot[key] = key === "duration_seconds" && value !== undefined && value !== null
          ? parsePositiveIntegerSeconds(value)
          : value
      }
      shot.updated_at = now()
      return shot
      })
    }

    if (url.pathname === "/api/reviews" && methodName === "POST") {
      return mutateProject(projectId, "review_recorded", async (project) => {
      const decision = String(body?.decision || "")
      if (!["approved", "rejected", "needs_review"].includes(decision)) throw localError("invalid_review", "invalid review decision", 400)
      const review = {
        review_id: newId("review"),
        target_type: String(body?.target_type || "screenplay"),
        target_id: String(body?.target_id || ""),
        decision,
        reviewer: String(body?.reviewer || "user"),
        notes: String(body?.notes || ""),
        created_at: now(),
      }
      if (review.target_type === "screenplay") {
        const item = project.screenplays.find((entry) => entry.screenplay_id === review.target_id)
        if (!item) throw localError("not_found", "screenplay not found", 404)
        item.status = decision === "approved" ? "approved" : decision === "rejected" ? "rejected" : "needs_review"
      } else if (review.target_type === "shot") {
        const item = project.shots.find((entry) => entry.shot_id === review.target_id || entry.id === review.target_id)
        if (item) item.review_status = decision
      }
      project.reviews.push(review)
      return review
      })
    }

    if (url.pathname === `/api/projects/${projectId}/skip` && methodName === "POST") {
      return mutateProject(projectId, "stage_skipped", async (project) => {
      const entry = {
        stage: String(body?.stage || ""),
        reason: String(body?.reason || ""),
        skipped_at: now(),
      }
      if (!entry.stage.trim() || !entry.reason.trim()) throw localError("invalid_payload", "stage and reason are required", 400)
      project.skipped_stages.push(entry)
      return entry
      })
    }

    if (url.pathname === `/api/projects/${projectId}/revisions` && methodName === "GET") {
      return { revisions: await listRevisions(projectId) }
    }
    const restoreMatch = url.pathname.match(new RegExp(`^/api/projects/${projectId}/revisions/([^/]+)/restore$`))
    if (restoreMatch && methodName === "POST") {
      const serial = Number(decodeURIComponent(restoreMatch[1]))
      if (!Number.isInteger(serial) || serial < 1) throw localError("invalid_revision", "revision must be a number", 400)
      let snapshot
      try {
        snapshot = JSON.parse(await readFile(join(revisionsDir(projectId), `${serial}.json`), "utf8"))
      } catch {
        throw localError("not_found", "revision not found", 404)
      }
      const restored = clone(snapshot.project)
      restored.revision = project.revision
      await persist(restored, "revision_restored")
      return restored
    }

    if (url.pathname === `/api/projects/${projectId}/export` && methodName === "POST") {
      return mutateProject(projectId, "project_exported", async (project) => {
      const destination = join(dataDir, "exports", projectId)
      const written = await writeProductionPack(project, destination, body?.vendor || "hailuo", { modality: body?.modality || "t2v" })
      const record = { export_id: newId("export"), path: written.files.json, files: written.files, status: written.gate?.pack_kind === "formal" ? "completed" : "draft_preview", gate: written.gate, created_at: now() }
      project.exports.push(record)
      project.stage = "exported"
      return record
      })
    }

    throw localError("not_found", `unknown local route ${methodName} ${url.pathname}`, 404)
  }

  async function readBody(body) {
    if (!body) return Buffer.alloc(0)
    if (Buffer.isBuffer(body)) return body
    if (typeof body.arrayBuffer === "function") return Buffer.from(await body.arrayBuffer())
    const chunks = []
    for await (const chunk of body) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
    return Buffer.concat(chunks)
  }

  async function callGatewayRaw({ path, args = {}, query = {}, body, headers = {} } = {}) {
    await open()
    const url = route(path)
    if (url.pathname !== "/api/projects/{project_id}/assets/upload" && !url.pathname.endsWith("/assets/upload")) {
      throw localError("not_found", `unknown local upload route ${url.pathname}`, 404)
    }
    const projectId = args.project_id || ""
    assertProjectId(projectId)
    return mutateProject(projectId, "asset_uploaded", async (project) => {
    const kind = String(query.kind || "image")
    const filename = String(query.filename || "upload.bin").replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 120) || "upload.bin"
    const content = await readBody(body)
    if (content.length === 0) throw localError("empty_upload", "request body is empty", 400)
    if (content.length > MAX_UPLOAD_BYTES) throw localError("upload_too_large", "upload exceeds 200 MB", 413)
    const extension = filename.split(".").pop()?.toLowerCase() || ""
    if (!UPLOAD_EXTENSIONS.has(extension)) throw localError("unsupported_upload", "file type is not accepted", 415)
    const destination = join(dataDir, "ingest", assertProjectId(projectId))
    await mkdir(destination, { recursive: true })
    const target = join(destination, `${newId("upload")}-${filename}`)
    await writeFile(target, content)
    const asset = { asset_id: newId("asset"), path: target, kind, source: "upload", bytes: content.length, created_at: now() }
    project.assets.push(asset)
    return new Response(JSON.stringify(asset), { status: 200, headers: { "content-type": "application/json", ...headers } })
    })
  }

  return {
    dataDir,
    open,
    callGateway,
    callGatewayRaw,
    state: () => ({
      gatewayBaseUrl: "local",
      remote: false,
      allowRemote: false,
      allowedHosts: [],
      tokenConfigured: true,
      local: true,
      tools: 16,
      dataDir,
    }),
  }
}

export { localError }
