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
import { DIMENSIONS } from "./exporters/quality.mjs"
import { publicVendorCatalog } from "./storyboard/vendor-capabilities.mjs"
import { currentRoles, decideRole, reviewFields, crewProgress } from "./crew/workflow.mjs"
import { runCrewRole } from "./crew/runner.mjs"
import { authorizeOwnerRequest } from "./request-auth.mjs"
import { previewCrewArchive } from './production/crew-preview.mjs'
import { parseSource } from './production/source.mjs'

function sendJson(res, status, payload) {
  const text = JSON.stringify(payload)
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" })
  res.end(text)
}

export function createCrewHandler({ connection, bridge, store, ready, readProject, auditStore = null, logger }) {
  return async function handle(req, res, peer) {
    const admission = authorizeOwnerRequest({ connection, req, peer })
    if (!admission.ok) {
      sendJson(res, admission.status, { ok: false, error: { code: admission.code, message: "Request is not an authenticated owner call." } })
      return
    }
    if (!bridge && req.method!=='GET' && req.url!=='/film-studio/crew/preview') {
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
      if (typeof readProject !== "function") {
        return sendJson(res, 503, { ok: false, error: { code: "PROJECT_READER_UNAVAILABLE", message: "剧组需要已保存项目，无法读取时禁止运行或审批。" } })
      }
      if (req.method==='POST' && path==='/preview') {
        const body=await readJsonBody(req,4096)
        const projectId=String(body?.project_id || '')
        if(!projectId)return sendJson(res,400,{ok:false,error:{message:'缺项目编号'}})
        const project=await readProject(projectId)
        if(project?.project_id!==projectId)return sendJson(res,409,{ok:false,error:{message:'项目不匹配'}})
        const records=Object.values(store.snapshot(projectId))
        const order=(project.shots || []).map(s=>s.shot_id || s.id)
        if(!order.length || order.length>800 || order.some(id=>!id) || new Set(order).size!==order.length || !records.some(r=>r.role_id==='11'))return sendJson(res,409,{ok:false,error:{message:'请先保存唯一镜号的分镜和11号岗位交付（每次最多800镜）'}})
        const source=parseSource(project.screenplays?.at(-1)?.body || '',{title:project.name})
        const preview=previewCrewArchive({source,order,records,options:{vendor:body.vendor || 'seedance25@vercel-gateway',modality:body.modality || 'ref_video',aspect_ratio:project.storyboard_meta?.aspect_ratio || '16:9'}})
        return sendJson(res,200,{ok:true,result:{markdown:preview.markdown,status:preview.status}})
      }
      if (req.method === 'GET' && path === '/history') {
        const projectId=url.searchParams.get('project_id') || '', roleId=url.searchParams.get('role_id') || ''
        if (!projectId || (roleId && !publicRoles().some(role=>role.id===roleId))) return sendJson(res,400,{ok:false,error:{code:'BAD_REQUEST',message:'请提供项目与有效岗位编号'}})
        const project=await readProject(projectId)
        if (String(project?.project_id)!==projectId) return sendJson(res,409,{ok:false,error:{code:'PROJECT_MISMATCH',message:'项目不存在或标识不匹配'}})
        const limit=Math.min(100,Math.max(1,Number.parseInt(url.searchParams.get('limit'),10)||50))
        const offset=Math.max(0,Number.parseInt(url.searchParams.get('offset'),10)||0)
        return sendJson(res,200,{ok:true,result:{events:store.listCrewEvents(projectId,roleId,limit,offset),limit,offset,role_progress:crewProgress(store,project)}})
      }
      if (req.method === "GET" && path === "/state") {
        const projectId = String(url.searchParams.get("project_id") || "")
        const outputs = projectId ? store.snapshot(projectId) : {}
        const project = projectId ? await readProject(projectId) : null
        const readyRoles = projectId ? currentRoles(project,outputs) : new Set()
        for (const [id,out] of Object.entries(outputs)) {
          out.current = readyRoles.has(id)
          out.review_fields = reviewFields(out.data)
        }
        sendJson(res, 200, {
          ok: true,
          result: {
            roles: publicRoles(),
            recent_events:projectId ? store.listCrewEvents?.(projectId) || [] : [],
            role_progress:projectId ? crewProgress(store,project,outputs) : [],
            storage: {migration:store.migration,lock_wait_ms:store.lockWaitMs || 0, contention:store.lockContention || 0},
            outputs,
          },
        })
        return
      }
      if (req.method === "POST" && ["/cases","/result","/confirm"].includes(path)) {
        const body = await readJsonBody(req,65536)
        const project = await readProject(body.project_id)
        const offset = Math.max(0,Number.parseInt(body.offset,10) || 0)
        const result = path === "/cases" ? { dimensions:DIMENSIONS,
          vendors:publicVendorCatalog().capabilities.map(({id,modes,evidence,deliverable,status_badge,capability,model_id}) => ({id,modes,evidence,deliverable,status_badge,capability,model_id})),
          cases:store.listCases(project.project_id,String(body.case_id || ""),offset) } : path==="/confirm" ? store.confirmShot(project.project_id,body) : store.recordResult(project.project_id,body)
        return sendJson(res,200,{ok:true,result})
      }
      if (req.method === "POST" && path === "/decide") {
        const body = await readJsonBody(req, 65536)
        const output = await decideRole(store,await readProject(body.project_id),body)
        return sendJson(res,200,{ok:true,result:{output}})
      }
      if (req.method === "POST" && path === "/run") {
        const body = await readJsonBody(req, 4 * 1024 * 1024)
        const project = body?.project && typeof body.project === "object" ? body.project : null
        const projectId = String(body?.project_id || project?.project_id || "")
        if (!projectId) {
          sendJson(res, 400, { ok: false, error: { code: "BAD_REQUEST", message: "project_id is required" } })
          return
        }
        const snapshot = await readProject(projectId)
        if (!snapshot || String(snapshot.project_id) !== projectId) throw Object.assign(new Error("项目不存在或标识不匹配"), { status: 409, code: "PROJECT_MISMATCH" })
        const controller = new AbortController()
        res.once?.("close", () => { if (!res.writableEnded) controller.abort() })
        const run = () => runCrewRole({
          bridge,
          store,
          roleId: body?.role_id,
          project: snapshot, enforceUpstream:true, signal: controller.signal, skip_upstream_reason:body.skip_upstream_reason,
          context_scope: body?.context_scope || {},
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
