import { prepareMaterials } from "./preparation.mjs"
import {createAutomaticService,toolReceipt} from './production/automatic.mjs'
import { readFileSync } from "node:fs"
import { readFile, realpath, stat } from "node:fs/promises"
import { createHash } from "node:crypto"
import { homedir } from "node:os"
import { isAbsolute, join, relative, resolve } from "node:path"
import { fileURLToPath } from 'node:url'

import { callGateway, callGatewayRaw, toolCatalog, timeoutForTool } from "./gateway-client.mjs"
import { createPluginUpdateFetchHandler, createProxyHandler, ROUTE_PREFIX, UPDATE_FETCH_ROUTE, readJsonBody } from "./proxy.mjs"
import { createLocalBackend } from "./local-backend.mjs"
import { LlmBridge } from "./llm.mjs"
import { assertScreenplayApprovedForBreakdown, runProductionAudit, createAiHandler, decomposeScreenplay, optimizeScreenplay, scoreScreenplay, writeScreenplay } from "./ai.mjs"
import { loadRules } from "./storyboard/engine.mjs"
import { StorageManager } from "./storyboard/storage.mjs"
import { createStoryboardHandler, generateStoryboard, learnPromptGenes, redrawStoryboardShot } from "./storyboard-routes.mjs"
import { rewriteStoryboardPrompts } from "./storyboard/prompt-rewrite.mjs"
import { CrewStore } from "./crew/store.mjs"
import { publicRoles, STAGE_ROLE_IDS as STAGE_ROLES } from "./crew/roles.mjs"
import { runCrewRole } from "./crew/runner.mjs"
import { createCrewHandler } from "./crew-routes.mjs"
import { ProductionAuditStore } from "./production-constraints.mjs"
import { compileImagePrompt } from "./storyboard/image-prompt-compiler.mjs"
import { recommendVendorProfiles } from "./storyboard/vendor-selector.mjs"
import { authorizeOwnerRequest } from "./request-auth.mjs"
import { currentRoles } from "./crew/workflow.mjs"
import { validateScreenplayReview } from "./screenplay-review.mjs"
import { ExtensionRegistry } from "./extension-registry.mjs"
import { STANDARD_MODALITIES } from "./storyboard/modalities.mjs"

export const name = "dsh-ai-film-studio"
export const inject = ["tools"]

const DEFAULT_TOKEN_ENV = "FILM_STUDIO_API_TOKEN"
const DEFAULT_TOKEN_FILE = join(homedir(), ".dsh", "film-studio.token")

function registerAuthenticatedPrefix(webServer, connection, path, handler) {
  const route = { kind: "prefix", path, handler }
  // DSH 0.3 routes receive an authenticated Peer after the Host trust checks.
  // Older releases lack this route policy and continue through requestRejection.
  if (typeof connection?.fetch?.register === "function") route.auth = "required"
  return webServer.register(route)
}

function createProductionConstraintsHandler({ bridge, connection, store, ready, logger }) {
  const send = (res, status, payload) => {
    const text = JSON.stringify(payload)
    res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" })
    res.end(text)
  }
  return async function handle(req, res, peer) {
    const admission = authorizeOwnerRequest({ connection, req, peer })
    if (!admission.ok) {
      send(res, admission.status, { ok: false, error: { code: admission.code, message: "Request is not an authenticated owner call." } })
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
      const result = await runProductionAudit(bridge, payload, store)
      const record = result.audit_record || result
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

// A local Film Studio preference overrides only this plugin's fallback.
// Explicit per-job selections still take precedence and resume keeps its model.
export function studioTextModel(dir){
  let raw
  try{raw=readFileSync(join(dir,'text-model.json'),'utf8')}
  catch(e){if(e.code==='ENOENT')return;throw e}
  const row=JSON.parse(raw)
  if(![row?.provider,row?.model].every(s=>typeof s==='string' && s.length>0 && s.length<180 && !/[\s\0]/u.test(s)))
    throw new Error('影视工作室 text-model.json 须指定 provider 和 model')
  return {provider:row.provider,model:row.model}
}

export function apply(ctx, config = {}) {
  // Standalone is the default: projects live in the plugin's own data dir and
  // no second process or token is required. Remote gateways are opt-in.
  const localMode = config.mode !== "remote"
  const sharedStoreDir = config.localDataDir || join(config.dshHome || process.env.DSH_HOME || join(homedir(), ".dsh"), "film-studio-data")
  const reviewCache = new Map()
  const localBackend = localMode ? createLocalBackend({
    localDataDir: sharedStoreDir, frameImageRoot: config.storyboardDataDir || sharedStoreDir,
    deliveryRuntime:async (projectId,review,boardId) => {
      await Promise.all([crewReady,storyboardReady])
      const board=storyboardStore?.getProject(boardId || projectId)
      const linked=board?.meta?.filmProjectId || board?.meta?.projectId
      const currentCrew = () => crewStore?.snapshot(projectId) || {}
      return { crewOutputs:currentCrew(), currentCrew, bridge:review ? llmBridge : null, reviewCache,
        compilationStore: storyboardStore, maxReviewCostUsd: config.maxReviewCostUsd,
        onCompile: metric => storyboardStore.recordMetric({ ...metric, compile_failed: metric.status === "failed" }),
        onAudit: metric => storyboardStore.recordMetric({ ...metric, modality: "audit" }),
        onGate: metric => storyboardStore.recordMetric(metric),
        outcomes: (profile, modality) => storyboardStore.outcomeRates({ vendor: profile.profile_id, modality }),
        confirmedReview:fingerprint=>crewStore?.confirmedReview(projectId,fingerprint),
        assetMappings:config.assetMappings,allowUpload:config.allowAssetUpload===true,uploadAsset:config.uploadAsset,
        storyboard:board && (linked ? linked===projectId : board.id===projectId) ? board : undefined,
        recordCases:(project,pack,id) => crewStore?.recordCases(project,pack,id) }
    },
  }) : null
  const localReady = localBackend ? localBackend.open() : null
  const baseUrl = localMode ? "local" : (config.gatewayBaseUrl || "http://127.0.0.1:8780")
  const tokenEnv = config.gatewayTokenEnv || DEFAULT_TOKEN_ENV
  const timeoutMs = Number(config.requestTimeoutMs || 30000)
  const llmTimeoutMs = Number(config.llmTimeoutMs || 300000)
  const longTimeoutMs = Math.max(llmTimeoutMs + 30_000, Number(config.longRequestTimeoutMs) || 0)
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
    const expectedRevision = body?.expected_revision ?? body?.revision
    if (Number.isFinite(Number(expectedRevision))) projectPatch.expected_revision = Number(expectedRevision)
    delete projectPatch.revision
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
        // Reference paths are local to this board. Keep the public binding and
        // digest in the film snapshot and resolve bytes via the owner route.
        if(!localBackend && storyboard.scene_reference_sha256 && Array.isArray(storyboard.reference_images)){
          storyboard.reference_images=storyboard.reference_images.map(({file,...ref})=>ref)
        }
        if(storyboardShot.scene_reference_sha256 && prior.scene_reference_sha256!==storyboardShot.scene_reference_sha256){
          for(const key of ['first_frame_image','last_frame_image','first_frame_sha256','last_frame_sha256'])delete storyboard[key]
        }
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
      const board = storyboardStore?.getProject?.(id)
      if (board) {
        const updatedShots = board.shots.map((shot) => {
          const source = storyboardShots.find((item) => String(item?.shot_id || item?.id) === String(shot?.shot_id || shot?.id))
          return source ? { ...shot, ...source } : shot
        })
        await storyboardStore.saveProject({ ...board, shots: updatedShots })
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
  const studioDefault=studioTextModel(sharedStoreDir)
  const automatic=createAutomaticService({dir:join(sharedStoreDir,'automatic'),readProject:readProjectSnapshot,preferences:config.productionDefaults})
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
  const extensionRegistry = new ExtensionRegistry()
  for (const modality of STANDARD_MODALITIES) extensionRegistry.register("modalities", modality)
  for (const role of publicRoles()) extensionRegistry.register("roles", role)
  for (const tool of tools) extensionRegistry.register("tools", { ...tool, kind: "gateway" })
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
  const aiToolRegistry = []
  const registerAiTool = (name, description, run) => aiToolRegistry.push({ name, description, kind: "ai", handler: run })
  const installRegisteredAiTools = () => {
    const definitions = aiToolRegistry.map((row) => extensionRegistry.register("tools", row))
    if (!ctx.tools || typeof ctx.tools.register !== "function") return
    for (const definition of definitions) {
      ctx.tools.register({
        name: definition.name,
        description: definition.description,
        parameters: { type: "object", additionalProperties: true },
        output: GATEWAY_OUTPUT,
        async execute(args = {}) {
          if(definition.name==='film_prepare_materials' && args.stage==='auto' && ['status','artifact','cancel','version'].includes(args.action))return automatic.dispatch(args,null,true)
          const bridge = await waitForLlm()
          if (!bridge) {
            const error = new Error("The DSH llm service is unavailable; configure a model route first.")
            error.code = "LLM_UNAVAILABLE"
            throw error
          }
          const projectId = args.project_id || args.projectId || args.project?.project_id || args.meta?.filmProjectId || ""
          const result=await bridge.withContext({ projectId, stage: definition.name }, () => definition.handler(bridge, args))
          return toolReceipt(result)
        },
      })
    }
  }
  registerAiTool(
    "film_score_screenplay",
    "Score one screenplay with one or more DSH models and return per-model scores, dimensions, problems and suggestions.",
    (bridge, args) => scoreScreenplay(bridge, { ...args, readProject: readProjectSnapshot }),
  )
  registerAiTool(
    "film_optimize_screenplay",
    "Rewrite a screenplay from review opinions with one chosen DSH model and return the new title and body.",
    (bridge, args) => optimizeScreenplay(bridge, args),
  )
  registerAiTool(
    "film_prepare_materials",
    "独立前置资料生产。stage:auto 自动草稿，action:start/resume/status/cancel/artifact，text 原稿、selection:{provider,model}、options，续跑传 runId。仅在用户明确选择无人值守时传 options.approvalMode=unattended。无人值守首次启动必须预先生成并保存 runId（16–80 位英文字母、数字、下划线或短横线），重发沿用原编号。累计请求上限 options.maxRequests 默认105，安全断点可在宿主重启后续跑，含独立场记和严格回读。options.storyMode 默认 auto，原稿重建故事用 faithful，拉片仅改指定元素时另填 options.adaptationBrief，保留原作核心、钩子、叙事节奏与回收并允许精简对白用 original，定稿直通用 direct。targetSec 为秒数。只查状态或按 artifactId、offset、limit 读产物，不生成媒体、不审批。也兼容 stage:story/screenplay/breakdown/plan/assets/prompts。",
    async (bridge, request) => {
      if(request.stage!=='auto')return prepareMaterials({bridge,request,store:storyboardStore,rules:storyboardRules,generateStoryboard})
      // Local installations may receive an explicitly staged UTF-8 document.
      // No arbitrary paths, profile reads, URLs, globbing or filename traversal.
      if(request.action==='start' && request.staged===true){
        if(!/^[a-f0-9]{64}$/u.test(request.sourceSha256) || request.text!=null || request.sourceRunId)throw new Error('须指定原件摘要且不能混用来源')
        const packageRoot=await realpath(fileURLToPath(new URL('../../',import.meta.url)))
        const dir=resolve(packageRoot,'../film-inbox')
        const filename=join(dir,request.sourceSha256+'.txt')
        if(await realpath(filename)!==filename || (await stat(filename)).size>600000)throw new Error('仅可导入本地暂存的指定文本')
        request={...request,text:await readFile(filename,'utf8')}
      }
      return automatic.dispatch(request,bridge,true)
    },
  )
  registerAiTool(
    "film_write_screenplay",
    "AI screenwriter: mode='create' expands a synopsis into a short-drama screenplay; mode='revise' rewrites the current body using review diagnostics and an optional doctor draft. Returns {title, body, provider, model}.",
    (bridge, args) => writeScreenplay(bridge, { ...args, require_asset_bible:true, checkpointStore:storyboardStore, readProject: readProjectSnapshot }),
  )
  registerAiTool(
    "film_list_crew_roles",
    "List the 12 fixed virtual-crew roles (01 screenwriter … 12 continuity supervisor), their departments, upstream/downstream and delivery contracts.",
    async () => ({ roles: publicRoles() }),
  )
  registerAiTool(
    "film_run_crew_role",
    "Run one virtual-crew role for a project. Args: project_id, role_id (01–12 or key), model {provider,model}, input, optional context_scope and skip_upstream_reason for draft. Returns compact receipt. action:read with offset,limit reads saved data; full:true for legacy full result.",
    async (bridge, args = {}) => {
      if (!crewStore) {
        const error = new Error("The crew data directory is unavailable; check DSH_HOME permissions.")
        error.code = "STORE_UNAVAILABLE"
        throw error
      }
      await crewReady
      const project = await readProjectSnapshot(args.project_id || args.project?.project_id)
      if(args.action==='read') {
        const item=crewStore.get(project.project_id,String(args.role_id))
        if(!item)return {found:false}
        const text=JSON.stringify(item),offset=Math.max(0,Number(args.offset)||0),limit=Math.min(24000,Math.max(1,Number(args.limit)||8000))
        return {found:true,version:item.version,offset,total:text.length,text:text.slice(offset,offset+limit)}
      }
      const result=await runCrewRole({
        bridge,
        store: crewStore,
        roleId: args.role_id,
        skip_upstream_reason: args.skip_upstream_reason,
        context_scope: args.context_scope || args.contextScope || {},
        project,
        model: args.model || args.selection,
        input: typeof args.input === "string" ? args.input : "",
        auditStore: productionAuditStore,
      })
      if(args.full===true)return result
      const {raw,raw_batches,data,history,batch_errors,...receipt}=result.output
      receipt.batch_error_count=batch_errors?.length || 0
      return {output:receipt,role:result.role,stored:result.output.generation_status==='completed',fields:Object.keys(data||{})}
    },
  )
  registerAiTool(
    "film_run_production_stage",
    "Run director, camera or performance against the saved project_id. Uses the same versioned crew review and approval flow as the project page.",
    async (bridge, args = {}) => {
      const stage = String(args.stage || "")
      if (!Object.hasOwn(STAGE_ROLES, stage)) throw Object.assign(new Error("Unknown production stage"), { code: "BAD_REQUEST" })
      const roleId = STAGE_ROLES[stage]
      await Promise.all([crewReady, productionAuditReady])
      const project = await readProjectSnapshot(args.project_id || args.project?.project_id)
      const { output } = await runCrewRole({ bridge, store: crewStore, roleId, project,
        model: args.model || args.selection, signal: args.signal, input: args.input || "", auditStore: productionAuditStore })
      return { project_id: project.project_id, stage, role_id: roleId, version: output.version,
        artifact_id: "crew:" + project.project_id + ":" + roleId, pending_output: output,
        status: output.status === "REVIEW" ? "needs_review" : "blocked" }
    },
  )
  registerAiTool(
    "film_run_production_pipeline",
    "Run director -> camera -> performance for project_id. Stops for project-page human review at each stage. Resume against saved approvals.",
    async (bridge, args = {}) => {
      const project = await readProjectSnapshot(args.project_id || args.project?.project_id)
      await crewReady
      if (!crewStore) throw new Error("剧组存储不可用")
      const outputs = crewStore.snapshot(project.project_id)
      const ready = currentRoles(project,outputs)
      const completed_stages = []
      for (const [stage,id] of Object.entries(STAGE_ROLES)) {
        const entry = outputs[id]
        if (ready.has(id)) {
          completed_stages.push({stage,version:entry.version,status:entry.status,output:entry.data})
          continue
        }
        const result = entry?.status === "REVIEW" && entry?.mode === "formal" && !args.regenerate
          ? entry : (await runCrewRole({bridge,store:crewStore,roleId:id,project,model:args.models?.[stage],
              input:args.input || "",signal:args.signal,auditStore:productionAuditStore})).output
        return {status:result.status === "REVIEW" ? "needs_review":"blocked",pending_stage:stage,role_id:id,
          pending_output:result,completed_stages}
      }
      return {status:"completed",completed_stages,project_id:project.project_id}
    },
  )
  registerAiTool(
    "film_compile_image_prompt",
    "Compile a structured visual-asset or keyframe image prompt in Chinese and English while preserving locked visual anchors.",
    async (_bridge, args = {}) => compileImagePrompt(args.input || args, { mode: args.mode || "asset", language: args.language || "both", aspect: args.aspect || args.aspect_ratio || "16:9" }),
  )
  registerAiTool(
    "film_recommend_video_model",
    "Recommend compatible video model profiles for one complete Shot IR. Hard constraints are applied first; historical success rate is used only when at least three matching outcomes exist. Optional max_cost_usd caps the estimated cost per generated shot on every candidate and excludes unknown costs. Missing cost/speed evidence is shown as unknown, never invented.",
    async (_bridge, args = {}) => {
      if (!storyboardStore) {
        const error = new Error("The storyboard data directory is unavailable.")
        error.code = "STORE_UNAVAILABLE"
        throw error
      }
      await storyboardReady
      const modality = args.modality || args.shot?.modality || args.shot?.ai_mode || ""
      return recommendVendorProfiles(args.shot || {}, {
        maxCostUsd:args.max_cost_usd,
        modality,
        aspect: args.aspect_ratio || args.aspect || args.shot?.aspect_ratio || "16:9",
        assets: args.assets || args.shot?.assets || {},
        deliveryKind: args.delivery_kind || args.deliveryKind || "prompt_text",
        audioMode: args.audio_mode || args.shot?.audio_mode || "native_sync",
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
      if (args.external_draft === true) return decomposeScreenplay(bridge, { ...args, projectId: "", project_id: "" })
      const project = await readProjectSnapshot(projectId)
      const gate = assertScreenplayApprovedForBreakdown(project, args)
      return decomposeScreenplay(bridge, { ...args, ...gate, projectId, checkpointStore:storyboardStore, body:project.screenplays.at(-1).body })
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
        readProject: readProjectSnapshot,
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
          selection: args.meta?.constraintModel || (() => studioDefault || aiCtxDefaultModel?.currentSelection?.()),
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
        await writeProjectSnapshot(filmProjectId, { storyboard_meta: {...result.project.meta,board_id:result.project.id}, storyboard_shots:result.project.shots, constraint_audit: result.constraint_audit || null })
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
    "film_rewrite_storyboard_prompts",
    "LLM 改写最终投喂正文（可选润色层）：按所选视频厂商的提示词约束（语言/模板/时间轴/参考语法/上限）把编译器草稿改写成自然电影化正文；保留原草稿，校验失败自动保留草稿。Args: project_id (storyboard project id), vendor, modality, optional shot_ids/selection/tone_style.",
    async (bridge, args = {}) => {
      if (!storyboardStore) {
        const error = new Error("The storyboard data directory is unavailable.")
        error.code = "STORE_UNAVAILABLE"
        throw error
      }
      await storyboardReady
      const result = await rewriteStoryboardPrompts({
        bridge,
        store: storyboardStore,
        projectId: String(args.project_id || args.id || ""),
        vendor: String(args.vendor || args.vendor_id || ""),
        modality: String(args.modality || ""),
        shotIds: Array.isArray(args.shot_ids) ? args.shot_ids : [],
        selection: args.selection || args.model,
        signal: args.signal,
        toneStyle: args.tone_style || "",
      })
      const board = storyboardStore.getProject(String(args.project_id || args.id || ""))
      const filmId = board?.meta?.filmProjectId || board?.meta?.projectId
      if (filmId) {
        const changed = new Set((result.results || []).map((row) => String(row.shot_id)))
        const shots = (board?.shots || []).filter((shot) => changed.has(String(shot.shot_id || shot.id)))
        if (shots.length) await writeProjectSnapshot(filmId, { storyboard_shots: shots })
      }
      return result
    },
  )
  registerAiTool(
    "film_audit_production_constraints",
    "Review one screenplay, breakdown, asset set, prompt set or continuity package against production logic rules. Returns evidence-backed findings; model-checked is false when only deterministic rules ran. Does not edit or write source artifacts; repair drafts require an explicit separate request with allowRepair=true.",
    async (bridge, args = {}) => {
      await productionAuditReady
      const result = await runProductionAudit(bridge, args, productionAuditStore)
      return result.audit_record || result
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
  installRegisteredAiTools()
  const remote = options.allowRemote && !/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])/.test(baseUrl)
  // Browser half of the plugin (src/client.js): the workbench page lives in the
  // same window as the rest of DSH, so it reaches the gateway through this
  // authenticated same-origin route. Registering it needs both the HTTP carrier
  // and the browser Connection that owns the Host/Origin fence; a headless
  // profile simply keeps the model-facing tools (including shot edits and
  // project revision restore).
  // Register independently of the Web routes: a manager may mount later or
  // be replaced while the authenticated connection is still alive.
  let activeManager
  ctx.inject(["pluginManager"], managerCtx => {
    const service = managerCtx.pluginManager
    activeManager = service
    return () => { if (activeManager === service) activeManager = undefined }
  })
  const getPluginManager = () => activeManager ?? ctx.get?.("pluginManager")
  ctx.inject(["webServer", "connection"], (webCtx) => {
    const handler = createProxyHandler({
      config: localMode ? { ...config, gatewayBaseUrl: "local" } : config,
      resolveToken: (current) => resolveToken(current),
      connection: webCtx.connection,
      getPluginManager,
      gateway: localMode ? localBackend : undefined,
      localMode,
      logger: webCtx.logger ?? ctx.logger,
      timeoutMs,
      longTimeoutMs,
    })
    webCtx.effect(
      () => registerAuthenticatedPrefix(webCtx.webServer, webCtx.connection, ROUTE_PREFIX, handler),
      "dsh-ai-film-studio: workbench bridge route",
    )
  })
  // DSH's authenticated Connection Fetch transport is the stable update path
  // for both Web and Desktop. Some Windows/macOS Host builds expose Connection
  // Fetch without the legacy browser requestRejection method used by the
  // workbench webServer bridge.
  ctx.inject(["connection"], (updateCtx) => {
    if (typeof updateCtx.connection?.fetch?.register !== "function") {
      updateCtx.logger?.warn?.("dsh-ai-film-studio: authenticated Connection Fetch is unavailable; automatic update is disabled")
      return
    }
    const registered = updateCtx.connection.fetch.register({
      path: UPDATE_FETCH_ROUTE,
      methods: ["GET", "POST"],
      requestBody: "buffered",
      fetch: createPluginUpdateFetchHandler({
        config,
        getPluginManager,
        logger: updateCtx.logger ?? ctx.logger,
      }),
    })
    updateCtx.effect(() => registered, "dsh-ai-film-studio: authenticated plugin update route")
  })
  // AI stages run on this composition's own llm service, so the page can pick a
  // provider/model per step without ever holding a provider key. `/film-studio/ai`
  // is the longer prefix and wins over the gateway proxy above.
  ctx.inject(["webServer", "connection", "llm"], (aiCtx) => {
    aiCtxDefaultModel = aiCtx.get("agentDefaultModel")
    const bridge = new LlmBridge(
      {
        llm: aiCtx.llm,
        defaultSelection: () => studioDefault || aiCtx.get("agentDefaultModel")?.currentSelection(),
        usageStore: storyboardStore,
        usageReady: storyboardReady,
      },
      { ...config, requestTimeoutMs: config.llmTimeoutMs },
    )
    setLlmBridge(bridge)
    // Reattach only after the usage store and the Host model route are ready.
    // A workbench refresh or a status lookup must never submit a new request.
    const recoveryWarning=()=>ctx.logger?.warn?.("dsh-ai-film-studio: automatic draft recovery unavailable, check the saved run")
    void storyboardReady.then(()=>{
      if(llmBridge===bridge)return automatic.recover(bridge,recoveryWarning)
    }).catch(recoveryWarning)
    aiCtx.effect(
      () => registerAuthenticatedPrefix(aiCtx.webServer, aiCtx.connection,
        "/film-studio/ai",
        createAiHandler({
          connection: aiCtx.connection,
          bridge,
          scoreStore: storyboardStore,
          readProject: readProjectSnapshot,
          readStoryboard: (projectId) => storyboardStore?.getProject(projectId) || null,
          writeProject: writeProjectSnapshot,
          auditStore: productionAuditStore,
          jobStore: storyboardStore,
          logger: aiCtx.logger ?? ctx.logger,
        }),
      ),
      "dsh-ai-film-studio: AI route",
    )
    aiCtx.effect(
      () => registerAuthenticatedPrefix(aiCtx.webServer, aiCtx.connection,
        "/film-studio/storyboard",
        createStoryboardHandler({
          attachments:aiCtx.get('attachments'),
          bridge,
          automatic,
          crewStore, crewReady,
          connection: aiCtx.connection,
          rules: storyboardRules,
          store: storyboardStore,
          ready: storyboardReady,
          audit: {
            selection: () => studioDefault || aiCtx.get("agentDefaultModel")?.currentSelection(),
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
          readProject: readProjectSnapshot,
        }),
      ),
      "dsh-ai-film-studio: storyboard route",
    )
    aiCtx.effect(
      () => registerAuthenticatedPrefix(aiCtx.webServer, aiCtx.connection,
        "/film-studio/crew",
        createCrewHandler({
          readProject: readProjectSnapshot,
          bridge,
          connection: aiCtx.connection,
          store: crewStore,
          ready: crewReady,
          auditStore: productionAuditStore,
          logger: aiCtx.logger ?? ctx.logger,
        }),
      ),
      "dsh-ai-film-studio: virtual crew route",
    )
    aiCtx.effect(
      () => registerAuthenticatedPrefix(aiCtx.webServer, aiCtx.connection,
        "/film-studio/constraints",
        createProductionConstraintsHandler({
          bridge,
          connection: aiCtx.connection,
          store: productionAuditStore,
          ready: productionAuditReady,
          logger: aiCtx.logger ?? ctx.logger,
        }),
      ),
      "dsh-ai-film-studio: production constraints route",
    )
    ctx.logger?.info?.("dsh-ai-film-studio: AI, storyboard, crew and production constraint routes ready")
  })
  ctx.logger?.info?.(
    `dsh-ai-film-studio ready; gateway ${baseUrl}${remote ? " (remote LAN mode)" : " (localhost)"}; token ${
      resolveToken(config) ? "configured" : "missing"
    }`,
  )
  ctx.on?.("dispose", async () => {
    await automatic.close()
    await Promise.allSettled([storyboardReady, crewReady, localReady, productionAuditReady])
    storyboardStore?.close?.()
    localBackend?.close?.()
    crewStore?.db?.close()
    productionAuditStore.close?.()
  })
  return { name, tools: tools.map((tool) => tool.name) }
}
