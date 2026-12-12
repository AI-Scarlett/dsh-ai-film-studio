import { readFileSync } from "node:fs"
import { readFile, realpath, stat } from "node:fs/promises"
import { createHash } from "node:crypto"
import { homedir } from "node:os"
import { isAbsolute, join, relative, resolve } from "node:path"

import { callGateway, callGatewayRaw, toolCatalog, timeoutForTool } from "./gateway-client.mjs"
import { createProxyHandler, ROUTE_PREFIX, readJsonBody } from "./proxy.mjs"
import { createLocalBackend } from "./local-backend.mjs"
import { LlmBridge } from "./llm.mjs"
import { assertScreenplayApprovedForBreakdown, createAiHandler, decomposeScreenplay, optimizeScreenplay, scoreScreenplay, writeScreenplay } from "./ai.mjs"
import { loadRules } from "./storyboard/engine.mjs"
import { StorageManager } from "./storyboard/storage.mjs"
import { createStoryboardHandler, generateStoryboard, learnPromptGenes, redrawStoryboardShot } from "./storyboard-routes.mjs"
import { CrewStore } from "./crew/store.mjs"
import { publicRoles } from "./crew/roles.mjs"
import { runCrewRole } from "./crew/runner.mjs"
import { createCrewHandler } from "./crew-routes.mjs"
import { ProductionAuditStore, auditProductionArtifact } from "./production-constraints.mjs"
import { compileImagePrompt } from "./storyboard/image-prompt-compiler.mjs"
import { recommendVendorProfiles } from "./storyboard/vendor-selector.mjs"
import { runProductionStage } from "./crew/stage-engines.mjs"
import { persistStagePlan, runProductionPipeline } from "./crew/pipeline.mjs"
import { validateScreenplayReview } from "./screenplay-review.mjs"
import { createArtifact } from "./artifact-contracts.mjs"

export const name = "dsh-ai-film-studio"
export const inject = ["tools"]

const DEFAULT_TOKEN_ENV = "FILM_STUDIO_API_TOKEN"
const DEFAULT_TOKEN_FILE = join(homedir(), ".dsh", "film-studio.token")

function createProductionConstraintsHandler({ bridge, connection, store, ready, logger }) {
  const send = (res, status, payload) => {
    const text = JSON.stringify(payload)
    res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" })
    res.end(text)
  }
  const authorized = (req) => connection?.requestRejection?.(req) === undefined
  return async function handle(req, res) {
    if (!authorized(req)) {
      send(res, 401, { ok: false, error: { code: "UNAUTHORIZED", message: "Request is not an authenticated same-origin call." } })
      return
    }
    try {
      await ready
      const url = new URL(String(req.url), "http://film-studio.invalid")
      const path = url.pathname.replace(/^\/film-studio\/constraints/, "") || "/"
      if (req.method === "GET" && path === "/audits") {
        send(res, 200, { ok: true, result: { audits: store.list(url.searchParams.get("project_id") || "") } })
        return
      }
      if (req.method !== "POST" || path !== "/audit") {
        send(res, 404, { ok: false, error: { code: "NOT_FOUND", message: "Unknown production constraints route." } })
        return
      }
      const payload = await readJsonBody(req, 2 * 1024 * 1024)
      const text = payload?.text ?? payload?.artifact
      const audit = await auditProductionArtifact({
        bridge,
        stage: payload?.stage,
        text,
        context: payload?.context || {},
        selection: payload?.model || payload?.selection,
      }).catch((error) => {
        if (error?.code === "LLM_NO_MODEL" || error?.code === "LLM_UNAVAILABLE") {
          return auditProductionArtifact({ stage: payload?.stage, text, context: payload?.context || {} })
        }
        throw error
      })
      const record = await store.save({
        projectId: payload?.project_id || payload?.projectId || "",
        audit,
        fingerprint: ProductionAuditStore.fingerprint(audit.stage, text),
      })
      send(res, 200, { ok: true, result: record })
    } catch (error) {
      logger?.warn?.(`production constraints audit failed: ${String(error?.message ?? error)}`)
      const code = error?.code || "AUDIT_FAILED"
      const status = Number(error?.status) || (code === "LLM_NO_MODEL" ? 409 : ["BAD_REQUEST", "BAD_JSON", "BODY_TOO_LARGE"].includes(code) ? 400 : 502)
      send(res, status, { ok: false, error: { code, message: String(error?.message ?? error) } })
    }
  }
}

// DSH 0.2 requires every tool to declare its canonical output; the gateway
// returns JSON objects whose shape depends on the endpoint, so the schema stays
// permissive and the renderer serializes the value for the model.
const GATEWAY_OUTPUT = {
  schema: { type: "object", additionalProperties: true },
  render: (_args, value) => [{ type: "text", text: JSON.stringify(value) }],
}

/**
 * Resolve the gateway token lazily, per call.
 *
 * Order: inline config, environment variable, token file. Reading the file on
 * every call means a rotated token takes effect without reinstalling the
 * bundle or restarting DSH.
 */
export function resolveToken(config = {}, env = process.env) {
  const inline = config.gatewayToken
  if (typeof inline === "string" && inline.trim()) return inline.trim()
  const envName = config.gatewayTokenEnv || DEFAULT_TOKEN_ENV
  const fromEnv = env[envName]
  if (fromEnv && fromEnv.trim()) return fromEnv.trim()
  const file = config.gatewayTokenFile || DEFAULT_TOKEN_FILE
  try {
    return readFileSync(file, "utf8").trim()
  } catch {
    return ""
  }
}

export function apply(ctx, config = {}) {
  // Standalone is the default: projects live in the plugin's own data dir and
  // no second process or token is required. Remote gateways are opt-in.
  const localMode = config.mode !== "remote"
  const sharedStoreDir = config.localDataDir || join(config.dshHome || process.env.DSH_HOME || join(homedir(), ".dsh"), "film-studio-data")
  const localBackend = localMode ? createLocalBackend({ localDataDir: sharedStoreDir, frameImageRoot: config.storyboardDataDir || sharedStoreDir }) : null
  const localReady = localBackend ? localBackend.open() : null
  const baseUrl = localMode ? "local" : (config.gatewayBaseUrl || "http://127.0.0.1:8780")
  const tokenEnv = config.gatewayTokenEnv || DEFAULT_TOKEN_ENV
  const timeoutMs = Number(config.requestTimeoutMs || 30000)
  const longTimeoutMs = Number(config.longRequestTimeoutMs || 180000)
  // Remote gateways are opt-in. Point gatewayBaseUrl at the Ubuntu GPU
  // machine and set allowRemoteGateway plus, ideally, an explicit host list.
  const options = {
    allowRemote: config.allowRemoteGateway === true,
    allowedHosts: Array.isArray(config.allowedGatewayHosts) ? config.allowedGatewayHosts : [],
  }
  const readProjectSnapshot = async (projectId) => {
    const id = String(projectId || "").trim()
    if (!id) throw Object.assign(new Error("project_id is required"), { code: "BAD_REQUEST" })
    if (localBackend) {
      await localReady
      return localBackend.callGateway({ method: "GET", path: "/api/projects/{project_id}", args: { project_id: id } })
    }
    const token = resolveToken(config)
    if (!token) throw Object.assign(new Error("Film Studio token is not configured"), { code: "GATEWAY_TOKEN_MISSING" })
    return callGateway({ baseUrl, token, method: "GET", path: "/api/projects/{project_id}", args: { project_id: id }, options, timeoutMs })
  }
  const syncedFrameAssets = new Map()
  const resolveRemoteFrameAsset = async (projectId, filePath, record) => {
    const root = resolve(storyboardStore?.dir || sharedStoreDir)
    const relativePath = String(record?.relative_path || "")
    if (!/^frame-images\/[A-Za-z0-9_-]+\/frame_[A-Fa-f0-9]+\.png$/u.test(relativePath)) {
      throw Object.assign(new Error("首尾帧记录路径无效"), { code: "FRAME_IMAGE_PATH_INVALID" })
    }
    const expectedFile = resolve(root, ...relativePath.split("/"))
    const suppliedFile = resolve(String(filePath || ""))
    if (expectedFile !== suppliedFile) {
      throw Object.assign(new Error("首尾帧路径超出工作室数据目录"), { code: "FRAME_IMAGE_PATH_INVALID" })
    }
    let realRoot, file
    try {
      [realRoot, file] = await Promise.all([realpath(root), realpath(expectedFile)])
    } catch {
      throw Object.assign(new Error("首尾帧文件不存在"), { code: "FRAME_IMAGE_PATH_INVALID" })
    }
    const pathFromRoot = relative(realRoot, file)
    if (!pathFromRoot || pathFromRoot.startsWith("..") || isAbsolute(pathFromRoot)) {
      throw Object.assign(new Error("首尾帧符号链接超出工作室数据目录"), { code: "FRAME_IMAGE_PATH_INVALID" })
    }
    const info = await stat(file)
    if (!info.isFile() || info.size !== Number(record.bytes) || info.size > 20 * 1024 * 1024) {
      throw Object.assign(new Error("首尾帧文件大小与记录不一致"), { code: "FRAME_IMAGE_INTEGRITY_FAILED" })
    }
    const bytes = await readFile(file)
    const hash = createHash("sha256").update(bytes).digest("hex")
    if (hash !== record.sha256 || !bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
      throw Object.assign(new Error("首尾帧文件 SHA-256 校验失败"), { code: "FRAME_IMAGE_INTEGRITY_FAILED" })
    }
    if (localMode) return file
    if (syncedFrameAssets.has(file)) return syncedFrameAssets.get(file)
    const token = resolveToken(config)
    if (!token) throw Object.assign(new Error("Film Studio token is not configured"), { code: "GATEWAY_TOKEN_MISSING" })
    const response = await callGatewayRaw({
      baseUrl,
      token,
      method: "POST",
      path: "/api/projects/{project_id}/assets/upload",
      args: { project_id: projectId },
      query: { kind: "image", filename: `${String(record.shot_id).replace(/[^A-Za-z0-9._-]/g, "_")}-${record.boundary}-${record.frame_id}.png` },
      body: bytes,
      headers: { "content-type": "image/png" },
      options,
      timeoutMs: 10 * 60 * 1000,
    })
    let payload = {}
    try { payload = await response.json() } catch { /* report below */ }
    if (!response.ok || typeof payload?.path !== "string") {
      throw Object.assign(new Error(payload?.error?.message || "无法把首尾帧上传到远程 Gateway"), { code: payload?.error?.code || "FRAME_IMAGE_SYNC_FAILED", status: response.status || 502 })
    }
    syncedFrameAssets.set(file, payload.path)
    return payload.path
  }
  const writeProjectSnapshot = async (projectId, body) => {
    const id = String(projectId || "").trim()
    if (!id) throw Object.assign(new Error("project_id is required"), { code: "BAD_REQUEST" })
    const { storyboard_shots: storyboardShots, storyboard_frame_images: storyboardFrameImages, ...projectPatch } = body || {}
    if (Array.isArray(storyboardFrameImages)) projectPatch.storyboard_frame_images = storyboardFrameImages
    if (localBackend) {
      await localReady
      await localBackend.callGateway({ method: "PUT", path: "/api/projects/{project_id}", args: { project_id: id }, body: projectPatch })
    } else {
      const token = resolveToken(config)
      if (!token) throw Object.assign(new Error("Film Studio token is not configured"), { code: "GATEWAY_TOKEN_MISSING" })
      await callGateway({ baseUrl, token, method: "PUT", path: "/api/projects/{project_id}", args: { project_id: id }, body: projectPatch, options, timeoutMs })
    }
    if (Array.isArray(storyboardShots) && storyboardShots.length) {
      const project = await readProjectSnapshot(id)
      for (const storyboardShot of storyboardShots) {
        const shotId = String(storyboardShot?.shot_id || storyboardShot?.id || "")
        const filmShot = (project.shots || []).find((item) => String(item.shot_id || item.id) === shotId)
        if (!filmShot) continue
        const prior = filmShot.parameters?.storyboard && typeof filmShot.parameters.storyboard === "object" ? filmShot.parameters.storyboard : {}
        const storyboard = { ...prior, ...storyboardShot }
        for (const [field, hashField] of [["first_frame_image", "first_frame_sha256"], ["last_frame_image", "last_frame_sha256"]]) {
          if (typeof storyboard[field] === "string" && storyboard[field]) {
            const boundary = field === "first_frame_image" ? "start" : "end"
            const frameRecord = (storyboardFrameImages || []).find((item) => String(item.shot_id) === shotId && item.boundary === boundary && item.sha256 === storyboard[hashField])
            if (!frameRecord) throw Object.assign(new Error(`镜头 ${shotId} 的${boundary === "start" ? "首帧" : "尾帧"}没有匹配的 SHA-256 记录`), { code: "FRAME_IMAGE_INTEGRITY_FAILED" })
            storyboard[field] = await resolveRemoteFrameAsset(id, storyboard[field], frameRecord)
          }
          if (!storyboard[field]) delete storyboard[hashField]
        }
        const patch = { parameters: { ...(filmShot.parameters || {}), storyboard } }
        if (localBackend) {
          await localBackend.callGateway({ method: "PUT", path: "/api/projects/{project_id}/shots/{shot_id}", args: { project_id: id, shot_id: shotId }, body: patch })
        } else {
          const token = resolveToken(config)
          await callGateway({ baseUrl, token, method: "PUT", path: "/api/projects/{project_id}/shots/{shot_id}", args: { project_id: id, shot_id: shotId }, body: patch, options, timeoutMs })
        }
      }
    }
    return await readProjectSnapshot(id)
  }
  // Storyboard Studio is merged into this Host: its rules and the shared JSON
  // library live beside the gateway tools, so the workbench and the agent use
  // the same locked assets and learned genes as the standalone bundle.
  let storyboardRules
  let storyboardStore
  let storyboardReady
  try {
    storyboardRules = loadRules()
    storyboardStore = new StorageManager({
      dataDir: config.storyboardDataDir || sharedStoreDir,
      legacyDataDir: config.storyboardDataDir ? "" : join(config.dshHome || process.env.DSH_HOME || join(homedir(), ".dsh"), "storyboard-studio"),
      referenceRoots: [sharedStoreDir],
    })
    storyboardReady = storyboardStore.open()
    storyboardReady.catch((error) => {
      ctx.logger?.warn?.(`dsh-ai-film-studio: storyboard data dir unavailable: ${String(error?.message ?? error)}`)
    })
  } catch (error) {
    ctx.logger?.warn?.(`dsh-ai-film-studio: storyboard engine unavailable: ${String(error?.message ?? error)}`)
    storyboardReady = Promise.reject(error)
    storyboardReady.catch(() => { /* reported when a route or tool asks */ })
  }
  // Virtual crew: 12 role definitions + per-project structured outputs. It
  // shares the Host LLM bridge but stores separately from the storyboard lab.
  let crewStore
  let crewReady
  try {
    crewStore = new CrewStore({
      dataDir: config.crewDataDir || sharedStoreDir,
      legacyDataDir: config.crewDataDir ? "" : join(config.dshHome || process.env.DSH_HOME || join(homedir(), ".dsh"), "film-studio-crew"),
    })
    crewReady = crewStore.open()
  } catch (error) {
    ctx.logger?.warn?.(`dsh-ai-film-studio: crew store unavailable: ${String(error?.message ?? error)}`)
    crewReady = Promise.reject(error)
    crewReady.catch(() => { /* reported when a route or tool asks */ })
  }
  const tools = toolCatalog()
  const productionAuditStore = new ProductionAuditStore({ dataDir: config.auditDataDir || sharedStoreDir, legacyDataDir: config.auditDataDir ? "" : join(config.dshHome || process.env.DSH_HOME || join(homedir(), ".dsh"), "film-studio-audits") })
  const productionAuditReady = productionAuditStore.open()
  productionAuditReady.catch((error) => {
    ctx.logger?.warn?.(`dsh-ai-film-studio: production audit store unavailable: ${String(error?.message ?? error)}`)
  })
  if (ctx.tools && typeof ctx.tools.register === "function") {
    for (const tool of tools) {
      ctx.tools.register({
        name: tool.name,
        description: localMode
          ? `Film Studio local operation: ${tool.method} ${tool.path}`
          : `Call the Film Integration Gateway: ${tool.method} ${tool.path}`,
        parameters: { type: "object", additionalProperties: true },
        output: GATEWAY_OUTPUT,
        async execute(args = {}) {
          if (localMode) {
            await localReady
            return localBackend.callGateway({
              method: tool.method,
              path: tool.path,
              args,
              body: tool.method === "GET" ? undefined : args.body || args,
            })
          }
          const token = resolveToken(config)
          if (!token) {
            const error = new Error(
              `Film Studio token is not configured. Put it in ${config.gatewayTokenFile || DEFAULT_TOKEN_FILE}, or set ${tokenEnv}.`,
            )
            error.code = "GATEWAY_TOKEN_MISSING"
            throw error
          }
          return callGateway({
            baseUrl,
            token,
            method: tool.method,
            path: tool.path,
            args,
            body: tool.method === "GET" ? undefined : args.body || args,
            options,
            timeoutMs: timeoutForTool(tool.name, { timeoutMs, longTimeoutMs }),
          })
        },
      })
    }
  }

  // The DSH model bridge is optional: a profile without `llm` keeps the gateway
  // tools and the browser route simply reports LLM_UNAVAILABLE.
  let llmBridge = null
  let bridgeWaiters = []
  const setLlmBridge = (bridge) => {
    llmBridge = bridge
    for (const resolve of bridgeWaiters) resolve(bridge)
    bridgeWaiters = []
  }
  const waitForLlm = (waitMs = 15000) => new Promise((resolve) => {
    if (llmBridge) {
      resolve(llmBridge)
      return
    }
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      resolve(null)
    }, waitMs)
    bridgeWaiters.push((bridge) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(bridge)
    })
  })
  let aiCtxDefaultModel = null
  const registerAiTool = (name, description, run) => {
    if (!ctx.tools || typeof ctx.tools.register !== "function") return
    ctx.tools.register({
      name,
      description,
      parameters: { type: "object", additionalProperties: true },
      output: GATEWAY_OUTPUT,
      async execute(args = {}) {
        const bridge = await waitForLlm()
        if (!bridge) {
          const error = new Error("The DSH llm service is unavailable; configure a model route first.")
          error.code = "LLM_UNAVAILABLE"
          throw error
        }
        return run(bridge, args)
      },
    })
  }
  registerAiTool(
    "film_score_screenplay",
    "Score one screenplay with one or more DSH models and return per-model scores, dimensions, problems and suggestions.",
    (bridge, args) => scoreScreenplay(bridge, args),
  )
  registerAiTool(
    "film_optimize_screenplay",
    "Rewrite a screenplay from review opinions with one chosen DSH model and return the new title and body.",
    (bridge, args) => optimizeScreenplay(bridge, args),
  )
  registerAiTool(
    "film_write_screenplay",
    "AI screenwriter: mode='create' expands a synopsis into a short-drama screenplay; mode='revise' rewrites the current body using review diagnostics and an optional doctor draft. Returns {title, body, provider, model}.",
    (bridge, args) => writeScreenplay(bridge, args),
  )
  registerAiTool(
    "film_list_crew_roles",
    "List the 12 fixed virtual-crew roles (01 screenwriter … 12 continuity supervisor), their departments, upstream/downstream and delivery contracts.",
    async () => ({ roles: publicRoles() }),
  )
  registerAiTool(
    "film_run_crew_role",
    "Run one virtual-crew role for a project. Args: project_id, role_id (01–12 or key), model {provider,model}, input (extra instruction/synopsis), optional project snapshot. Fetch the project from the gateway when project is omitted; returns {output,state}.",
    async (bridge, args = {}) => {
      if (!crewStore) {
        const error = new Error("The crew data directory is unavailable; check DSH_HOME permissions.")
        error.code = "STORE_UNAVAILABLE"
        throw error
      }
      await crewReady
      let project = args.project && typeof args.project === "object" ? args.project : null
      const projectId = String(args.project_id || project?.project_id || "")
      if (!projectId) throw Object.assign(new Error("project_id is required"), { code: "BAD_REQUEST" })
      if (!project) {
        if (localMode) {
          await localReady
          project = await localBackend.callGateway({
            method: "GET",
            path: "/api/projects/{project_id}",
            args: { project_id: projectId },
          })
        } else {
          const token = resolveToken(config)
          if (!token) {
            const error = new Error(`Film Studio token is not configured. Put it in ${config.gatewayTokenFile || DEFAULT_TOKEN_FILE}, or set ${tokenEnv}.`)
            error.code = "GATEWAY_TOKEN_MISSING"
            throw error
          }
          project = await callGateway({
            baseUrl,
            token,
            method: "GET",
            path: "/api/projects/{project_id}",
            args: { project_id: projectId },
            options,
            timeoutMs,
          })
        }
      }
      return runCrewRole({
        bridge,
        store: crewStore,
        roleId: args.role_id,
        project,
        model: args.model || args.selection,
        input: typeof args.input === "string" ? args.input : "",
        auditStore: productionAuditStore,
      })
    },
  )
  registerAiTool(
    "film_run_production_stage",
    "Run one isolated production pipeline stage: director, camera, or performance. Requires a project snapshot and returns typed output, integrity, audit, and cost metrics.",
    async (bridge, args = {}) => {
      const stage = String(args.stage || "")
      if (!["director", "camera", "performance"].includes(stage)) throw Object.assign(new Error("stage must be director, camera, or performance"), { code: "BAD_REQUEST" })
      if (!args.project || typeof args.project !== "object") throw Object.assign(new Error("project snapshot is required"), { code: "BAD_REQUEST" })
      const selection = args.model || args.selection || bridge.current()
      const result = await runProductionStage({ bridge, stage, project: args.project, selection, signal: args.signal })
      const projectId = String(args.project.project_id || "")
      if (storyboardStore && projectId && result.output) {
        const artifact = createArtifact({
          artifactId: `${stage}:${projectId}`,
          artifactType: stage === "director" ? "director_plan" : stage === "camera" ? "camera_plan" : "performance_plan",
          projectId,
          version: storyboardStore.listArtifacts(projectId).filter((item) => item.artifact_id === `${stage}:${projectId}`).reduce((max, item) => Math.max(max, item.version), 0) + 1,
          status: result.status === "completed" ? "pending_review" : "blocked",
          createdBy: stage,
          dependencies: args.dependencies || [],
          content: result.output,
          inputCompleteness: result.input_completeness,
          quality: { score: null, review_status: result.audit?.status || "pending" },
        })
        persistStagePlan(args.project, stage, result.output)
        storyboardStore.saveArtifactRecord(artifact)
        storyboardStore.recordMetric({ project_id: projectId, stage, status: result.status, input_chars: result.metrics.input_chars, output_chars: result.metrics.output_chars, elapsed_ms: result.metrics.elapsed_ms })
        result.artifact = artifact
      }
      return result
    },
  )
  registerAiTool(
    "film_run_production_pipeline",
    "Run director -> camera -> performance as isolated, sequential stages with explicit context, audit and checkpoints.",
    async (bridge, args = {}) => {
      const project = args.project
      if (!project || typeof project !== "object" || !project.project_id) throw Object.assign(new Error("project snapshot with project_id is required"), { code: "BAD_REQUEST" })
      await storyboardReady
      return runProductionPipeline({
        bridge,
        project,
        selections: args.models || {},
        signal: args.signal,
        persist: async ({ stage, result, project: working }) => {
          const artifactType = stage === "director" ? "director_plan" : stage === "camera" ? "camera_plan" : "performance_plan"
          const artifactId = `${artifactType}:${project.project_id}`
          const prior = storyboardStore.listArtifacts(project.project_id).filter((item) => item.artifact_id === artifactId)
          const version = prior.reduce((max, item) => Math.max(max, item.version), 0) + 1
          await storyboardStore.saveArtifactFile({ artifactId, artifactType, projectId: project.project_id, version, status: result.status === "completed" ? "pending_review" : "blocked", content: result.output, inputCompleteness: result.input_completeness, dependencies: args.dependencies || [] })
          storyboardStore.recordMetric({ project_id: project.project_id, stage, status: result.status, input_chars: result.metrics.input_chars, output_chars: result.metrics.output_chars, elapsed_ms: result.metrics.elapsed_ms })
          const field = { director: "director_plan", camera: "camera_plan", performance: "performance_plan" }[stage]
          if (field) await writeProjectSnapshot(project.project_id, { [field]: working[field], [`${field}_version`]: working[field]?.version ?? 1 })
        },
      })
    },
  )
  registerAiTool(
    "film_compile_image_prompt",
    "Compile a structured visual-asset or keyframe image prompt in Chinese and English while preserving locked visual anchors.",
    async (_bridge, args = {}) => compileImagePrompt(args.input || args, { mode: args.mode || "asset", language: args.language || "both", aspect: args.aspect || args.aspect_ratio || "16:9" }),
  )
  registerAiTool(
    "film_recommend_video_model",
    "Recommend compatible video model profiles for one complete Shot IR. Hard constraints are applied first; historical success rate is used only when at least three matching outcomes exist. Missing cost/speed evidence is shown as unknown, never invented.",
    async (_bridge, args = {}) => {
      if (!storyboardStore) {
        const error = new Error("The storyboard data directory is unavailable.")
        error.code = "STORE_UNAVAILABLE"
        throw error
      }
      await storyboardReady
      const modality = args.modality || args.shot?.modality || "t2v"
      return recommendVendorProfiles(args.shot || {}, {
        modality,
        aspect: args.aspect_ratio || args.aspect || "9:16",
        audioMode: args.audio_mode || "native_sync",
        previousProfile: args.previous_profile || "",
        outcomes: (profile) => storyboardStore.outcomeRates({ vendor: profile.profile_id, genre: args.genre || "", modality }),
      })
    },
  )
  registerAiTool(
    "film_validate_screenplay_review",
    "Validate evidence-backed screenplay review issues and beat coverage before formal production.",
    async (_bridge, args = {}) => validateScreenplayReview(args.review || {}, { screenplay: args.screenplay || args.body || "", beats: args.beats || [] }),
  )
  registerAiTool(
    "film_decompose_screenplay",
    "Decompose a screenplay into dialogue, characters/items, scenes and time-ordered connected shots; duration_budget sets the per-shot range (auto / 2-3s / 3-5s / 6-8s / 8-10s+), genres/style select the shot-language baseline, and every shot returns the 15 field contract plus emotion/language_reason, script_anchor, beat_type and a coverage audit; scenes carry opening_anchor. Returns an analysis document that film_import_analysis can store.",
    async (bridge, args = {}) => {
      const projectId = String(args.project_id || args.project?.project_id || "")
      const project = await readProjectSnapshot(projectId)
      const gate = assertScreenplayApprovedForBreakdown(project, args)
      return decomposeScreenplay(bridge, { ...args, ...gate, projectId })
    },
  )
  registerAiTool(
    "film_generate_storyboard",
    "Generate visual-asset prompts and per-vendor shot prompts from a script with Storyboard Studio's five-axis engine. meta: {genres, style, duration_budget, aspect_ratio, audio_mode, vendors, modalities, title, filmProjectId}; knownAssets ({characters,scenes,props}) forces prompts for entities already extracted by the screenplay breakdown; planShots ([{time_range,duration_sec,camera,action,dialogue,scene}]) writes prompts for exactly those shots instead of re-breaking the script down; crewBrief injects the 03/04/05/06/09 role deliveries as upstream context; selectionAssets and selectionShots pick a different model per stage as {provider,model} or 'provider/model'.",
    async (bridge, args = {}) => {
      if (!storyboardStore) {
        const error = new Error("The storyboard data directory is unavailable; check DSH_HOME permissions.")
        error.code = "STORE_UNAVAILABLE"
        throw error
      }
      await storyboardReady
      const result = await generateStoryboard({
        bridge,
        store: storyboardStore,
        rules: storyboardRules,
        script: args.script,
        meta: args.meta || {},
        knownAssets: args.knownAssets || args.known_assets,
        planShots: args.planShots || args.plan_shots || [],
        crewBrief: args.crewBrief || args.crew_brief || "",
        selectionAssets: args.selectionAssets || args.assetsModel || args.assets_model,
        selectionShots: args.selectionShots || args.shotsModel || args.shots_model,
        maxShotsPerScene: Number(config.maxShotsPerScene ?? 24),
        audit: {
          selection: args.meta?.constraintModel || (() => aiCtxDefaultModel?.currentSelection?.()),
          save: async ({ stage, text, audit }) => productionAuditStore.save({
            projectId: args.meta?.filmProjectId || args.meta?.projectId || "",
            audit,
            fingerprint: ProductionAuditStore.fingerprint(stage, text),
            sourceType: "auto",
            sourceId: "tool:film_generate_storyboard",
          }),
        },
      })
      const filmProjectId = args.meta?.filmProjectId || args.meta?.projectId
      if (filmProjectId && result?.project?.meta) {
        await writeProjectSnapshot(filmProjectId, { storyboard_meta: result.project.meta, constraint_audit: result.constraint_audit || null })
      }
      return result
    },
  )
  registerAiTool(
    "film_redraw_storyboard_shot",
    "Redraw one storyboard shot from an instruction, carrying previous/next shots and reference assets; returns the normalized shot.",
    async (bridge, args = {}) => {
      if (!storyboardStore) {
        const error = new Error("The storyboard data directory is unavailable.")
        error.code = "STORE_UNAVAILABLE"
        throw error
      }
      await storyboardReady
      return redrawStoryboardShot({
        bridge,
        rules: storyboardRules,
        learned: storyboardStore.enabledLearned(),
        meta: args.meta || {},
        assets: args.assets || { characters: [], scenes: [], props: [] },
        shot: args.shot,
        previous: args.previous,
        next: args.next,
        instruction: args.instruction,
        selection: args.selection || args.model,
      })
    },
  )
  registerAiTool(
    "film_audit_production_constraints",
    "Review one screenplay, breakdown, asset set, prompt set or continuity package against production logic rules. Returns evidence-backed findings; model-checked is false when only deterministic rules ran. Does not edit or write source artifacts; repair drafts require an explicit separate request with allowRepair=true.",
    async (bridge, args = {}) => {
      await productionAuditReady
      const audit = await auditProductionArtifact({
        bridge,
        stage: args.stage,
        text: args.text ?? args.artifact,
        context: args.context || {},
        selection: args.model || args.selection,
      })
      const fingerprint = ProductionAuditStore.fingerprint(audit.stage, args.text ?? args.artifact)
      return productionAuditStore.save({ projectId: args.project_id || args.projectId || "", audit, fingerprint, sourceType: "manual", sourceId: args.source_id || "" })
    },
  )
  registerAiTool(
    "film_extract_prompt_genes",
    "Distil one working prompt sample into reusable prompt genes, a placeholder skeleton and tags, storing it in the feed-learning library.",
    async (bridge, args = {}) => {
      if (!storyboardStore) {
        const error = new Error("The storyboard data directory is unavailable.")
        error.code = "STORE_UNAVAILABLE"
        throw error
      }
      await storyboardReady
      return learnPromptGenes({
        bridge,
        store: storyboardStore,
        taxonomy: args.taxonomy || {},
        sample: args.sample,
        selection: args.selection || args.model,
      })
    },
  )
  const remote = options.allowRemote && !/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])/.test(baseUrl)
  // Browser half of the plugin (src/client.js): the workbench page lives in the
  // same window as the rest of DSH, so it reaches the gateway through this
  // authenticated same-origin route. Registering it needs both the HTTP carrier
  // and the browser Connection that owns the Host/Origin fence; a headless
  // profile simply keeps the model-facing tools (including shot edits and
  // project revision restore).
  ctx.inject(["webServer", "connection"], (webCtx) => {
    const handler = createProxyHandler({
      config: localMode ? { ...config, gatewayBaseUrl: "local" } : config,
      resolveToken: (current) => resolveToken(current),
      connection: webCtx.connection,
      gateway: localMode ? localBackend : undefined,
      localMode,
      logger: webCtx.logger ?? ctx.logger,
      timeoutMs,
      longTimeoutMs,
    })
    webCtx.effect(
      () => webCtx.webServer.register({ kind: "prefix", path: ROUTE_PREFIX, handler }),
      "dsh-ai-film-studio: workbench bridge route",
    )
  })
  // AI stages run on this composition's own llm service, so the page can pick a
  // provider/model per step without ever holding a provider key. `/film-studio/ai`
  // is the longer prefix and wins over the gateway proxy above.
  const llmTimeoutMs = Number(config.llmTimeoutMs || 180000)
  ctx.inject(["webServer", "connection", "llm"], (aiCtx) => {
    aiCtxDefaultModel = aiCtx.get("agentDefaultModel")
    const bridge = new LlmBridge(
      {
        llm: aiCtx.llm,
        defaultSelection: () => aiCtx.get("agentDefaultModel")?.currentSelection(),
        usageStore: storyboardStore,
        usageReady: storyboardReady,
      },
      { projectBudgetChars: 500_000, ...config, requestTimeoutMs: llmTimeoutMs },
    )
    setLlmBridge(bridge)
    aiCtx.effect(
      () => aiCtx.webServer.register({
        kind: "prefix",
        path: "/film-studio/ai",
        handler: createAiHandler({
          connection: aiCtx.connection,
          bridge,
          scoreStore: storyboardStore,
          readProject: readProjectSnapshot,
          auditStore: productionAuditStore,
          jobStore: storyboardStore,
          logger: aiCtx.logger ?? ctx.logger,
        }),
      }),
      "dsh-ai-film-studio: AI route",
    )
    aiCtx.effect(
      () => aiCtx.webServer.register({
        kind: "prefix",
        path: "/film-studio/storyboard",
        handler: createStoryboardHandler({
          bridge,
          connection: aiCtx.connection,
          rules: storyboardRules,
          store: storyboardStore,
          ready: storyboardReady,
          audit: {
            selection: () => aiCtx.get("agentDefaultModel")?.currentSelection(),
            save: async ({ stage, text, audit, projectId, sourceType = "auto", sourceId = "" }) => productionAuditStore.save({
              projectId,
              audit,
              fingerprint: ProductionAuditStore.fingerprint(stage, text),
              sourceType,
              sourceId,
            }),
            list: (projectId) => productionAuditStore.list(projectId),
            decide: (args) => productionAuditStore.decide(args),
          },
          config,
          logger: aiCtx.logger ?? ctx.logger,
          syncProject: writeProjectSnapshot,
        }),
      }),
      "dsh-ai-film-studio: storyboard route",
    )
    aiCtx.effect(
      () => aiCtx.webServer.register({
        kind: "prefix",
        path: "/film-studio/crew",
        handler: createCrewHandler({
          bridge,
          connection: aiCtx.connection,
          store: crewStore,
          ready: crewReady,
          auditStore: productionAuditStore,
          logger: aiCtx.logger ?? ctx.logger,
        }),
      }),
      "dsh-ai-film-studio: virtual crew route",
    )
    aiCtx.effect(
      () => aiCtx.webServer.register({
        kind: "prefix",
        path: "/film-studio/constraints",
        handler: createProductionConstraintsHandler({
          bridge,
          connection: aiCtx.connection,
          store: productionAuditStore,
          ready: productionAuditReady,
          logger: aiCtx.logger ?? ctx.logger,
        }),
      }),
      "dsh-ai-film-studio: production constraints route",
    )
    ctx.logger?.info?.("dsh-ai-film-studio: AI, storyboard, crew and production constraint routes ready")
  })
  ctx.logger?.info?.(
    `dsh-ai-film-studio ready; gateway ${baseUrl}${remote ? " (remote LAN mode)" : " (localhost)"}; token ${
      resolveToken(config) ? "configured" : "missing"
    }`,
  )
  return { name, tools: tools.map((tool) => tool.name) }
}
