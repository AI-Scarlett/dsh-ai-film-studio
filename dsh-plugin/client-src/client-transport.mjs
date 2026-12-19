export function createClientTransport({ fetchImpl = globalThis.fetch, storage = globalThis.localStorage, namespace = "filmStudio", storageKey = "", desktop = false } = {}) {
    const fetch = fetchImpl
    const localStorage = storage
    const NS = namespace
    const STORAGE_KEY = storageKey
    const UPDATE_ENDPOINT = "/api/dsh-ai-film-studio/update"
    // ------------------------------------------------------------- transport ---
    async function readEnvelope(response) {
      const text = await response.text()
      let parsed = null
      try {
        parsed = text ? JSON.parse(text) : null
      } catch {
        parsed = null
      }
      return parsed
    }

    /** One gateway operation through the Host bridge. Throws on a refused call. */
    async function apiCall(tool, args = {}, body = undefined) {
      const response = await fetch("/film-studio/api/call", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ tool, args, body }),
      })
      const envelope = await readEnvelope(response)
      if (!response.ok) {
        const error = new Error(envelope?.error?.message || `Film Studio bridge answered ${response.status}`)
        error.code = envelope?.error?.code || "BRIDGE_ERROR"
        throw error
      }
      if (!envelope || envelope.ok !== true) {
        const error = new Error(envelope?.error?.message || "Film Studio operation failed")
        error.code = envelope?.error?.code || "GATEWAY_ERROR"
        throw error
      }
      return envelope.result
    }

    async function apiState() {
      const response = await fetch("/film-studio/api/state", { headers: { accept: "application/json" } })
      const envelope = await readEnvelope(response)
      if (!response.ok || !envelope || envelope.ok !== true) return null
      return envelope.result
    }

    async function apiCreateUpdatePlan(installedVersion = "") {
      let response = await fetch(UPDATE_ENDPOINT, { headers: { accept: "application/json" } })
      let envelope = await readEnvelope(response)
      if (response.status === 404) {
        response = await fetch("/film-studio/api/update-plan", { headers: { accept: "application/json" } })
        envelope = await readEnvelope(response)
      }
      if (!response.ok || !envelope || envelope.ok !== true) {
        const message = envelope?.error?.message || (response.status === 404
          ? "This DSH Host does not expose an authenticated plugin update route. Install the fixed release through DSH Plugin Manager."
          : `Film Studio update plan answered ${response.status}`)
        const error = new Error(message)
        error.code = envelope?.error?.code || "UPDATE_PLAN_FAILED"
        throw error
      }
      const plan = envelope.result
      // Old hosts may return a usable-looking plan for the already installed release.
      const normalize = v => String(v || '').trim().replace(/^v/i, '').replace(/^(\d+\.\d+)$/, '$1.0')
      const current = normalize(installedVersion || plan.currentVersion)
      const target = normalize(plan.version)
      if (plan.upToDate || (target && (target === current || target === normalize(plan.currentVersion)))) {
        return { upToDate:true, currentVersion:plan.upToDate ? plan.currentVersion || current : target, installation:plan.installation }
      }
      return plan
    }

    async function apiUpdatePlugin(planId) {
      const init = {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ confirm: true, planId }),
      }
      let response = await fetch(UPDATE_ENDPOINT, init)
      let envelope = await readEnvelope(response)
      if (response.status === 404) {
        response = await fetch("/film-studio/api/update-plugin", init)
        envelope = await readEnvelope(response)
      }
      if (!response.ok) {
        const message = envelope?.error?.message || (response.status === 404
          ? "This DSH Host does not expose an authenticated plugin update route. Install the fixed release through DSH Plugin Manager."
          : `Film Studio update answered ${response.status}`)
        const error = new Error(message)
        error.code = envelope?.error?.code || "BRIDGE_ERROR"
        throw error
      }
      if (!envelope || envelope.ok !== true) {
        const error = new Error(envelope?.error?.message || "Plugin update failed")
        error.code = envelope?.error?.code || "UPDATE_FAILED"
        throw error
      }
      return envelope.result
    }

    async function apiAiModels() {
      const response = await fetch("/film-studio/ai/models", { headers: { accept: "application/json" } })
      const envelope = await readEnvelope(response)
      if (!response.ok || !envelope || envelope.ok !== true) throw new Error(envelope?.error?.message || "model catalog failed")
      return envelope.result
    }

    async function apiMigration(payload = {}) {
      const projectId = String(payload.project_id || payload.projectId || "")
      if (!projectId) throw new Error("缺少项目 ID，无法迁移旧项目")
      const endpoint = "/film-studio/storyboard/project/migration?project_id=" + encodeURIComponent(projectId)
      const previewOnly = payload.action === "preview"
      const response = previewOnly
        ? await fetch(endpoint, { headers: { accept: "application/json" } })
        : await fetch("/film-studio/storyboard/project/migration", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            project_id: projectId,
            confirm: true,
            revision: payload.revision,
            review: payload.review,
          }),
        })
      const envelope = await readEnvelope(response)
      if (!response.ok || !envelope || envelope.ok !== true) {
        const error = new Error(envelope?.error?.message || `Project migration failed (${response.status})`)
        error.code = envelope?.error?.code || "MIGRATION_FAILED"
        throw error
      }
      return envelope.result
    }

    async function startAiJob(kind, payload) {
      const response = await fetch("/film-studio/ai/jobs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...payload, kind }),
      })
      const envelope = await readEnvelope(response)
      if (!response.ok || !envelope || envelope.ok !== true) {
        const error = new Error(envelope?.error?.message || `AI job failed (${response.status})`)
        error.code = envelope?.error?.code
        throw error
      }
      return envelope.result
    }

    async function getAiJob(id) {
      const response = await fetch(`/film-studio/ai/jobs/${encodeURIComponent(id)}`, { headers: { accept: "application/json" } })
      const envelope = await readEnvelope(response)
      if (!response.ok || !envelope || envelope.ok !== true) {
        const error = new Error(envelope?.error?.message || `AI job status failed (${response.status})`)
        error.code = envelope?.error?.code
        throw error
      }
      return envelope.result
    }

    function loadAiJobRecord() {
      try {
        const raw = localStorage.getItem(AI_JOB_KEY)
        if (!raw) return null
        const parsed = JSON.parse(raw)
        return parsed && typeof parsed.id === "string" ? parsed : null
      } catch {
        return null
      }
    }

    function saveAiJobRecord(record) {
      try { localStorage.setItem(AI_JOB_KEY, JSON.stringify(record)) } catch { /* private mode */ }
    }

    function clearAiJobRecord() {
      try { localStorage.removeItem(AI_JOB_KEY) } catch { /* private mode */ }
    }

    function loadWriterJobRecord() {
      try {
        const raw = localStorage.getItem(WRITER_JOB_KEY)
        if (!raw) return null
        const parsed = JSON.parse(raw)
        return parsed && typeof parsed.id === "string" ? parsed : null
      } catch {
        return null
      }
    }

    function saveWriterJobRecord(record) {
      try { localStorage.setItem(WRITER_JOB_KEY, JSON.stringify(record)) } catch { /* private mode */ }
    }

    function clearWriterJobRecord() {
      try { localStorage.removeItem(WRITER_JOB_KEY) } catch { /* private mode */ }
    }

    function loadDecomposeJobRecord() {
      try {
        const raw = localStorage.getItem(DECOMPOSE_JOB_KEY)
        if (!raw) return null
        const parsed = JSON.parse(raw)
        return parsed && typeof parsed.id === "string" ? parsed : null
      } catch {
        return null
      }
    }

    function saveDecomposeJobRecord(record) {
      try { localStorage.setItem(DECOMPOSE_JOB_KEY, JSON.stringify(record)) } catch { /* private mode */ }
    }

    function clearDecomposeJobRecord() {
      try { localStorage.removeItem(DECOMPOSE_JOB_KEY) } catch { /* private mode */ }
    }

    async function apiStoryboardBootstrap() {
      const response = await fetch("/film-studio/storyboard/bootstrap", { headers: { accept: "application/json" } })
      const envelope = await readEnvelope(response)
      if (!response.ok || !envelope || envelope.ok !== true) {
        throw new Error(envelope?.error?.message || "storyboard bootstrap failed")
      }
      // The Host's bootstrap endpoint predates the `{ok,result}` envelope and
      // answers `{ok, rules, data, selection}` directly; accept both shapes.
      return envelope.result ?? envelope
    }

    async function apiCrewState(projectId) {
      const query = projectId ? `?project_id=${encodeURIComponent(projectId)}` : ""
      const response = await fetch(`/film-studio/crew/state${query}`, { headers: { accept: "application/json" } })
      const envelope = await readEnvelope(response)
      if (!response.ok || !envelope || envelope.ok !== true) {
        throw new Error(envelope?.error?.message || "crew state failed")
      }
      return envelope.result
    }

    async function apiCrewRun(payload, action = "run", signal) {
      if (!["run","decide","cases","result","confirm","preview"].includes(action)) throw new Error("未知剧组操作")
      const response = await fetch("/film-studio/crew/"+action, {
        signal,
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      })
      const envelope = await readEnvelope(response)
      if (!response.ok || !envelope || envelope.ok !== true) {
        const error = new Error(envelope?.error?.message || `crew run failed (${response.status})`)
        error.code = envelope?.error?.code
        throw error
      }
      return envelope.result
    }

    /** Stream one generation as NDJSON events, calling `onEvent` per line. */
    async function streamStoryboard(payload, onEvent) {
      const response = await fetch("/film-studio/storyboard/generate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      })
      if (!response.ok) {
        let message = `storyboard generation failed (${response.status})`
        try {
          const envelope = JSON.parse(await response.text())
          message = envelope?.error?.message || message
        } catch { /* keep the status message */ }
        throw new Error(message)
      }
      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ""
      let terminal = false
      const emit = (line) => {
        const text = line.trim()
        if (!text) return
        const event = JSON.parse(text)
        if (event.type === "done" || event.type === "error") terminal = true
        onEvent(event)
      }
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split("\n")
        buffer = lines.pop() ?? ""
        for (const line of lines) emit(line)
      }
      buffer += decoder.decode()
      emit(buffer)
      if (!terminal) throw new Error("分镜生成连接中断，未收到完成结果。请检查已保存的分镜。")
    }

    async function postStoryboard(path, payload) {
      const response = await fetch(`/film-studio/storyboard${path}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      })
      const envelope = await readEnvelope(response)
      if (!response.ok || !envelope || envelope.ok !== true) {
        const error = new Error(envelope?.error?.message || `storyboard request failed (${response.status})`)
        error.code = envelope?.error?.code
        throw error
      }
      return envelope.result ?? envelope
    }

    function parseStageInput(value) {
      const text = String(value || "").trim()
      if (!text) throw new Error("请粘贴或导入上一环节的产物。")
      const fenced = text.match(/^```json\s*([\s\S]*?)\s*```$/i)
      if (!fenced && !/^(?:\{|\[\s*(?:\{|\]|\"))/.test(text)) return text
      try {
        const parsed = JSON.parse(fenced ? fenced[1] : text)
        if (parsed && typeof parsed === "object") return parsed
      } catch { /* malformed structured input must never be sent as prose */ }
      throw new Error("无法解析 JSON，请检查格式并提供对象或数组。")
    }

    function promptProfile(rules, vendor, mode) {
      const catalog = rules?.vendors || []
      const profile = catalog.find(item => item.id === (vendor || "seedance25@vercel-gateway")) || catalog[0]
      const modes = (rules?.modalities || []).filter(item => !profile?.modes?.length || profile.modes.includes(item.id))
      const modality = modes.find(item => item.id === mode)?.id || modes.find(item=>item.id==='ref_video')?.id || modes.find(item=>item.id==='multi_ref')?.id || 'ref_video'
      if(!modes.some(item=>item.id===modality)) modes.unshift({id:'ref_video',zh:'不支持参考生视频，请手动选择模式'})
      const duration = profile?.duration || {}
      const allowed = duration.enum?.filter(n => Number.isInteger(n) && n > 0)
      const max = allowed?.length ? Math.max(...allowed) : Number(duration.max || profile?.max_duration_sec) || undefined
      const seconds = allowed?.length ? allowed.join(" / ") : max ? `${duration.min || 1}–${max}` : ""
      return { profile, modes, modality, max, seconds }
    }

    // Reject the whole batch before writing anything if a shot cannot be
    // identified, has been split/merged, or lacks a usable target prompt.
    function storyboardPatches(targets, shots, meta = {}) {
      const idOf = shot => String(shot?.shot_id ?? shot?.id ?? "").trim()
      const byId = new Map(targets.map(target => [idOf(target), target]))
      if (!shots.length || targets.length !== shots.length || byId.size !== targets.length || byId.has("")) {
        throw new Error("镜头数量或编号不一致。拆分、合并后请另存版本，不可覆盖原分镜。")
      }
      return shots.map(shot => {
        const id = idOf(shot)
        const target = byId.get(id)
        const sources = shot.source_shot_ids || []
        if (!target || (sources.length && (sources.length !== 1 || String(sources[0]) !== id))) {
          throw new Error(`镜头 ${id || "（无编号）"} 重复、来源不符或不存在，请另存版本。`)
        }
        byId.delete(id)
        const vendor = shot.selected_vendor_profile || meta.vendors?.[0]
        const mode = shot.selected_modality || meta.modalities?.[0] || shot.ai_mode
        const text = shot.prompts?.[mode]?.[vendor]
        const seconds = Number(shot.duration_sec)
        if (shot.generation_status === "blocked" || shot.ir_status === "blocked" || !vendor || !mode || typeof text !== "string" || !text.trim() || !Number.isInteger(seconds) || seconds < 1) {
          throw new Error(`镜头 ${id} 缺少可用的 ${vendor || "目标厂商"} / ${mode || "目标模态"} 提示词或有效时长，未回填。`)
        }
        const { parameters, versions, ...storyboard } = shot
        return {
          shot_id: target.shot_id ?? target.id, prompt: text,
          negative_prompt: shot.negatives_by_vendor?.[vendor] ?? shot.negative_prompt ?? "",
          duration_seconds: seconds,
          parameters: { ...target.parameters, storyboard: { ...storyboard, shot_id: id,
            selected_vendor_profile: vendor, ai_mode: mode, selected_delivery_kind: "prompt_text" } },
        }
      })
    }

    async function auditProductionArtifact(payload) {
      const started = await startAiJob("audit", payload)
      const startedAt = Date.now()
      while (Date.now() - startedAt < 120000) {
        const state = await getAiJob(started.job_id)
        if (state.status === "done") return state.result
        if (state.status === "error") throw new Error(state.error?.message || "Production audit failed")
        await new Promise((resolve) => setTimeout(resolve, 800))
      }
      throw new Error("Production audit is still running; reopen System and retry the review.")
    }

    async function decideProductionAudit(payload) {
      const response = await fetch(`/film-studio/ai/audits/${encodeURIComponent(payload.audit_id)}/decision`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ project_id: payload.project_id, finding_id: payload.finding_id, state: payload.state, note: payload.note || "" }),
      })
      const envelope = await readEnvelope(response)
      if (!response.ok || !envelope || envelope.ok !== true) throw new Error(envelope?.error?.message || `audit decision failed (${response.status})`)
      return envelope.result
    }

    async function loadProductionAudits(projectId) {
      const query = projectId ? `?project_id=${encodeURIComponent(projectId)}` : ""
      const response = await fetch(`/film-studio/ai/audits${query}`, { headers: { accept: "application/json" } })
      const envelope = await readEnvelope(response)
      if (!response.ok || !envelope || envelope.ok !== true) throw new Error(envelope?.error?.message || `audit history failed (${response.status})`)
      return envelope.result?.audits || []
    }

    async function getStoryboard(path) {
      const response = await fetch(`/film-studio/storyboard${path}`, { headers: { accept: "application/json" } })
      const envelope = await readEnvelope(response)
      if (!response.ok || !envelope || envelope.ok !== true) {
        throw new Error(envelope?.error?.message || `storyboard request failed (${response.status})`)
      }
      return envelope.result ?? envelope
    }

    function downloadText(filename, text, mime = "application/json") {
      try {
        if (typeof document === "undefined" || typeof document.createElement !== "function") return false
        const url = URL.createObjectURL(new Blob([text], { type: mime }))
        const anchor = document.createElement("a")
        anchor.href = url
        anchor.download = filename
        anchor.click()
        URL.revokeObjectURL(url)
        return true
      } catch {
        return false
      }
    }

    const MODEL_STORAGE_KEY = "dsh-film-studio:models"
    const AI_JOB_KEY = "dsh-film-studio:last-ai-job"
    const WRITER_JOB_KEY = "dsh-film-studio:last-writer-job"
    const DECOMPOSE_JOB_KEY = "dsh-film-studio:last-decompose-job"
    const DEFAULT_GENRE_KEY = "dsh-film-studio:default-genre"
    const DEFAULT_STYLE_KEY = "dsh-film-studio:default-style"
    const WORKBENCH_META_KEY = "dsh-film-studio:workbench-meta"

    function loadWorkbenchMeta() {
      try {
        const parsed = JSON.parse(localStorage.getItem(WORKBENCH_META_KEY) || "null")
        return parsed && typeof parsed === "object" ? parsed : {}
      } catch { return {} }
    }

    function saveWorkbenchMeta(patch) {
      try {
        const current = loadWorkbenchMeta()
        localStorage.setItem(WORKBENCH_META_KEY, JSON.stringify({ ...current, ...patch }))
      } catch { /* private mode */ }
    }

    function loadDefaultSelection(key) {
      try { return localStorage.getItem(key) || "" } catch { return "" }
    }

    function saveDefaultSelection(key, value) {
      try { localStorage.setItem(key, value) } catch { /* private mode */ }
    }

    /** Preferred id if it exists in the live rule list, else the first item. */
    function preferredRuleId(items, key) {
      const preferred = loadDefaultSelection(key)
      if (preferred && (items || []).some((item) => item.id === preferred)) return preferred
      return (items || [])[0]?.id || ""
    }

    function loadModelSettings() {
      const empty = { score: [], optimize: null, writer: null, narrative: null, assets: null, shots: null, redraw: null, learn: null, decompose: null, constraint: null, crew: {} }
      try {
        const raw = localStorage.getItem(MODEL_STORAGE_KEY)
        if (!raw) return empty
        const parsed = JSON.parse(raw)
        if (!parsed || typeof parsed !== "object") return empty
        const valid = (item) => item && typeof item.provider === "string" && typeof item.model === "string"
        return {
          score: Array.isArray(parsed.score) ? parsed.score.filter(valid) : [],
          optimize: valid(parsed.optimize) ? parsed.optimize : null,
          writer: valid(parsed.writer) ? parsed.writer : null,
          narrative: valid(parsed.narrative) ? parsed.narrative : null,
          crew: parsed.crew && typeof parsed.crew === "object" && !Array.isArray(parsed.crew) ? parsed.crew : {},
          assets: valid(parsed.assets) ? parsed.assets : null,
          shots: valid(parsed.shots) ? parsed.shots : null,
          redraw: valid(parsed.redraw) ? parsed.redraw : null,
          learn: valid(parsed.learn) ? parsed.learn : null,
          decompose: valid(parsed.decompose) ? parsed.decompose : null,
          constraint: valid(parsed.constraint) ? parsed.constraint : null,
        }
      } catch {
        return empty
      }
    }

    function saveModelSettings(settings) {
      try { localStorage.setItem(MODEL_STORAGE_KEY, JSON.stringify(settings)) } catch { /* private mode */ }
    }

    function selectionKey(selection) {
      return selection && selection.provider && selection.model ? `${selection.provider}/${selection.model}` : ""
    }

    function allModelOptions(catalog) {
      const providers = catalog && Array.isArray(catalog.providers) ? catalog.providers : []
      const options = []
      for (const provider of providers) {
        for (const model of provider.models || []) {
          options.push({
            key: `${provider.id}/${model.id}`,
            label: `${provider.name || provider.id} · ${model.name || model.id}`,
            selection: { provider: provider.id, model: model.id },
          })
        }
      }
      return options
    }

    /**
     * Stream one local file into the project's ingest directory. The Host
     * forwards the body to the gateway, so the browser never needs the token.
     */
    async function uploadFile(projectId, kind, file) {
      const query = new URLSearchParams({ project_id: projectId, kind, filename: file.name })
      const response = await fetch(`/film-studio/upload?${query.toString()}`, {
        method: "POST",
        headers: { "content-type": file.type || "application/octet-stream" },
        body: file,
      })
      const envelope = await readEnvelope(response)
      if (!response.ok || !envelope || envelope.ok !== true) {
        const error = new Error(envelope?.error?.message || `upload failed (${response.status})`)
        error.code = envelope?.error?.code || "UPLOAD_FAILED"
        throw error
      }
      return envelope.result
    }

    // ------------------------------------------------------------- utilities ---
    return {
      readEnvelope,
      apiCall,
      apiState,
      apiCreateUpdatePlan,
      apiUpdatePlugin,
      apiAiModels,
      apiMigration,
      startAiJob,
      getAiJob,
      loadAiJobRecord,
      saveAiJobRecord,
      clearAiJobRecord,
      loadWriterJobRecord,
      saveWriterJobRecord,
      clearWriterJobRecord,
      loadDecomposeJobRecord,
      saveDecomposeJobRecord,
      clearDecomposeJobRecord,
      apiStoryboardBootstrap,
      apiCrewState,
      apiCrewRun,
      streamStoryboard,
      postStoryboard,
      parseStageInput,
      promptProfile,
      storyboardPatches,
      auditProductionArtifact,
      decideProductionAudit,
      loadProductionAudits,
      getStoryboard,
      downloadText,
      loadWorkbenchMeta,
      saveWorkbenchMeta,
      loadDefaultSelection,
      saveDefaultSelection,
      preferredRuleId,
      loadModelSettings,
      saveModelSettings,
      selectionKey,
      allModelOptions,
      uploadFile,
      DEFAULT_GENRE_KEY,
      DEFAULT_STYLE_KEY,
    }
}
