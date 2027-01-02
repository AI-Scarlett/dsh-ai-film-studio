/**
 * Browser half of DSH AI Film Studio.
 *
 * Registers one sidebar entry and the workbench page it opens. Every operation
 * is a button, form, table or preview on this page: the page never talks to the
 * GPU server directly and never holds the gateway token. Calls go to the Host's
 * same-origin bridge (`/film-studio/...`), which attaches the bearer token.
 */
window.__ModuleLoader__.load({
  id: "dsh-ai-film-studio",
  factory(require) {
    const React = require("react")
    const h = React.createElement
    const { useState, useEffect, useRef, useCallback, useMemo } = React

    const NS = "filmStudio"
    const PANEL_ID = "film-studio"
    const STORAGE_KEY = "dsh-film-studio:project"
    const CLIENT_BUILD_VERSION = "__CLIENT_VERSION__"
    const DESKTOP = typeof window !== "undefined" && window.location?.protocol === "dsh-app:"
    const DEFAULT_ETHNICITY_PRESETS = [
      "东亚裔",
      "欧洲裔",
      "阿拉伯裔",
      "非洲裔",
      "南亚裔",
      "拉美混血",
      "东南亚裔",
      "人类（架空）",
      "精灵",
      "矮人",
      "兽人",
      "仿生人 / 机械改造人",
    ]
    const DEFAULT_CULTURAL_STYLE_PRESETS = [
      "现代都市商务",
      "现代街头休闲",
      "中式古装（汉服/唐宋/仙侠）",
      "民国复古 / 老上海",
      "维多利亚 / 欧式古典礼服",
      "中东传统服饰",
      "赛博朋克 / 未来机能风",
      "废土 / 末世生存风",
      "西幻贵族 / 骑士铠甲",
    ]

    /*__CLIENT_COPY__*/

    /*__CLIENT_TRANSPORT__*/

    function cx(...names) {
      return names.filter(Boolean).join(" ")
    }

    /** Last path segment of a POSIX or Windows path. */
    function baseName(path) {
      const parts = String(path || "").split(/[\\/]/)
      return parts[parts.length - 1] || String(path || "")
    }

    function formatTime(value) {
      if (!value) return "—"
      const date = new Date(value)
      if (Number.isNaN(date.getTime())) return String(value)
      return date.toLocaleString()
    }

    function formatBytes(value) {
      const bytes = Number(value)
      if (!Number.isFinite(bytes) || bytes <= 0) return "—"
      const units = ["B", "KB", "MB", "GB", "TB"]
      let index = 0
      let size = bytes
      while (size >= 1024 && index < units.length - 1) {
        size /= 1024
        index += 1
      }
      return `${size.toFixed(index === 0 ? 0 : 1)} ${units[index]}`
    }

    function clip(text, length) {
      const value = String(text || "")
      return value.length > length ? `${value.slice(0, length - 1)}…` : value
    }

    function isMediaImage(name) {
      return /\.(png|jpe?g|webp|gif|avif)$/i.test(String(name || ""))
    }

    function isMediaVideo(name) {
      return /\.(mp4|webm|mov|m4v)$/i.test(String(name || ""))
    }

    function viewUrl(file) {
      const query = new URLSearchParams({
        filename: file.filename || file.name || "",
        subfolder: file.subfolder || "",
        type: file.type || "output",
      })
      return `/film-studio/view?${query.toString()}`
    }

    function toneForStatus(value) {
      const status = String(value || "").toLowerCase()
      if (["completed", "approved", "idle", "done", "exported"].includes(status)) return "ok"
      if (["failed", "error", "rejected", "recovery_required", "cancelled"].includes(status)) return "error"
      if (["queued", "pending", "running", "generating", "pending_review", "needs_review"].includes(status)) return "warn"
      return "neutral"
    }

    /** The newest screenplay version of a project, or null. */
    function latestScreenplay(project) {
      const list = project && Array.isArray(project.screenplays) ? project.screenplays : []
      return list.length > 0 ? list[list.length - 1] : null
    }

    /** Pull the 故事梗概 section out of a structured screenplay body. */
    function extractSynopsisFromScreenplay(body) {
      const text = String(body || "")
      const match = text.match(/(?:^|\n)\s*#*\s*(?:[一二三四五六七八九十]+、)?\s*(?:故事梗概|内容梗概|剧情梗概)\s*[:：]?\s*\n+([\s\S]*?)(?=\n\s*#+\s*(?:[一二三四五六七八九十]+、)?\s*(?:人物设定|故事大纲|场次正文)|\n\s*(?:[一二三四五六七八九十]+、)?\s*(?:人物设定|故事大纲|场次正文)|$)/)
      return match ? match[1].replace(/\n{3,}/g, "\n\n").trim() : ""
    }

    function bioText(rows,t) {
      const keys=["background","portrait","inner","relationships","choice","behavior","evidence"]
      return (Array.isArray(rows)?rows:[]).map(row=>[row.name+" · "+row.tier,...keys.filter(k=>row[k]).map(k=>t(`bio.${k}`)+"  "+row[k])].join("\n")).join("\n\n")
    }
    /** Project story: saved brief first, then the latest screenplay's synopsis. */
    function projectStory(project) {
      if (!project) return ""
      if (project.brief && String(project.brief).trim()) return String(project.brief).trim()
      const latest = latestScreenplay(project)
      return latest ? extractSynopsisFromScreenplay(latest.body) : ""
    }

    /** Whether the latest screenplay has passed review (or review was explicitly skipped). */
    function isScreenplayApproved(project, screenplay) {
      const latest = screenplay || latestScreenplay(project)
      if (latest && ["approved", "locked"].includes(latest.status)) return true
      const skipped = project && Array.isArray(project.skipped_stages) ? project.skipped_stages : []
      return skipped.some((entry) => ["screenplay_review", "review"].includes(String(entry && entry.stage)))
    }

    /** The newest report that carries a screenplay breakdown. */
    function latestBreakdownReport(project) {
      const reports = project && Array.isArray(project.analysis_reports) ? project.analysis_reports : []
      for (let index = reports.length - 1; index >= 0; index -= 1) {
        const report = reports[index]
        if (!report || typeof report !== "object") continue
        const hasShots = Array.isArray(report.shots) && report.shots.length > 0
        const hasDialogues = Array.isArray(report.dialogues) && report.dialogues.length > 0
        if (report.decomposition || hasShots || hasDialogues) return report
      }
      return null
    }

    /** Project shots that came from a screenplay/video breakdown, in order. */
    function decompositionShots(project) {
      const shots = project && Array.isArray(project.shots) ? project.shots : []
      const marked = shots.filter((shot) => shot && shot.source === "decomposition")
      const report = latestBreakdownReport(project)
      const reportShots = report && Array.isArray(report.shots) ? report.shots : []
      if (marked.length > 0) {
        // The project shot row can be a lean copy of the director's breakdown.
        // Pull the 04 fields (purpose/blocking/size/editing/audio) back from the
        // report so the plan keeps the director's intent.
        const byId = new Map(reportShots.map((shot) => [String(shot.shot_id ?? shot.id ?? shot.name), shot]))
        const keep = ["narrative_purpose", "blocking_summary", "shot_size_intent", "editing_transition", "audio_mood", "tone", "speech_rate"]
        return marked.map((shot) => {
          const extra = byId.get(String(shot.shot_id ?? shot.id ?? shot.name))
          if (!extra) return shot
          const merged = { ...extra, ...shot }
          for (const key of keep) {
            if (!merged[key] && extra[key] !== undefined) merged[key] = extra[key]
          }
          return merged
        })
      }
      return reportShots
    }

    /** `mm:ss` / `hh:mm:ss` to seconds, or null. */
    function secondsFromRange(value) {
      const times = String(value || "").split(/[-–—~至]/).map(stamp => {
        const parts = stamp.trim().split(":")
        if (parts.some(part => !/^\d+(?:\.\d+)?$/.test(part))) return NaN
        return parts.reduce((total, part) => total * 60 + Number(part), 0)
      })
      return times.length === 2 ? times[1] - times[0] : times[0]
    }

    function parseDurationInteger(value) {
      if (typeof value === "number") return Number.isFinite(value) ? Math.round(value) : NaN
      if (typeof value === "string") {
        const cleaned = value.trim().replace(/(秒|sec|seconds|s)$/i, "").trim()
        if (!cleaned) return NaN
        const num = Number(cleaned)
        return Number.isFinite(num) ? Math.round(num) : NaN
      }
      return NaN
    }

    /** Project/report shot -> the plan shape the Storyboard lab engine consumes. */
    function planShotFrom(shot, index) {
      const attributes = (shot && shot.attributes) || {}
      const timeRange = String((shot && (shot.time_range || shot.timeRange)) || attributes["时间"] || "")
      const explicitDuration = parseDurationInteger(shot && (shot.duration_sec ?? shot.duration_seconds))
      const duration = Number.isFinite(explicitDuration) && explicitDuration > 0
        ? explicitDuration
        : Math.round(secondsFromRange(timeRange))
      const id = String(shot?.shot_id ?? shot?.id ?? `plan_${index + 1}`)
      const { parameters, versions, prompts, compiled_prompts, compilation_reports, prompt_rewrite, ...fields } = shot
      return {
        ...fields,
        id: shot.id ?? id,
        shot_id: id,
        name: String((shot && shot.name) || `镜头 ${index + 1}`),
        time_range: timeRange,
        duration_sec: duration > 0 ? duration : undefined,
        camera: String(shot.camera || shot.camera_movement || attributes["运镜"] || ""),
        action: String((shot && (shot.action || shot.description)) || attributes["动作"] || ""),
        dialogue: shot.dialogue?.line ?? shot.dialogue?.text ?? shot.dialogue ?? attributes["对白"] ?? "",
        dialogue_speaker: shot.dialogue_speaker || shot.dialogue?.speaker || shot.speaker || undefined,
        dialogue_mode: shot.dialogue_mode || shot.dialogue?.mode || undefined,
        scene: String((shot && shot.scene) || ""),
        scene_id: String((shot && (shot.scene_id || shot.scene)) || attributes["场景ID"] || ""),
        shot_size: String((shot && (shot.shot_size || shot.shot_size_intent)) || attributes["景别"] || ""),
        angle: String((shot && (shot.angle || shot.camera_angle)) || attributes["角度"] || ""),
        composition: String((shot && shot.composition) || attributes["构图"] || ""),
        image_description: String((shot && shot.image_description) || attributes["画面描述"] || ""),
        expression: String((shot && shot.expression) || attributes["表情"] || ""),
        emotion: String((shot && shot.emotion) || attributes["情绪"] || ""),
        language_reason: String((shot && shot.language_reason) || attributes["镜头理由"] || ""),
        source_text: String((shot && (shot.script_anchor || shot.source_text)) || attributes["剧本原文"] || ""),
        script_anchor: String((shot && (shot.script_anchor || shot.source_text)) || attributes["剧本原文"] || ""),
        beat_type: String((shot && shot.beat_type) || "剧本节拍"),
        sfx: String((shot && shot.sfx) || attributes["音效"] || ""),
        lighting: String((shot && shot.lighting) || attributes["光影"] || ""),
        transition: (shot && (shot.transition || shot.editing_transition)) || attributes["转场"] || "",
        ai_mode: String((shot && (shot.ai_mode || shot.pipeline_mode)) || attributes["AI方式"] || ""),
        connect_prev: shot.connect_prev === true || shot.connect_prev === "true" || shot.connect_prev === 1,
        narrative_purpose: String((shot && shot.narrative_purpose) || attributes["叙事目的"] || ""),
        blocking_summary: String((shot && shot.blocking_summary) || ""),
        shot_size_intent: String((shot && shot.shot_size_intent) || ""),
        prop_counts: shot?.prop_counts, prop_states: shot?.prop_states, quantity_errors: shot?.quantity_errors,
        editing_transition: (shot && shot.editing_transition) || null,
        audio_mood: (shot && shot.audio_mood) || null,
        tone: String((shot && shot.tone) || ""),
        speech_rate: String((shot && shot.speech_rate) || ""),
      }
    }

    /** Everything the Storyboard lab needs from a film project, in one object. */
    function workbenchSeedFromProject(project) {
      const screenplay = latestScreenplay(project)
      const report = latestBreakdownReport(project)
      const dedupe = (items) => {
        const seen = new Set()
        return (items || []).filter((item) => {
          const name = String((item && item.name) || "").trim()
          if (!name || seen.has(name)) return false
          seen.add(name)
          return true
        })
      }
      const descriptionOf = (item) => String((item && (item.description || item.prompt || item.role)) || "").trim()
      const worldDefaults = projectWorld(project)
      const mapCharacter = (item) => ({
        id:item.character_id || item.char_id || item.id,
        name: item.name,
        description: descriptionOf(item),
        ethnicity: String(item?.ethnicity || "").trim(),
        cultural_style: String(item?.cultural_style || "").trim(),
      })
      const characters = dedupe([
        ...((project && project.characters) || []).map(mapCharacter),
        ...((report && report.characters) || []).map(mapCharacter),
      ])
      const scenes = dedupe([
        ...((project && project.locations) || []).map((item) => ({ id:item.scene_id || item.id, name: item.name, description: descriptionOf(item) })),
        ...((report && report.scenes) || []).map((item) => ({ id:item.scene_id || item.id, name: item.name, description: descriptionOf(item) })),
      ])
      const props = dedupe([
        ...((report && (report.items || report.props)) || []).map((item) => ({ id:item.prop_id || item.asset_id || item.id, name: item.name, quantity:item.quantity, name_en:item.name_en, description: descriptionOf(item) })),
      ])
      const shots = decompositionShots(project).map(planShotFrom)
      return {
        title: String((screenplay && screenplay.title) || (project && project.name) || ""),
        script: String((screenplay && screenplay.body) || (report && report.screenplay && report.screenplay.body) || ""),
        knownAssets: { characters, scenes, props },
        planShots: shots,
        world_defaults: worldDefaults,
        report,
      }
    }

    /** Pipeline state derived from project data and the Storyboard lab summaries. */
    function pipelineState(project, storyboardProjects) {
      const latest = latestScreenplay(project)
      const approved = isScreenplayApproved(project, latest)
      const report = latestBreakdownReport(project)
      const extracted = Boolean(report) && (
        Boolean(report.decomposition)
        || (Array.isArray(report.shots) && report.shots.length > 0)
        || (Array.isArray(report.dialogues) && report.dialogues.length > 0)
      )
      const linked = (storyboardProjects || []).find((item) => item.filmProjectId && item.filmProjectId === project.project_id)
      const hasPrompts = Boolean(linked && Number(linked.shots) > 0)
      return {
        latest,
        approved,
        report,
        extracted,
        linked,
        hasPrompts,
        screenplayDone: Boolean(latest),
      }
    }

    // ------------------------------------------------------------- atoms ------
    function Btn({ children, onClick, variant, disabled, title, type, className }) {
      return h("button", {
        type: type || "button",
        className: cx("fs-btn", variant, className),
        onClick,
        disabled: Boolean(disabled),
        title,
      }, children)
    }

    function Badge({ tone, children }) {
      return h("span", { className: "fs-badge", "data-tone": tone || "neutral" }, children)
    }

    function Field({ label, hint, children }) {
      return h("label", { className: "fs-label" },
        h("span", null, label),
        children,
        hint ? h("span", { className: "fs-hint" }, hint) : null)
    }

    function Notice({ notice, onClose, t }) {
      if (!notice) return null
      return h("div", { className: "fs-notice", "data-kind": notice.kind, role: notice.kind === "error" ? "alert" : "status" },
        h("span", { className: "fs-notice-text" }, notice.text),
        notice.reload && t
          ? h(Btn, {
            className: "sm primary",
            onClick: () => { if (typeof window !== "undefined" && window.location && typeof window.location.reload === "function") window.location.reload() },
          }, t("update.reloadNow"))
          : null,
        h("button", { type: "button", className: "fs-notice-close", onClick: onClose, "aria-label": "Dismiss" }, "×"))
    }

    function Empty({ children }) {
      return h("div", { className: "fs-empty" }, children)
    }

    function Spinner() {
      return h("span", { className: "fs-spinner", "aria-hidden": true })
    }

    function Pre({ value }) {
      const text = typeof value === "string" ? value : JSON.stringify(value, null, 2)
      return h("pre", { className: "fs-pre" }, text)
    }

    function JsonToggle({ labelShow, labelHide, value }) {
      const [open, setOpen] = useState(false)
      return h("div", { className: "fs-col" },
        h(Btn, { className: "fs-btn sm", onClick: () => setOpen((v) => !v) }, open ? labelHide : labelShow),
        open ? h(Pre, { value }) : null)
    }

    function Card({ title, subtitle, actions, children }) {
      return h("section", { className: "fs-card" },
        title || actions
          ? h("div", { className: "fs-card-head" },
            h("h2", { className: "fs-card-title" }, title),
            actions ? h("div", { className: "fs-row" }, actions) : null)
          : null,
        subtitle ? h("p", { className: "fs-card-sub" }, subtitle) : null,
        children)
    }

    function Stat({ label, value }) {
      return h("div", { className: "fs-stat" },
        h("span", { className: "fs-stat-value" }, value),
        h("span", { className: "fs-stat-label" }, label))
    }

    // ------------------------------------------------------- collection editor ---
    function CollectionEditor({ studio, label, items, onSave, busyKey, savedText }) {
      const { t, request, busy } = studio
      const [raw, setRaw] = useState("")
      const [error, setError] = useState("")
      const [editing, setEditing] = useState(false)
      const rows = Array.isArray(items) ? items : []
      const save = async () => {
        let parsed
        try {
          parsed = JSON.parse(raw)
        } catch (cause) {
          setError(`${t("analysis.invalidJson")}: ${cause.message}`)
          return
        }
        if (!Array.isArray(parsed)) {
          setError(t("cast.listRequired"))
          return
        }
        setError("")
        const result = await request(busyKey, onSave.tool, { project_id: studio.project.project_id }, { items: parsed }, savedText)
        if (result.ok) {
          setEditing(false)
          await studio.refresh({ silent: true })
        }
      }
      return h("div", { className: "fs-col" },
        rows.length === 0
          ? h(Empty, null, t("cast.empty"))
          : h("div", { className: "fs-grid" }, rows.map((item, index) => h("article", { key: item.id || index, className: "fs-item" },
            h("div", { className: "fs-row fs-row-between" },
              h("strong", null, item.name || item.id || `${label} ${index + 1}`),
              h("span", { className: "fs-mono" }, item.id || "")),
            item.description ? h("p", { className: "fs-item-text" }, clip(item.description, 180)) : null,
            item.role ? h("p", { className: "fs-item-text" }, clip(item.role, 120)) : null))),
        h("div", { className: "fs-row" },
          h(Btn, {
            className: "fs-btn sm",
            onClick: () => {
              setError("")
              setRaw(JSON.stringify(rows, null, 2))
              setEditing((value) => !value)
            },
          }, editing ? t("cancel") : t("cast.edit"))),
        editing
          ? h("div", { className: "fs-col" },
            error ? h("p", { className: "fs-error" }, error) : null,
            h("textarea", {
              className: "fs-textarea fs-code",
              value: raw,
              spellCheck: false,
              rows: 12,
              onChange: (event) => setRaw(event.target.value),
            }),
            h("div", { className: "fs-row" },
              h(Btn, { variant: "primary", disabled: busy === busyKey, onClick: save },
                busy === busyKey ? t("saving") : savedText)))
          : null)
    }

    /**
     * Build a ready-to-send revision instruction for the DSH agent.
     *
     * The page cannot call a model itself, so it hands the user a precise
     * request naming the project and the tools the agent should use; the agent
     * then edits through the same Host bridge the page uses.
     */
    function AssistBox({ studio, scope }) {
      const { t, project } = studio
      const [requirement, setRequirement] = useState("")
      const [copied, setCopied] = useState(false)
      if (!project) return null
      const instruction = t("aiAssist.template", {
        project: project.project_id,
        name: project.name,
        target: t(`aiAssist.target.${scope}`),
        requirement: requirement.trim() || t("aiAssist.requirementHint"),
      })
      const copy = async () => {
        try {
          if (typeof navigator === "undefined" || !navigator.clipboard || !navigator.clipboard.writeText) {
            throw new Error("clipboard unavailable")
          }
          await navigator.clipboard.writeText(instruction)
          setCopied(true)
          window.setTimeout(() => setCopied(false), 2000)
        } catch {
          studio.notify("error", t("aiAssist.copyFailed"))
        }
      }
      return h(Card, { title: t("aiAssist.title"), subtitle: t("aiAssist.hint") },
        h("div", { className: "fs-col" },
          h("textarea", {
            className: "fs-textarea",
            rows: 3,
            value: requirement,
            placeholder: t("aiAssist.placeholder"),
            onChange: (event) => setRequirement(event.target.value),
          }),
          h("div", { className: "fs-row" },
            h(Btn, { variant: "primary", disabled: !requirement.trim(), onClick: copy },
              copied ? t("aiAssist.copied") : t("aiAssist.copy"))),
          h("textarea", {
            className: "fs-textarea fs-code",
            rows: 4,
            readOnly: true,
            value: instruction,
            onFocus: (event) => event.target.select(),
          })))
    }

    // ----------------------------------------------------------- sections -----
    /**
     * Start at any step: create a project (or reuse the current one) and write
     * the first screenplay version in one action.
     */
    function QuickStartCard({ studio, onDone, projectFixed }) {
      const { t, project, notify, refresh, chooseProject, goTab } = studio
      const [name, setName] = useState("")
      const [title, setTitle] = useState("")
      const [body, setBody] = useState("")
      const [saving, setSaving] = useState(false)
      const create = async () => {
        const projectName = (project ? (project.name || "") : name).trim()
        if (!projectName) {
          notify("error", t("quick.needName"))
          return
        }
        if (!body.trim()) {
          notify("error", t("quick.needBody"))
          return
        }
        setSaving(true)
        try {
          let id = project ? project.project_id : ""
          if (!id) {
            const created = await apiCall("film_create_project", {}, { name: projectName, brief: "" })
            id = created && created.project_id
            if (!id) throw new Error(t("quick.created"))
          }
          await apiCall("film_update_screenplay", { project_id: id }, {
            title: title.trim() || projectName,
            body,
            author: "quickstart",
          })
          notify("ok", t("quick.created"))
          if (!project) chooseProject(id)
          await refresh({ silent: true })
          if (onDone) goTab(onDone)
        } catch (error) {
          notify("error", error.message)
        } finally {
          setSaving(false)
        }
      }
      return h(Card, { title: t("quick.title"), subtitle: t("quick.hint") },
        h("div", { className: "fs-col" },
          project
            ? h("p", { className: "fs-muted" }, t("quick.startInProject"))
            : h(Field, { label: t("quick.projectName") },
              h("input", {
                className: "fs-input",
                value: name,
                placeholder: t("quick.projectPlaceholder"),
                onChange: (event) => setName(event.target.value),
              })),
          h(Field, { label: t("quick.screenplayTitle") },
            h("input", {
              className: "fs-input",
              value: title,
              placeholder: project ? project.name || "" : t("quick.screenplayTitle"),
              onChange: (event) => setTitle(event.target.value),
            })),
          h(Field, { label: t("quick.screenplayBody") },
            h("textarea", {
              className: "fs-textarea fs-code",
              rows: 10,
              value: body,
              placeholder: t("quick.screenplayPlaceholder"),
              onChange: (event) => setBody(event.target.value),
            })),
          h("div", { className: "fs-row" },
            h(Btn, { variant: "primary", disabled: saving || !body.trim(), onClick: create },
              saving ? t("quick.creating") : t("quick.create")))))
    }

    /** The four-step ribbon that keeps every tab aware of the current stage. */
    function PipelineBar({ studio }) {
      const { t, project, storyboardProjects } = studio
      if (!project) return null
      const state = pipelineState(project, storyboardProjects)
      const steps = [
        { id: "screenplay", label: t("pipeline.screenplay"), done: state.screenplayDone },
        { id: "review", label: t("pipeline.review"), done: state.approved },
        { id: "extract", label: t("pipeline.extract"), done: state.extracted },
        { id: "workbench", label: t("pipeline.workbench"), done: state.hasPrompts },
      ]
      const firstOpen = steps.findIndex((step) => !step.done)
      const currentIndex = firstOpen === -1 ? steps.length - 1 : firstOpen
      return h(Card, {
        title: t("pipeline.title"),
        subtitle: t("pipeline.hint"),
        actions: h("span", { className: "fs-mono" }, project.project_id),
      },
      h("div", { className: "fs-pipeline" }, steps.map((step, index) => h("div", {
        key: step.id,
        className: "fs-pipeline-step",
        "data-state": step.done ? "done" : index === currentIndex ? "current" : "todo",
      },
      h("span", { className: "fs-pipeline-index" }, String(index + 1)),
      h("span", { className: "fs-pipeline-label" }, step.label),
      h("span", { className: "fs-pipeline-state" }, step.done ? t("pipeline.done") : index === currentIndex ? t("pipeline.current") : t("pipeline.todo"))))),
      h("p", { className: "fs-muted" }, t("pipeline.roles")))
    }

    /** One recommended route plus a plain-language boundary for the other entry points. */
    function WorkflowGuide({ studio }) {
      const { t, goTab } = studio
      const shortcuts = [
        ["screenplay", "pipeline.screenplay"],
        ["ai", "pipeline.review"],
        ["extract", "pipeline.extract"],
        ["wb-assets", "tab.wbAssets"],
        ["wb-shots", "tab.wbShots"],
        ["wb-continuity", "tab.wbContinuity"],
      ]
      return h(Card, { title: t("workflow.title"), subtitle: t("workflow.subtitle") },
        h("div", { className: "fs-col" },
          h("p", { className: "fs-item-text" }, t("workflow.primary")),
          h("p", { className: "fs-muted" }, t("workflow.start")),
          h("div", { className: "fs-row" }, shortcuts.map(([tab, label]) => h(Btn, {
            key: tab,
            onClick: () => goTab(tab),
          }, t(label)))),
          h("p", { className: "fs-muted" }, t("workflow.end")),
          h("details", { className: "fs-details" },
            h("summary", null, t("workflow.otherTitle")),
            h("p", { className: "fs-muted" }, t("workflow.standalone")),
            h("p", { className: "fs-muted" }, t("workflow.planning")),
            h("p", { className: "fs-muted" }, t("workflow.unattended")))))
    }

    /** Compact text-only flow line shown under the tab bar on non-home tabs. */
    function FlowStrip({ studio, activeTab }) {
      const { t, project, storyboardProjects } = studio
      if (!project) return null
      const state = pipelineState(project, storyboardProjects)
      const tabStep = {
        projects: t("tab.projects"),
        screenplay: t("pipeline.screenplay"),
        review: t("pipeline.review"),
        ai: t("pipeline.review"),
        extract: t("pipeline.extract"),
        "wb-assets": t("tab.wbAssets"),
        "wb-shots": t("tab.wbShots"),
        "wb-continuity": t("tab.wbContinuity"),
      }[activeTab]
      const steps = [
        [t("tab.projects"), true],
        [t("pipeline.screenplay"), state.screenplayDone],
        [t("pipeline.review"), state.approved],
        [t("pipeline.extract"), state.extracted],
        [t("tab.wbAssets"), false],
        [t("tab.wbShots"), state.hasPrompts],
        [t("tab.wbContinuity"), false],
        [t("workflow.externalVideo"), false],
      ]
      const optional = [t("workflow.optionalScore"), t("workflow.optionalAnalysis"), t("tab.dialogue"), t("tab.cast"), t("tab.storyboard")]
      return h("div", { className: "fs-flowstrip" },
        h("strong", null, t("pipeline.main")),
        steps.map(([label, done]) => h("span", {
          key: label,
          className: "fs-flowstep",
          "data-done": Boolean(done),
          "data-current": tabStep === label,
        }, `${done ? "✓ " : ""}${label}`)),
        h("span", { className: "fs-flowstrip-sep" }, "·"),
        h("strong", null, t("pipeline.optional")),
        optional.map((label) => h("span", { key: label, className: "fs-flowstep", "data-optional": true }, label)))
    }

    const WORLD_FIELDS = ["exact_era", "country", "region", "culture", "technology", "architecture", "transport", "props", "costume", "lighting", "tone_style", "forbidden_items", "ethnicity", "cultural_style"]
    function cleanWorld(value) {
      return Object.fromEntries(WORLD_FIELDS.map(key => [key, typeof value?.[key] === "string" ? value[key].trim() : ""]))
    }
    function projectWorld(project) {
      const lock = project?.story_development?.bible?.era_env_lock
      const world = cleanWorld(project?.world_defaults)
      if (lock && project.story_development.status === "COMPLETED") {
        world.exact_era ||= lock.exact_era || ""
        world.region ||= lock.region_and_climate || ""
        world.culture ||= lock.social_class_env || ""
        world.tone_style ||= lock.visual_tone || ""
        world.technology ||= lock.era_tech_rules?.allowed_tech?.join?.("、") || ""
        world.forbidden_items ||= lock.era_tech_rules?.anachronism_blacklist?.join?.("、") || ""
      }
      return cleanWorld(world)
    }
    function WorldEditor({ t, value, onChange, disabled, scope }) {
      const [reviewed, setReviewed] = useState("")
      const values = cleanWorld(value)
      const fingerprint = JSON.stringify([scope, values])
      const label = key => t(`world.${key === 'cultural_style' ? 'culturalStyle' : key}`)
      const pending = WORLD_FIELDS.filter(key => !values[key] && key !== "ethnicity" && key !== "cultural_style")
      return h("details", { className: "fs-details" },
        h("summary", null, [t("world.title"), values.exact_era, values.region || values.country, reviewed === fingerprint ? t("world.checked") : pending.length ? `${t("world.pending")} ${pending.length}` : ""].filter(Boolean).join(" · ")),
        h("p", { className: "fs-muted" }, t("world.hint")),
        h("div", { className: "fs-form-grid" }, WORLD_FIELDS.map(key => h(Field, { key, label: label(key) },
          h("input", { className: "fs-input", "aria-label": label(key), disabled, value: value?.[key] || "",
            list: key === "ethnicity" ? "fs-ethnicity-presets" : key === "cultural_style" ? "fs-cultural-style-presets" : undefined,
            placeholder: key === "ethnicity" ? t("world.ethnicityPlaceholder") : key === "cultural_style" ? t("world.culturalStylePlaceholder") : undefined,
            onChange: e => { setReviewed(""); onChange({ ...value, [key]: e.target.value }) },
          })))),
        pending.length ? h("p", { className: "fs-muted" }, `${t("world.pending")}：${pending.map(label).join(" / ")}`) : null,
        h(Btn, { disabled: disabled || reviewed === fingerprint, onClick: () => { onChange(values); setReviewed(fingerprint) } }, reviewed === fingerprint ? t("world.checked") : t("world.check")))
    }
    function WorldPresetDatalists({ rules }) {
      const ethList = (rules?.ethnicities || []).map((item) => item.zh).filter(Boolean)
      const culList = (rules?.culturalStyles || []).map((item) => item.zh).filter(Boolean)
      const ethnicities = ethList.length ? ethList : DEFAULT_ETHNICITY_PRESETS
      const culturalStyles = culList.length ? culList : DEFAULT_CULTURAL_STYLE_PRESETS
      return h(React.Fragment, null,
        h("datalist", { id: "fs-ethnicity-presets" }, ethnicities.map((value) => h("option", { key: value, value }))),
        h("datalist", { id: "fs-cultural-style-presets" }, culturalStyles.map((value) => h("option", { key: value, value }))))
    }

    /**
     * The AI screenwriter's front door: a synopsis becomes an approvable first
     * episode. The job is persisted so switching tabs does not lose the draft.
     */
    function AiWriterCard({ studio, onDone }) {
      const { t, project, busy, modelCatalog, modelSettings, updateModelSettings, chooseProject, refresh, notify, request, goTab } = studio
      const options = allModelOptions(modelCatalog)
      const writerSelection = modelSettings.writer || (options[0] ? options[0].selection : null)
      const narrativeSelection = modelSettings.narrative || writerSelection
      const [name, setName] = useState("")
      const [title, setTitle] = useState("")
      const [synopsis, setSynopsis] = useState("")
      const [readableBody,setReadableBody] = useState("")
      const [storyDraft,setStoryDraft]=useState(null)
      const [storyMode, setStoryMode] = useState("use")
      const [storyBusy, setStoryBusy] = useState(false)
      const [audience,setAudience] = useState("")
      const [platform,setPlatform] = useState("")
      const [contentType,setContentType] = useState("")
      const [storyDevelopment, setStoryDevelopment] = useState(null)
      const [storyDevelopmentBusy, setStoryDevelopmentBusy] = useState(false)
      const [storyStage, setStoryStage] = useState("")
      const [genre, setGenre] = useState(() => loadDefaultSelection(DEFAULT_GENRE_KEY))
      const [rules, setRules] = useState(null)
      const [episodeCount, setEpisodeCount] = useState("1")
      const [duration, setDuration] = useState("90-120 秒")
      const [writerWorld, setWriterWorld] = useState(() => projectWorld(project))
      const [requirement, setRequirement] = useState("")
      const [generating, setGenerating] = useState(false)
      const [creating, setCreating] = useState(false)
      const [savingStory, setSavingStory] = useState(false)
      const [job, setJob] = useState(null)
      const [result, setResult] = useState(null)
      const [autoSaved, setAutoSaved] = useState(false)
      const [narrative, setNarrative] = useState(null)
      const [narrativeBusy, setNarrativeBusy] = useState(false)
      const [narrativeError, setNarrativeError] = useState("")
      const [error, setError] = useState("")
      const projectId = project ? project.project_id : ""
      const loadedBriefFor = useRef("")
      const autoSavedRef = useRef("")

      useEffect(() => {
        setAutoSaved(false)
        setResult(null)
        setJob(null)
        setGenerating(false)
        autoSavedRef.current = ""
      }, [projectId])

      useEffect(() => {
        // A selected project's story is the working synopsis. Filling it after
        // creation is how a project started empty gets its first screenplay.
        const saved=project?.story_development
        const preview=saved?.status==="STORY_DRAFT" && (saved.input?.logline_idea??saved.bible?.body)===project?.brief?.trim()?saved.bible:null
        setStoryDraft(preview)
        setReadableBody(preview?.body||"")
        setAudience(project?.story_development?.input?.target_audience || "")
        setPlatform(project?.story_development?.input?.target_platform || "")
        setContentType(project?.story_development?.input?.content_type || "")
        if (!projectId) {
          setStoryDevelopment(null)
          loadedBriefFor.current = ""
          setName("")
          setTitle("")
          setSynopsis("")
          setStoryMode("use")
          setGenre(loadDefaultSelection(DEFAULT_GENRE_KEY))
          setWriterWorld({})
          setRequirement("")
          setNarrative(null)
          return
        }
        if (loadedBriefFor.current === projectId) return
        loadedBriefFor.current = projectId
        setTitle("")
        const savedGenre=project?.story_development?.input?.genre_keywords?.[0]
        setGenre(rules?.genres?.find(item=>item.zh===savedGenre)?.id || savedGenre || loadDefaultSelection(DEFAULT_GENRE_KEY))
        setWriterWorld(projectWorld(project))
        setRequirement(project?.story_development?.input?.requirement || "")
        setDuration(project?.story_development?.input?.duration || "90-120 秒")
        setEpisodeCount(String(project?.story_development?.input?.episode_count || 1))
        setNarrative(project?.narrative_design || null)
        setStoryDevelopment(preview?null:project?.story_development || null)
        setSynopsis(preview?.body||projectStory(project))
        setStoryMode("use")
      }, [projectId])

      useEffect(() => {
        let cancelled = false
        apiStoryboardBootstrap().then((payload) => {
          if (cancelled) return
          const nextRules = payload && payload.rules ? payload.rules : null
          setRules(nextRules)
          setGenre((current) => {
            const existing=(nextRules?.genres || []).find(item=>item.id===current || item.zh===current)
            if(existing)return existing.id
            return preferredRuleId(nextRules?.genres, DEFAULT_GENRE_KEY)
          })
        }).catch(() => { if (!cancelled) setRules(null) })
        return () => { cancelled = true }
      }, [])

      useEffect(() => {
        const record = loadWriterJobRecord()
        if (!record || !projectId || record.projectId !== projectId) return undefined
        let cancelled = false
        ;(async () => {
          try {
            const state = await getAiJob(record.id)
            if (cancelled) return
            if (state.status === "running") {
              setGenerating(true)
              setJob(record.id)
            } else if (state.status === "done") {
              setResult({...state.result,ownerProject:record.projectId})
              setGenerating(false)
            } else {
              setError(state.error?.message || t("ai.failed"))
              clearWriterJobRecord()
            }
          } catch {
            clearWriterJobRecord()
          }
        })()
        return () => { cancelled = true }
      }, [projectId])

      useEffect(() => {
        if (!job) return undefined
        let cancelled = false
        let timer = null
        const tick = async () => {
          try {
            const state = await getAiJob(job)
            if (cancelled) return
            if (state.status === "running") {
              timer = setTimeout(tick, 1500)
              return
            }
            if (state.status === "done") {
              setResult({...state.result,ownerProject:state.projectId||state.project_id||projectId})
            } else {
              setError(state.error?.message || t("ai.failed"))
              clearWriterJobRecord()
            }
            setGenerating(false)
            setJob(null)
          } catch (failure) {
            if (cancelled) return
            setError(failure.message)
            setGenerating(false)
            setJob(null)
            clearWriterJobRecord()
          }
        }
        tick()
        return () => {
          cancelled = true
          if (timer) clearTimeout(timer)
        }
      }, [job])

      const designNarrative = async () => {
        if (!synopsis.trim()) {
          setNarrativeError(t("ai.synopsisRequired"))
          return
        }
        setNarrativeBusy(true)
        setNarrativeError("")
        try {
          const genreLabel = (rules?.genres || []).find((item) => item.id === genre)?.zh || genre.trim()
          const started = await startAiJob("narrative", {
            world_defaults: cleanWorld(writerWorld),
            title: title.trim() || name.trim() || (project && project.name) || "未命名短剧",
            synopsis: synopsis.trim(),
            genre: genreLabel,
            target_audience:audience.trim(), target_platform:platform.trim(), content_type:contentType.trim(),
            episodeCount: Number(episodeCount) || undefined,
            duration: duration.trim(),
            requirement: requirement.trim(),
            model: narrativeSelection,
          })
          let state = null
          for (let attempt = 0; attempt < 240; attempt += 1) {
            await new Promise((resolve) => setTimeout(resolve, 1200))
            state = await getAiJob(started.job_id)
            if (state.status !== "running") break
          }
          if (!state || state.status !== "done") {
            throw new Error(state?.error?.message || t("ai.failed"))
          }
          setNarrative(state.result)
          if (projectId) {
            await apiCall("film_update_project", { project_id: projectId }, { narrative: state.result })
            await refresh({ silent: true })
          }
          notify("ok", t("narrative.saved"))
        } catch (failure) {
          setNarrativeError(failure.message)
        } finally {
          setNarrativeBusy(false)
        }
      }

      // Persist only job ids. A refresh may reconnect, never launch another paid job.
      const storyOwner=useRef(null)
      const storyJobKey="film-studio:story-job:"+(projectId||"new")
      const forgetStory=()=>{
        try{localStorage.removeItem(storyJobKey)}catch{}
      }
      const canonical=value=>JSON.stringify(value,(_,v)=>v && typeof v==="object" && !Array.isArray(v)
        ? Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v)
      const verifyDevelopment=async(id,development,brief)=>{
        const saved=await apiCall("film_get_project",{project_id:id})
        const read=saved?.story_development
        if(read?.status!=="COMPLETED" || !read.handoff?.screenwriter || read.input?.logline_idea!==brief ||
          canonical(read.input)!==canonical(development.input) ||
          canonical(read.handoff.screenwriter)!==canonical(development.handoff?.screenwriter) ||
          canonical(read.bible)!==canonical(development.bible) || canonical(read.structure)!==canonical(development.structure))
          throw new Error("故事交接版本回读不一致，已停止编剧。")
        return read
      }
      const saveDevelopment=async(id,development,brief)=>{
        await apiCall("film_update_project",{project_id:id},{brief,story_development:development})
        return verifyDevelopment(id,development,brief)
      }
      const genreLabelForStory=(rules?.genres || []).find(item=>item.id===genre)?.zh || genre.trim()
      const currentDevelopment=storyDevelopment || (project?.story_development?.status==="STORY_DRAFT"?null:project?.story_development)
      const linkedStory=storyDraft?.body===synopsis.trim() && storyDraft?.bio_version?storyDraft:undefined
      const draftRecord=()=>!currentDevelopment && linkedStory?{story_development:{status:"STORY_DRAFT",bible:linkedStory}}:{}
      const saveDraftPair=async id=>{
        await apiCall("film_update_project",{project_id:id},{brief:linkedStory.body,...draftRecord()})
        const saved=await apiCall("film_get_project",{project_id:id})
        if(saved?.brief!==linkedStory.body || canonical(saved?.story_development)!==canonical(draftRecord().story_development))
          throw new Error("故事正文与人物小传保存后回读不一致，已停止编剧。")
      }
      const initial=currentDevelopment?.input
      const developed=currentDevelopment?.bible
      const authoredBody=developed?.story_body || ["act_1_setup","act_2_escalation","act_3_twist","act_4_climax","act_5_resolution"]
        .map(k=>developed?.five_act_narrative?.[k]||"").join("\n").trim()
      const priorDraft=linkedStory || (currentDevelopment?.status==="COMPLETED" && developed?.bio_version &&
        initial?.logline_idea===synopsis.trim() && authoredBody?{body:authoredBody,character_bios:developed.character_bios,bio_version:developed.bio_version}:undefined)
      const outdated=Boolean(currentDevelopment && (currentDevelopment.status!=="COMPLETED" || !initial ||
        (linkedStory && linkedStory.bio_version!==developed?.bio_version) ||
        initial.logline_idea!==synopsis.trim() || (initial.requirement||"")!==requirement.trim() ||
        initial.duration!==duration.trim() || initial.episode_count!==(Number(episodeCount)||1) ||
        (initial.target_audience||"短剧观众")!==(audience.trim()||"短剧观众") ||
        (initial.target_platform||"")!==platform.trim() || (initial.content_type||"")!==contentType.trim() ||
        (initial.genre_keywords?.length && !initial.genre_keywords.includes(genreLabelForStory))))
      const followStory=async(record,owner=storyOwner.current,restoring=false)=>{
        const writing=record.kind==="synopsis"
        const busy=writing?setStoryBusy:setStoryDevelopmentBusy
        busy(true)
        try{
          let state
          while(owner===storyOwner.current){
            state=await getAiJob(record.id)
            if(owner!==storyOwner.current)return
            setStoryStage(state.progress?.stage || "")
            if(state.status!=="running")break
            await new Promise(resolve=>setTimeout(resolve,1500))
          }
          if(owner!==storyOwner.current)return
          if(state?.status!=="done"){
            try{localStorage.removeItem(storyJobKey)}catch{}
            throw new Error(state?.error?.message||t("ai.failed"))
          }
          const next=state.result
          if((state.projectId||state.project_id||"")!==projectId || state.kind!==record.kind){
            forgetStory()
            throw new Error("故事任务与当前项目不一致，请重新选择项目。")
          }
          if(restoring){
            const input=writing?next.creation_input:next.input
            if(input){
              setRequirement(input.requirement || "")
              setAudience(input.target_audience || input.audience || "")
              setPlatform(input.target_platform || input.platform || "")
              setContentType(input.content_type || "")
              setEpisodeCount(String(input.episode_count || input.episodes || 1))
              setDuration(input.duration || "90-120 秒")
              const storedGenre=input.genre_keywords?.[0] || input.genre || ""
              setGenre(rules?.genres?.find(item=>item.zh===storedGenre)?.id || storedGenre)
              setWriterWorld(input.world_defaults || input.world || {})
            }
          }
          if(writing){
            setStoryDraft(next.bio_version?{body:next.body,character_bios:next.character_bios,bio_version:next.bio_version}:null)
            setReadableBody(next.body || "")
            setSynopsis(next.synopsis)
            setStoryDevelopment(null)
            if(next.title)setTitle(next.title)
            notify("ok",t("ai.storyReady"))
          }else{
            if(restoring && next.input?.logline_idea)setSynopsis(next.input.logline_idea)
            setStoryDevelopment(next)
            if(next.status==="COMPLETED"){
              setWriterWorld(current=>projectWorld({world_defaults:current,story_development:next}))
              if(projectId){
                await saveDevelopment(projectId,next,next.input.logline_idea)
                if(owner!==storyOwner.current)return
                await refresh({silent:true})
                if(owner!==storyOwner.current)return
              }
            }
            notify(next.status==="COMPLETED"?"ok":"error",next.status==="COMPLETED"?t("storyDev.locked"):t("storyDev.aborted"))
          }
          if(owner===storyOwner.current && !writing && projectId && next.status==="COMPLETED")forgetStory()
        }catch(failure){
          if(owner===storyOwner.current)setError(failure.message)
        }finally{
          if(owner===storyOwner.current){busy(false);setStoryStage("")}
        }
      }
      useEffect(()=>{
        const owner={}
        storyOwner.current=owner
        setStoryBusy(false);setStoryDevelopmentBusy(false)
        try{
          const record=JSON.parse(localStorage.getItem(storyJobKey))
          if(record?.id && ["synopsis","story_development"].includes(record.kind))void followStory(record,owner,true)
        }catch{}
        return ()=>{storyOwner.current=null}
      },[storyJobKey])
      const trackStory=async(kind,payload)=>{
        const owner=storyOwner.current
        const job=await startAiJob(kind,payload)
        const record={kind,id:job.job_id}
        try{localStorage.setItem(storyJobKey,JSON.stringify(record))}catch{}
        if(owner===storyOwner.current)await followStory(record,owner)
      }

      const remixStory = async () => {
        const seed = synopsis.trim()
        if (!seed) {
          notify("error", t("ai.storySeedRequired"))
          return
        }
        if (!writerSelection) {
          notify("error", t("ai.writerNoModel"))
          return
        }
        setStoryBusy(true)
        setError("")
        try {
          const genreLabel = (rules?.genres || []).find((item) => item.id === genre)?.zh || genre.trim()
          await trackStory("synopsis", {
            readableStory:true,project_id:projectId,
            world_defaults: cleanWorld(writerWorld),
            mode: storyMode,
            seed:storyMode!=="use" && priorDraft?priorDraft.body:seed,story:storyMode!=="use"?priorDraft:linkedStory,
            genre: genreLabel,
            target_audience:audience.trim(), target_platform:platform.trim(), content_type:contentType.trim(),
            episodeCount: Number(episodeCount) || undefined,
            duration: duration.trim(),
            requirement: requirement.trim(),
            model: writerSelection,
          })
        } catch (failure) {
          setError(failure.message)
        } finally {
          setStoryBusy(false)
        }
      }

      const developCurrentStory = async (seed = synopsis.trim()) => {
        if (!seed || !writerSelection) return
        setStoryDevelopmentBusy(true)
        setError("")
        try {
          const genreLabel = (rules?.genres || []).find((item) => item.id === genre)?.zh || genre.trim()
          await trackStory("story_development", {
            requirement:requirement.trim(),
            world_defaults: cleanWorld(writerWorld),
            project_id: projectId,
            logline_idea: seed,story:linkedStory,
            genre: genreLabel,
            target_audience:audience.trim(), target_platform:platform.trim(), content_type:contentType.trim(),
            episode_count: Number(episodeCount) || 1,
            duration: duration.trim(),
            model: writerSelection,
          })
        } catch (failure) {
          setError(failure.message)
        } finally {
          setStoryDevelopmentBusy(false)
          setStoryStage("")
        }
      }

      const generate = async () => {
        if (!synopsis.trim()) {
          notify("error", t("ai.synopsisRequired"))
          return
        }
        if (!writerSelection) {
          notify("error", t("ai.writerNoModel"))
          return
        }
        if (!project && !name.trim()) {
          notify("error", t("quick.needName"))
          return
        }
        setGenerating(true)
        setError("")
        setResult(null)
        setAutoSaved(false)
        autoSavedRef.current = ""
        try {
          const worldDefaults = cleanWorld(writerWorld)
          const development=currentDevelopment
          if(outdated)
            throw new Error("创作条件已变化或故事尚未完成，请先更新故事开发。")
          let id = projectId
          if (!id) {
            const created = await apiCall("film_create_project", {}, {
              name: name.trim(),
              brief: synopsis.trim(),
              world_defaults: worldDefaults,
            })
            id = created && created.project_id
            if (!id) throw new Error(t("projects.created"))
          } else {
            const previous = cleanWorld(project?.world_defaults)
            const patch = {}
            if (synopsis.trim() && synopsis.trim() !== (project?.brief || "") &&
                (!linkedStory || project?.story_development?.bible?.bio_version!==linkedStory.bio_version)) patch.brief = synopsis.trim()
            if (WORLD_FIELDS.some(key => worldDefaults[key] !== previous[key])) patch.world_defaults = worldDefaults
            if (Object.keys(patch).length > 0) {
              await apiCall("film_update_project", { project_id: id }, patch)
            }
          }
          if (narrative) {
            await apiCall("film_update_project", { project_id: id }, { narrative })
          }
          const genreLabel = (rules?.genres || []).find((item) => item.id === genre)?.zh || genre.trim()
          const confirmed=development && await (projectId?verifyDevelopment:saveDevelopment)(id,development,synopsis.trim())
          if(!confirmed && linkedStory && readableBody===synopsis.trim() &&
             project?.story_development?.bible?.bio_version!==linkedStory.bio_version)await saveDraftPair(id)
          if(!projectId)chooseProject(id)
          const started = await startAiJob("writer", {
            mode: "create",
            project_id: id,
            require_asset_bible: true,
            preserve_story: Boolean(readableBody && readableBody===synopsis.trim()),
            story: !confirmed && readableBody===synopsis.trim()?linkedStory:undefined,
            title: (title.trim() || name.trim() || (project && project.name) || "未命名剧本"),
            synopsis: synopsis.trim(),
            genre: genreLabel,
            target_audience:audience.trim(), target_platform:platform.trim(), content_type:contentType.trim(),
            episodeCount: Number(episodeCount) || undefined,
            duration: duration.trim(),
            requirement: requirement.trim(),
            world_defaults: worldDefaults,
            narrative: narrative || project?.narrative_design || null,
            story_development: confirmed || null,
            model: writerSelection,
          })
          forgetStory()
          saveWriterJobRecord({ id: started.job_id, projectId: id })
          setJob(started.job_id)
        } catch (failure) {
          setGenerating(false)
          setError(failure.message)
        }
      }

      const createOnly = async () => {
        if (!name.trim()) {
          notify("error", t("quick.needName"))
          return
        }
        setCreating(true)
        setError("")
        try {
          const created = await apiCall("film_create_project", {}, {
            name: name.trim(),
            brief: synopsis.trim(),
            world_defaults: cleanWorld(writerWorld),
          })
          const id = created && created.project_id
          if (!id) throw new Error(t("projects.created"))
          if(storyDevelopment?.status==="COMPLETED" && !outdated)
            await saveDevelopment(id,storyDevelopment,synopsis.trim())
          else if(!currentDevelopment && linkedStory)await saveDraftPair(id)
          forgetStory()
          chooseProject(id)
          notify("ok", t("projects.created"))
        } catch (failure) {
          setError(failure.message)
        } finally {
          setCreating(false)
        }
      }

      const saveStory = async () => {
        if (!project) return
        setSavingStory(true)
        try {
          await apiCall("film_update_project", { project_id: projectId }, {
            brief: synopsis,...draftRecord(),
            world_defaults: cleanWorld(writerWorld),
          })
          await refresh({ silent: true })
          forgetStory()
          notify("ok", t("projects.storySaved"))
        } catch (failure) {
          notify("error", failure.message)
        } finally {
          setSavingStory(false)
        }
      }

      const saveDraft = async (auto = false) => {
        if (!result || result.delivery_blocked || result.ownerProject!==projectId) return
        const record = loadWriterJobRecord()
        if(record && record.projectId!==projectId)return
        const id=projectId
        if (!id || (result.synopsis && result.synopsis.trim()!==synopsis.trim() && result.story_preview?.body!==synopsis.trim())) {
          notify("error","项目或故事已变化，未自动保存旧版剧本。")
          return
        }
        // The quick path can create the story inside the writer job. Preserve
        // the user's brief and save the exact cast before saving the script.
        if(result.story_preview){
          try{
            const pair=result.story_preview
            let current=await apiCall("film_get_project",{project_id:id})
            if(!current?.story_development && current?.brief?.trim()===result.synopsis){
              const draft={status:"STORY_DRAFT",input:{logline_idea:result.synopsis},bible:pair}
              await apiCall("film_update_project",{project_id:id},{expected_revision:current.revision,story_development:draft})
              current=await apiCall("film_get_project",{project_id:id})
            }
            const stored=current?.story_development
            if(stored?.status!=="STORY_DRAFT" || canonical(stored.bible)!==canonical(pair) ||
              (stored.input?.logline_idea??pair.body)!==current.brief?.trim())throw new Error("项目故事版本已变化，未保存旧版剧本。")
            setStoryDraft(pair)
            setReadableBody(pair.body)
            setSynopsis(pair.body)
          }catch(failure){
            setError(failure.message)
            return
          }
        }
        const approved = isScreenplayApproved(project, latestScreenplay(project))
        const saved = await request("save-ai-writer-init", "film_update_screenplay",
          { project_id: id },
          {
            title: result.title || title.trim() || "未命名剧本",
            body: result.body,
            asset_bible: result.asset_bible,
            author: `AI编剧 (${result.provider}/${result.model})`,
            revision_request: approved,
          },
          t("ai.writerSaved"))
        if (saved.ok) {
          clearWriterJobRecord()
          await refresh({ silent: true })
          if (auto) {
            setAutoSaved(true)
          } else {
            setResult(null)
            goTab(onDone || "screenplay")
          }
        }
      }

      // A generated draft should not live only in component state: save it as
      // the first screenplay version immediately so the 剧本 tab always sees it.
      useEffect(() => {
        if (!result || !result.body || result.delivery_blocked || result.ownerProject!==projectId) return
        const fingerprint = JSON.stringify([projectId,result.title,result.body])
        if (autoSavedRef.current === fingerprint) return
        autoSavedRef.current = fingerprint
        void saveDraft(true)
      }, [result])

      return h(Card, {
        title: project ? t("projects.continueTitle") : t("projects.newTitle"),
        subtitle: t("ai.writerCreateHint"),
        actions: h(Badge, { tone: "neutral" }, "01 首席编剧"),
      },
        h("div", { className: "fs-col" },
          project
            ? h("p", { className: "fs-muted" }, `${t("projects.selected")}: ${project.name}`)
            : h(Field, { label: t("ai.writerProjectName") },
              h("input", {
                className: "fs-input",
                value: name,
                placeholder: t("projects.namePlaceholder"),
                onChange: (event) => setName(event.target.value),
              })),
          h("div", { className: "fs-form-grid" },
            h(Field, { label: t("ai.writerGenre") },
              h("select", {
                className: "fs-select",
                value: genre,
                onChange: (event) => setGenre(event.target.value),
              }, h("option", { value: "" }, t("ai.genreUnset")),
              (rules?.genres || []).map((item) => h("option", { key: item.id, value: item.id }, item.zh)))),
            h(Field, { label: t("ai.duration") },
              h("select", {
                className: "fs-select",
                value: duration,
                onChange: (event) => setDuration(event.target.value),
              }, ["30-60 秒", "60-90 秒", "90-120 秒", "2-3 分钟", "3-5 分钟", "5-10 分钟"]
                .map((value) => h("option", { key: value, value }, value)))),
            h(Field, {
              label: t("ai.episodeCount"),
              hint: String(episodeCount).trim() === "1" ? t("ai.singleEpisodeHint") : null,
            },
            h("input", {
              className: "fs-input",
              value: episodeCount,
              placeholder: "1",
              onChange: (event) => setEpisodeCount(event.target.value),
            }))),
          h(WorldPresetDatalists, { rules }),
          h(WorldEditor, { t, scope: projectId, value: writerWorld, onChange: setWriterWorld, disabled: generating || creating || savingStory }),
          h(Field, {
            label: t("ai.synopsis"),
            hint: project ? t("projects.storyHint") : t("ai.synopsisAllHint"),
          },
          h("textarea", {
            className: "fs-textarea",
            rows: 5,
            value: synopsis, disabled:generating || storyBusy || storyDevelopmentBusy,
            placeholder: project ? t("projects.storyPlaceholder") : t("ai.synopsisPlaceholder"),
            onChange: (event) => {forgetStory();if(readableBody)setReadableBody(event.target.value.trim());setSynopsis(event.target.value)},
          })),
          h("div", { className: "fs-row" },
            ["use", "change", "rewrite"].map((mode) => h("button", {
              key: mode,
              type: "button",
              className: "fs-choice",
              "data-active": storyMode === mode,
              "aria-pressed": storyMode === mode,
              onClick: () => setStoryMode(mode),
            }, t(mode === "use" ? "ai.storyUse" : mode === "change" ? "ai.storyChange" : "ai.storyRewrite"))),
            h(Btn, { disabled: generating || storyBusy || storyDevelopmentBusy || !synopsis.trim() || !writerSelection, onClick: remixStory }, storyBusy ? t("ai.storyWorking") : t("ai.storyGenerate"))),
          synopsis.trim() && !currentDevelopment && !linkedStory ? h("label",{className:"fs-row"},
            h("input",{type:"checkbox",checked:readableBody===synopsis.trim(),disabled:storyBusy || storyDevelopmentBusy || generating,
              onChange:e=>setReadableBody(e.target.checked?synopsis.trim():"")}),t("prepare.preserveStory")) : null,
          (linkedStory || !outdated && currentDevelopment?.bible?.character_bios) &&
            h("details",{className:"fs-details"},h("summary",null,t("storyDev.bios")),h(Pre,{value:bioText((!outdated && currentDevelopment?.bible?.character_bios)||linkedStory?.character_bios,t)})),
          storyMode !== "use"
            ? h("p", { className: "fs-muted" }, storyMode === "change" ? t("ai.storyChangeHint") : t("ai.storyRewriteHint"))
            : null,
          h("div", { className: "fs-narrative" },
            h("div", { className: "fs-row fs-row-between" },
              h("div", { className: "fs-row" },
                h(Badge, { tone: "neutral" }, t("storyDev.developer")),
                h(Badge, { tone: "neutral" }, t("storyDev.reviewer")),
                !outdated && currentDevelopment?.status === "COMPLETED" ? h(Badge, { tone: "ok" }, t("storyDev.locked")) : h(Badge, { tone: "warn" }, t("storyDev.pending"))),
              h(Btn, { disabled: generating || storyBusy || storyDevelopmentBusy || !synopsis.trim() || !writerSelection, onClick: () => developCurrentStory() }, storyDevelopmentBusy ? `${t("storyDev.working")}${storyStage ? ` · ${storyStage}` : ""}` : t("storyDev.run"))),
            h("p", { className: "fs-muted" }, outdated?"创作条件已变化或故事开发未通过，请先更新故事开发。":
              readableBody && readableBody===synopsis.trim()?t("storyDev.paired"):t("storyDev.hint")),
            h("div",{className:"fs-row"},...[["内容类型",contentType,setContentType],["目标平台",platform,setPlatform],["目标受众",audience,setAudience]].map(([label,value,set])=>
              h(Field,{key:label,label},h("input",{className:"fs-input",value,maxLength:100,onChange:e=>set(e.target.value)})))) ,
            storyDevelopment?.bible
              ? h("details", { className: "fs-details" }, h("summary", null, storyDevelopment.bible.project_setup?.title || t("storyDev.bible")), h(Pre, { value: JSON.stringify({ status: storyDevelopment.status, review: storyDevelopment.review, bible: storyDevelopment.bible, structure: storyDevelopment.structure }, null, 2) }))
              : null),
          h("div", { className: "fs-narrative" },
            h("div", { className: "fs-row fs-row-between" },
              h("div", { className: "fs-row" },
                h(Badge, { tone: "neutral" }, t("narrative.agent")),
                narrative ? h(Badge, { tone: "ok" }, t("narrative.ready")) : h(Badge, { tone: "warn" }, t("narrative.pending"))),
              h(Btn, {
                disabled: narrativeBusy || !synopsis.trim(),
                onClick: designNarrative,
              }, narrativeBusy ? t("narrative.working") : narrative ? t("narrative.redesign") : t("narrative.design"))),
            h("p", { className: "fs-muted" }, t("narrative.hint")),
            narrative
              ? h("div", { className: "fs-col" },
                h("p", { className: "fs-item-text" }, `${t("narrative.structure")}：${narrative.narrative_structure || "—"}`),
                h("div", { className: "fs-row" },
                  (narrative.narrative_strategy || []).map((item) => h(Badge, { key: `s-${item}`, tone: "neutral" }, item)),
                  (narrative.narrative_techniques || []).map((item) => h(Badge, { key: `t-${item}`, tone: "neutral" }, item))),
                (narrative.constraints || []).length
                  ? h("div", { className: "fs-col" },
                    h("span", { className: "fs-section-label" }, t("narrative.constraints")),
                    h("ul", { className: "fs-list" }, narrative.constraints.map((item) => h("li", { key: item }, item))))
                  : null,
                h("details", { className: "fs-details" },
                  h("summary", null, t("narrative.view")),
                  h(Pre, { value: JSON.stringify({
                    information_strategy: narrative.information_strategy,
                    emotional_strategy: narrative.emotional_strategy,
                    conflict_strategy: narrative.conflict_strategy,
                    pacing_strategy: narrative.pacing_strategy,
                    twist_strategy: narrative.twist_strategy,
                    suspense_strategy: narrative.suspense_strategy,
                    episode_hooks: narrative.episode_hooks,
                    audience_expectation: narrative.audience_expectation,
                  }, null, 2) })))
              : h("p", { className: "fs-muted" }, t("narrative.empty")),
            h(Field, { label: t("narrative.model") },
              h("select", {
                className: "fs-select",
                value: narrativeSelection ? selectionKey(narrativeSelection) : "",
                onChange: (event) => {
                  const option = options.find((item) => item.key === event.target.value)
                  updateModelSettings({ narrative: option ? option.selection : null })
                },
              }, options.length === 0
                ? h("option", { value: "" }, t("ai.noModels"))
                : options.map((option) => h("option", { key: option.key, value: option.key }, option.label)))),
            narrativeError ? h("p", { className: "fs-error" }, narrativeError) : null),
          h("details", { className: "fs-details" },
            h("summary", null, t("ai.moreSettings")),
            h("div", { className: "fs-col" },
              h("div", { className: "fs-form-grid" },
                h(Field, { label: t("ai.writerTitle") },
                  h("input", {
                    className: "fs-input",
                    value: title,
                    placeholder: project ? project.name || "" : t("ai.writerTitle"),
                    onChange: (event) => setTitle(event.target.value),
                  }))),
              h(Field, { label: t("ai.writerRequirement") },
                h("textarea", {
                  className: "fs-textarea",
                  rows: 2,
                  value: requirement,
                  placeholder: t("ai.writerPlaceholder"),
                  onChange: (event) => setRequirement(event.target.value),
                })))),
          h(Field, { label: t("ai.step.writer") },
            h("select", {
              className: "fs-select",
              value: writerSelection ? selectionKey(writerSelection) : "",
              onChange: (event) => {
                const option = options.find((item) => item.key === event.target.value)
                updateModelSettings({ writer: option ? option.selection : null })
              },
            }, options.length === 0
              ? h("option", { value: "" }, t("ai.noModels"))
              : options.map((option) => h("option", { key: option.key, value: option.key }, option.label)))),
          h("div", { className: "fs-row" },
            !project
              ? h(Btn, {
                disabled: creating || generating || storyBusy || storyDevelopmentBusy || !name.trim(),
                onClick: createOnly,
              }, creating ? t("projects.creating") : t("projects.createOnly"))
              : h(Btn, {
                disabled: savingStory || generating || storyBusy || storyDevelopmentBusy,
                onClick: saveStory,
              }, savingStory ? t("saving") : t("projects.saveStory")),
            h(Btn, {
              variant: "primary",
              disabled: outdated || generating || storyBusy || storyDevelopmentBusy || !writerSelection || !synopsis.trim() || (!project && !name.trim()),
              onClick: generate,
            }, generating ? t("ai.generating") : t("ai.generate"))),
          error ? h("p", { className: "fs-error" }, error) : null,
          result
            ? h("div", { className: "fs-col" },
              h("div", { className: "fs-row fs-row-between" },
                h("strong", null, `${t("ai.writerPreview")} · ${result.title}`),
                autoSaved
                  ? h("div", { className: "fs-row" },
                    h(Badge, { tone: "ok" }, t("ai.autoSaved")),
                    h(Btn, { variant: "primary", onClick: () => goTab(onDone || "screenplay") }, t("ai.openScreenplay")))
                  : h(Btn, {
                    variant: "primary",
                    disabled: result.delivery_blocked || busy === "save-ai-writer-init",
                    onClick: () => saveDraft(false),
                  }, t("ai.saveDraft"))),
              result.delivery_blocked ? h("p",{className:"fs-error",role:"alert"},
                ["此剧本未通过，请按检查结果修订。",...result.speech_errors||[],...result.visual_errors||[],
                 ...result.world_errors||[],...result.quantity_errors||[],...result.constraint_audit?.errors||[],
                 ...(result.constraint_audit?.findings||[]).filter(x=>["blocker","review"].includes(x.severity)).map(x=>x.claim)].join(" ")) : null,
              result.structure_check && result.structure_check.length
                ? h("div", { className: "fs-col" },
                  h("span", { className: "fs-section-label" }, t("ai.structure")),
                  h("div", { className: "fs-row" }, result.structure_check.map((entry) => h(Badge, {
                    key: entry.module,
                    tone: entry.present ? "ok" : entry.required ? "error" : "warn",
                  }, `${entry.module} ${entry.present ? t("ai.modulePresent") : t("ai.moduleMissing")}`))),
                  result.missing_modules && result.missing_modules.length
                    ? h("p", { className: "fs-error" }, t("ai.missingModules", { modules: result.missing_modules.join("、") }))
                    : null)
                : null,
              h(Pre, { value: result.body }))
            : null))
    }

    /*__DELIVERY_CENTER__*/

    function ProjectsSection({ studio }) {
      const { t, projects, selectedId, chooseProject } = studio
      const history = h(Card, {
        title: t("projects.history"),
        subtitle: t("projects.historyHint"),
        actions: h(Btn, { variant: "primary", onClick: () => chooseProject(null) }, t("projects.new")),
      },
      projects.length === 0
        ? h(Empty, null, t("projects.empty"))
        : h("div", { className: "fs-col" }, projects.map((item) => h("div", { key: item.project_id, className: "fs-item" },
          h("div", { className: "fs-row fs-row-between" },
            h("strong", null, item.name || item.project_id),
            h(Btn, {
              className: "sm",
              variant: item.project_id === selectedId ? "primary" : undefined,
              onClick: () => chooseProject(item.project_id),
            }, item.project_id === selectedId ? t("projects.current") : t("projects.open"))),
          item.brief ? h("p", { className: "fs-item-text" }, clip(item.brief, 120)) : null,
          h("span", { className: "fs-muted" }, `${t("updatedAt")}: ${formatTime(item.updated_at)}`)))))
      return h("div", { className: "fs-wrap" },
        h(WorkflowGuide, { studio }),
        h(AiWriterCard, { studio, onDone: "screenplay" }),
        studio.project ? h('section',{ref:studio.crewAnchor,tabIndex:-1,'aria-label':t('tab.crew')},h(DeliveryCenter,{studio,key:studio.project.project_id})) : null,
        history)
    }

    function LegacyProjectsSection({ studio }) {
      const { t, project, projects, selectedId, chooseProject, request, busy, refresh } = studio
      const [name, setName] = useState("")
      const [brief, setBrief] = useState("")
      const [skipStage, setSkipStage] = useState("")
      const [skipReason, setSkipReason] = useState("")
      const [kind, setKind] = useState("video")
      const [uploading, setUploading] = useState(false)
      const [showSkip, setShowSkip] = useState(false)
      const fileRef = useRef(null)
      const [revisions, setRevisions] = useState([])
      const [revisionLoading, setRevisionLoading] = useState(false)
      const [confirmRevision, setConfirmRevision] = useState(null)
      const [migrationPreview, setMigrationPreview] = useState(null)
      const [migrationJson, setMigrationJson] = useState("")
      const [migrationBusy, setMigrationBusy] = useState(false)
      const projectId = project ? project.project_id : ""
      useEffect(() => {
        setMigrationPreview(null)
        setMigrationJson("")
      }, [projectId])
      useEffect(() => {
        let cancelled = false
        if (!projectId) {
          setRevisions([])
          return undefined
        }
        setRevisionLoading(true)
        apiCall("film_list_revisions", { project_id: projectId })
          .then((result) => {
            if (!cancelled) setRevisions(Array.isArray(result && result.revisions) ? result.revisions : [])
          })
          .catch(() => {
            if (!cancelled) setRevisions([])
          })
          .finally(() => {
            if (!cancelled) setRevisionLoading(false)
          })
        return () => { cancelled = true }
      }, [projectId])

      const createProject = async () => {
        if (!name.trim()) return
        const result = await request("create-project", "film_create_project", {}, { name: name.trim(), brief: brief.trim() }, t("projects.created"))
        if (!result.ok) return
        setName("")
        setBrief("")
        if (result.result && result.result.project_id) chooseProject(result.result.project_id)
        else await refresh({ silent: true })
      }

      const upload = async () => {
        const file = fileRef.current && fileRef.current.files ? fileRef.current.files[0] : null
        if (!file || !project) return
        setUploading(true)
        try {
          await uploadFile(project.project_id, kind, file)
          studio.notify("ok", t("projects.uploaded"))
          if (fileRef.current) fileRef.current.value = ""
          await refresh({ silent: true })
        } catch (error) {
          studio.notify("error", error.message)
        } finally {
          setUploading(false)
        }
      }

      const exportProject = async () => {
        const result = await request("export-project", "film_export_project", { project_id: project.project_id }, {}, t("projects.exported"))
        if (result.ok) await refresh({ silent: true })
      }

      const skip = async () => {
        if (!skipStage.trim() || !skipReason.trim()) return
        const result = await request("skip-stage", "film_skip_stage", { project_id: project.project_id }, { stage: skipStage.trim(), reason: skipReason.trim() }, t("projects.skippedDone"))
        if (result.ok) {
          setSkipStage("")
          setSkipReason("")
          setShowSkip(false)
          await refresh({ silent: true })
        }
      }

      const restoreRevision = async (item) => {
        if (confirmRevision !== item.revision) {
          setConfirmRevision(item.revision)
          return
        }
        const result = await request("restore-revision", "film_restore_revision",
          { project_id: project.project_id, revision: item.revision }, {}, t("revisions.restored"))
        if (result.ok) {
          setConfirmRevision(null)
          await refresh({ silent: true })
        }
      }

      const previewLegacyMigration = async () => {
        if (!projectId) return
        setMigrationBusy(true)
        try {
          const result = await apiMigration({ action: "preview", project_id: projectId })
          setMigrationPreview(result)
          setMigrationJson(JSON.stringify(result.preview || {}, null, 2))
          if (result.preview?.complete) studio.notify("ok", "该项目已完成结构化迁移。")
        } catch (error) {
          studio.notify("error", error.message)
        } finally {
          setMigrationBusy(false)
        }
      }

      const applyLegacyMigration = async () => {
        if (!projectId || !migrationPreview) return
        let review
        try { review = JSON.parse(migrationJson) } catch { studio.notify("error", "迁移 JSON 格式无效，请修正后再确认。"); return }
        setMigrationBusy(true)
        try {
          const result = await apiMigration({ action: "apply", project_id: projectId,
            revision: migrationPreview.revision, review })
          studio.notify("ok", result?.migration?.pending ? "迁移草稿已保存，仍需核对并再次确认。" : "旧项目迁移已完成。")
          setMigrationPreview(null)
          setMigrationJson("")
          await refresh({ silent: true })
        } catch (error) {
          studio.notify("error", error.message)
          if (["REVISION_CONFLICT", "revision_conflict"].includes(error.code)) setMigrationPreview(null)
        } finally {
          setMigrationBusy(false)
        }
      }

      const stageOrder = ["created", "analysis_imported", "screenplay", "storyboard", "exported"]
      const currentStage = project ? String(project.stage || "created") : ""
      const stageIndex = Math.max(0, stageOrder.indexOf(currentStage))
      const counts = project
        ? {
          reports: (project.analysis_reports || []).length,
          screenplays: (project.screenplays || []).length,
          storyboards: (project.storyboards || []).length,
          shots: (project.shots || []).length,
          characters: (project.characters || []).length,
          locations: (project.locations || []).length,
        }
        : null

      const stageChips = stageOrder.map((stage, index) => h("span", {
        key: stage,
        className: "fs-stage",
        "data-state": index < stageIndex ? "done" : index === stageIndex ? "current" : "todo",
      }, stage))

      const countsRow = counts
        ? [
          h(Stat, { key: "reports", label: t("projects.reports"), value: counts.reports }),
          h(Stat, { key: "screenplays", label: t("projects.screenplays"), value: counts.screenplays }),
          h(Stat, { key: "storyboards", label: t("projects.storyboards"), value: counts.storyboards }),
          h(Stat, { key: "shots", label: t("projects.shots"), value: counts.shots }),
          h(Stat, { key: "characters", label: t("projects.characters"), value: counts.characters }),
          h(Stat, { key: "locations", label: t("projects.locations"), value: counts.locations }),
        ]
        : []

      const newProjectCard = h(Card, {
        title: t("projects.new"),
        actions: h(Btn, {
          variant: "primary",
          disabled: busy === "create-project" || !name.trim(),
          onClick: createProject,
        }, busy === "create-project" ? t("projects.creating") : t("projects.create")),
      },
      h("div", { className: "fs-form-grid" },
        h(Field, { label: t("name") },
          h("input", {
            className: "fs-input",
            value: name,
            placeholder: t("projects.namePlaceholder"),
            onChange: (event) => setName(event.target.value),
          })),
        h(Field, { label: t("description") },
          h("input", {
            className: "fs-input",
            value: brief,
            placeholder: t("projects.briefPlaceholder"),
            onChange: (event) => setBrief(event.target.value),
          }))))

      const projectsCard = h(Card, {
        title: t("projects"),
        subtitle: projects.length ? null : t("projects.empty"),
      },
      h("div", { className: "fs-grid" }, projects.map((item) => h("button", {
        key: item.project_id,
        type: "button",
        className: "fs-proj",
        "data-active": item.project_id === selectedId,
        onClick: () => chooseProject(item.project_id),
      },
      h("strong", null, item.name || item.project_id),
      h("span", { className: "fs-mono" }, item.project_id),
      h("span", { className: "fs-row" },
        h(Badge, { tone: "neutral" }, item.stage || "created"),
        item.brief ? h("span", { className: "fs-item-text" }, clip(item.brief, 60)) : null)))))

      const summaryCard = project
        ? h(Card, {
          title: t("projects.selected"),
          actions: h("div", { className: "fs-row" },
            h(Btn, { disabled: busy === "export-project", onClick: exportProject },
              busy === "export-project" ? t("saving") : t("projects.export")),
            h(Btn, { onClick: () => setShowSkip((value) => !value) }, t("projects.skip")),
            h(Btn, { onClick: () => refresh() }, t("refresh"))),
        },
        h("div", { className: "fs-col" },
          h("div", { className: "fs-row fs-row-between" },
            h("h3", { className: "fs-project-name" }, project.name),
            h("span", { className: "fs-mono" }, project.project_id)),
          project.brief ? h("p", { className: "fs-item-text" }, project.brief) : null,
          h("span", { className: "fs-muted" }, `${t("updatedAt")}: ${formatTime(project.updated_at)}`),
          h("span", { className: "fs-section-label" }, t("projects.stageLine")),
          h("div", { className: "fs-stages" }, stageChips),
          h("div", { className: "fs-stats" }, countsRow)))
        : null

      const migrationCard = project
        ? h(Card, { title: "旧项目结构化迁移", subtitle: "将旧版起落状态、资产引用和剧情事件整理为可审核草稿。请核对 JSON 后确认；迁移不会自动批准推测内容。",
          actions: h(Btn, { disabled: migrationBusy, onClick: previewLegacyMigration }, migrationBusy ? "处理中…" : "预览迁移") },
          migrationPreview ? h("div", { className: "fs-col" },
            h("p", { className: "fs-muted" }, migrationPreview.preview?.complete ? "该项目已有完成记录。" : `基于项目修订 ${migrationPreview.revision} 生成预览。资产 ${migrationPreview.preview?.assets?.length || 0} 项，状态 ${migrationPreview.preview?.states?.length || 0} 镜，事件 ${migrationPreview.preview?.visual_events?.length || 0} 项。${migrationPreview.preview?.pending ? "上次迁移仍有待补信息，请继续完善。" : ""}`),
            !migrationPreview.preview?.complete ? h("textarea", { className: "fs-textarea", rows: 16, value: migrationJson,
              "aria-label": "迁移预览 JSON", onChange: event => setMigrationJson(event.target.value) }) : null,
            !migrationPreview.preview?.complete ? h("div", { className: "fs-row fs-row-end" },
              h(Btn, { disabled: migrationBusy, onClick: previewLegacyMigration }, "重新预览"),
              h(Btn, { variant: "primary", disabled: migrationBusy || !migrationJson.trim(), onClick: applyLegacyMigration }, migrationBusy ? "保存中…" : "确认迁移")) : null)
            : h("p", { className: "fs-muted" }, "迁移前先生成预览，确认所有解析出的状态和资产。"))
        : null

      const skipCard = project && showSkip
        ? h(Card, { title: t("projects.skip") },
          h("div", { className: "fs-form-grid" },
            h(Field, { label: t("projects.skipStage") },
              h("input", { className: "fs-input", value: skipStage, onChange: (event) => setSkipStage(event.target.value) })),
            h(Field, { label: t("projects.skipReason") },
              h("input", { className: "fs-input", value: skipReason, onChange: (event) => setSkipReason(event.target.value) })),
            h("div", { className: "fs-row fs-row-end" },
              h(Btn, {
                variant: "primary",
                disabled: busy === "skip-stage" || !skipReason.trim(),
                onClick: skip,
              }, t("projects.skipDo")))))
        : null

      const assetRows = project ? project.assets || [] : []
      const assetsCard = project
        ? h(Card, {
          title: t("projects.assets"),
          subtitle: t("projects.uploadHint"),
          actions: h(Btn, { variant: "primary", disabled: uploading, onClick: upload },
            uploading ? t("projects.uploading") : t("projects.uploadDo")),
        },
        h("div", { className: "fs-form-grid" },
          h(Field, { label: t("projects.uploadKind") },
            h("select", { className: "fs-select", value: kind, onChange: (event) => setKind(event.target.value) },
              ["image", "audio", "document"].map((value) => h("option", { key: value, value }, value)))),
          h(Field, { label: t("projects.uploadChoose") },
            h("input", { className: "fs-input", type: "file", ref: fileRef }))),
        assetRows.length === 0
          ? h(Empty, null, t("projects.assetsEmpty"))
          : h("div", { className: "fs-scroll" }, h("table", { className: "fs-table" },
            h("thead", null, h("tr", null,
              h("th", null, t("kind")),
              h("th", null, t("path")),
              h("th", null, t("size")),
              h("th", null, t("created")),
              h("th", null, t("actions")))),
            h("tbody", null, assetRows.map((asset) => h("tr", { key: asset.asset_id },
              h("td", null, h(Badge, { tone: "neutral" }, asset.kind)),
              h("td", { className: "fs-path" }, asset.path),
              h("td", null, formatBytes(asset.bytes)),
              h("td", null, formatTime(asset.created_at)),
              h("td", null, null)))))))
        : null

      const skippedList = project && (project.skipped_stages || []).length
        ? h("div", { className: "fs-col" },
          h("span", { className: "fs-section-label" }, t("projects.skipped")),
          h("ul", { className: "fs-list" }, project.skipped_stages.map((entry, index) => h("li", { key: index },
            h("code", { className: "fs-code-inline" }, entry.stage),
            ` ${entry.reason}`))))
        : null

      const exportList = project && (project.exports || []).length
        ? h("div", { className: "fs-col" },
          h("span", { className: "fs-section-label" }, t("projects.exports")),
          h("ul", { className: "fs-list" }, project.exports.map((entry) => h("li", { key: entry.export_id },
            h("span", { className: "fs-path" }, entry.path),
            ` · ${entry.status}`))))
        : null

      const eventList = project && (project.events || []).length
        ? h("div", { className: "fs-col" },
          h("span", { className: "fs-section-label" }, t("projects.events")),
          h("ul", { className: "fs-list" }, project.events.slice(-8).reverse().map((event, index) => h("li", { key: index },
            h("span", { className: "fs-mono" }, formatTime(event.at)),
            " ",
            h("code", { className: "fs-code-inline" }, event.event)))))
        : null

      const metricsCard = project
        ? h(Card, { title: t("projects.metrics") },
          h("div", { className: "fs-stats" }, countsRow.slice(0, 4)),
          skippedList,
          exportList,
          eventList)
        : null

      const revisionsCard = project
        ? h(Card, { title: t("revisions.title"), subtitle: t("revisions.hint") },
          revisionLoading
            ? h("p", { className: "fs-muted" }, t("revisions.loading"))
            : revisions.length === 0
              ? h(Empty, null, t("revisions.empty"))
              : h("div", { className: "fs-scroll" }, h("table", { className: "fs-table" },
                h("thead", null, h("tr", null,
                  h("th", null, t("revisions.revision")),
                  h("th", null, t("revisions.event")),
                  h("th", null, t("revisions.at")),
                  h("th", null, t("revisions.counts")),
                  h("th", null, t("actions")))),
                h("tbody", null, revisions.slice().reverse().map((item) => {
                  const counts = item.counts || {}
                  return h("tr", { key: item.revision },
                    h("td", null, item.revision),
                    h("td", null, h("code", { className: "fs-code-inline" }, item.event)),
                    h("td", null, formatTime(item.at)),
                    h("td", null, `${t("projects.assets")} ${counts.assets || 0} · ${t("projects.shots")} ${counts.shots || 0} · ${t("projects.screenplays")} ${counts.screenplays || 0} · ${t("projects.reports")} ${counts.reports || 0}`),
                    h("td", null, h(Btn, {
                      className: "fs-btn sm",
                      disabled: busy === "restore-revision",
                      onClick: () => { void restoreRevision(item) },
                    }, confirmRevision === item.revision ? t("revisions.confirm") : t("revisions.restore"))))
                })))))
        : null

      return h("div", { className: "fs-wrap" },
        h(AiWriterCard, { studio, onDone: "screenplay" }),
        h(QuickStartCard, { studio, onDone: "ai" }),
        newProjectCard,
        projectsCard,
        summaryCard,
        migrationCard,
        skipCard,
        assetsCard,
        revisionsCard,
        metricsCard)
    }

    /**
     * The review-gated screenplay decomposition. It is the single place that
     * starts the breakdown, resumes a Host job and writes the result back.
     */
    function DecomposePanel({ studio, onSaved }) {
      const { t, project, request, busy, modelSettings, modelCatalog, updateModelSettings, notify, goTab } = studio
      const latest = latestScreenplay(project)
      const approved = isScreenplayApproved(project, latest)
      const existing = latestBreakdownReport(project)
      const decompModel = modelSettings.decompose || modelSettings.optimize || null
      const decomposeOptions = allModelOptions(modelCatalog)
      const [decompScript, setDecompScript] = useState(latest ? latest.body || "" : "")
      const [decompJob, setDecompJob] = useState(null)
      const [decompRunning, setDecompRunning] = useState(false)
      const [decompProgress, setDecompProgress] = useState(null)
      const [decompError, setDecompError] = useState("")
      const [decompResult, setDecompResult] = useState(null)
      const [decompRechecking, setDecompRechecking] = useState(false)
      const [decompSaved, setDecompSaved] = useState(false)
      const autoDecompRef = useRef("")
      const [decompRules, setDecompRules] = useState(null)
      const [decompGenre, setDecompGenre] = useState("")
      const [decompStyle, setDecompStyle] = useState("")
      const [decompShotDuration, setDecompShotDuration] = useState("auto")
      const [decompAspect, setDecompAspect] = useState("16:9")
      const [decompAudio, setDecompAudio] = useState("native_sync")
      const [decompVendor, setDecompVendor] = useState("")
      const [decompModality, setDecompModality] = useState("ref_video")
      const decompTarget = promptProfile(decompRules, decompVendor, decompModality)
      const projectId = project ? project.project_id : ""
      const loadedKey = useRef("")

      useEffect(() => {
        let cancelled = false
        apiStoryboardBootstrap().then((payload) => {
          if (cancelled) return
          const nextRules = payload && payload.rules ? payload.rules : null
          setDecompRules(nextRules)
          const stored = loadWorkbenchMeta()
          setDecompGenre((current) => current || preferredRuleId(nextRules?.genres, DEFAULT_GENRE_KEY))
          setDecompStyle((current) => current || preferredRuleId(nextRules?.styles, DEFAULT_STYLE_KEY))
          setDecompShotDuration((current) => current !== "auto" ? current : (stored.duration_budget || "auto"))
          setDecompAspect((current) => stored.aspect_ratio || current)
          setDecompAudio((current) => stored.audio_mode || current)
          const target = promptProfile(nextRules, stored.vendors?.[0], stored.modalities?.[0])
          setDecompVendor(target.profile?.id || "")
          setDecompModality(target.modality)
        }).catch(() => { if (!cancelled) setDecompRules(null) })
        return () => { cancelled = true }
      }, [])

      useEffect(() => {
        if (!decompRules) return
        saveWorkbenchMeta({
          settingsProjectId: projectId,
          genres: decompGenre ? [decompGenre] : [],
          style: decompStyle,
          duration_budget: decompShotDuration,
          duration_max: null,
          delivery_kind: "prompt_text",
          aspect_ratio: decompAspect,
          audio_mode: decompAudio,
          vendors: decompVendor ? [decompVendor] : [],
          modalities: decompModality ? [decompModality] : [],
        })
      }, [projectId, decompRules, decompGenre, decompStyle, decompShotDuration, decompAspect, decompAudio, decompVendor, decompModality])

      // Prefill from the latest version; the approved body is the canonical input.
      useEffect(() => {
        const key = `${projectId}:${latest ? `${latest.screenplay_id}:${latest.version}` : ""}`
        if (loadedKey.current === key) return
        loadedKey.current = key
        if (latest) setDecompScript(latest.body || "")
      }, [projectId, latest && latest.screenplay_id, latest && latest.version])

      // A background job belongs to one project; switching projects must not
      // leave the previous project's spinner or result on screen.
      useEffect(() => {
        setDecompJob(null)
        setDecompRunning(false)
        setDecompProgress(null)
        setDecompError("")
        setDecompResult(null)
        setDecompSaved(false)
        autoDecompRef.current = ""
      }, [projectId])

      useEffect(() => {
        const record = loadDecomposeJobRecord()
        if (!record || !projectId || record.projectId !== projectId) return undefined
        let cancelled = false
        ;(async () => {
          try {
            const state = await getAiJob(record.id)
            if (cancelled) return
            if (state.status === "running") {
              setDecompRunning(true)
              setDecompProgress(state.progress || null)
              setDecompJob(record.id)
            } else if (state.status === "done") {
              setDecompResult(state.result)
              setDecompRunning(false)
              setDecompProgress(null)
            } else {
              setDecompError(state.error?.message || t("ai.failed"))
              clearDecomposeJobRecord()
            }
          } catch {
            setDecompError(t("extract.jobInterrupted"))
            setDecompRunning(false)
            setDecompProgress(null)
            clearDecomposeJobRecord()
          }
        })()
        return () => { cancelled = true }
      }, [projectId])

      useEffect(() => {
        if (!decompJob) return undefined
        let cancelled = false
        let timer = null
        const tick = async () => {
          try {
            const state = await getAiJob(decompJob)
            if (cancelled) return
            if (state.status === "running") {
              setDecompProgress(state.progress || null)
              timer = setTimeout(tick, 1500)
              return
            }
            if (state.status === "done") {
              setDecompResult(state.result)
              setDecompSaved(false)
              setDecompProgress(null)
            } else {
              setDecompError(state.error?.message || t("ai.failed"))
              setDecompProgress(null)
              clearDecomposeJobRecord()
            }
            setDecompRunning(false)
            setDecompJob(null)
          } catch (error) {
            if (cancelled) return
            setDecompError(/not found|JOB_NOT_FOUND/i.test(String(error.message)) ? t("extract.jobInterrupted") : error.message)
            setDecompProgress(null)
            setDecompRunning(false)
            setDecompJob(null)
            clearDecomposeJobRecord()
          }
        }
        tick()
        return () => {
          cancelled = true
          if (timer) clearTimeout(timer)
        }
      }, [decompJob])

      const startDecompose = async () => {
        if (!approved) {
          notify("error", t("extract.gate"))
          return
        }
        const body = (decompScript.trim() || (latest && latest.body) || "").trim()
        if (!body) {
          notify("error", t("extract.needScreenplay"))
          return
        }
        if (!decompModel) {
          notify("error", t("analysis.noModel"))
          return
        }
        setDecompRunning(true)
        setDecompProgress(null)
        setDecompError("")
        setDecompResult(null)
        setDecompSaved(false)
        autoDecompRef.current = ""
        try {
          const started = await startAiJob("decompose", {
            title: (latest && latest.title) || (project && project.name) || "",
            body,
            genres: decompGenre ? [decompGenre] : [],
            style: decompStyle || "",
            duration_budget: decompShotDuration || "auto",
            vendors: decompVendor ? [decompVendor] : [],
            modalities: decompModality ? [decompModality] : [],
            aspect_ratio: decompAspect,
            audio_mode: decompAudio,
            delivery_kind: "prompt_text",
            world_defaults: projectWorld(project),
            costumes: project?.costumes || [],
            model: decompModel,
            projectId,
            resume: true,
          })
          saveDecomposeJobRecord({ id: started.job_id, projectId })
          setDecompJob(started.job_id)
        } catch (error) {
          setDecompRunning(false)
          setDecompError(error.message)
        }
      }

      const recheckCoverage = async () => {
        if (!decompResult) return
        setDecompRechecking(true)
        try {
          const response = await fetch("/film-studio/ai/coverage", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ document: decompResult }),
          })
          const envelope = await readEnvelope(response)
          if (!response.ok || !envelope || envelope.ok !== true) {
            throw new Error(envelope?.error?.message || t("ai.failed"))
          }
          setDecompResult(envelope.result.document)
          notify("ok", t("extract.coverageRechecked"))
        } catch (failure) {
          notify("error", failure.message)
        } finally {
          setDecompRechecking(false)
        }
      }

      const persistDecomposition = async (payload, auto = false) => {
        if (!payload) return false
        if (payload.coverage && payload.coverage.ok === false) {
          if (!auto) notify("error", t("extract.coverageBlocked"))
          return false
        }
        const version = latest ? latest.version : undefined
        const analysisVersion = (project?.analysis_reports?.length || 0) + 1
        const source = { ...(payload.source || {}), kind: "screenplay", screenplay_version: version }
        const result = await request(auto ? "auto-import-decomposition" : "import-decomposition", "film_import_analysis",
          { project_id: projectId },
          {
            ...payload,
            project_id: projectId,
            screenplay_version: version,
            analysis_version: analysisVersion,
            status: "draft",
            source,
          },
          auto ? t("extract.autosaved") : t("extract.written"))
        if (!result.ok) return false
        clearDecomposeJobRecord()
        setDecompSaved(true)
        await studio.refresh({ silent: true })
        if (onSaved) onSaved()
        return true
      }

      const writeDecomposition = async () => {
        if (!decompResult) return
        await persistDecomposition(decompResult, false)
      }

      // A finished breakdown is a project asset, not component state. Save it
      // immediately (draft version) so leaving the studio cannot lose it.
      useEffect(() => {
        if (!decompResult || !projectId) return
        const key = `${decompResult.analysis?.model || ""}:${decompResult.shots?.length || 0}:${decompResult.dialogues?.length || 0}:${decompResult.coverage?.ok}`
        if (autoDecompRef.current === key) return
        autoDecompRef.current = key
        void persistDecomposition(decompResult, true)
      }, [decompResult, projectId])

      // A saved breakdown is shown as text on re-entry; a fresh job result
      // takes precedence until the page is remounted.
      const shown = decompResult || existing || null
      const shownSaved = decompSaved || (!decompResult && Boolean(existing))
      const resultShots = shown && Array.isArray(shown.shots) ? shown.shots : []
      const resultDialogues = shown && Array.isArray(shown.dialogues) ? shown.dialogues : []
      const resultCharacters = shown && Array.isArray(shown.characters) ? shown.characters : []
      const resultItems = shown && Array.isArray(shown.items || shown.props) ? (shown.items || shown.props) : []
      const resultScenes = shown && Array.isArray(shown.scenes) ? shown.scenes : []
      const resultScript = shown && shown.screenplay && typeof shown.screenplay.body === "string" ? shown.screenplay.body : ""
      const coverage = shown && shown.coverage && typeof shown.coverage === "object" ? shown.coverage : null
      const hasText = Boolean(resultScript || resultDialogues.length || resultCharacters.length || resultItems.length || resultScenes.length || resultShots.length)
      const blocked = !latest || !approved
      const selectedGenreLabel = (decompRules?.genres || []).find((item) => item.id === decompGenre)?.zh || "—"
      const selectedStyleLabel = (decompRules?.styles || []).find((item) => item.id === decompStyle)?.zh || "—"
      const selectedDurationLabel = (decompRules?.durations || []).find((item) => item.id === decompShotDuration)?.zh || "按需自动"
      const decompPercent = decompProgress && decompProgress.total
        ? Math.max(0, Math.min(100, Math.round((decompProgress.index || 0) / decompProgress.total * 100)))
        : 0
      const listSection = (title, items, descriptionKey = "description") => items.length === 0
        ? null
        : h("div", { className: "fs-col" },
          h("span", { className: "fs-section-label" }, `${title} · ${items.length}`),
          h("div", { className: "fs-grid" }, items.map((item, index) => h("article", {
            key: item.id || `${title}-${index}`,
            className: "fs-item",
          },
          h("strong", null, item.name || item.id || `${title} ${index + 1}`),
          (item.ethnicity || item.cultural_style)
            ? h("div", { className: "fs-row" },
              item.ethnicity ? h(Badge, { tone: "neutral" }, `${t("cast.ethnicity")}: ${item.ethnicity}`) : null,
              item.cultural_style ? h(Badge, { tone: "neutral" }, `${t("cast.culturalStyle")}: ${item.cultural_style}`) : null)
            : null,
          item[descriptionKey] ? h("p", { className: "fs-item-text" }, item[descriptionKey]) : null))))

      return h(Card, {
        title: t("extract.title"),
        subtitle: t("extract.hint"),
        actions: h("div", { className: "fs-row" },
          latest
            ? h(Badge, { tone: approved ? "ok" : "warn" }, approved ? t("extract.approved") : t("review.waiting"))
            : null,
          approved
            ? h(Btn, {
              variant: "primary",
              disabled: decompRunning || !decompModel,
              onClick: startDecompose,
            }, decompRunning
              ? t("extract.running")
              : (existing || shown) ? t("extract.rerun") : t("extract.run"))
            : null),
      },
      h("div", { className: "fs-col" },
        h("span", { className: "fs-muted" }, latest
          ? `${t("screenplay.version", { version: latest.version })} · ${latest.title}`
          : t("extract.needScreenplay")),
        blocked ? h("p", { className: "fs-error" }, t("extract.gate")) : null,
        h("p", { className: "fs-muted" }, t("extract.selectionSummary", {
          duration: selectedDurationLabel,
          genre: selectedGenreLabel,
          style: selectedStyleLabel,
        })),
        h(Field, { label: t("ai.step.decompose") },
          h("select", {
            className: "fs-select",
            value: modelSettings.decompose ? selectionKey(modelSettings.decompose) : (decomposeOptions[0] ? decomposeOptions[0].key : ""),
            onChange: (event) => {
              const option = decomposeOptions.find((item) => item.key === event.target.value)
              updateModelSettings({ decompose: option ? option.selection : null })
            },
          }, decomposeOptions.length === 0
            ? h("option", { value: "" }, t("ai.noModels"))
            : decomposeOptions.map((option) => h("option", { key: option.key, value: option.key }, option.label)))),
        h("div", { className: "fs-form-grid" },
          h(Field, { label: t("extract.shotDuration"), hint: t("extract.shotDurationHint") },
            h("select", {
              className: "fs-select",
              value: decompShotDuration,
              onChange: (event) => setDecompShotDuration(event.target.value),
            }, (decompRules?.durations || [
              { id: "auto", zh: "按需自动" },
              { id: "2-3s", zh: "2-3 秒" },
              { id: "3-5s", zh: "3-5 秒" },
              { id: "6-8s", zh: "6-8 秒" },
              { id: "8-10s+", zh: "8-10 秒+" },
            ]).map((item) => h("option", { key: item.id, value: item.id }, item.zh)))),
          h(Field, { label: t("extract.genre") },
            h("select", {
              className: "fs-select",
              value: decompGenre,
              onChange: (event) => setDecompGenre(event.target.value),
            }, (decompRules?.genres || []).map((item) => h("option", { key: item.id, value: item.id }, item.zh)))),
          h(Field, { label: t("extract.style") },
            h("select", {
              className: "fs-select",
              value: decompStyle,
              onChange: (event) => setDecompStyle(event.target.value),
            }, (decompRules?.styles || []).map((item) => h("option", { key: item.id, value: item.id }, item.zh)))),
          h(Field, { label: t("workbench.aspect") },
            h("select", {
              className: "fs-select",
              value: decompAspect,
              onChange: (event) => setDecompAspect(event.target.value),
            }, (decompRules?.aspects || []).map((item) => h("option", { key: item.id, value: item.id }, item.zh || item.id)))),
          h(Field, { label: t("workbench.audio"), hint: decompTarget.profile?.supports_audio === false ? "此模型不支持原生语音；有台词请换模型或明确选后配。" : "" },
            h("select", {
              className: "fs-select",
              value: decompAudio,
              onChange: (event) => setDecompAudio(event.target.value),
            }, (decompRules?.audioModes || []).map((item) => h("option", { key: item.id, value: item.id }, item.zh || item.id)))),
          h(Field, { label: t("workbench.vendors"), hint: decompTarget.seconds ? `${decompTarget.seconds} s` : "" },
            h("select", {
              className: "fs-select",
              value: decompVendor,
              onChange: (event) => {
                const target = promptProfile(decompRules, event.target.value, decompModality)
                setDecompVendor(event.target.value)
                setDecompModality(target.modality)
              },
            }, (decompRules?.vendors || []).map((item) => h("option", { key: item.id, value: item.id }, `${item.zh || item.en} · ${item.id}`)))),
          h(Field, { label: t("workbench.modalities") },
            h("select", {
              className: "fs-select",
              value: decompModality,
              onChange: (event) => setDecompModality(event.target.value),
            }, decompTarget.modes.map((item) => h("option", { key: item.id, value: item.id }, item.zh || item.id))))),
        latest
          ? h(Field, { label: t("analysis.decompScript"), hint: approved ? t("extract.readonly") : null },
            h("textarea", {
              className: "fs-textarea fs-code",
              rows: 8,
              value: decompScript,
              readOnly: approved,
              onChange: (event) => setDecompScript(event.target.value),
            }))
          : null,
        decompRunning
          ? h("div", { className: "fs-col" },
            h("p", { className: "fs-muted" }, decompProgress?.message || t("extract.chunkHint")),
            decompProgress
              ? h("div", { className: "fs-progress", role: "progressbar", "aria-valuenow": decompPercent, "aria-valuemin": 0, "aria-valuemax": 100 },
                h("span", { style: { width: `${decompPercent}%` } }))
              : null)
          : null,
        decompError ? h("p", { className: "fs-error" }, decompError) : null,
        shown
          ? h("div", { className: "fs-col" },
            h("span", { className: "fs-section-label" }, t("extract.result")),
            shown.analysis && shown.analysis.summary
              ? h("p", { className: "fs-item-text" }, shown.analysis.summary)
              : null,
            h("div", { className: "fs-stats" },
              h(Stat, { label: t("extract.dialogues"), value: resultDialogues.length }),
              h(Stat, { label: t("projects.characters"), value: resultCharacters.length }),
              coverage
                ? h(Stat, {
                  label: t("extract.coverage"),
                  value: coverage.ok ? `${coverage.dialogue_covered}/${coverage.dialogue_total}` : `! ${coverage.dialogue_covered}/${coverage.dialogue_total}`,
                })
                : null,
              h(Stat, { label: t("extract.items"), value: resultItems.length }),
              h(Stat, { label: t("extract.scenes"), value: resultScenes.length }),
              h(Stat, { label: t("extract.shots"), value: resultShots.length })),
            coverage
              ? h("div", { className: "fs-col" },
                h("p", { className: coverage.ok ? "fs-muted" : "fs-error" },
                  coverage.ok ? t("extract.coverageOk") : t("extract.coverageFail")),
                h("p", { className: "fs-muted" }, t("extract.coverageDetail", {
                  anchored: coverage.anchored_shots,
                  shots: coverage.shots_total,
                  visual: coverage.visual_fill_count,
                })),
                coverage.missing_dialogue && coverage.missing_dialogue.length
                  ? h("p", { className: "fs-error" }, `${t("extract.missingDialogue")}: ${coverage.missing_dialogue.slice(0, 8).join(" / ")}`)
                  : null,
                coverage.repaired_count > 0
                  ? h("p", { className: "fs-warn" }, t("extract.coverageRepaired", { count: coverage.repaired_count }))
                  : null,
                coverage.unanchored_shots && coverage.unanchored_shots.length
                  ? h("p", { className: "fs-error" }, `${t("extract.unanchoredShots")}: ${coverage.unanchored_shots.join("、")}`)
                  : null,
                coverage.scenes_missing_anchor && coverage.scenes_missing_anchor.length
                  ? h("p", { className: "fs-error" }, `${t("extract.openingAnchorMissing")}: ${coverage.scenes_missing_anchor.join("、")}`)
                  : null,
                !coverage.ok
                  ? h("div", { className: "fs-row" },
                    h(Btn, {
                      disabled: decompRechecking,
                      onClick: recheckCoverage,
                    }, decompRechecking ? t("extract.coverageRechecking") : t("extract.coverageRecheck")))
                  : null)
              : null,
            hasText ? null : h("p", { className: "fs-error" }, t("extract.noText")),
            resultScript
              ? h("div", { className: "fs-col" },
                h("span", { className: "fs-section-label" }, t("extract.script")),
                h(Pre, { value: resultScript }))
              : null,
            resultDialogues.length
              ? h("div", { className: "fs-col" },
                h("span", { className: "fs-section-label" }, `${t("extract.dialogueList")} · ${resultDialogues.length}`),
                h("div", { className: "fs-scroll" }, h("table", { className: "fs-table" },
                  h("thead", null, h("tr", null,
                    h("th", null, t("dialogue.time")),
                    h("th", null, t("dialogue.speaker")),
                    h("th", null, t("dialogue.text")))),
                  h("tbody", null, resultDialogues.map((item, index) => h("tr", { key: `${item.at || ""}-${index}` },
                    h("td", { className: "fs-mono" }, item.at || "—"),
                    h("td", null, item.speaker || "—"),
                    h("td", { className: "fs-cell-text" }, item.text || "")))))))
              : null,
            listSection(t("extract.characterList"), resultCharacters),
            listSection(t("extract.itemList"), resultItems),
            listSection(t("extract.sceneList"), resultScenes),
            resultShots.length
              ? h("div", { className: "fs-col" },
                h("span", { className: "fs-section-label" }, `${t("extract.shotList")} · ${resultShots.length}`),
                h("div", { className: "fs-scroll" }, h("table", { className: "fs-table" },
                  h("thead", null, h("tr", null,
                    h("th", null, t("analysis.shotName")),
                    h("th", null, t("analysis.shotTime")),
                    h("th", null, t("analysis.shotSize")),
                    h("th", null, t("analysis.dialogue")),
                    h("th", null, t("analysis.connectPrev")))),
                  h("tbody", null, resultShots.map((shot, index) => h("tr", { key: shot.id || index },
                    h("td", null, shot.name || `${index + 1}`),
                    h("td", null, shot.time_range || ""),
                    h("td", null, shot.camera || ""),
                    h("td", { className: "fs-cell-text" }, h("span", { title: shot.action || "" }, clip(shot.action || "", 160))),
                    h("td", null, shot.connect_prev ? "✓" : "")))))))
              : null,
            h(JsonToggle, { labelShow: t("viewRaw"), labelHide: t("hideRaw"), value: shown }),
            blocked || decompRunning
              ? null
              : shownSaved
                ? h(Btn, { variant: "primary", onClick: () => goTab("wb-assets") }, t("extract.nextWorkbench"))
                : h(Btn, {
                  variant: "primary",
                  disabled: busy === "import-decomposition" || Boolean(coverage && coverage.ok === false),
                  onClick: writeDecomposition,
                }, coverage && coverage.ok === false ? t("extract.coverageBlocked") : t("extract.writeProject")))
          : null))
    }

    /** Review-gated breakdown tab: start here when the screenplay is already reviewed. */
    function ExtractSection({ studio }) {
      const { t, project } = studio
      if (!project) {
        return h("div", { className: "fs-wrap" },
          h(QuickStartCard, { studio, onDone: "ai" }),
          h(Card, { title: t("extract.needProject"), subtitle: t("extract.hint") }))
      }
      if (!latestScreenplay(project)) {
        return h("div", { className: "fs-wrap" },
          h(QuickStartCard, { studio, onDone: "ai" }),
          h(Card, { title: t("extract.needScreenplay"), subtitle: t("extract.hint") }))
      }
      return h("div", { className: "fs-wrap" },
        h(DecomposePanel, { studio }))
    }

    function DialogueSection({ studio }) {
      const { t, project } = studio
      if (!project) return h(Empty, null, t("selectProjectFirst"))
      const reports = project.analysis_reports || []
      const latest = latestBreakdownReport(project) || (reports.length ? reports[reports.length - 1] : null)
      const stored = latest && Array.isArray(latest.dialogues) ? latest.dialogues : []
      const fallback = []
      if (stored.length === 0) {
        for (const shot of project.shots || []) {
          const text = String(shot.dialogue || "").trim()
          if (!text) continue
          for (const piece of text.split(" / ")) {
            if (!piece.trim()) continue
            fallback.push({
              speaker: "",
              at: shot.start_seconds === null || shot.start_seconds === undefined ? "" : `${shot.start_seconds}s`,
              text: piece.trim(),
            })
          }
        }
      }
      const rows = stored.length ? stored : fallback
      return h("div", { className: "fs-wrap" },
        h(Card, { title: t("dialogue.title"), subtitle: t("dialogue.hint") },
          rows.length === 0
            ? h(Empty, null, t("dialogue.empty"))
            : h("div", { className: "fs-scroll" }, h("table", { className: "fs-table" },
              h("thead", null, h("tr", null,
                h("th", null, t("dialogue.time")),
                h("th", null, t("dialogue.speaker")),
                h("th", null, t("dialogue.text")))),
              h("tbody", null, rows.map((item, index) => h("tr", { key: `${item.at || ""}-${index}` },
                h("td", { className: "fs-mono" }, item.at || "—"),
                h("td", null, item.speaker || "—"),
                h("td", { className: "fs-cell-text" }, item.text || ""))))))))
    }

    function ScreenplaySection({ studio }) {
      const { t, project, request, busy, goTab } = studio
      const screenplays = project ? project.screenplays || [] : []
      const latest = screenplays.length ? screenplays[screenplays.length - 1] : null
      const approved = project ? isScreenplayApproved(project, latest) : false
      const [title, setTitle] = useState("")
      const [body, setBody] = useState("")
      const loadedRef = useRef("")
      useEffect(() => {
        const key = `${project ? project.project_id : ""}:${screenplays.length}`
        if (loadedRef.current === key) return
        loadedRef.current = key
        setTitle(latest ? latest.title : (project ? project.name : ""))
        setBody(latest ? latest.body : "")
      }, [project, screenplays.length, latest])
      if (!project) {
        return h("div", { className: "fs-wrap" },
          h(QuickStartCard, { studio, onDone: "screenplay" }))
      }
      const dirty = latest ? title !== latest.title || body !== latest.body : Boolean(title || body)

      const save = async () => {
        const result = await request("save-screenplay", "film_update_screenplay",
          { project_id: project.project_id },
          { title: title.trim() || project.name, body, author: "user", revision_request: approved },
          t("screenplay.saved"))
        if (result.ok) await studio.refresh({ silent: true })
      }

      const restoreVersion = async (item) => {
        const result = await request("restore-screenplay", "film_update_screenplay",
          { project_id: project.project_id },
          { title: item.title, body: item.body, author: `restore v${item.version}`, revision_request: approved },
          t("screenplay.restored"))
        if (result.ok) {
          setTitle(item.title)
          setBody(item.body)
          await studio.refresh({ silent: true })
        }
      }

      return h("div", { className: "fs-wrap" },
        h(AssistBox, { studio, scope: "screenplay" }),
        h(Card, {
          title: t("screenplay.newVersion"),
          subtitle: approved ? t("screenplay.revisionRequest") : t("screenplay.locked"),
          actions: h("div", { className: "fs-row" },
            h(Btn, { onClick: () => goTab("ai") }, t("ai.open")),
            h(Btn, { variant: "primary", disabled: busy === "save-screenplay" || !body.trim(), onClick: save },
              busy === "save-screenplay" ? t("saving") : t("screenplay.save"))),
        },
        h("div", { className: "fs-col" },
          h(Field, { label: t("screenplay.titleField") },
            h("input", { className: "fs-input", value: title, onChange: (event) => setTitle(event.target.value) })),
          h(Field, { label: t("screenplay.bodyField") },
            h("textarea", {
              className: "fs-textarea fs-code",
              rows: 14,
              value: body,
              placeholder: t("screenplay.bodyPlaceholder"),
              onChange: (event) => setBody(event.target.value),
            })),
          dirty ? h("p", { className: "fs-muted" }, "*") : null)),

        h(Card, { title: t("screenplay.current") },
          latest
            ? h("div", { className: "fs-col" },
              h("div", { className: "fs-row fs-row-between" },
                h("strong", null, latest.title),
                h("div", { className: "fs-row" },
                  h(Badge, { tone: toneForStatus(latest.status) }, latest.status),
                  h(Badge, { tone: approved ? "ok" : "warn" }, approved ? t("review.approvedScript") : t("review.waiting")),
                  h("span", { className: "fs-muted" }, t("screenplay.version", { version: latest.version })))),
              h(Pre, { value: latest.body }))
            : h(Empty, null, project.brief ? t("screenplay.storyOnly") : t("screenplay.empty"))),

        h(Card, { title: t("screenplay.history") },
          screenplays.length === 0
            ? h(Empty, null, t("screenplay.empty"))
            : h("div", { className: "fs-scroll" }, h("table", { className: "fs-table" },
              h("thead", null, h("tr", null,
                h("th", null, t("screenplay.version")),
                h("th", null, t("screenplay.titleField")),
                h("th", null, t("status")),
                h("th", null, t("screenplay.author")),
                h("th", null, t("created")),
                h("th", null, t("actions")))),
              h("tbody", null, screenplays.slice().reverse().map((item) => h("tr", { key: item.screenplay_id },
                h("td", null, item.version),
                h("td", null, item.title),
                h("td", null, h(Badge, { tone: toneForStatus(item.status) }, item.status)),
                h("td", null, item.author),
                h("td", null, formatTime(item.created_at)),
                h("td", null, h("div", { className: "fs-row" },
                  h(Btn, {
                    className: "fs-btn sm",
                    onClick: () => {
                      setTitle(item.title)
                      setBody(item.body)
                    },
                  }, t("screenplay.load")),
                  h(Btn, {
                    className: "fs-btn sm",
                    disabled: busy === "restore-screenplay",
                    onClick: () => { void restoreVersion(item) },
                  }, t("screenplay.restore")))))))))))

    }

    /**
     * One crew role embedded in an existing stage (03 after script approval,
     * 05/06/09 before storyboard prompts, 12 after generation). It is not a
     * separate page: the role output becomes upstream context for the stage.
     */
    function CrewRoleInline({ studio, roleId, onSaved, onGoto }) {
      const { t, project, modelCatalog, modelSettings, updateModelSettings, notify, goTab } = studio
      const options = allModelOptions(modelCatalog)
      const projectId = project ? project.project_id : ""
      const [role, setRole] = useState(null)
      const [output, setOutput] = useState(null)
      const [input, setInput] = useState("")
      const controller = useRef(null)
      useEffect(() => () => controller.current?.abort(), [projectId,roleId])
      const [running, setRunning] = useState(false)
      const [error, setError] = useState("")
      const selection = (modelSettings.crew && modelSettings.crew[roleId])
        || modelSettings.optimize
        || (options[0] ? options[0].selection : null)

      useEffect(() => {
        if (!projectId) {
          setOutput(null)
          return undefined
        }
        let cancelled = false
        apiCrewState(projectId).then((payload) => {
          if (cancelled) return
          const found = (payload.roles || []).find((item) => item.id === roleId)
          setRole(found || null)
          setOutput(payload.outputs ? payload.outputs[roleId] || null : null)
        }).catch((failure) => { if (!cancelled) setError(failure.message) })
        return () => { cancelled = true }
      }, [projectId, roleId])

      const run = async (extra = "", draft = false) => {
        if (!project) {
          notify("error", t("crew.needProject"))
          return
        }
        if (!selection) {
          notify("error", t("workbench.noModel"))
          return
        }
        setRunning(true)
        setError("")
        try {
          controller.current = new AbortController()
          const result = await apiCrewRun({
            project_id: projectId,
            role_id: roleId,
            model: selection,
            input: [input, typeof extra === "string" ? extra : ""].filter(Boolean).join("\n"),
            skip_upstream_reason:draft ? input.trim() : "",
          },"run",controller.current.signal)
          setOutput(result.output)
          notify("ok", t("crew.runDone"))
          if (onSaved) onSaved(result)
        } catch (failure) {
          setError(`${t("crew.runFailed")}：${failure.message}`)
        } finally {
          setRunning(false)
        }
      }

      const tone = output && (output.status === "PARSE_ERROR" || output.status === "REVISION_REQUIRED")
        ? "error"
        : output && ["LOCKED", "APPROVED"].includes(output.status) ? "ok" : "neutral"
      const data = output && output.data && typeof output.data === "object" && !Array.isArray(output.data) ? output.data : null
      const rawFindings = data && (data.issues || data.rework_tasks || data.findings || data.problems)
      const findings = Array.isArray(rawFindings) ? rawFindings : []
      const relationIds = roleId === "03" && data
        ? new Set((data.characters || []).map((item) => item.character_id).filter(Boolean))
        : new Set()
      const brokenRelations = relationIds.size > 0
        ? (data.relations || []).filter((relation) => (
          !relationIds.has(relation.source_character) || !relationIds.has(relation.target_character)
        ))
        : []
      const STATUS_HELP = {
        REVISION_REQUIRED: t("crew.statusRevision"),
        APPROVED: t("crew.statusApproved"),
        LOCKED: t("crew.statusLocked"),
        REVIEW: t("crew.statusReview"),
        DRAFT: t("crew.statusDraft"),
        PARSE_ERROR: t("crew.statusParse"),
      }
      const severityLabel = (value) => {
        const key = String(value || "").toUpperCase()
        if (key === "A") return t("crew.severityA")
        if (key === "B") return t("crew.severityB")
        if (key === "C") return t("crew.severityC")
        if (key === "D") return t("crew.severityD")
        return value || t("crew.severityUnknown")
      }
      const goto = (target) => {
        if (onGoto) {
          onGoto(target)
        } else if (goTab) {
          goTab(target === "assets" ? "wb-assets" : target === "shots" ? "wb-shots" : target)
        }
      }
      const issueText = (issue, keys) => keys.map((key) => issue && issue[key]).find((value) => value !== undefined && value !== null && value !== "")
      const statusHelp = output ? (STATUS_HELP[output.status] || t("crew.statusOther")) : ""
      return h("div", { className: "fs-crew-card" },
        h("div", { className: "fs-crew-head" },
          h("strong", null, role ? `${role.id} ${role.name}` : roleId),
          output ? h(Badge, { tone }, output.status) : h(Badge, { tone: "neutral" }, t("crew.noOutput"))),
        role ? h("span", { className: "fs-crew-dept" }, `${role.dept} · ${role.output}`) : null,
        h(Field, { label: t("crew.model") },
          h("select", {
            className: "fs-select",
            value: selection ? selectionKey(selection) : "",
            onChange: (event) => {
              const option = options.find((item) => item.key === event.target.value)
              updateModelSettings({
                crew: { ...(modelSettings.crew || {}), [roleId]: option ? option.selection : null },
              })
            },
          }, options.length === 0
            ? h("option", { value: "" }, t("ai.noModels"))
            : options.map((option) => h("option", { key: option.key, value: option.key }, option.label)))),
        h(Field, { label: t("crew.input") },
          h("textarea", {
            className: "fs-textarea",
            rows: 2,
            value: input,
            placeholder: t("crew.inputPlaceholder"),
            onChange: (event) => setInput(event.target.value),
          })),
        h("div", { className: "fs-row" },
          h(Btn, { variant: "primary", disabled: running || !selection, onClick: () => run() },
            running ? t("crew.running") : t("crew.run")),
          h(Btn,{disabled:running || !input.trim() || !selection,onClick:()=>run("",true)},"按输入理由生成草稿"),
          running && h(Btn,{onClick:()=>controller.current?.abort()},"取消生成"),
          output && output.updated_at
            ? h("span", { className: "fs-muted" }, `${t("crew.updated")} ${formatTime(output.updated_at)}`)
            : null),
        error ? h("p", { className: "fs-error" }, error) : null,
        output
          ? h("div", { className: "fs-col" },
            h("p", { className: output.status === "REVISION_REQUIRED" || output.status === "PARSE_ERROR" ? "fs-warn" : "fs-muted" }, statusHelp),
            output.summary ? h("p", { className: "fs-item-text" }, output.summary) : null,
            data && data.scope_note ? h("p", { className: "fs-muted" }, `${t("crew.scope")}：${data.scope_note}`) : null,
            data && Array.isArray(data.source_ids) ? h("p", { className: "fs-muted" }, t("crew.basedOn", { count: data.source_ids.length })) : null,
            brokenRelations.length > 0
              ? h("div", { className: "fs-col" },
                h("p", { className: "fs-error" }, t("crew.brokenRelations", { count: brokenRelations.length })),
                h("ul", { className: "fs-list" }, brokenRelations.map((relation) => h("li", { key: relation.relation_id || `${relation.source_character}-${relation.target_character}` },
                  `${relation.relation_id || "关系"}：${relation.source_character} → ${relation.target_character}（${relation.surface_relation || ""}）`))))
              : null,
            findings.length > 0
              ? h("div", { className: "fs-col" },
                h("span", { className: "fs-section-label" }, t("crew.issueCount", { count: findings.length })),
                findings.map((issue, index) => {
                  const severity = issue && (issue.severity || issue.level)
                  const location = issueText(issue, ["location", "shot_id", "target_shot_id", "field", "asset"])
                  const problem = issueText(issue, ["problem", "description", "issue", "defect_type"])
                  const suggestion = issueText(issue, ["suggestion", "revision_instruction", "recommendation", "fix"])
                  const agent = issueText(issue, ["responsible_agent", "owner", "role"])
                  const agentText = agent ? String(agent) : ""
                  const issueTarget = /(^|[^0-9])(01|02)([^0-9]|$)/.test(agentText) || /剧本|编剧|writer/i.test(agentText)
                    ? "screenplay"
                    : /(^|[^0-9])(07|08|09)([^0-9]|$)/.test(agentText) || /资产|服装|道具|美术|asset|prop|costume|art/i.test(agentText)
                      ? "assets"
                      : "shots"
                  return h("div", { key: issue && (issue.rework_id || issue.issue_id) || index, className: "fs-item" },
                    h("div", { className: "fs-row fs-row-between" },
                      h("strong", null, `${index + 1}. ${severityLabel(severity)}`),
                      location ? h(Badge, { tone: "neutral" }, String(location)) : null),
                    problem ? h("p", { className: "fs-item-text" }, String(problem)) : null,
                    suggestion ? h("p", { className: "fs-muted" }, `${t("crew.suggestion")}：${suggestion}`) : null,
                    h("div", { className: "fs-row fs-row-between" },
                      agent ? h("span", { className: "fs-muted" }, `${t("crew.responsible")}：${agent}`) : h("span"),
                      h(Btn, { className: "sm", onClick: () => goto(issueTarget) }, t("crew.fixThis"))))
                }))
              : output.status === "REVISION_REQUIRED"
                ? h("p", { className: "fs-muted" }, t("crew.noIssues"))
                : null,
            output.status === "REVISION_REQUIRED" || output.status === "PARSE_ERROR"
              ? h("div", { className: "fs-row" },
                h(Btn, { className: "sm", disabled: running, onClick: () => run(t("crew.recheckInstruction")) }, t("crew.aiComplete")),
                findings.length > 0
                  ? null
                  : [
                    h(Btn, { key: "shots", className: "sm", onClick: () => goto("shots") }, t("crew.gotoShots")),
                    h(Btn, { key: "assets", className: "sm", onClick: () => goto("assets") }, t("crew.gotoAssets")),
                    h(Btn, { key: "script", className: "sm", onClick: () => goto("screenplay") }, t("crew.gotoScript")),
                  ])
              : null,
            h("details", { className: "fs-details" },
              h("summary", null, t("crew.raw")),
              h(Pre, { value: output.data ? JSON.stringify(output.data, null, 2) : output.raw || "" })))
          : null)
    }

    const PLAN_STAGES = ['source','confirm','permissions','ledger','master','clips','assets','audit','history']
    const PLAN_LOCKS = ['dialogue','events','identity','appearance','relationships','costume','toneStyle','voice','quantity','revealOrder','shotCount','shotDuration','camera']
    const PLAN_DRAFT_KEY = 'dsh-film-studio:planning:v1'
    const PLAN_BUDGETS = ['auto','2-3s','3-5s','6-8s','8-10s+']
    function planningMode(profile) {
      const modes = profile?.modes || []
      return ['ref_video','multi_ref','t2v','i2v'].find(m=>modes.includes(m)) || modes[0] || 'ref_video'
    }
    function newPlanningDraft() {
      const saved=typeof loadWorkbenchMeta==='function' ? loadWorkbenchMeta() : {}
      const vendor=Array.isArray(saved.vendors) && typeof saved.vendors[0]==='string' && saved.vendors[0] || 'seedance25@vercel-gateway'
      const modality=Array.isArray(saved.modalities) && typeof saved.modalities[0]==='string' && saved.modalities[0] || 'ref_video'
      return { text:'', pack:'', step:'source', edits:{}, selected:[], confirmed:false, options:{
        mode:'faithful', approvalMode:'automatic',vendor, modality, aspect_ratio:['16:9','9:16'].includes(saved.aspect_ratio)?saved.aspect_ratio:'16:9',
        audioMode:['native_sync','silent_for_dubbing'].includes(saved.audio_mode)?saved.audio_mode:'native_sync', musicMode:'post',
        referenceStyle:'manual',durationBudget:PLAN_BUDGETS.includes(saved.duration_budget)?saved.duration_budget:'auto',
        locks:Object.fromEntries(PLAN_LOCKS.map((key,i)=>[key,i<10])),
      }}
    }
    function planningPayload(state, selection, spatial=false) {
      const options = {...state.options}
      // Limits apply to explicit auto starts only, never offline planning or saved settings.
      delete options.maxRequests;delete options.maxRepairPasses
      if(options.approvalMode==='unattended')options.approvalMode='automatic'
      for (const key of ['targetSec','maxSec']) {
        if (!options[key]) delete options[key]
        else options[key] = Number(options[key])
      }
      return {text:state.text, ...(state.projectId && {projectId:state.projectId}), ...(state.pack.trim() && {pack:state.pack}), options, edits:state.edits,
        ...(selection && {[spatial?'spatialIds':'polishIds']:state.selected,selection})}
    }
    function planningHistory() {
      const rows = JSON.parse(localStorage.getItem(PLAN_DRAFT_KEY) || '[]')
      if (!Array.isArray(rows)) throw new Error('Invalid draft history')
      return rows.filter(r=>r && typeof r.text==='string' && typeof r.pack==='string' && r.options?.locks && r.edits && typeof r.stamp==='number')
    }
    const AUTO_IDS_KEY='dsh-film-studio:auto-runs:v1'
    const planningFileTypes='.txt,.md,.markdown,.json,.srt,.vtt,.csv,.tsv,.fountain'
    async function readPlanningFile(file,limit,invalid) {
      const suffix=file.name.slice(file.name.lastIndexOf('.')).toLowerCase()
      if(!planningFileTypes.split(',').includes(suffix) || !file.size || file.size>4*limit)throw new Error(invalid)
      // Treat imported structured files as source text only, never as host settings.
      let text
      try {text=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer())} catch {throw new Error(invalid)}
      if(!text.trim() || text.length>limit || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(text))throw new Error(invalid)
      return text
    }
    function draftLimits(requests,passes) {
      const max=String(requests??''),rounds=String(passes??4)
      if((max!=='' && (!/^[1-9]\d{0,3}$/.test(max)||Number(max)>1000)) || !/^[0-4]$/.test(rounds))return null
      return {...(max && {maxRequests:Number(max)}),maxRepairPasses:Number(rounds)}
    }
    const validAutoId=id=>typeof id==='string' && /^[a-zA-Z0-9_-]{16,80}$/u.test(id)
    function savedAutoIds(){
      try {
        const ids=JSON.parse(localStorage.getItem(AUTO_IDS_KEY)||'[]')
        return Array.isArray(ids)?ids.filter(validAutoId).slice(0,12):[]
      } catch {return []}
    }
    // Leave project-owned fields for the host's canonical preference resolver.
    // Browser defaults are only sent for missing values or explicit user edits.
    function autoProjectOptions(project,state) {
      const send=planningPayload(state).options, display={...send}
      const fields={vendor:['vendor','vendor_id','vendorId','videoModel','video_model','vendors'],modality:['modality','modalities','videoMode','video_mode','ai_mode'],aspect_ratio:['aspect_ratio','aspectRatio','aspect'],audioMode:['audioMode','audio_mode'],musicMode:['musicMode','music_mode'],referenceStyle:['referenceStyle','reference_style'],durationBudget:['durationBudget','duration_budget'],mode:['mode','adaptationMode','adaptation_mode']}
      const layers=[project?.options,project,project?.production_options,project?.storyboard_settings,project?.storyboard_meta,project?.meta,project?.intent].filter(Boolean)
      for(const [key,aliases] of Object.entries(fields)) {
        if(state.explicit?.[key])continue
        const stored=layers.flatMap(layer=>aliases.map(alias=>layer[alias])).flat().find(x=>typeof x==='string' && x.trim())
        if(stored){display[key]=stored;delete send[key]}
      }
      if(!state.explicit?.locks && layers.some(layer=>layer.locks))delete send.locks
      if(!send.vendor && !state.explicit?.modality && display.vendor!==state.options.vendor && send.modality){delete send.modality;display.modality='auto'}
      return {send,display}
    }
    const methodCatalog=/*__METHOD_CATALOG__*/null
    function AutoProduction({studio,state,patch,sourceText,linked,models,openCrew}) {
      const {project,modelCatalog,modelSettings,t}=studio
      const tr=k=>t('planning.'+k)
      const list=v=>Array.isArray(v)?v:[]
      const {options}=state
      const mode=state.formalMode?'formal':options.approvalMode || 'automatic'
      const unattended=mode==='unattended'
      const projectOpts=autoProjectOptions(project,state)
      const [ids,setIds]=useState(savedAutoIds)
      const [job,setJob]=useState(()=>ids[0]?{runId:ids[0]}:null)
      const [lookup,setLookup]=useState('')
      const [error,setError]=useState('')
      const [persistError,setPersistError]=useState(false)
      const [pending,setPending]=useState('')
      const [raise,setRaise]=useState('')
      const [edit,setEdit]=useState({})
      const [brief,setBrief]=useState({})
      const [eventSheet,setEventSheet]=useState('')
      const [catalogOpen,setCatalogOpen]=useState(false)
      const [methodQuery,setMethodQuery]=useState('')
      const [methodStage,setMethodStage]=useState('')
      const newRunId=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('')
      const [downloadError,setDownloadError]=useState(false)
      const limits=draftLimits(unattended && (options.maxRequests??'')===''?105:options.maxRequests,options.maxRepairPasses)
      const lock=useRef(false),sequence=useRef(0)
      const configured=modelCatalog?.default || modelSettings?.shots || modelSettings?.writer
      const selected=state.autoWriter || state.writer || selectionKey(configured) || '__other__'
      const custom=selected==='__other__'
      const selection=custom?{provider:state.autoProvider?.trim(),model:state.autoModel?.trim()}:
        models.find(m=>m.key===selected)?.selection || (selectionKey(configured)===selected ? configured : null)
      const validModel=!!(selection?.model && selection?.provider)
      const runId=job?.runId
      const running=job?.status==='running'
      const idle=!job && !pending
      const remember=id=>{
        const recent=[id,...savedAutoIds().filter(x=>x!==id)].slice(0,12)
        setIds(recent)
        try {localStorage.setItem(AUTO_IDS_KEY,JSON.stringify(recent));setPersistError(false)} catch {setPersistError(true)}
      }
      const check=(r,id)=>{
        if(!r || r.runId!==id || !['running','blocked','draft','paused','cancelled','failed'].includes(r.status)) throw new Error(t('prepare.badResult'))
        return r
      }
      const request=async (action,id,payload={})=>{
        if(lock.current || (action==='start' && (!idle || !validModel)))return
        if(!validAutoId(id))return setError(tr('autoInvalidId'))
        lock.current=true
        const stamp=++sequence.current
        setPending(action);setError('');setDownloadError(false)
        if(id!==runId || action==='resume')setRaise('')
        if(action==='start') {
          remember(id)
          setJob({runId:id,selection:payload.selection,approvalMode:payload.options.approvalMode})
        }
        try {
          let result=check(await postStoryboard('/production/auto',{...payload,action,runId:id}),id)
          if(stamp!==sequence.current)return
          setJob(result)
          if(action==='revise' || action==='status' && id!==runId){remember(id);setEdit({})}
          if(result.status!=='running') {
            result=check(await postStoryboard('/production/auto',{action:'status',runId:id,includeDetails:true}),id)
            if(stamp===sequence.current)setJob({...result,detailsLoaded:true})
          }
        } catch(err) {
          if(stamp===sequence.current && action==='start' && ['PRODUCTION_INPUT','BAD_REQUEST','LLM_NO_MODEL'].includes(err.code)) {
            setJob(null);setError(err.message)
            const recent=savedAutoIds().filter(x=>x!==id);setIds(recent)
            try{localStorage.setItem(AUTO_IDS_KEY,JSON.stringify(recent))}catch{setPersistError(true)}
          }else if(stamp===sequence.current && action==='revise'){
            if(['PRODUCTION_INPUT','BAD_REQUEST','RUN_BUSY'].includes(err.code))setError(err.message)
            else {
              remember(id);setEdit({});setJob({runId:id})
              setError([tr('autoUncertain'),err.message,id].join(' '))
            }
          }else if(stamp===sequence.current)setError([tr('autoUncertain'),err.message].join(' '))
        } finally {
          if(stamp===sequence.current){lock.current=false;setPending('')}
        }
      }
      // Never retry a paid action implicitly. One status request at a time,
      // and no timers after leaving this panel or reaching a checkpoint.
      useEffect(()=>{
        if(!runId || pending || error || (job.status && !running))return
        const timer=setTimeout(()=>request('status',runId),running?2500:0)
        return ()=>clearTimeout(timer)
      },[runId,job,pending,error])
      useEffect(()=>()=>{sequence.current++;lock.current=false},[])
      const start=fromProject=>{
        const text=fromProject?sourceText:state.text
        if(!limits || state.busy || !text?.trim() || text.length>150000 || !validModel || mode==='formal' || (!fromProject && state.projectId && !linked))return
        const projectId=(fromProject || linked)?project?.project_id:undefined
        const opts=fromProject && !linked ? {} : projectId ? {...projectOpts.send} : planningPayload(state).options
        opts.approvalMode=mode
        if(eventSheet.trim())opts.eventSheet=eventSheet.trim()
        if(projectId)delete opts.storyMode
        if(opts.storyMode!=='direct' || mode==='checkpoints')delete opts.eventTiming
        if(!projectId && opts.storyMode==='original'){
          const creativeBrief={},budget={}
          for(const [key,value] of Object.entries(brief)){
            if(!value.trim())continue
            if(key.startsWith('max_'))budget[key]=Number(value)
            else creativeBrief[key]=value.trim()
          }
          if(Object.keys(creativeBrief).length)opts.creativeBrief=creativeBrief
          if(Object.keys(budget).length)opts.custom_budget_override={...opts.custom_budget_override,...budget}
        }
        if(opts.storyMode==='faithful' && state.adaptationBrief?.trim())opts.adaptationBrief=state.adaptationBrief.trim()
        else delete opts.adaptationBrief
        Object.assign(opts,limits)
        if(fromProject){
          opts.title=project.name
          if(!linked){delete opts.voiceProfiles; delete opts.dialogueChanges}
        }
        const id=newRunId()
        const edits=fromProject && !linked?{}:Object.fromEntries(Object.entries(state.edits||{}).filter(([,e])=>e?.sourceHash))
        return request('start',id,{text,options:opts,...(projectId && {projectId}),...(Object.keys(edits).length?{edits}:{}),selection:{provider:selection.provider,model:selection.model}})
      }
      const row=(...xs)=>h('div',{className:'fs-row'},...xs)
      const note=x=>h('p',{className:'fs-muted'},x)
      const button=(key,fn,disabled=false,primary=false)=>h(Btn,{disabled:!!(pending || state.busy || disabled),variant:primary?'primary':undefined,onClick:fn},tr(key))
      const field=(key,value,onChange,items)=>h(Field,{label:tr(key)},h(items?'select':'input',{className:items?'fs-select':'fs-input','aria-label':tr(key),disabled:!!pending,value:value || '',onChange:e=>onChange(e.target.value)},
        ...(items?items.map(([v,name])=>h('option',{key:v,value:v},name)):[])))
      const exportData=(name,data,md=false)=>{
        const file=String(name).replace(/[\\/:*?"<>|\u0000-\u001f]/gu,'_').slice(0,80)
        setDownloadError(!downloadText(`${runId}-${file}.DRAFT.${md?'md':'json'}`,md?data:JSON.stringify(data,null,2),md?'text/markdown;charset=utf-8':'application/json'))
      }
      const exportZip=()=>{
        try {setDownloadError(!downloadDraftZip(job))} catch {setDownloadError(true)}
      }
      const summary=x=>typeof x==='string'?x:x?.message || (x?JSON.stringify(x):'')
      const modelOptions=models.map(m=>[m.key,m.label || m.key])
      if(selected && !custom && !models.some(m=>m.key===selected))modelOptions.unshift([selected,selected])
      const resume=['blocked','paused','cancelled','failed'].includes(job?.status)
      const buttonsDisabled=!validModel || !idle || !limits
      const story=list(job?.artifacts).find(a=>a.id==='story')?.data
      const methods=list(list(job?.artifacts).find(a=>a.id==='case-methods')?.data?.entries)
      const stages=[['','methodAll'],['read','methodRead'],['chronology','methodTime'],['story','methodStory'],
        ['script','methodScript'],['shot','methodShot'],['prompt','methodPrompt'],['engineering','methodEngineering']].map(([value,key])=>[value,tr(key)])
      const terms=methodQuery.trim().toLowerCase().split(/\s+/u).filter(Boolean)
      const matches=catalogOpen?list(methodCatalog?.methods).filter(card=>{
        if(methodStage==='engineering'?card.kind!=='engineering':methodStage && (!card.stages.includes(methodStage)||card.kind==='engineering'))return false
        const text=[card.id,card.symptom,card.mechanism,card.check,...card.tags,card.loc,card.path,methodCatalog.sources[card.repo].repo].join(' ').toLowerCase()
        return terms.every(term=>text.includes(term))
      }):[]
      const bible=list(job?.artifacts).find(a=>a.id==='story-bible')?.data
      const storyResult=job?.summary?.story
      const documentFor=id=>list(job?.artifacts).find(a=>a?.id===id && typeof a.data==='string' && a.data.trim())
      const reading=documentFor('reading-md'),screenplay=documentFor('screenplay-md'),board=documentFor('storyboard-md'),images=documentFor('keyframes-md'),craft=documentFor('craft-md')
      const fileCheck=list(job?.artifacts).find(a=>a.id==='reading-check')?.data
      const readingState=layer=>tr(({passed:'readPass',blocked:'readBlock',review_required:'readReview',matched:'readMatch',not_applicable:'readSkip',not_run:'readNotRun'})[layer]||'readUnknown')
      const isPreview=job?.summary?.copyable_clips!=null && (!job.summary.copyable_clips || job.summary.copyable_clips!==job.summary.clips)
      // Reopened jobs use only the host receipt, never the form selection.
      const unattendedRun=job?.approvalMode==='unattended'
      const audit=unattendedRun && job.summary?.unattended
      const json=job?.summary?.jsonFailure
      const delivery=job?.summary?.delivery
      const verified=job?.status==='draft' && !isPreview && audit?.phase==='passed' && audit.passed===true
      const phase=verified?'passed':audit?.phase==='stopped'?'stopped':
        running && ['production','audit'].includes(audit?.phase)?audit.phase:'pending'
      const independent=unattendedRun && list(job.artifacts).find(a=>a.id==='independent-review')?.data
      const originalDraft=unattendedRun && documentFor('pre-audit')
      const cap=job?.limits?.maxRequests
      const capped=resume && cap>0 && job?.usage?.requests>=cap && !audit?.localFinalize
      const increase=draftLimits(raise)?.maxRequests
      const canResume=!error && !audit?.uncertain && (!capped || increase>job.usage.requests)
      const lineage=list(job?.artifacts).find(a=>a.id==='lineage')?.data
      const revision=list(job?.artifacts).find(a=>a.id==='revision')?.data
      const revisedField=revision?.result
      const localPending=job?.revision?.mode==='local' && job.revision.pending
      const revisions=()=>{
        const choices=list(job.revisionTargets)
        if(!choices.length || running || audit?.uncertain)return null
        const current=edit.runId===runId && edit.stamp===job.updatedAt?edit:{}
        const role=choices.find(x=>x.id===current.id) || choices[0]
        const fields=list(role.fields)
        const local=fields.length>0 && current.mode!=='model'
        const method=local?'local':'model'
        const pick=fields.find(x=>x.token===current.token) || (local?fields[0]:null)
        const shots=local?[]:[...new Set(fields.map(f=>f.shotId).filter(Boolean))]
        const shotId=shots.find(id=>current.token==='shot/'+id)
        const value=current.text??(local?pick.value:'')
        const overLimit=cap>0 && job.usage?.requests>=cap
        const change=values=>setEdit({runId,stamp:job.updatedAt,id:role.id,mode:method,...values})
        const submit=()=>request('revise',newRunId(),{parentRunId:runId,expectedUpdatedAt:job.updatedAt,
          roleId:role.id,roleVersion:role.version,mode:method,fieldToken:pick?.token,...(shotId?{shotId}:{}),instruction:value})
        const label=local?'reviseText':'reviseInstruction'
        return h('details',{className:'fs-item'},h('summary',null,tr('reviseStage')),
          h('div',{className:'fs-col'},note(tr('reviseHint')),unattendedRun && note(tr('unattendedRevision')),
            row(field('reviseRole',role.id,id=>change({id,mode:'local'}),choices.map(r=>[r.id,r.id+' · '+r.name+' · v'+r.version])),
              field('reviseMode',method,mode=>change({mode,token:pick?.token}),[...(fields.length?[['local',tr('reviseLocal')]]:[]),['model',tr('reviseModel')]])),
            field('reviseField',shotId?current.token:pick?.token,token=>change({token}),[...(local?[]:[['',tr('reviseAll')]]),...shots.map(id=>['shot/'+id,id+' · '+tr('reviseShot')]),...fields.map(x=>[x.token,[x.label,x.field,x.value.slice(0,28)].join(' · ')])]),
            list(pick?.referencedShots).length>0 && note(tr('reviseReferences')+' · '+pick.referencedShots.join('、')),
            pick && h('div',null,note(tr('revisePrior')),h(Pre,{value:pick.value})),
            h(Field,{label:tr(label)},h('textarea',{'aria-label':tr(label),className:'fs-input',rows:5,maxLength:local?4000:1000,
              value,disabled:!!pending,onChange:e=>change({token:shotId?current.token:pick?.token,text:e.target.value})})),
            !local && overLimit && note(tr('reviseFull')),
            button(local?'reviseSave':'reviseRun',submit,!job.updatedAt || !value.trim() || (local?value===pick.value:overLimit),true)))
      }
      const resumeJob=()=>canResume && request('resume',runId,capped?{options:{maxRequests:increase}}:{})
      const stop=resume && (summary(job.stopReason) || summary(job.error) || summary(list(job.progress).find(p=>['failed','blocked'].includes(p.status) && p.detail)?.detail) || (!audit?.reason && tr('run.'+job.status)))
      const usageLine=u=>[`${tr('autoRequests')} ${u?.requests??'—'}`,`Tokens ${u?.missingTokenReports>0 && u.missingTokenReports===u.requests?'—':u?.observedTokens??'—'}`,
        (u?.observedInputTokens!=null || u?.observedOutputTokens!=null) && `${tr('autoTokenSplit')} ${u.observedInputTokens??'—'} / ${u.observedOutputTokens??'—'}`,
        u?.missingTokenReports>0 && tr('autoMissingUsage')+' '+u.missingTokenReports,
        u?.outputLimitExceeded>0 && tr('autoOverLimit')+' '+u.outputLimitExceeded,u?.observedCostUsd!=null && `USD ${u.observedCostUsd}`,u?.failed>0 && `${tr('autoFailures')} ${u.failed}`].filter(Boolean).join(' · ')
      const maxField=(label,value,onChange)=>h(Field,{label:tr(label)},h('input',{className:'fs-input',type:'text',inputMode:'numeric','aria-label':tr(label),value:value??'',disabled:!!pending || state.busy,placeholder:label==='autoMaxRequests'?tr('autoUnlimited'):label==='unattendedMaxRequests'?'105':undefined,onChange:e=>onChange(e.target.value)}))
      const settings=o=>[o.vendor,o.modality,o.aspect_ratio,tr(o.audioMode),tr(o.mode)].filter(Boolean).join(' · ')
      return h('section',{className:'fs-item fs-col','aria-label':tr('autoTitle')},
        h('strong',null,tr('autoTitle')),
        methodCatalog && h('details',{onToggle:e=>setCatalogOpen(e.currentTarget.open)},
          h('summary',null,tr('methodLibrary')+' · '+methodCatalog.methods.length),
          catalogOpen && h('div',{className:'fs-col'},
            note(tr('methodGuide')),
            row(field('methodStage',methodStage,setMethodStage,stages),field('methodSearch',methodQuery,setMethodQuery)),
            !matches.length && note(tr('methodNoResults')),
            matches.map(card=>{
              const src=methodCatalog.sources[card.repo]
              return h('details',{className:'fs-item',key:card.id},
                h('summary',null,card.symptom),
                note([card.kind==='engineering'?tr('methodEngineering'):null,...card.tags,card.evidence].filter(Boolean).join(' · ')),h('p',null,card.mechanism),
                h('strong',null,tr('methodCheck')),h('p',null,card.check),
                note([src.repo+'@'+src.revision.slice(0,10),card.path,card.loc].join(' · ')))
            }))),
        !job && field('approvalMode',mode,v=>patch({formalMode:v==='formal',...(v!=='formal' && {options:{...options,approvalMode:v}})}),['automatic','unattended','checkpoints','formal'].map(v=>[v,tr(v)])),
        !job && mode==='formal' && row(note(tr('formalHint')),button('goCrew',openCrew,!openCrew)),
        !job && mode!=='formal' && h('div',{className:'fs-col'},
          note(tr(unattended?'unattendedHint':mode==='checkpoints'?'checkpointHint':'automaticHint')),
          unattended && note(tr('unattendedScope')),
          h('details',null,
            h('summary',null,tr('eventSheet')+(eventSheet.trim()?' · '+tr('eventEntered'):'')),
            note(tr('eventHint')),
            h('textarea',{className:'fs-input',rows:4,maxLength:16000,disabled:!!pending,'aria-label':tr('eventSheet'),
              value:eventSheet,placeholder:tr('eventExample'),onChange:e=>setEventSheet(e.target.value)})),
          !linked && field('storyMode',options.storyMode||'auto',v=>patch({options:{...options,storyMode:v}}),
            ['auto','original','faithful','direct'].map(v=>[v,tr('storyMode.'+v)])),
          !linked && mode!=='checkpoints' && options.storyMode==='direct' && field('eventTiming',options.eventTiming||'fixed',v=>patch({options:{...options,eventTiming:v}}),
            [['fixed',tr('fixedEvents')],['flexible',tr('flexibleEvents')]]),
          !linked && options.storyMode==='original' && h('details',null,
            h('summary',null,tr('creativeBrief')),
            h('div',{className:'fs-col'},
              ...['goal','onScreen','offScreen','audience'].map(k=>field(k==='goal'?'creativeGoal':k,brief[k],v=>setBrief({...brief,[k]:v}))),
              h(Field,{label:tr('lockedLines')},h('textarea',{className:'fs-input',rows:3,maxLength:1500,disabled:!!pending,
                'aria-label':tr('lockedLines'),value:brief.lines||'',onChange:e=>setBrief({...brief,lines:e.target.value})})),
              row(...['max_a_tier_characters','max_core_scenes','max_core_props'].map(k=>field(k,brief[k],v=>setBrief({...brief,[k]:v})))))),
          !linked && options.storyMode==='faithful' && field('adaptationBrief',state.adaptationBrief||'',v=>patch({adaptationBrief:v})),
          !linked && note(tr(options.storyMode==='direct'?'directHint':options.storyMode==='original'?'originalHint':options.storyMode==='faithful'?'faithfulHint':'autoStoryHint')),
          !linked && field('targetSec',options.targetSec,v=>patch({options:{...options,targetSec:v}})),
          field('autoModel',selected,v=>patch({autoWriter:v}),[...modelOptions,['__other__',tr('autoCustom')]]),
          (custom || !selected) && row(field('autoProvider',state.autoProvider,v=>patch({autoWriter:'__other__',autoProvider:v})),field('autoModelId',state.autoModel,v=>patch({autoWriter:'__other__',autoModel:v}))),
          !validModel && note(tr('autoNoModel')),
          row(maxField(unattended?'unattendedMaxRequests':'autoMaxRequests',options.maxRequests,value=>patch({options:{...options,maxRequests:value}})),
            field('autoPasses',String(options.maxRepairPasses??4),value=>patch({options:{...options,maxRepairPasses:Number(value)}}),[0,1,2,3,4].map(n=>[String(n),String(n)]))),
          !limits && h('p',{role:'alert',className:'fs-warn'},tr('autoBadLimits')),
          note(tr(unattended?'unattendedBudget':'autoLimitHint')),
          unattended && h('p',{className:'fs-warn'},tr('unattendedResume')),
          note(settings(linked ? projectOpts.display : options)),
          note(tr('autoBoundary')),
          row(button('autoSource',()=>start(false),buttonsDisabled || !state.text.trim() || state.text.length>150000 || !!state.projectId && !linked,true),
            project && sourceText && button('autoProject',()=>start(true),buttonsDisabled || sourceText.length>150000,!state.text.trim()),project && sourceText && note(`${project.name} · ${settings(projectOpts.display)}`))),
        job && h('div',{className:'fs-col'},
          row(h('strong',null,tr('autoRun')),h('code',null,runId),job.status && h(Badge,{tone:running?'neutral':job.status==='draft' && (!unattendedRun || verified)?'ok':'warn'},tr('run.'+job.status))),
          note([selectionKey(job.selection),job.approvalMode && tr(job.approvalMode)].filter(Boolean).join(' · ')),note(tr('autoActive')),
          job.summary?.audience?.length>0 && h('details',null,h('summary',null,tr('audienceEvidence')),
            job.summary.audience.map(item=>note(item.term+' · '+tr('spokenMatch')+' '+(item.spoken.join(', ')||'—')+
              ' · '+tr('promptMatch')+' '+(item.prompt.join(', ')||'—')))),
          delivery && h('div',{className:'fs-item fs-col',role:'status'},
            row(h('strong',null,tr('finalText')),h(Badge,{tone:delivery.ready?'ok':'warn'},tr('delivery.'+delivery.status))),
            note([tr('sectionsMissing')+' '+delivery.missingSections.length,tr('unreadable')+' '+delivery.unreadable,
              tr('channelPending')+' '+delivery.checks.channel.warnings].join(' · ')),
            h('details',null,h('summary',null,'SHA-256 · '+delivery.inputSha256.slice(0,12)),h(Pre,{value:delivery}))),
          unattendedRun && h('div',{className:'fs-item fs-col',role:'status'},
            row(h(Badge,{tone:verified?'ok':running?'neutral':'warn'},tr('unattended.'+phase)),
              note(tr('unattendedRestarts')+' '+(audit?.restarts??'—')+' / 2')),
            audit?.reason && summary(audit.reason)!==stop && h('div',{className:'fs-warn'},summary(audit.reason)),
            json && note([tr('jsonFailure')+' #'+json.number,json.label,tr(json.complete?'jsonComplete':'jsonUnknown'),
              json.position!=null && tr('jsonOffset')+' '+json.position,json.costUsd==null?tr('costMissing'):'USD '+json.costUsd].filter(Boolean).join(' · ')),
            audit?.uncertain && h('div',{className:'fs-warn'},tr('settlementHint')),
            note(tr('unattendedScope')),
            (running || resume) && note(tr('unattendedResume'))),
          storyResult && note([tr('storyMode.'+storyResult.mode),'Gate 0 '+tr(storyResult.gate0?'storyPass':'storyPending'),
            tr('storyBeats')+' '+(storyResult.beats??'—'),tr('storyRevisions')+' '+storyResult.storyRevisions+' / '+storyResult.scriptRevisions].join(' · ')),
          job.summary && note([
            job.summary.first_blocker && tr('autoFirstBlock')+' '+job.summary.first_blocker,
            job.summary.skipped_roles?.length>0 && tr('autoSkipped')+' '+job.summary.skipped_roles.join(', '),
            job.summary.fallback_clips>0 && tr('autoFallback')+' '+job.summary.fallback_clips,
            job.summary.dialogue_coverage!=null && tr('autoMatched')+' '+job.summary.dialogue_coverage+'%',
            job.summary.event_assignments!=null && tr('autoAssigned')+' '+job.summary.event_assignments+'/'+(job.coverage?.events?.total??'—'),
            tr('autoReviewed')+' '+(job.summary.reviewed_clips??0)+'/'+(job.summary.clips??0),
            tr('autoCopyable')+' '+(job.summary.copyable_clips??0),tr('autoUnapproved')
          ].filter(Boolean).join(' · ')),
          job.summary?.eventProof && note([
            tr('eventLocated')+' '+job.summary.eventProof.located+'/'+job.summary.eventProof.total,
            tr('eventScope.'+job.summary.eventProof.scope),
            tr('eventBlocked')+' '+job.summary.eventProof.blocked,
            tr('eventReview')+' '+job.summary.eventProof.review
          ].join(' · ')),
          job.limits && note(`${tr('autoRequests')} ${job.usage?.requests??0} / ${cap || (unattendedRun?'—':tr('autoUnlimited'))} · ${tr('autoPasses')} ${job.limits.maxRepairPasses??4}`),
          job.timing && h('div',{className:job.timing.deltaSec>0 || job.timing.riskCount>0?'fs-warn':''},[
            tr('autoTiming')+' '+job.timing.totalSec+' / '+(job.timing.targetSec || '—'),
            job.timing.deltaSec!=null && tr('autoTimingDelta')+' '+(job.timing.deltaSec>0?'+':'')+job.timing.deltaSec+'s',
            tr('autoSpeechRisk')+' '+(job.timing.speechRisks??'—')
          ].filter(Boolean).join(' · ')),
          stop && h('div',{className:'fs-warn',role:'status'},tr('autoStop')+': '+stop),
          capped && (job.usage.requests>=1000 ? note(tr('autoCeiling')) : maxField('autoRaise',raise,setRaise)),
          capped && raise && !canResume && !error && note(tr('autoRaiseInvalid')),
          job.revision && row(note(job.revision.roleId+' · '+tr('reviseCost')+' '+job.revision.priorRequests),
            !running && button('reviseParent',()=>request('status',job.revision.parentRunId))),
          !running && revision && h('details',null,h('summary',null,tr('reviseDiff')),
            note([revision.roleId,revision.label||list(revision.shotIds).join('、'),revision.field].filter(Boolean).join(' · ')),
            revision.previous && h('div',null,note(tr('revisePrior')),h(Pre,{value:revision.previous})),
            revision.mode==='model' && h('div',null,note(tr('reviseInstruction')),h(Pre,{value:revision.instruction})),
            revisedField && h('div',null,note(tr('reviseAfter')),h(Pre,{value:revisedField})),
            note(tr('reviseAffected')+' '+list(revision.invalidated).join(' · '))),
          !running && !audit?.uncertain && job.reviewRevision && h('div',{className:'fs-item'},
            note(job.reviewRevision.roleId+' · '+job.reviewRevision.shotIds.join('、')),
            h(Pre,{value:job.reviewRevision.instruction}),
            button('reviseTicket',()=>request('revise',newRunId(),job.reviewRevision),!idle || capped)),
          !running && localPending && note(tr('reviseWait')),
          job.status==='paused' && !localPending && !unattendedRun && note(tr('checkpointHint')),resume && note(tr('autoBoundary')),
          row(button('autoCheck',()=>request('status',runId)),resume && button(localPending?'reviseReview':'autoResume',resumeJob,!canResume,true),
            running && button('autoCancel',()=>request('cancel',runId)),
            !running && (job.status || error) && button('autoNew',()=>{
              if(unattended)patch({options:{...options,approvalMode:'automatic'}})
              setJob(null);setEdit({});setBrief({});setEventSheet('');setError('');setLookup('')
            })),
          list(job.progress).length>0 && h('div',null,h('strong',null,tr('autoProgress')),list(job.progress).map((item,i)=>h('div',{className:'fs-row',key:i},
            [item.id,item.name].filter(Boolean).join(' · '),h(Badge,null,item.status),item.detail && note(summary(item.detail))))),
          running && job.recovery?.openUntil>Date.now() && note(tr('autoCooldown')),
          list(job.scenes).length>0 && h('details',null,h('summary',null,tr('autoScenes')),list(job.scenes).map(scene=>h('p',{key:scene.scene},[scene.scene,...['04','05','06','10','11','12'].map(k=>`${k}: ${scene.done?.[k]||0}/${scene.total}`),!running && `${tr('autoGrade')} ${scene.readyForReview} / ${scene.needsWork}`].filter(Boolean).join(' · ')))),
          job.quality && note(`${tr('autoCompare')}：${job.quality.fixed} / ${job.quality.regressed} / ${job.quality.net}`),
          job.retainedPrevious && h('div',{className:'fs-warn'},tr('autoProtected')),
          list(job.checkpointSummary).length>0 && h('div',null,h('strong',null,tr('autoSaved')),list(job.checkpointSummary).map(c=>h('p',{key:c.role_id},`${c.role_id} · ${c.completed??0} / ${c.total??'—'}`))),
          job.usage!=null && h('details',null,h('summary',null,`${tr('autoUsage')} · ${usageLine(job.usage)}`),
            Object.entries(job.usage.byRole||{}).sort(([a],[b])=>a.localeCompare(b)).map(([id,u])=>h('div',{key:id,className:'fs-item'},
              h('strong',null,[id,list(job.progress).find(p=>p.id===id)?.name].filter(Boolean).join(' · ')),
              ...['generation','review'].map(phase=>h('p',{key:phase},`${tr('autoPhase.'+phase)} · ${usageLine(u?.[phase])}`)))),
            h('details',null,h('summary',null,tr('autoRaw')),h(Pre,{value:job.usage}))),
          list(lineage?.failures).length>0 && h('details',null,h('summary',null,tr('traceProblems')+' · '+lineage.failures.length),
            lineage.failures.map((f,i)=>h('p',{key:i},[f.owner,f.id,f.field,f.code,f.evidence].filter(Boolean).map(summary).join(' · ')))),
          list(job.issues).length>0 && h('details',null,h('summary',null,`${tr('autoIssues')} · ${job.issueCount??job.issues.length}${job.issueCount>job.issues.length?' · '+tr('autoPartial')+' '+job.issues.length:''}`),job.issues.map((item,i)=>h('p',{key:i},summary(item)))),
          job.detailsLoaded && h('div',{className:'fs-col'},
            revisions(),
            story?.character_bios?.length>0 && h("details",null,h("summary",null,t("storyDev.bios")+" · "+story.character_bios.length),h(Pre,{value:bioText(story.character_bios,t)})),
            story && row(button('autoStory',()=>exportData('story','# '+story.title+'\n\n'+story.body,true)),
              bible && button('autoBible',()=>exportData('story-bible',bible))),
            row(screenplay && button('autoScript',()=>exportData('screenplay',screenplay.data,true)),
              craft && button('autoCraft',()=>exportData('craft-review',craft.data,true)),
              board && button('autoBoard',()=>exportData('storyboard',board.data,true)),
              images && button('autoImages',()=>exportData('keyframes',images.data,true)),button('autoZip',exportZip)),
            (independent || originalDraft) && row(
              independent && button('unattendedReview',()=>exportData('independent-review',independent)),
              originalDraft && button('unattendedOriginal',()=>exportData('pre-audit',originalDraft.data,true))),
            downloadError && h('p',{role:'alert',className:'fs-warn'},t('prepare.downloadError')),
            reading && fileCheck?.layers && h('details',null,
              h('summary',null,tr('readingAudit')+' · '+tr('readingText')+readingState(fileCheck.layers.text)+' · '+tr('readingChannel')+readingState(fileCheck.layers.channel)),
              note(tr('readingCompile')+readingState(fileCheck.layers.compilation)+' · '+tr('readingMaterials')+readingState(fileCheck.layers.materials)+' · '+tr('readingProvider')+readingState(fileCheck.layers.provider)),
              [...list(fileCheck.failures),...list(fileCheck.warnings)].map((message,i)=>h('p',{key:i},message))),
            reading && row(button('autoReading',()=>exportData('全量包-阅读版',reading.data,true),false,true)),
            row(job.markdown && button(isPreview?'autoPreview':'autoMarkdown',()=>exportData(isPreview?'preview':'prompts',job.markdown,true),false,!isPreview),button('autoAll',()=>exportData('run',job))),
            !job.markdown && note(tr('autoMissing')),
            methods.length>0 && h('details',null,h('summary',null,tr('autoMethods')+' · '+methods.length),
              note(tr('autoMethodHint')),methods.map(({id,edition,card,planning,diagnosis,open})=>
                h('div',{className:'fs-item fs-col',key:edition+id},
                  h('strong',null,card?.symptom||id),
                  list(open).length>0 && note(tr('autoMethodOpen')+' · '+open.join(' / ')),
                  card && h('div',null,card.mechanism,' ',card.check),
                  note([tr('autoMethodPlan')+' '+planning,tr('autoMethodFix')+' '+diagnosis,card?.source?.repo,card?.loc].filter(Boolean).join(' · '))))),
            list(job.artifacts).length>0 && h('details',null,h('summary',null,`${tr('autoArtifacts')} · ${job.artifacts.length}`),job.artifacts.map((a,i)=>h('div',{key:i,className:'fs-row'},
              [a.id,a.name].filter(Boolean).join(' · '),button('autoDownload',()=>typeof a.data==='string'?exportData(a.name,a.data,true):exportData(`${a.id}-${a.name}`,a)))))),
        ),
        pending && pending!=='status' && h(Spinner),
        persistError && note(tr('autoStorage')),
        error && h('p',{role:'alert',className:'fs-warn'},error),
        note(tr((job?unattendedRun:unattended)?'unattendedKeepId':'autoKeepId')),
        !running && h('details',null,h('summary',null,tr('autoHistory')),field('autoRun',lookup,setLookup),
          button('autoCheck',()=>request('status',lookup.trim()),!validAutoId(lookup.trim())),
          ids.filter(id=>id!==runId).map(id=>h('div',{key:id,className:'fs-row'},h('code',null,id),button('autoCheck',()=>request('status',id))))))
    }
    function PlanningDesk({studio, state, setState, standalone, close, openCrew}) {
      const {t,project,modelCatalog,modelSettings,notify}=studio
      const tr=key=>t(`planning.${key}`)
      const {step,options,result,confirmed,busy,dirty,edits,selected}=state
      const patch=values=>setState(prev=>({...prev,...values}))
      const [vendors,setVendors]=useState([])
      const [history,setHistory]=useState([])
      const [catalogError,setCatalogError]=useState('')
      const top=useRef(null)
      const output=result?.source
      const sourceText=latestScreenplay(project)?.body || projectStory(project)
      const models=allModelOptions(modelCatalog)
      const writer=models.find(m=>m.key===(state.writer || selectionKey(modelSettings.shots || modelCatalog?.default))) || models[0]
      const list=v=>Array.isArray(v)?v:[]
      const clips=list(result?.clips)
      const profile=vendors.find(v=>v.id===options.vendor)
      const clipModes=list(profile?.modes)
      const execution=list(result?.execution).filter(r=>r && typeof r==='object')
      const handoffs=list(result?.handoffs).filter(r=>r && typeof r==='object')
      const needsSpatial=c=>c.spatial?.blocked===true || (c.spatial?.required && !c.spatial.lock)
      const blockedSelection=clips.some(c=>selected.includes(c.id) && needsSpatial(c))
      const pendingLocks=Object.keys(state.lockDrafts || {}).length>0
      const linked=!!state.projectId && state.projectId===project?.project_id && state.text===sourceText
      const referenced=new Set(clips.flatMap(c=>list(c.bindings).map(b=>b?.id)).filter(Boolean))
      const sourceLines=useMemo(()=>state.text.split(/\r?\n/u),[state.text])
      const unresolved=list(output?.issues).filter(i=>i.severity==='error' && /备选|编辑标记/u.test(i.message))
      const loadHistory=()=>{try { setHistory(planningHistory()) } catch { patch({error:tr('storage')}) }}
      useEffect(()=>{
        let stopped=false
        apiStoryboardBootstrap().then(data=>{
          if(stopped) return
          const catalog=list(data?.rules?.vendors)
          setVendors(catalog)
          setState(prev=>{
            // Only reconcile new drafts; never silently rebind saved work.
            if(!catalog.length || prev.result || prev.busy || prev.text || Object.keys(prev.edits).length) return prev
            const vendor=catalog.find(v=>v.id===prev.options.vendor) || catalog.find(v=>v.id==='seedance25@vercel-gateway')
            if(!vendor || (vendor.id===prev.options.vendor && vendor.modes?.includes(prev.options.modality))) return prev
            return {...prev,options:{...prev.options,vendor:vendor.id,modality:planningMode(vendor)}}
          })
        }).catch(err=>{if(!stopped) setCatalogError(err.message)})
        return ()=>{stopped=true}
      },[])
      useEffect(()=>{
        if(step==='history') loadHistory()
        top.current?.scrollIntoView?.({block:'start'})
        top.current?.focus?.({preventScroll:true})
      },[step,state.locate])
      const go=(key,locate='')=>patch({step:key,locate,error:''})
      const resetInputs=fields=>patch({...fields,...(fields.text!==undefined && {projectId:fields.projectId,options:{...(fields.options || options),voiceProfiles:{},dialogueChanges:{}}}),result:null,edits:{},lockDrafts:{},confirmed:false,error:'',dirty:false,selected:[],locate:'',name:'',correction:undefined,created:null})
      const configure=fields=>patch({explicit:{...state.explicit,...Object.fromEntries(Object.keys(fields).map(k=>[k,true]))},options:{...options,...fields,...((fields.locks?.dialogue || fields.allowTrim===false || fields.mode) && {dialogueChanges:{}})},edits:{},lockDrafts:{},dirty:true,configDirty:true,selected:[],error:'',locate:''})
      const validSource=state.text.trim() && state.text.length<=150000 && state.pack.length<=400000
      const run=async (next,polish=false,correction,spatial=false)=>{
        if(busy || !validSource || pendingLocks || (polish && (spatial || blockedSelection)) || ((polish || spatial) && (!writer?.selection || dirty || !confirmed || !selected.length || selected.length>4))) return
        if(state.projectId && !linked) return patch({error:tr('staleProject')})
        patch({busy:true,error:''})
        try {
          const draft=correction!==undefined?{...state,text:correction,projectId:undefined,edits:{}}:state
          const plan=await postStoryboard('/production/plan',planningPayload(draft,polish || spatial ? writer.selection : null,spatial))
          if(!plan?.source || !Array.isArray(plan.clips) || !Array.isArray(plan.issues)) throw new Error(t('prepare.badResult'))
          const kept={...draft.edits}
          if(polish) for(const clip of plan.clips) {
            if(selected.includes(clip.id) && clip.polished && clip.prompt) kept[clip.id]={...kept[clip.id],prompt:clip.prompt,sourceHash:clip.sourceHash,reviewHash:clip.reviewHash}
          }
          patch({text:draft.text,projectId:draft.projectId,correction:undefined,result:plan,step:next,edits:kept,dirty:false,configDirty:false,locate:'',selected:[],name:state.name || plan.source.title || ''})
        } catch(err) { patch({error:err.message}) } finally { patch({busy:false}) }
      }
      const loadFile=async (e,key)=>{
        const file=e.target.files?.[0]
        e.target.value=''
        if(!file || busy) return
        patch({busy:true,error:''})
        try {
          const limit=key==='pack'?400000:150000
          const text=await readPlanningFile(file,limit,tr('invalid'))
          resetInputs({[key]:text,...(key==='text' && {options:{...options,title:file.name.replace(/\.[^.]+$/u,'')}})})
        } catch(err) {patch({error:err.message})} finally {patch({busy:false})}
      }
      const save=removeStamp=>{
        try {
          const prev=planningHistory()
          const rows=removeStamp ? prev.filter(r=>r.stamp!==removeStamp) : [{...planningPayload(state),text:state.correction??state.text,pack:state.pack,stamp:Date.now(),name:state.name || state.text.trim().slice(0,36)},...prev]
          localStorage.setItem(PLAN_DRAFT_KEY,JSON.stringify(rows))
          setHistory(rows)
          if(!removeStamp) notify('ok',tr('saved'))
        } catch {patch({error:tr('storage')})}
      }
      const editClip=(clip,values)=>{
        const next={...edits}
        if(values) next[clip.id]={...next[clip.id],...values,sourceHash:clip.sourceHash,reviewHash:undefined}
        else delete next[clip.id]
        const lockDrafts={...state.lockDrafts}
        if(!values || values.spatialLock) delete lockDrafts[clip.id]
        patch({edits:next,lockDrafts,dirty:true,error:''})
      }
      const applyLock=(clip,raw)=>{
        try {
          const spatialLock=JSON.parse(raw)
          if(!spatialLock || typeof spatialLock!=='object' || Array.isArray(spatialLock)) throw new Error()
          editClip(clip,{spatialLock})
        } catch {patch({error:`${clip.id} · ${tr('invalidLock')}`})}
      }
      const script=['screenplay','composite'].includes(output?.type) && typeof result?.screenplay==='string' ? result.screenplay.trim() : ''
      const create=async ()=>{
        if(!confirmed || dirty || busy || state.created || !state.name?.trim()) return
        patch({busy:true,error:''})
        let id
        try {
          const name=state.name.trim()
          const created=await apiCall('film_create_project',{}, {name,brief:script?'':state.text})
          id=created?.project_id
          if(!id) throw new Error(t('prepare.badResult'))
          patch({created:id})
          if(script) await apiCall('film_update_screenplay',{project_id:id},{title:name,body:script,author:'quickstart'})
          studio.chooseProject(id)
          await studio.refresh({silent:true})
          notify('ok',t('quick.created'))
          studio.goTab(script?'screenplay':'projects')
        } catch(err) {
          if(id) studio.chooseProject(id)
          patch({error:(id?tr('partial')+' ':'')+err.message})
        } finally {patch({busy:false})}
      }
      const download=kind=>{
        const name=(state.name || 'production').replace(/[\\/:*?"<>|\u0000-\u001f]/gu,'_').slice(0,90)
        const md=kind==='md'
        if(!downloadText(`${name}.DRAFT.${kind}`,md?result.markdown:JSON.stringify(result,null,2),md?'text/markdown;charset=utf-8':'application/json')) patch({error:t('prepare.downloadError')})
      }
      const button=(label,fn,disabled=false,primary=false)=>h(Btn,{onClick:fn,disabled:!!(busy || disabled),variant:primary?'primary':undefined},label)
      const row=(...children)=>h('div',{className:'fs-row'},...children)
      const note=text=>h('p',{className:'fs-muted'},text)
      const details=(label,value)=>value!=null && h('details',null,h('summary',null,label),h(Pre,{value}))
      const chooser=(key,value,items,onChange)=>h(Field,{label:tr(key)},h('select',{className:'fs-select','aria-label':tr(key),disabled:busy,value,onChange:e=>onChange(e.target.value)},items.map(([id,name])=>h('option',{value:id,key:id},name))))
      const choice=(key,items)=>chooser(key,options[key],items.map(id=>[id,tr(id)]),v=>configure({[key]:v}))
      const check=(label,checked,onChange,disabled=false)=>h('label',{className:'fs-row'},h('input',{type:'checkbox',checked:!!checked,disabled:busy || disabled,onChange:e=>onChange(e.target.checked)}),label)
      const input=(key,label)=>h('div',{className:'fs-col'},h(Field,{label:tr(label),hint:`${state[key].length} / ${key==='text'?150000:400000}`},
        h('textarea',{className:'fs-textarea',rows:key==='text'?10:4,disabled:busy,'aria-label':tr(label),value:state[key],onChange:e=>resetInputs({[key]:e.target.value,created:null})})),
        h(Field,{label:tr('import')},h('input',{type:'file',disabled:busy,accept:planningFileTypes,onChange:e=>loadFile(e,key)})))
      const editNumber=(key,value,change)=>h(Field,{label:tr(key)},h('input',{className:'fs-input',type:'number',min:1,step:1,disabled:busy,'aria-label':tr(key),value:value??'',onChange:e=>change(e.target.value)}))
      const spatialControl=(clip,key,label=key)=>h(Field,{label:tr(label)},h('input',{className:'fs-input',type:'text',maxLength:300,disabled:busy || clip.spatial.origin==='approved',
        'aria-label':`${tr(label)} ${clip.id}`,value:edits[clip.id]?.[key]??clip.spatial[key]??'',onChange:e=>editClip(clip,{[key]:e.target.value})}))
      const cardList=(items,render)=>list(items).length?items.map((item,i)=>h('div',{className:'fs-item',key:i},render(item,i))):note(tr('empty'))
      const executionLog=()=>h('section',{className:'fs-col'},h('h3',null,tr('execution')),note(tr('executionHint')),
        execution.length ? cardList(execution,r=>{
          const status=['local','not_run','blocked','partial','reviewed'].includes(r.status)?r.status:'unverified'
          return h('div',null,row(h('strong',null,[r.id,r.name].filter(Boolean).join(' · ')),h(Badge,{tone:status==='blocked'?'error':'neutral'},status==='unverified'?tr(status):tr(`status.${status}`))),
            typeof r.detail==='string' ? note(r.detail) : details(tr('details'),r.detail))
        }) : note(tr('noExecution')))
      const projectLog=()=>state.projectId && h('section',{className:'fs-col'},h('h3',null,tr('handoffs')),
        !linked?note(tr('staleProject')):h('div',null,
          note(tr('handoffHint')),handoffs.length ? cardList(handoffs,r=>h('div',null,
            row(h('strong',null,[r.id,r.name].filter(Boolean).join(' · ')),h(Badge,{tone:r.current===true?'ok':'neutral'},r.status || tr('unverified')),r.current===false && note(tr('notCurrent'))),
            typeof r.detail==='string'?note(r.detail):details(tr('details'),r.detail))) : note(tr('noExecution')),
          button(tr('goCrew'),openCrew,!openCrew),button(tr('checkProject'),()=>run(step),dirty || pendingLocks)))
      const spatialEditor=clip=>{
        const proposed=clip.spatialProposal
        const draft=state.lockDrafts?.[clip.id]
        const initial=edits[clip.id]?.spatialLock || clip.spatial?.lock
        const approved=clip.spatial?.origin==='approved'
        const needsRepair=list(clip.spatialProposalIssues).length>0
        return h('div',{className:'fs-col'},
          clip.spatial && h('details',null,h('summary',null,tr('slate')),
            h('pre',{className:'fs-code',style:{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}},clip.spatial.slate || tr('unverified')),
            note(tr('slateHelp')),details(tr('optics'),initial?.optics)),
          ...list(clip.spatialProposalIssues).map(msg=>h('p',{className:'fs-warn'},msg)),
          approved && note(tr('approvedLock')),
          proposed && h('details',null,h('summary',null,tr('proposal')),h(Pre,{value:proposed}),note(tr('lockHint')),
            needsRepair && note(tr('repairProposal')),
            button(tr('applyProposal'),()=>applyLock(clip,JSON.stringify(proposed)),draft!=null || approved || needsRepair || !!edits[clip.id]?.spatialLock && dirty)),
          !approved && h('details',null,h('summary',null,tr('manualLock')),note(tr('lockHint')),note(tr('slateHelp')),
            proposed && button(tr('copyProposal'),()=>patch({lockDrafts:{...state.lockDrafts,[clip.id]:JSON.stringify(proposed,null,2)}}),draft!=null),
            h('textarea',{className:'fs-textarea fs-code',rows:6,maxLength:24000,disabled:busy,'aria-label':`${tr('manualLock')} ${clip.id}`,
              value:draft??(initial?JSON.stringify(initial,null,2):''),onChange:e=>patch({lockDrafts:{...state.lockDrafts,[clip.id]:e.target.value},error:''})}),
            row(button(tr('applyLock'),()=>applyLock(clip,draft),draft==null),button(tr('cancelLock'),()=>{
              const lockDrafts={...state.lockDrafts};delete lockDrafts[clip.id];patch({lockDrafts,error:''})
            },draft==null))))
      }
      const evidence=item=>item.line && details(`L${item.line}`,sourceLines[Number(item.line)-1])
      const ledgers=key=>h('div',{className:'fs-col'},h('strong',null,tr(key)),cardList(list(output[key]).filter(v=>!state.locate || v.id===state.locate),item=>h('div',null,
        h('strong',null,[item.id,item.speaker,item.mode,item.eventId].filter(Boolean).join(' · ')),h('p',null,item.text),item.direction && note(item.direction),evidence(item))))
      const inspect=(audit,original=false)=>{
        if(!audit) return null
        const cv=audit.coverage || {}
        return h('section',{className:'fs-col'},h('h3',null,tr(original?'old':'current')),
          row(h(Badge,{tone:list(audit.issues).some(i=>i.severity==='error')?'error':'neutral'},audit.status || `${list(audit.issues).length}`),`${tr('time')}: ${audit.totalSec??'—'}`),
          ...['dialogues','events'].map(key=>{
            const coverage=cv[key] || (key==='dialogues'?cv:null)
            return coverage?.total!=null && h('div',{key},`${tr(key==='events'?'autoAssigned':key)}: ${coverage.covered??tr('unverified')}/${coverage.total}`,
              key==='events' && !coverage.verified && note(tr('autoNotVerified')), ...['missing','duplicates'].map(k=>list(coverage[k]).length>0 && note(`${tr(k)}: ${coverage[k].join('、')}`)))
          }),
          cardList(audit.issues,issue=>row(h(Badge,{tone:issue.severity==='error'?'error':'warn'},issue.severity),[issue.clipId,issue.dialogueId,issue.message].filter(Boolean).join(' · '),
            !original && clips.some(c=>c.id===issue.clipId) && button(tr('locate'),()=>go('clips',issue.clipId)),
            confirmed && !dirty && list(output.dialogues).some(d=>d.id===issue.dialogueId) && button(tr('dialogues'),()=>go('ledger',issue.dialogueId)))))
      }
      const stage=()=>{
        if(step==='history') return [note(tr('local')),cardList(history,d=>row(formatTime(d.stamp),d.name,
          button(tr('restore'),()=>setState({...newPlanningDraft(),text:d.text,pack:d.pack,projectId:d.projectId,options:{referenceStyle:'manual',durationBudget:'auto',aspect_ratio:'16:9',modality:planningMode(vendors.find(v=>v.id===d.options.vendor)),...d.options},edits:d.edits,name:d.name})),button(t('delete'),()=>save(d.stamp))))]
        if(step==='source') return [note(tr('affected')),row(sourceText && button(`${tr('script')} · ${project.name} · ${tr('checkProject')}`,()=>resetInputs({text:sourceText,projectId:project.project_id,options:{...options,title:project.name}})),standalone && button(tr('desk'),()=>resetInputs({text:standalone,options:{...options,title:''}}))),
          state.projectId && note(linked?tr('projectLinked'):tr('staleProject')),
          input('text','original'),h(Field,{label:tr('projectName')},h('input',{className:'fs-input',disabled:busy,value:options.title || '',onChange:e=>resetInputs({options:{...options,title:e.target.value}})})),
          h(AutoProduction,{studio,state,patch,sourceText,linked,models,openCrew}),
          input('pack','pack'),row(button(tr('plan'),()=>run('confirm'),!validSource),button(tr('clear'),()=>setState(newPlanningDraft())))]
        if(!output) return null
        if(step==='confirm') return [h('h3',null,`${output.title || ''} · ${output.type}`),
          row(...['dialogues','events','shots','characters','scenes','props'].map(key=>h(Badge,{key},`${tr(key)} · ${list(output[key]).length}`)),output.targetSec && `${output.targetSec}s`),
          details(tr('sections'),output.sections),details(tr('toneStyle'),output.toneStyle),details(tr('musicTimeline'),output.musicBrief),
          details(tr('assetSummary'),{characters:output.characters,scenes:output.scenes,props:output.props}),
          details(tr('evidence'),sourceLines.map((s,i)=>`${i+1}  ${s}`).join('\n')),
          list(output.issues).map((issue,i)=>h('div',{key:i,className:'fs-warn'},`L${issue.line} · ${issue.message}`,evidence(issue))),
          (unresolved.length>0 || state.correction!=null) && h('div',{className:'fs-col'},note(tr('fixSource')),
            ...unresolved.map(issue=>h(Field,{key:issue.line,label:`L${issue.line}`},h('textarea',{className:'fs-textarea',disabled:busy,rows:3,value:(state.correction??state.text).split(/\r?\n/u)[issue.line-1],onChange:e=>{
              const lines=(state.correction??state.text).split(/\r?\n/u)
              lines[issue.line-1]=e.target.value.replace(/[\r\n]+/gu,' ')
              patch({correction:lines.join('\n'),confirmed:false})
            }}))),button(tr('reparse'),()=>run('confirm',false,state.correction),!state.correction?.trim() || state.correction.length>150000,true)),
          check(tr('accepted'),confirmed,v=>patch({confirmed:v}),!!unresolved.length),result.originalAudit && h('details',null,h('summary',null,tr('old')),inspect(result.originalAudit,true)),
          projectLog(),h('details',null,h('summary',null,tr('execution')),executionLog())]
        if(step==='permissions') return [note(tr('affected')),catalogError && note(catalogError),h('div',{className:'fs-form-grid'},
          choice('mode',['faithful','director','timed','free']),chooser('vendor',options.vendor,[...(!profile?[[options.vendor,options.vendor]]:[]),...vendors.map(v=>[v.id,`${v.zh || v.en || v.id} · ${v.id}`])],vendor=>configure({vendor,modality:planningMode(vendors.find(v=>v.id===vendor))})),
          chooser('modality',options.modality || '',[['',tr('auto')],...(!options.modality || clipModes.includes(options.modality)?[]:[[options.modality,options.modality]]),...clipModes.map(m=>[m,m])],modality=>configure({modality})),
          chooser('aspect',options.aspect_ratio,['16:9','9:16'].map(a=>[a,a]),aspect_ratio=>configure({aspect_ratio})),
          chooser('referenceStyle',options.referenceStyle,[['manual',tr('manualRefs')],['native',tr('nativeRefs')]],referenceStyle=>configure({referenceStyle})),
          chooser('durationBudget',options.durationBudget,PLAN_BUDGETS.map(b=>[b,b==='auto'?tr('automaticPace'):b]),durationBudget=>configure({durationBudget})),
          ...['targetSec','maxSec'].map(k=>editNumber(k,options[k],v=>configure({[k]:v}))),choice('audioMode',['native_sync','silent_for_dubbing','post','mute']),choice('musicMode',['post','native','none'])),
          note(tr('budgetHint')),note(tr('preflight')),
          h('strong',null,tr('locks')),row(...PLAN_LOCKS.map(k=>check(tr(k),options.locks[k],v=>configure({locks:{...options.locks,[k]:v}})))),
          h('strong',null,tr('voices')),note(tr('voiceHint')),
          cardList(output.characters,actor=>row(...['timbre','accent'].map(field=>h(Field,{key:field,label:`${actor.name} · ${tr(field)}`},
            h('input',{className:'fs-input',disabled:busy,maxLength:120,value:options.voiceProfiles?.[actor.id]?.[field] || '',onChange:e=>configure({voiceProfiles:{...options.voiceProfiles,[actor.id]:{...options.voiceProfiles?.[actor.id],[field]:e.target.value}}})}))))),
          row(...['allowTrim','allowNewEvents','allowDubbing'].map(k=>{
            const locked=k==='allowTrim'?options.locks.dialogue:k==='allowNewEvents'?options.locks.events:false
            return check(tr(k),!locked && (options[k]??options.mode==='free'),v=>configure({[k]:v}),locked)
          })),!options.locks.dialogue && (options.allowTrim??options.mode==='free') && h('details',null,h('summary',null,tr('revise')),
            cardList(output.dialogues,d=>{
              const before=d.originalText || d.text, change=options.dialogueChanges?.[d.id]
              const update=value=>{
                const next={...options.dialogueChanges}
                if(value==null) delete next[d.id]
                else next[d.id]={before,speaker:d.speaker,after:before,confirmed:false,...change,...value}
                configure({dialogueChanges:next})
              }
              return h('div',null,note(`${d.id} · ${d.speaker}：${before}`),h('textarea',{className:'fs-textarea',disabled:busy,value:change?.after??before,onChange:e=>update({after:e.target.value,confirmed:false})}),
                change && row(check(tr('approveChange'),change.confirmed,v=>update({confirmed:v})),button(tr('reset'),()=>update(null))))
            }))]
        if(step==='ledger') return [details(tr('revise'),result.changes),ledgers('dialogues'),ledgers('events')]
        if(step==='master') return [details(tr('shots'),output.shots),cardList(result.master,item=>h('div',null,h('strong',null,`${item.id} · ${item.title || ''}`),h('p',null,item.action),details(tr('details'),item)))]
        if(step==='assets') return [note(tr('assetHint')),cardList(result.assets,a=>h('div',null,row(h('strong',null,[a.id,a.name,a.kind,a.parentId].filter(Boolean).join(' · ')),
          h(Badge,{tone:'neutral'},tr(a.required===true?'requiredAsset':a.required===false?'optionalAsset':referenced.has(a.id)?'boundAsset':'unverified'))),
          a.prompt && note(a.prompt),details(tr('details'),a))),
          ...['timeline','voices','musicTimeline','tracks'].map(k=>details(`${tr(k)} · ${list(result[k]).length}`,result[k]))]
        if(step==='clips') return [h('strong',null,`${options.vendor} · ${options.aspect_ratio} · ${clips.length} · ${result.totalSec}s`),note(tr('preflight')),
          chooser('writer',writer?.key || '',models.map(m=>[m.key,m.label]),writer=>patch({writer})),
          row(button(`${tr('spatialReview')} · ${selected.length}/4`,()=>run('clips',false,undefined,true),!writer?.selection || !selected.length || dirty || pendingLocks),
            button(`${tr('polish')} · ${selected.length}/4`,()=>run('clips',true),!writer?.selection || !selected.length || dirty || pendingLocks || blockedSelection),selected.join('、')),
          blockedSelection && note(tr('blockedSelection')),projectLog(),
          ...list(result.issues).filter(issue=>['polish_failed','spatial_failed'].includes(issue.code)).map(issue=>note(issue.message)),
          cardList(clips.filter(c=>!state.locate || c.id===state.locate),clip=>{
            const edit=edits[clip.id]
            return h('div',{className:'fs-col'},row(h('strong',null,`${clip.id} · ${clip.startSec}–${clip.endSec}s`),`${tr('min')} ${clip.minSec}s`,clip.polished && h(Badge,null,tr('polished'))),
              clip.spatial ? h('section',{className:'fs-col'},
                needsSpatial(clip) && h('div',{className:'fs-error'},tr('blockedSelection')),
                h('strong',null,tr('spatial')),note(`${tr('layout')}：${clip.spatial.layout || '—'}`),
                spatialControl(clip,'camera','cameraPosition'),note(`${tr('action')}：${clip.spatial.action || clip.action || '—'}`),
                spatialControl(clip,'transition'),note(`${tr('continuity')}：${clip.spatial.continuity || '—'}`),
                h('div',{className:'fs-warn'},`${tr('review')}：${clip.spatial.review || tr('unverified')}`),
                edit?.prompt!=null && (edit.camera!=null || edit.transition!=null) && note(tr('spatialConflict'))) : note(clip.action),
              spatialEditor(clip),clip.dialogue && h('p',null,[clip.speaker,clip.dialogue].filter(Boolean).join('：')),
              details(tr('bindings'),clip.bindings),details(tr('audioMode'),clip.audio),
              editNumber('duration',edit?.durationSec??clip.durationSec,v=>editClip(clip,{durationSec:Number(v)})),
              !dirty && clip.copy_prompt && h(Field,{label:tr('copyBound')},h('textarea',{className:'fs-textarea fs-code',rows:7,readOnly:true,onFocus:e=>e.target.select(),value:clip.copy_prompt})),
              h(Field,{label:tr('prompt')},h('textarea',{className:'fs-textarea fs-code',rows:7,disabled:busy,'aria-label':`${tr('prompt')} ${clip.id}`,value:edit?.prompt??clip.prompt??'',onChange:e=>editClip(clip,{prompt:e.target.value})})),
              row(check(tr('select'),selected.includes(clip.id),v=>patch({selected:v?[...selected,clip.id]:selected.filter(id=>id!==clip.id)}),!selected.includes(clip.id) && selected.length>=4),edit && button(tr('reset'),()=>editClip(clip,null)),dirty && button(tr('retry'),()=>run('clips'),pendingLocks)))
          })]
        if(step==='audit') return [inspect(result.originalAudit,true),inspect(result),projectLog(),executionLog(),note(tr('draft')),
          row(...['md','json'].map(kind=>button(`${tr('export')} · ${kind.toUpperCase()}`,()=>download(kind),dirty || (kind==='md' && !result.markdown)))),
          h('details',null,h('summary',null,tr('create')),note(tr(script?'asScript':'asBrief')),details(tr('details'),script || state.text),
            h(Field,{label:tr('projectName')},h('input',{className:'fs-input',disabled:busy,value:state.name || '',onChange:e=>patch({name:e.target.value})})),
            button(tr('create'),create,dirty || !state.name?.trim() || state.created))]
      }
      const index=PLAN_STAGES.indexOf(step)
      const canVisit=key=>!pendingLocks && (['source','history'].includes(key) || (output && (key==='confirm' || (confirmed && (!dirty || key==='permissions' || (key==='clips' && !state.configDirty))))))
      return h('div',{className:'fs-wrap'},h(Card,{title:tr('title'),subtitle:tr('intro'),actions:button(t('close'),close)},
        h('div',{className:'fs-col'},h('nav',{className:'fs-row','aria-label':tr('title')},...PLAN_STAGES.map((key,i)=>h('button',{type:'button',key,className:cx('fs-btn','sm',step===key && 'primary'),'aria-current':step===key?'step':undefined,disabled:busy || !canVisit(key),onClick:()=>go(key)},`${i+1} ${tr(key)}`))),
          row(button(tr('save'),()=>save(),!validSource || pendingLocks),busy && h(Spinner),pendingLocks && note(tr('lockPending')),dirty && note(tr('dirty')),dirty && button(tr('retry'),()=>run(step==='permissions'?'ledger':'audit'),!confirmed || pendingLocks,true)),
          state.error && h('div',{className:'fs-warn',role:'alert'},state.error),
          h('h2',{className:'fs-card-title',ref:top,tabIndex:-1},tr(step)),state.locate && button(`${tr('back')} · ${tr(step)}`,()=>go(step)),
          stage(),
          row(index>0 && button(tr('back'),()=>go(step==='history'?'source':PLAN_STAGES[index-1]),step!=='history' && !canVisit(PLAN_STAGES[index-1])),
            index>0 && index<7 && button(`${tr('next')} · ${tr(PLAN_STAGES[index+1])}`,()=>dirty?run(PLAN_STAGES[index+1]):go(PLAN_STAGES[index+1]),!confirmed || pendingLocks,true)))))
    }

    const PREP_STAGES = ["story", "screenplay", "breakdown", "plan", "assets", "prompts"]
    const VIDEO_LANGUAGES = [{id:"auto",zh:"中文优先（按模型适配）"},{id:"en",zh:"英文"},{id:"bilingual",zh:"中英双语"}]
    const MEDIA_PROFILES = {
      image: ["通用", "GPT Image", "Seedream", "Nano Banana", "FLUX", "Midjourney", "SDXL"],
      audio: ["通用", "ElevenLabs", "MiniMax Audio", "Fish Audio", "CosyVoice"],
      music: ["通用", "Suno", "Udio"],
    }

    function BibleReview({ t, result, state, patch, submit, save }) {
      const text = state.bibleText ?? JSON.stringify(result.asset_bible, null, 2)
      let bible, issue
      try {
        bible = JSON.parse(text)
        if (!bible?.world || typeof bible.world !== "object" || Array.isArray(bible.world) ||
            !["characters", "scenes", "props", "timeline"].every(key => Array.isArray(bible[key]))) issue = t("bible.shape")
      } catch { issue = t("bible.invalid") }
      const disabled = Boolean(issue || state.busy)
      const confirmed = !disabled && state.bibleConfirmed === true
      const draft = () => {
        const next = { ...result, asset_bible: bible, bible_confirmed: confirmed }
        delete next.visual_locks
        delete next.visual_errors
        delete next.timeline_frames
        return next
      }
      const frames = Array.isArray(result.timeline_frames) ? result.timeline_frames : []
      const display = value => typeof value === "number" || (typeof value === "string" && value.trim()) ? value : t("bible.unknown")
      return h(Card, { title: t("bible.title") }, h("div", { className: "fs-col" },
        h("p", null, t("bible.guide")),
        h("div", { className: "fs-scroll" }, h("table", { className: "fs-table" },
          h("caption", null, t("bible.timeline")),
          h("thead", null, h("tr", null, ["ID", ...["date", "scene", "season", "age"].map(key => t(`bible.${key}`))].map(label => h("th", { key: label, scope: "col" }, label)))),
          h("tbody", null, frames.length ? frames.map((frame, i) => h("tr", { key: i },
            ...["id", "date", "scene", "season"].map(key => h("td", { key }, display(frame?.[key]))),
            h("td", null, Array.isArray(frame?.characters) ? frame.characters.map(c => `${display(c?.name)}: ${display(c?.age)}`).join(" · ") || "—" : t("bible.unknown"))))
            : h("tr", null, h("td", { colSpan: 5 }, t("bible.unknown")))))),
        result.issues?.length ? h(Pre, { value: result.issues }) : null,
        state.bibleText !== undefined && h("p", { className: "fs-warn" }, t("bible.changed")),
        h(Field, { label: t("bible.editor"), hint: t("bible.hint") }, h("textarea", {
          className: "fs-textarea fs-code", rows: 16, value: text, disabled: state.busy, spellCheck: false,
          "aria-label": t("bible.editor"), "aria-invalid": Boolean(issue),
          onChange: e => patch({ bibleText: e.target.value, bibleConfirmed: false }),
        })),
        issue && h("p", { role: "alert", className: "fs-error" }, issue),
        h("label", { className: "fs-check" }, h("input", { type: "checkbox", checked: confirmed, disabled,
          onChange: e => patch({ bibleConfirmed: e.target.checked }) }), t("bible.confirm")),
        h("div", { className: "fs-row" },
          h(Btn, { variant: "primary", disabled: !confirmed, onClick: () => confirmed && submit(draft()) }, `${t("prepare.next")} · ${t("prepare.screenplay")}`),
          h(Btn, { disabled, onClick: () => !disabled && save("json", JSON.stringify(draft(), null, 2), "_bible") }, t("bible.export")))))
    }

    // State lives on StudioPage, not in localStorage: changing tabs preserves
    // draft and in-flight work, without persisting pasted material to disk.
    function focusPreparationHandoff(node) {
      node?.focus({ preventScroll: true })
      node?.scrollIntoView({ block: "start" })
    }

    function PreparationDesk({ studio, state, setState }) {
      const { t, modelCatalog, project, modelSettings } = studio
      const { stage, input, busy, result, error } = state
      const [rules, setRules] = useState(null)
      const [bootstrapError, setBootstrapError] = useState("")
      useEffect(() => {
        let stopped = false
        apiStoryboardBootstrap().then(data => {
          if (!stopped) setRules(data.rules)
        }).catch(err => { if (!stopped) setBootstrapError(err.message) })
        return () => { stopped = true }
      }, [])
      const patch = values => setState(prev => ({ ...prev, ...values }))
      const edit = values => patch({ handedOff: state.handedOff && !("input" in values || "stage" in values),
        ...values, result: null, error: "", bibleText: undefined, bibleConfirmed: false })
      const importedWorld = useMemo(() => {
        if (!/^\s*(?:\{|```json)/i.test(input)) return null
        try {
          const data = parseStageInput(input)
          const source = data?.document || data?.project || data
          const world = source?.meta?.world_defaults || source?.world_defaults
          return world ? cleanWorld({ ...world, tone_style: world.tone_style || source.meta?.tone_style }) : null
        } catch { return null }
      }, [input])
      const deskWorld = state.world_defaults || importedWorld || {}
      const models = allModelOptions(modelCatalog)
      const defaultWriter = ({ story: modelSettings.narrative, screenplay: modelSettings.writer,
        breakdown: modelSettings.decompose, assets: modelSettings.assets })[stage] || modelSettings.shots || modelCatalog?.default
      const writer = models.find(item => item.key === (state.writer || selectionKey(defaultWriter))) || models[0]
      const video = stage !== "story" && stage !== "screenplay"
      const { profile, modes, modality, seconds, max } = promptProfile(rules, state.vendor, state.mode)
      const compare = ["plan", "prompts"].includes(stage)
      const alternatives = (rules?.vendors || []).filter(p => p.id !== profile?.id && p.modes?.includes(modality))
      const selected = compare ? alternatives.filter(p => state.compare?.includes(p.id)) : []
      const audio = state.audio_mode || "native_sync"
      const options = (label, value, list, change, hint = "") => h(Field, { label, hint },
        h("select", { className: "fs-select", "aria-label": label, value, disabled: busy,
          onChange: e => change(e.target.value) }, list.map(([id, name]) => h("option", { key: id, value: id }, name))))
      const preset = (field, list, label) => options(label, state[field], list.map(item => [item.id, item.zh || item.id]), value => edit({ [field]: value }))
      const latest = latestScreenplay(project)
      const projectShots = project?.shots?.length ? project.shots : latestBreakdownReport(project)?.shots
      const importFile = async event => {
        const file = event.target.files?.[0]
        event.target.value = ""
        if (!file) return
        patch({ busy: true, error: "" })
        try {
          if (!/\.(?:txt|md|markdown|json)$/i.test(file.name) || file.size > 2 * 1024 * 1024) throw new Error(t("prepare.badFile"))
          const text = await file.text()
          if (/\.json$/i.test(file.name)) JSON.parse(text)
          edit({ input: text, world_defaults: undefined })
        } catch (err) { patch({ error: err.message }) } finally { patch({ busy: false }) }
      }
      const run = async (intent="full") => {
        const keep=intent==="profile" && result?.readable_story
        patch({ busy: true, error: "", result: keep?result:null, handedOff: false })
        try {
          const source = keep ? {body:result.body,title:result.title,stage:"story",meta:result.meta,character_bios:result.character_bios,bio_version:result.bio_version} : parseStageInput(input)
          const meta = { delivery_kind: "prompt_text" }
          if(stage==="story"){
            if(state.requirement?.trim())meta.requirement=state.requirement.trim()
            if(state.duration?.trim())meta.duration=state.duration.trim()
          }
          if (state.world_defaults || importedWorld) {
            meta.world_defaults = cleanWorld(deskWorld)
            meta.tone_style = meta.world_defaults.tone_style
          }
          if (video) {
            if (!profile || !modality) throw new Error(t("workbench.needVendors"))
            Object.assign(meta, { vendors: [profile.id, ...selected.map(item => item.id)], modalities: [modality], aspect_ratio: state.aspect_ratio,
              audio_mode: audio, prompt_language: state.prompt_language || "auto", duration_budget: "auto", image_model: state.image_model, audio_model: state.audio_model,
              music_model: state.music_model, duration_max: null })
            if (state.limit) {
              const duration = Number(state.limit)
              if (!Number.isInteger(duration) || duration < 1 || duration > max) throw new Error(`${t("workbench.durationMax")}: ${seconds}`)
              meta.duration_max = duration
            }
          }
          const next = await postStoryboard("/prepare", { stage, input: source, meta,
            ...(stage==="story"?{readableStory:intent==="read",preserve_story:intent==="profile"}:{}),
            selection: writer?.selection || defaultWriter, polish: stage === "prompts" && state.polish })
          if (!next?.body && !next?.markdown && !next?.shots?.length && !next?.assets && !next?.variants?.length && !next?.issues?.length) throw new Error(t("prepare.badResult"))
          patch({ result: next, bibleText: undefined, bibleConfirmed: false })
        } catch (err) { patch({ error: err.message }) } finally { patch({ busy: false }) }
      }
      const nextStage = PREP_STAGES[PREP_STAGES.indexOf(stage) + 1]
      const handoff = (stage, data = result) => edit({ stage, input: JSON.stringify(data, null, 2), handedOff: true })
      const reviewBible = stage === "story" && result?.asset_bible != null && !["partial", "failed", "aborted", "error"].includes(String(result.status).toLowerCase())
      const save = (format, text, suffix = "") => {
        const name = `${result.title || stage}${suffix}`.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").slice(0, 90)
        if (!downloadText(`${name}.${format}`, text, format === "md" ? "text/markdown;charset=utf-8" : "application/json")) patch({ error: t("prepare.downloadError") })
      }
      const blocked = ["partial", "blocked", "failed", "aborted", "error"].includes(String(result?.status || "").toLowerCase())
      const markdown = result?.markdown || (typeof result?.body === "string" ? result.body : "")
      return h("div", { className: "fs-wrap" },
        h(Card, { title: t("prepare.title"), subtitle: t("prepare.hint") },
          h("div", { className: "fs-col" },
            state.handedOff && h("div", { className: "fs-notice", "data-kind": "ok", role: "status", tabIndex: -1, ref: focusPreparationHandoff },
              h("div", { className: "fs-notice-text" },
                h("strong", null, t("prepare.loaded"), t(`prepare.${stage}`)),
                h("div", null, t("prepare.continue")))),
            h("div", { className: "fs-form-grid" },
              options(t("prepare.stage"), stage, PREP_STAGES.map(key => [key, t(`prepare.${key}`)]), value => edit({ stage: value })),
              options(t("prepare.writer"), writer?.key || "", models.length ? models.map(item => [item.key, item.label]) : [["", selectionKey(defaultWriter) || t("ai.noModels")]], value => edit({ writer: value }))),
            h("div", { className: "fs-row" },
              h(Field, { label: t("prepare.import") }, h("input", { type: "file", accept: ".txt,.md,.markdown,.json", disabled: busy, onChange: importFile })),
              latest?.body && h(Btn, { disabled: busy, onClick: () => edit({ input: JSON.stringify({title:latest.title,body:latest.body,
                asset_bible:project.story_development?.bible?.asset_bible || latest.asset_bible,
                visual_locks:latest.visual_locks,knownAssets:workbenchSeedFromProject(project).knownAssets,
                bible:project.story_development?.bible},null,2), stage: "breakdown", world_defaults: projectWorld(project) }) }, t("prepare.useScript")),
              project && h(Btn, { disabled: busy, onClick: () => edit({ world_defaults: projectWorld(project) }) }, t("world.import")),
              projectShots?.length ? h(Btn, { disabled: busy, onClick: () => edit({ stage: "plan", world_defaults: projectWorld(project), input: JSON.stringify({ title: project.name,
                shots: projectShots.map(planShotFrom), known: workbenchSeedFromProject(project).knownAssets }, null, 2) }) }, t("prepare.useShots")) : null),
            h(Field, { label: t("prepare.input") }, h("textarea", { className: "fs-textarea fs-code", rows: 10, value: input,
              disabled: busy, "aria-label": t("prepare.input"), onChange: e => edit({ input: e.target.value, ...(/^\s*(?:\{|```json)/i.test(e.target.value) ? {world_defaults:undefined} : {}) }) })),
            h(WorldPresetDatalists, { rules }),
            h(WorldEditor, { t, scope: stage, value: deskWorld, disabled: busy, onChange: world_defaults => edit({ world_defaults }) }),
            video && (bootstrapError ? h("p", { className: "fs-error" }, bootstrapError) : !rules ? h(Spinner) : h("div", { className: "fs-form-grid" },
              options(t("prepare.video"), profile?.id || "", (rules.vendors || []).map(item => [item.id, `${item.zh || item.en} · ${item.id}`]),
                value => edit({ vendor: value, mode: "", limit: "", compare: [] }), seconds ? `${seconds} s` : ""),
              options(t("workbench.modalities"), modality, modes.map(item => [item.id, item.zh || item.id]), value => edit({ mode: value, compare: [] })),
              preset("aspect_ratio", rules.aspects || [], t("workbench.aspect")),
              options(t("workbench.audio"), audio, (rules.audioModes || []).map(item => [item.id, item.zh]), value => edit({ audio_mode: value }), profile?.supports_audio === false ? "此模型不支持原生语音；有台词请换模型或明确选后配。" : ""),
              stage === "prompts" && options("视频提示词语言", state.prompt_language || "auto", VIDEO_LANGUAGES.map(item => [item.id, item.zh]), value => edit({ prompt_language: value }), "资产固定中英双语。跨语种导出会调用所选模型翻译并复核，台词保持原文。"),
              h(Field, { label: t("workbench.durationMax") }, h("input", { type: "number", min: 1, max, step: 1, className: "fs-input", value: state.limit,
                placeholder: t("prepare.baseline"), disabled: busy, onChange: e => edit({ limit: e.target.value }) })),
              ...Object.entries(MEDIA_PROFILES).filter(([kind]) => kind !== "audio" || audio === "silent_for_dubbing").map(([kind, names]) => options(t(`prepare.${kind}`), state[`${kind}_model`], names.map(name => [name, name]), value => edit({ [`${kind}_model`]: value }))))),
            compare && alternatives.length > 0 && h("details", { className: "fs-details" },
              h("summary", null, `${t("prepare.compare")} · ${selected.length}`),
              h("div", { className: "fs-check-list" }, alternatives.map(item => h("label", { key: item.id, className: "fs-check" },
                h("input", { type: "checkbox", checked: selected.includes(item), disabled: busy, onChange: e => edit({ compare: e.target.checked
                  ? [...(state.compare || []), item.id] : state.compare.filter(id => id !== item.id) }) }), item.id)))),
            stage === "prompts" && h("label", { className: "fs-check" }, h("input", { type: "checkbox", checked: state.polish, disabled: busy,
              onChange: e => edit({ polish: e.target.checked }) }), t("prepare.polish")),
            stage==="story" && h("div",{className:"fs-form-grid"},
              h(Field,{label:t("ai.duration")},h("input",{className:"fs-input",disabled:busy,value:state.duration||"",placeholder:"60-90 秒",onChange:e=>edit({duration:e.target.value})})),
              h(Field,{label:t("ai.writerRequirement")},h("input",{className:"fs-input",disabled:busy,value:state.requirement||"",onChange:e=>edit({requirement:e.target.value})}))),
            h("div", { className: "fs-row" },
              stage==="story" && h(Btn,{variant:"primary",disabled:busy||!input.trim(),onClick:()=>run("read")},t("prepare.readStory")),
              stage==="story" && !result?.readable_story && h(Btn,{disabled:busy||!input.trim(),onClick:()=>run("profile")},t("prepare.profileOnly")),
              h(Btn, { variant: stage==="story"?undefined:"primary", onClick: ()=>run(), disabled: busy || !input.trim() || (video && !modality) }, busy ? t("prepare.waiting") : t("prepare.run"))),
            error && h("p", { role: "alert", className: "fs-error" }, error))),
        stage==="story" && result?.character_bios?.length>0 && h("details",{className:"fs-details"},h("summary",null,t("storyDev.bios")),h(Pre,{value:bioText(result.character_bios,t)})),
        reviewBible && h(BibleReview, { t, result, state, patch, save, submit: data => handoff("screenplay", data) }),
        result && h(Card, { title: reviewBible ? t("bible.original") : result.title || t("prepare.result") },
          h("div", { className: "fs-row" },
            h(Badge, { tone: blocked ? "error" : toneForStatus(result.status) }, result.status || "draft"),
            video && h(Badge, null, `${result.meta?.vendors?.join(" / ") || profile?.id} · ${result.meta?.modalities?.join(" / ") || modality}`),
            markdown && h(Btn, { onClick: () => save("md", markdown) }, t("workbench.exportMd")),
            h(Btn, { onClick: () => save("json", JSON.stringify(result, null, 2)) }, t("workbench.exportJson")),
            result.readable_story && stage==="story" && !blocked && h(Btn,{variant:"primary",disabled:busy,onClick:()=>run("profile")},t("prepare.keepStory")),
            !result.readable_story && !reviewBible && !blocked && nextStage && h(Btn, { variant: "primary", onClick: () => handoff(nextStage) }, `${t("prepare.next")} · ${t(`prepare.${nextStage}`)}`),
            !blocked && stage === "prompts" && h(Btn, { onClick: () => handoff("plan") }, t("prepare.replan"))),
          blocked && h("p", { className: "fs-warn" }, t("prepare.review")),
          ...(Array.isArray(result.variants) ? result.variants : []).filter(v => v.markdown).map(v => h(Btn, { key: `${v.vendor}-${v.modality}`,
            onClick: () => save("md", v.markdown, `_${v.vendor}_${v.modality}`) }, `${t("prepare.exportVariant")} · ${v.vendor} · ${v.modality}`)),
          !reviewBible && result.issues?.length ? h(Pre, { value: result.issues }) : null,
          h(Pre, { value: markdown || result }),
          markdown && h("details", { className: "fs-details" }, h("summary", null, t("viewRaw")), h(Pre, { value: result }))))
    }

    function WorkbenchSection({ studio, stageTab = "setup" }) {
      const { t, notify, modelSettings, goTab, project, storyboardProjects, refreshStoryboardProjects, setConstraintAudit, setConstraintAudits } = studio
      const [bootstrap, setBootstrap] = useState(null)
      const [meta, setMeta] = useState(null)
      const [script, setScript] = useState("")
      const [title, setTitle] = useState("")
      const [useLocked, setUseLocked] = useState(true)
      const [assets, setAssets] = useState(null)
      const [shots, setShots] = useState([])
      const [frameImages, setFrameImages] = useState([])
      const [exportBusy, setExportBusy] = useState(false)
      const [frameDecisionBusy, setFrameDecisionBusy] = useState("")
      const [frameDecisionNotes, setFrameDecisionNotes] = useState({})
      const [notices, setNotices] = useState([])
      const [constraintPreflight, setConstraintPreflight] = useState([])
      const [constraintPostflight, setConstraintPostflight] = useState(null)
      const [constraintPreflightOpen, setConstraintPreflightOpen] = useState(false)
      const [constraintManualBusy, setConstraintManualBusy] = useState(false)
      const [constraintManualError, setConstraintManualError] = useState("")
      const [stage, setStage] = useState("")
      const [generating, setGenerating] = useState(false)
      const [error, setError] = useState("")
      const [data, setData] = useState(null)
      const [projectId, setProjectId] = useState("")
      const [saving, setSaving] = useState(false)
      const [redraw, setRedraw] = useState({})
      const [redrawing, setRedrawing] = useState("")
      const [recommendations, setRecommendations] = useState({})
      const [recommending, setRecommending] = useState("")
      const [vendorReasons, setVendorReasons] = useState({})
      const [assetEdit, setAssetEdit] = useState(null)
      const [knownAssets, setKnownAssets] = useState(null)
      const [planShots, setPlanShots] = useState([])
      const [usePlan, setUsePlan] = useState(true)
      const [backfilled, setBackfilled] = useState(false)
      const [crewBrief, setCrewBrief] = useState("")
      const [crewRefresh, setCrewRefresh] = useState(0)
      const wbTab = stageTab
      const [generatedDuration, setGeneratedDuration] = useState(null)
      const [generationProgress, setGenerationProgress] = useState(null)
      const autoSyncRef = useRef("")
      const filmProjectId = project ? project.project_id : ""
      const rememberDuration = (sourceMeta) => setGeneratedDuration(sourceMeta
        ? { budget: sourceMeta.duration_budget || "auto", max: sourceMeta.duration_max ?? null }
        : null)

      useEffect(() => {
        if (!filmProjectId) {
          setCrewBrief("")
          return undefined
        }
        let cancelled = false
        apiCrewState(filmProjectId).then((payload) => {
          if (cancelled) return
          const outputs = payload && payload.outputs ? payload.outputs : {}
          const brief = [["03", "人物关系"], ["04", "总导演"], ["05", "摄影指导"], ["06", "表演指导"], ["07", "角色造型"], ["09", "道具与服装"]]
            .map(([id, label]) => {
              const data = outputs[id] && outputs[id].data
              if (!data) return ""
              const text = JSON.stringify(data)
              return `【${id} ${label}】\n${text.length > 6000 ? text.slice(0, 6000) : text}`
            })
            .filter(Boolean)
            .join("\n\n")
          setCrewBrief(brief)
        }).catch(() => { if (!cancelled) setCrewBrief("") })
        return () => { cancelled = true }
      }, [filmProjectId, crewRefresh])

      useEffect(() => {
        let cancelled = false
        apiStoryboardBootstrap()
          .then((payload) => {
            if (cancelled) return
            setBootstrap(payload)
            setData(payload.data || null)
            const rules = payload.rules || {}
            const stored = loadWorkbenchMeta()
            const storedGenre = Array.isArray(stored.genres)
              ? stored.genres.find((id) => (rules.genres || []).some((item) => item.id === id))
              : ""
            const storedStyle = (rules.styles || []).some((item) => item.id === stored.style) ? stored.style : ""
            const target = promptProfile(rules, stored.vendors?.[0], stored.modalities?.[0])
            setMeta({
              genres: [storedGenre || preferredRuleId(rules.genres, DEFAULT_GENRE_KEY)].filter(Boolean),
              style: storedStyle || preferredRuleId(rules.styles, DEFAULT_STYLE_KEY),
              duration_budget: stored.duration_budget || "auto",
              duration_max: null,
              delivery_kind: "prompt_text",
              aspect_ratio: stored.aspect_ratio || "16:9",
              // Keep dialogue/monologue by default; silent_for_dubbing is an
              // explicit choice, not the default for a script with lines.
              audio_mode: stored.audio_mode || "native_sync",
              prompt_language: stored.prompt_language || "auto",
              vendors: target.profile ? [target.profile.id] : [],
              modalities: target.modality ? [target.modality] : [],
              world_defaults: projectWorld(project),
              production_findings: Array.isArray(project?.analysis_reports?.at(-1)?.constraint_preflight?.findings) ? project.analysis_reports.at(-1).constraint_preflight.findings : [],
              constraintModel: modelSettings.constraint || modelSettings.decompose || modelSettings.shots || null,
            })
          })
          .catch((failure) => {
            if (!cancelled) setError(failure.message)
          })
        return () => { cancelled = true }
      }, [])

      // Entering the lab should already have the current project's approved
      // screenplay, extracted entities and shot plan. Prefer an existing
      // Storyboard lab document linked to the film project.
      useEffect(() => {
        if (!bootstrap || !project) return undefined
        const shotCount = decompositionShots(project).length
        const screenplayCount = Array.isArray(project.screenplays) ? project.screenplays.length : 0
        const key = `${project.project_id}:${(bootstrap.data && bootstrap.data.projects ? bootstrap.data.projects.length : 0)}:${shotCount}:${screenplayCount}:${JSON.stringify(projectWorld(project))}`
        if (autoSyncRef.current === key) return undefined
        autoSyncRef.current = key
        const projects = (bootstrap.data && Array.isArray(bootstrap.data.projects)) ? bootstrap.data.projects : []
        const linked = projects.find((item) => item.filmProjectId === project.project_id)
        if (linked) {
          let cancelled = false
          getStoryboard(`/project?id=${encodeURIComponent(linked.id)}`)
            .then((result) => {
              if (cancelled) return
              const stored = result.project || {}
              const seed = workbenchSeedFromProject(project)
              setProjectId(stored.id || "")
              setTitle(stored.title || "")
              setScript(seed.script || stored.script || "")
              if (stored.meta || seed.world_defaults) {
                const effectiveWorld = cleanWorld({ ...seed.world_defaults, ...stored.meta?.world_defaults })
                const currentSelection = loadWorkbenchMeta().settingsProjectId === project.project_id
                setMeta((current) => ({
                  ...current,
                  ...stored.meta,
                  ...(currentSelection ? current : {}),
                  delivery_kind: "prompt_text",
                  world_defaults: effectiveWorld,
                  tone_style: effectiveWorld.tone_style || stored.meta?.tone_style || "",
                }))
                if (stored.meta) rememberDuration(stored.meta)
              }
              setAssets(stored.assets || null)
              const changed = seed.script && stored.script && seed.script.trim() !== stored.script.trim()
              setShots(!changed && Array.isArray(stored.shots) ? stored.shots : [])
              setFrameImages(!changed && Array.isArray(stored.frame_images) ? stored.frame_images : [])
              if (changed) { setAssets(null); setProjectId("") }
              setNotices([])
              setError(changed ? "剧本已变化，旧版分镜未自动套用。请按新版重新生成。" : "")
              setKnownAssets(seed.knownAssets)
              setPlanShots(seed.planShots)
              setBackfilled(false)
            })
            .catch(failure => { if (!cancelled) setError(failure.message) })
          return () => { cancelled = true }
        }
        const seed = workbenchSeedFromProject(project)
        setMeta(current => ({ ...current, world_defaults: seed.world_defaults, tone_style: seed.world_defaults.tone_style }))
        if (!seed.script && seed.planShots.length === 0) return undefined
        setTitle(seed.title)
        setScript(seed.script)
        setKnownAssets(seed.knownAssets)
        setPlanShots(seed.planShots)
        setFrameImages([])
        return undefined
      }, [bootstrap, project])

      if (!bootstrap || !meta) {
        return h("div", { className: "fs-wrap" },
          h(Card, { title: t("tab.workbench") },
            error
              ? h("p", { className: "fs-error" }, error)
              : h("p", { className: "fs-muted" }, t("workbench.loadingRules"))))
      }

      const rules = bootstrap.rules || {}
      const target = promptProfile(rules, meta.vendors?.[0], meta.modalities?.[0])
      const assetsModel = modelSettings.assets || modelSettings.optimize || bootstrap.selection || null
      const shotsModel = modelSettings.shots || modelSettings.optimize || bootstrap.selection || null
      const redrawModel = modelSettings.redraw || shotsModel
      const modelLabel = (selection) => selection ? `${selection.provider}/${selection.model}` : t("workbench.noModel")
      const labelOf = (item) => item.zh || item.en || item.id
      const toggleList = (key, id) => setMeta((current) => {
        const list = current[key] || []
        return { ...current, [key]: list.includes(id) ? list.filter((item) => item !== id) : [...list, id] }
      })
      const checkItem = (list, key, item) => h("label", { key: item.id, className: "fs-check" },
        h("input", {
          type: "checkbox",
          checked: list.includes(item.id),
          onChange: () => toggleList(key, item.id),
        }),
        h("span", null, labelOf(item), item.status_badge ? " · "+item.status_badge : ""))
      const selectOptions = (items, value, onChange) => h("select", {
        className: "fs-select",
        value,
        onChange: (event) => onChange(event.target.value),
      }, (items || []).map((item) => h("option", { key: item.id, value: item.id }, labelOf(item))))

      const reload = async () => {
        try {
          const payload = await apiStoryboardBootstrap()
          setBootstrap(payload)
          setData(payload.data || null)
        } catch (failure) {
          setError(failure.message)
        }
      }
      const payloadMeta = (sourceMeta = meta) => ({
        ...(sourceMeta || {}),
        world_defaults: cleanWorld(sourceMeta.world_defaults),
        tone_style: sourceMeta.world_defaults?.tone_style?.trim() || sourceMeta.tone_style || "",
        delivery_kind: "prompt_text",
        filmProjectId: sourceMeta.filmProjectId || project?.project_id,
        filmProjectName: sourceMeta.filmProjectName || project?.name,
      })
      const currentPayload = () => ({ title: title.trim(), script, meta: payloadMeta(), assets, shots })
      const fileBase = () => (title.trim() || "storyboard").replace(/[\\/:*?"<>|]/g, "_")

      const syncFromProject = async () => {
        if (!project) {
          notify("error", t("workbench.backfillNeedProject"))
          return
        }
        const linked = (storyboardProjects || []).find((item) => item.filmProjectId === project.project_id)
        if (linked) {
          await loadProject(linked)
          return
        }
        const seed = workbenchSeedFromProject(project)
        setTitle(seed.title)
        setScript(seed.script)
        setKnownAssets(seed.knownAssets)
        setPlanShots(seed.planShots)
        setMeta(current => ({ ...current, world_defaults: seed.world_defaults, tone_style: seed.world_defaults.tone_style }))
        setNotices([])
        setBackfilled(false)
        notify("ok", t("workbench.synced"))
      }

      const loadProject = async (summary) => {
        try {
          const result = await getStoryboard(`/project?id=${encodeURIComponent(summary.id)}`)
          const stored = result.project
          setProjectId(stored.id || "")
          setTitle(stored.title || "")
          setScript(stored.script || "")
          if (stored.meta) {
            const inherited = project && stored.meta.filmProjectId === project.project_id ? projectWorld(project) : {}
            const world = cleanWorld({ ...inherited, ...stored.meta.world_defaults })
            world.tone_style ||= stored.meta.tone_style || ""
            setMeta(current => ({ ...current, ...stored.meta, world_defaults: world, tone_style: world.tone_style, delivery_kind: "prompt_text", filmProjectId: stored.meta.filmProjectId || "" }))
            rememberDuration(stored.meta)
          }
          setAssets(stored.assets || null)
          setShots(Array.isArray(stored.shots) ? stored.shots : [])
          setFrameImages(Array.isArray(stored.frame_images) ? stored.frame_images : [])
          setNotices([])
          setError("")
          if (project && stored.meta && stored.meta.filmProjectId === project.project_id) {
            const seed = workbenchSeedFromProject(project)
            setKnownAssets(seed.knownAssets)
            setPlanShots(seed.planShots)
          } else {
            setKnownAssets(null)
            setPlanShots([])
          }
          setBackfilled(false)
          notify("ok", t("workbench.loaded"))
        } catch (failure) {
          notify("error", failure.message)
        }
      }
      const saveProject = async () => {
        if (!script.trim() && !shots.length) {
          notify("error", t("workbench.needScript"))
          return
        }
        setSaving(true)
        try {
          const result = await postStoryboard("/project", {
            id: projectId || undefined,
            ...currentPayload(),
          })
          setProjectId(result.project.id)
          setData((current) => ({ ...(current || {}), projects: result.projects }))
          notify("ok", t("workbench.savedProject"))
          if (refreshStoryboardProjects) await refreshStoryboardProjects()
        } catch (failure) {
          notify("error", failure.message)
        } finally {
          setSaving(false)
        }
      }
      const deleteProject = async (id) => {
        try {
          const result = await postStoryboard("/project/delete", { id })
          setData((current) => ({ ...(current || {}), projects: result.projects }))
          if (projectId === id) setProjectId("")
          notify("ok", t("workbench.removed"))
          if (refreshStoryboardProjects) await refreshStoryboardProjects()
        } catch (failure) {
          notify("error", failure.message)
        }
      }
      const exportJson = () => {
        if (!script.trim() && !shots.length) {
          notify("error", t("workbench.needScript"))
          return
        }
        downloadText(`${fileBase()}.json`, JSON.stringify({ id: projectId || undefined, ...currentPayload() }, null, 2))
      }
      const exportMarkdown = async () => {
        setExportBusy(true)
        try {
          const vendors = new Set(shots.map(s => s.selected_vendor_profile || meta.vendors?.[0]))
          const modes = new Set(shots.map(s => s.selected_modality || meta.modalities?.[0] || s.ai_mode))
          if (vendors.size > 1 || modes.size > 1) throw new Error("镜头使用了不同模型或模态，请在独立生产中分模型导出。")
          const [vendor] = vendors, [modality] = modes
          if (!vendor || !modality || !shots.length) throw new Error(t("workbench.noPromptYet"))
          const { markdown, structured } = await postStoryboard("/prompt-pack", {
            title, meta: payloadMeta(), shots, assets, vendor, modality, delivery_kind: "prompt_text",
          })
          if (!markdown?.trim()) throw new Error(t("prepare.badResult"))
          const draft = structured?.draft || structured?.format_check?.ok === false
          const name = `${fileBase()}_${vendor}_${modality}_分镜提示词包${draft ? "_草稿" : ""}.md`.replace(/[\\/:*?"<>|]/g, "_")
          if (!downloadText(name, markdown, "text/markdown;charset=utf-8")) throw new Error(t("prepare.downloadError"))
          if (draft) notify("error", t("prepare.review"))
        } catch (err) { notify("error", err.message) } finally { setExportBusy(false) }
      }
      const lockAsset = async (kind, asset) => {
        try {
          const result = await postStoryboard("/asset", { kind, asset, projectId: projectId || undefined })
          setData((current) => ({ ...(current || {}), assets: result.assets }))
          setAssets((current) => current
            ? { ...current, [kind]: (current[kind] || []).map((item) => item.name === asset.name ? { ...item, is_existing: true } : item) }
            : current)
          notify("ok", t("workbench.locked"))
        } catch (failure) {
          notify("error", failure.message)
        }
      }
      const unlockAsset = async (kind, name) => {
        try {
          const result = await postStoryboard("/asset", { action: "unlock", kind, name })
          setData((current) => ({ ...(current || {}), assets: result.assets }))
          notify("ok", t("workbench.unlock"))
        } catch (failure) {
          notify("error", failure.message)
        }
      }
      const saveAssetEdit = async () => {
        if (!assetEdit || !assets) return
        const { kind, id, prompt, ethnicity, cultural_style } = assetEdit
        const nextAssets = {
          ...assets,
          [kind]: (assets[kind] || []).map((item) => (item.id === id
            ? {
              ...item,
              prompt,
              ...(kind === "characters" ? { ethnicity: String(ethnicity ?? "").trim(), cultural_style: String(cultural_style ?? "").trim() } : {}),
            }
            : item)),
        }
        setAssets(nextAssets)
        const target = (nextAssets[kind] || []).find((item) => item.id === id)
        setAssetEdit(null)
        if (target?.is_existing) {
          try {
            const result = await postStoryboard("/asset", { kind, asset: target, projectId: projectId || undefined })
            setData((current) => ({ ...(current || {}), assets: result.assets }))
          } catch (failure) {
            notify("error", failure.message)
            return
          }
        }
        notify("ok", t("workbench.assetUpdated"))
      }
      const redrawShot = async (shot, index) => {
        if (!redrawModel) {
          notify("error", t("workbench.noModel"))
          return
        }
        const key = String(shot.shot_id)
        setRedrawing(key)
        try {
          const result = await postStoryboard("/shot", {
            meta,
            assets,
            shot,
            previous: index > 0 ? shots[index - 1] : undefined,
            next: index < shots.length - 1 ? shots[index + 1] : undefined,
            instruction: redraw[key] || "",
            selection: redrawModel,
          })
          setShots((current) => current.map((item, position) => (position === index ? result.shot : item)))
          setBackfilled(false)
          notify("ok", t("workbench.redrew"))
        } catch (failure) {
          notify("error", failure.message)
        } finally {
          setRedrawing("")
        }
      }

      const decideKeyframePair = async (shot, decision) => {
        const shotKey = String(shot.shot_id || shot.id || "")
        if (!projectId) return
        setFrameDecisionBusy(shotKey)
        try {
          const result = await postStoryboard("/keyframes/decision", {
            project_id: projectId,
            shot_id: shotKey,
            decision,
            note: frameDecisionNotes[shotKey] || "",
          })
          const updated = new Map((result.frame_images || []).filter(Boolean).map((item) => [item.frame_id, item]))
          setFrameImages((current) => current.map((item) => updated.get(item.frame_id) || item))
          notify("ok", decision === "approved" ? t("workbench.frameApproved") : t("workbench.frameReject"))
          if (refreshStoryboardProjects) void refreshStoryboardProjects()
        } catch (failure) {
          notify("error", failure.message || String(failure))
        } finally {
          setFrameDecisionBusy("")
        }
      }

      const recommendShot = async (shot) => {
        const key = String(shot.shot_id || shot.id)
        setRecommending(key)
        try {
          const result = await postStoryboard("/recommend", {
            delivery_kind: "prompt_text",
            project_id: projectId,
            shot,
            assets: assets || {},
            modality: shot.ai_mode || meta?.modalities?.[0] || "",
            aspect: meta?.aspect_ratio || "16:9",
            audio_mode: shot.audio_mode || meta?.audio_mode || "native_sync",
            genre: (meta?.genres || []).join(","),
          })
          setRecommendations((current) => ({ ...current, [key]: result }))
        } catch (failure) {
          notify("error", failure.message || String(failure))
        } finally {
          setRecommending("")
        }
      }

      const chooseVendor = async (shot, profile, recommendation) => {
        const key = String(shot.shot_id || shot.id)
        const isRecommended = profile?.profile === recommendation?.recommended?.profile
        const reason = vendorReasons[key] || ""
        if (!isRecommended && !reason) {
          notify("error", t("workbench.overrideNeedReason"))
          return
        }
        try {
          const result = await postStoryboard("/choose-vendor", {
            delivery_kind: "prompt_text",
            project_id: projectId,
            shot_id: key,
            profile_id: profile.profile,
            decision: isRecommended ? "recommended" : "override",
            reason,
            modality: recommendation.modality,
            aspect: meta?.aspect_ratio || "16:9",
            audio_mode: shot.audio_mode || meta?.audio_mode || "native_sync",
          })
          const { compilation, shot: updated } = result
          const mode = compilation?.modality || recommendation.modality
          if (compilation?.status !== "success" || !compilation.compiled_prompt) throw new Error(t("workbench.noPromptYet"))
          setShots((current) => current.map((item) => String(item.shot_id || item.id) === key ? {
            ...updated, selected_modality: mode, selected_vendor_profile: profile.profile,
            prompts: { ...updated.prompts, [mode]: { ...updated.prompts?.[mode], [profile.profile]: compilation.compiled_prompt } },
          } : item))
          setBackfilled(false)
          notify("ok", `${t("workbench.useVendor")}: ${profile.profile}`)
        } catch (failure) {
          notify("error", failure.message || String(failure))
        }
      }


      const backfillPrompts = async () => {
        const fail = (message) => {
          setError(message)
          notify("error", message)
        }
        if (!project) {
          fail(t("workbench.backfillNeedProject"))
          return
        }
        if (meta.filmProjectId && meta.filmProjectId !== project.project_id) {
          fail("当前分镜属于其他项目，请切换到原项目再回填。")
          return
        }
        if (shots.length === 0) {
          fail(t("workbench.noPromptYet"))
          return
        }
        const targets = decompositionShots(project)
        const wanted = targets.length > 0 ? targets : (project.shots || [])
        if (wanted.length !== shots.length) {
          fail(t("workbench.backfillMismatch", { project: wanted.length, generated: shots.length }))
          return
        }
        try {
          const patches = storyboardPatches(wanted, shots, meta)
          await apiCall("film_apply_shot_prompts", { project_id: project.project_id }, { shots: patches })
        } catch (error) {
          fail(error.message)
          return
        }
        setError("")
        setBackfilled(true)
        goTab("wb-continuity")
        notify("ok", t("workbench.backfilled", { count: shots.length }))
        await studio.refresh({ silent: true })
      }

      const run = async (metaOverride) => {
        const activeMeta = { ...meta, ...metaOverride, delivery_kind: "prompt_text" }
        if (activeMeta.filmProjectId && activeMeta.filmProjectId !== project?.project_id) {
          notify("error", "当前分镜属于其他项目，请先切换到原项目。")
          return
        }
        if (!script.trim() && !(usePlan && planShots.length)) {
          notify("error", t("workbench.needScript"))
          return
        }
        if (activeMeta.genres.length === 0) {
          notify("error", t("workbench.needGenres"))
          return
        }
        if (!activeMeta.vendors?.length) activeMeta.vendors = ["seedance25@vercel-gateway"]
        if (!activeMeta.modalities?.length) activeMeta.modalities = [promptProfile(rules,activeMeta.vendors[0]).modality]
        if (!assetsModel || !shotsModel) {
          notify("error", t("workbench.noModel"))
          return
        }
        setGenerating(true)
        setAssets(null)
        setShots([])
        setFrameImages([])
        setRecommendations({})
        setNotices([])
        setError("")
        setStage("")
        setGenerationProgress(null)
        setBackfilled(false)
        setConstraintPreflight([])
        setConstraintPreflightOpen(false)
        setConstraintPostflight(null)
        setConstraintManualError("")
        const knownCount = knownAssets
          ? (knownAssets.characters || []).length + (knownAssets.scenes || []).length + (knownAssets.props || []).length
          : 0
        let streamedAssets = false
        let streamedShots = 0
        try {
          rememberDuration(activeMeta)
          await streamStoryboard({
            script,
            meta: {
              ...activeMeta,
              ...payloadMeta(activeMeta),
              title: title.trim(),
              useLockedAssets: useLocked,
              projectId: projectId || undefined,
            },
            knownAssets: knownCount > 0 ? knownAssets : undefined,
            planShots: usePlan && planShots.length > 0 ? planShots : undefined,
            crewBrief: crewBrief || undefined,
            selectionAssets: assetsModel,
            selectionShots: shotsModel,
          }, (event) => {
            if (event.type === "start") {
              if (event.projectId) setProjectId(event.projectId)
              if (Array.isArray(event.constraintPreflight)) {
                setConstraintPreflight(event.constraintPreflight)
                setConstraintPreflightOpen(true)
              }
            } else if (event.type === "constraint-audit") {
              setConstraintPostflight(event.audit)
            } else if (event.type === "stage") setStage(event.detail || event.stage || "")
            else if (event.type === "progress") setGenerationProgress(event)
            else if (event.type === "assets") {
              streamedAssets = true
              setAssets(event.assets)
            } else if (event.type === "shot") {
              streamedShots += 1
              setShots((current) => [...current, event.shot])
            } else if (event.type === "done") {
              setGenerationProgress(null)
              setNotices(event.notices || [])
              if (streamedShots === 0) {
                setError(t("workbench.noShotsGenerated"))
                goTab("wb-assets")
                return
              }
              goTab("wb-shots")
              if (event.project?.id) setProjectId(event.project.id)
              const partial = ["partial", "blocked", "failed"].includes(event.generation_status) || event.project?.meta?.partial
              if (partial) setError(t("prepare.review"))
              notify(partial ? "error" : "ok", partial ? t("prepare.review") : t("workbench.saved"))
              void reload()
              if (refreshStoryboardProjects) void refreshStoryboardProjects()
            } else if (event.type === "error") {
              setError(event.message)
            }
          })
        } catch (failure) {
          if (streamedShots > 0 || streamedAssets) {
            setError(t("workbench.networkPartial", { shots: streamedShots }))
            if (refreshStoryboardProjects) void refreshStoryboardProjects()
          } else {
            setError(failure.message)
          }
        } finally {
          setGenerating(false)
          setStage("")
        }
      }

      const reviewGeneratedContinuity = async () => {
        if (!shots.length) {
          setConstraintManualError(t("workbench.noShotsGenerated"))
          return
        }
        const text = JSON.stringify({ script, assets, shots }, null, 2)
        setConstraintManualBusy(true)
        setConstraintManualError("")
        try {
          const result = await postStoryboard("/audit", {
          stage: "continuity",
          text,
          project_id: project?.project_id || "",
          context: { script, assets, shots, world_defaults: meta.world_defaults || {} },
          selection: meta?.constraintModel || undefined,
        })
          const audit = result.result || result
          setConstraintPostflight(audit)
          setConstraintAudit(audit)
          const rows = await loadProductionAudits(project?.project_id || "").catch(() => [])
          setConstraintAudits(rows.length ? rows : [audit])
          notify("ok", `${t("constraint.manual")}: ${t(`constraint.status.${audit.status}`)}`)
        } catch (failure) {
          setConstraintManualError(failure.message || String(failure))
        } finally {
          setConstraintManualBusy(false)
        }
      }

      const regenerateWithDialogue = () => {
        if (generating) return
        const next = { ...meta, audio_mode: "native_sync" }
        setMeta(next)
        void run(next)
      }

      const cards = []
      const linkedStoryboard = (storyboardProjects || []).find((item) => project && item.filmProjectId === project.project_id)
      const knownCounts = knownAssets
        ? {
          characters: (knownAssets.characters || []).length,
          scenes: (knownAssets.scenes || []).length,
          props: (knownAssets.props || []).length,
        }
        : { characters: 0, scenes: 0, props: 0 }
      const flowStep = shots.length === 0 ? 0 : backfilled ? 2 : 1
      const durationChanged = Boolean(generatedDuration) && (
        generatedDuration.budget !== meta.duration_budget
        || String(generatedDuration.max ?? "") !== String(meta.duration_max ?? "")
      )
      const timingWarnings = durationChanged ? 0 : shots.filter((shot) => shot.timing_warning).length
      const fieldWarnings = shots.filter((shot) => Array.isArray(shot.missing_fields) && shot.missing_fields.length > 0).length
      const selectedGenreLabel = (rules?.genres || []).find((item) => item.id === meta.genres?.[0])?.zh || t("workbench.none")
      const selectedStyleLabel = (rules?.styles || []).find((item) => item.id === meta.style)?.zh || t("workbench.none")
      const selectedDurationLabel = (rules?.durations || []).find((item) => item.id === meta.duration_budget)?.zh || meta.duration_budget
      const selectedAspectLabel = (rules?.aspects || []).find((item) => item.id === meta.aspect_ratio)?.zh || meta.aspect_ratio
      const selectedAudioLabel = (rules?.audioModes || []).find((item) => item.id === meta.audio_mode)?.zh || meta.audio_mode
      const topAction = generating
        ? h(Btn, { variant: "primary", disabled: true }, t("workbench.generating"))
        : !project
          ? h(Btn, { variant: "primary", disabled: true }, t("workbench.noLink"))
          : stageTab === "setup" || stageTab === "crew"
            ? h(Btn, { variant: "primary", onClick: () => goTab("wb-assets") }, t("workbench.nextAssets"))
            : stageTab === "assets"
              ? (shots.length === 0
                ? h(Btn, { variant: "primary", onClick: () => run() }, t("workbench.stepGenerate"))
                : h(Btn, { variant: "primary", onClick: () => goTab("wb-shots") }, t("workbench.nextShots")))
              : stageTab === "continuity"
                ? (backfilled
                  ? h(Btn, { variant: "primary", onClick: () => goTab("projects") }, t("workbench.stepExport"))
                  : shots.length > 0
                    ? h(Btn, { variant: "primary", onClick: backfillPrompts }, t("workbench.stepBackfill"))
                    : h(Btn, { variant: "primary", onClick: () => goTab("wb-assets") }, t("workbench.nextAssets")))
                : shots.length === 0
                  ? h(Btn, { variant: "primary", onClick: () => run() }, t("workbench.stepGenerate"))
                  : backfilled
                    ? h(Btn, { variant: "primary", onClick: () => goTab("projects") }, t("workbench.stepExport"))
                    : h(Btn, { variant: "primary", onClick: backfillPrompts }, t("workbench.stepBackfill"))
      const stageHelp = {
        setup: t("workbench.stageHelp.setup"),
        crew: t("workbench.stageHelp.crew"),
        assets: t("workbench.stageHelp.assets"),
        shots: t("workbench.stageHelp.shots"),
        continuity: t("workbench.stageHelp.continuity"),
      }[stageTab] || ""
      const flow = h("div", { className: "fs-flow" },
        h(Badge, { tone: flowStep === 0 ? "ok" : "neutral" }, t("workbench.stepGenerate")),
        h("span", { className: "fs-muted" }, "→"),
        h(Badge, { tone: flowStep === 1 ? "ok" : "neutral" }, t("workbench.stepBackfill")),
        h("span", { className: "fs-muted" }, "→"),
        h(Badge, { tone: flowStep === 2 ? "ok" : "neutral" }, t("workbench.stepExport")))
      const stageTitle = {
        setup: t("tab.wbSetup"),
        crew: t("tab.wbCrew"),
        assets: t("tab.wbAssets"),
        shots: t("tab.wbShots"),
        continuity: t("tab.wbContinuity"),
      }[stageTab] || t("tab.workbench")

      cards.push(h(Card, { title: stageTitle, subtitle: t("workbench.syncHint") },
        h("div", { className: "fs-col" },
          h("div", { className: "fs-row fs-row-between" },
            h("p", { className: "fs-muted" }, `${t("workbench.assetsModel")}: ${modelLabel(assetsModel)} · ${t("workbench.shotsModel")}: ${modelLabel(shotsModel)}`),
            h("div", { className: "fs-row" },
              project ? h(Btn, { onClick: syncFromProject }, t("workbench.sync")) : null,
              project ? h(Btn, { onClick: () => goTab("extract") }, t("extract.rerun")) : null,
              (stageTab === "assets" || stageTab === "shots") && shots.length > 0 && !generating
                ? h(Btn, { onClick: () => run() }, t("workbench.regenerate"))
                : null,
              topAction)),
          h("p", { className: "fs-muted" }, stageHelp),
          h(WorldEditor, { t, scope: projectId || project?.project_id, disabled: generating, value: meta.world_defaults,
            onChange: world_defaults => setMeta(current => ({ ...current, world_defaults, tone_style: world_defaults.tone_style || "" })) }),
          project && h("div", { className: "fs-row" }, h(Btn, { disabled: generating, onClick: () => setMeta(current => ({ ...current, world_defaults: projectWorld(project), tone_style: projectWorld(project).tone_style })) }, t("world.import"))),
          flow,
          h("div", { className: "fs-row" },
            h("span", { className: "fs-muted" }, t("workbench.currentSelection")),
            h(Badge, { tone: "neutral" }, selectedGenreLabel),
            h(Badge, { tone: "neutral" }, selectedStyleLabel),
            h(Badge, { tone: "neutral" }, selectedDurationLabel),
            h(Badge, { tone: "neutral" }, selectedAspectLabel),
            h(Badge, { tone: "neutral" }, selectedAudioLabel),
            h(Badge, { tone: "neutral" }, `${meta.vendors?.join(" / ")} · ${meta.modalities?.join(" / ")}`),
            script.trim() ? h(Badge, { tone: "ok" }, t("workbench.scriptLoaded")) : h(Badge, { tone: "warn" }, t("workbench.noScript")),
            h(Btn, { className: "sm", onClick: () => goTab("extract") }, t("workbench.adjust"))),
          durationChanged ? h("p", { className: "fs-warn" }, t("workbench.durationChanged")) : null,
          timingWarnings > 0
            ? h("p", { className: "fs-error" }, t("workbench.timingSummary", { count: timingWarnings }))
            : null,
          fieldWarnings > 0
            ? h("p", { className: "fs-error" }, t("workbench.fieldSummary", { count: fieldWarnings }))
            : null,
          meta.audio_mode === "silent_for_dubbing" && target.profile?.supports_audio !== false
            ? h("div", { className: "fs-col" },
              h("p", { className: "fs-error" }, t("workbench.silentWarning")),
              h(Btn, { variant: "primary", disabled: generating, onClick: regenerateWithDialogue }, t("workbench.fixDialogue")))
            : null,
          generating && stage ? h("p", { className: "fs-muted" }, stage) : null,
          generating && generationProgress
            ? h("div", { className: "fs-col" },
              h("p", { className: "fs-muted" }, generationProgress.message || stage),
              h("div", { className: "fs-progress" },
                h("span", { style: { width: `${Math.min(100, Math.round((Number(generationProgress.done) || 0) / Math.max(1, Number(generationProgress.total) || 1) * 100))}%` } })))
            : null,
          error ? h("p", { className: "fs-error" }, `${t("workbench.failed")}: ${error}`) : null,
          h("div", { className: "fs-row" },
            project
              ? h(Badge, { tone: "ok" }, `${t("workbench.filmProject")}: ${project.name}`)
              : h(Badge, { tone: "warn" }, t("workbench.noLink")),
            linkedStoryboard
              ? h(Badge, { tone: "ok" }, `${t("workbench.storyboardProject")}: ${linkedStoryboard.title || linkedStoryboard.id}`)
              : null),
          h("p", { className: "fs-muted" }, knownCounts.characters + knownCounts.scenes + knownCounts.props > 0
            ? t("workbench.knownCount", knownCounts)
            : (project ? t("workbench.syncHint") : t("workbench.noLink"))),
          h("div", { className: "fs-row" },
            h("label", { className: "fs-check" },
              h("input", {
                type: "checkbox",
                checked: usePlan,
                disabled: planShots.length === 0,
                onChange: (event) => setUsePlan(event.target.checked),
              }),
              h("span", null, t("workbench.usePlan"))),
            planShots.length > 0
              ? h("span", { className: "fs-muted" }, t("workbench.planCount", { count: planShots.length }))
              : h("span", { className: "fs-muted" }, t("workbench.noPlan"))))))

      const projects = data && Array.isArray(data.projects) ? data.projects : []
      const locked = (data && data.assets) || { characters: [], scenes: [], props: [] }
      const lockedCount = (locked.characters || []).length + (locked.scenes || []).length + (locked.props || []).length
      const pushCard = (section, card) => { if (wbTab === section) cards.push(card) }

      pushCard("shots", h(Card, {
          title: t("workbench.projects"),
          actions: h("div", { className: "fs-row" },
            h(Btn, { disabled: saving, onClick: saveProject }, saving ? t("saving") : t("workbench.saveProject")),
            h(Btn, { onClick: exportJson }, t("workbench.exportJson")),
            h(Btn, { disabled: generating || exportBusy || !shots.length, onClick: exportMarkdown }, t("workbench.exportMd"))),
        },
        projects.length === 0
          ? h(Empty, null, t("workbench.noProjects"))
          : h("div", { className: "fs-col" }, projects.map((project) => h("div", { key: project.id, className: "fs-item" },
            h("div", { className: "fs-row fs-row-between" },
              h("strong", null, project.title || project.id),
              h("div", { className: "fs-row" },
                project.filmProjectId ? h(Badge, { tone: "neutral" }, t("workbench.linked")) : null,
                project.partial ? h(Badge, { tone: "warn" }, t("workbench.partial")) : null,
                h(Badge, { tone: "neutral" }, `v${project.version || 1}`),
                h("span", { className: "fs-muted" }, `${project.shots || 0} · ${project.updatedAt || ""}`))),
            h("div", { className: "fs-row" },
              h(Btn, { className: "sm", onClick: () => loadProject(project) }, t("workbench.load")),
              h(Btn, { className: "sm danger", onClick: () => deleteProject(project.id) }, t("workbench.remove"))))))
        ))

      pushCard("assets", h(Card, { title: t("workbench.crewStage"), subtitle: t("workbench.crewStageHint") },
        h("p", { className: "fs-muted" }, t("workbench.crewPlacement")),
        h("details", { className: "fs-details" },
          h("summary", null, t("workbench.crewOpen")),
          h("div", { className: "fs-crew-grid" },
            h(CrewRoleInline, { studio, roleId: "05", onGoto: (target) => (target === "screenplay" || target === "cast" ? goTab(target) : goTab(target === "assets" ? "wb-assets" : "wb-shots")), onSaved: () => setCrewRefresh((value) => value + 1) }),
            h(CrewRoleInline, { studio, roleId: "06", onGoto: (target) => (target === "screenplay" || target === "cast" ? goTab(target) : goTab(target === "assets" ? "wb-assets" : "wb-shots")), onSaved: () => setCrewRefresh((value) => value + 1) }),
            h(CrewRoleInline, { studio, roleId: "09", onGoto: (target) => (target === "screenplay" || target === "cast" ? goTab(target) : goTab(target === "assets" ? "wb-assets" : "wb-shots")), onSaved: () => setCrewRefresh((value) => value + 1) })))))

      pushCard("assets", h(Card, { title: `${t("workbench.lockedAssets")} · ${lockedCount}`, subtitle: t("workbench.lockHint") },
        lockedCount === 0
          ? h(Empty, null, t("workbench.noLocked"))
          : h("div", { className: "fs-col" }, ["characters", "scenes", "props"].flatMap((kind) => (locked[kind] || []).map((asset) => h("div", {
            key: `${kind}-${asset.name}`,
            className: "fs-item",
          },
          h("div", { className: "fs-row fs-row-between" },
            h("strong", null, asset.name),
            h(Btn, { className: "sm", onClick: () => unlockAsset(kind, asset.name) }, t("workbench.unlock"))),
          kind === "characters" && (asset.ethnicity || asset.cultural_style)
            ? h("div", { className: "fs-row" },
              asset.ethnicity ? h(Badge, { tone: "neutral" }, `${t("cast.ethnicity")}: ${asset.ethnicity}`) : null,
              asset.cultural_style ? h(Badge, { tone: "neutral" }, `${t("cast.culturalStyle")}: ${asset.cultural_style}`) : null)
            : null))))))


      pushCard("setup", h(Card, { title: t("workbench.settings"), subtitle: t("workbench.settingsHint") },
        h("div", { className: "fs-form-grid" },
          h(Field, { label: t("workbench.genres") },
            h("select", {
              className: "fs-select",
              value: meta.genres?.[0] || "",
              onChange: (event) => setMeta({ ...meta, genres: event.target.value ? [event.target.value] : [] }),
            }, h("option", { value: "" }, t("workbench.none")),
            (rules.genres || []).map((item) => h("option", { key: item.id, value: item.id }, item.zh)))),
          h(Field, { label: t("workbench.style") },
            selectOptions(rules.styles, meta.style, (value) => setMeta({ ...meta, style: value }))),
          h(Field, { label: t("workbench.duration") },
            selectOptions(rules.durations, meta.duration_budget, (value) => setMeta({
              ...meta,
              duration_budget: value,
              duration_max: null,
            }))),
          meta.duration_budget === "auto"
            ? h(Field, { label: t("workbench.durationMax") },
              h("input", {
                className: "fs-input",
                type: "number",
                min: 1,
                max: target.max,
                step: 1,
                placeholder: t("prepare.baseline"),
                value: meta.duration_max ?? "",
                onChange: (event) => {
                  const parsed = Math.round(Number(event.target.value))
                  setMeta({
                    ...meta,
                    duration_max: Number.isFinite(parsed) && parsed > 0 ? Math.min(target.max || parsed, parsed) : null,
                  })
                },
              }))
            : null,
          h(Field, { label: t("workbench.aspect") },
            selectOptions(rules.aspects, meta.aspect_ratio, (value) => setMeta({ ...meta, aspect_ratio: value }))),
          h(Field, { label: "视频提示词语言", hint: "资产固定中英双语。跨语种导出调用模型翻译并复核，台词不翻译。" },
            selectOptions(VIDEO_LANGUAGES, meta.prompt_language || "auto", value => setMeta({ ...meta, prompt_language: value }))),
          h(Field, { label: t("workbench.audio"), hint: target.profile?.supports_audio === false ? "此模型不支持原生语音；有台词请换模型或明确选后配。" : "" },
            selectOptions(rules.audioModes, meta.audio_mode, (value) => setMeta({ ...meta, audio_mode: value })))),
        h("details", { className: "fs-details" },
          h("summary", null, t("workbench.advanced")),
          h("span", { className: "fs-section-label" }, t("workbench.vendors")),
          h("div", { className: "fs-check-list" }, (rules.vendors || []).map((item) => checkItem(meta.vendors, "vendors", item))),
          h("span", { className: "fs-section-label" }, t("workbench.modalities")),
          h("div", { className: "fs-check-list" }, (rules.modalities || []).map((item) => checkItem(meta.modalities, "modalities", item)))),
        h("p", { className: "fs-muted" }, t("workbench.settingsOnly"))))

      pushCard("setup", h(Card, { title: t("workbench.script") },
        h("div", { className: "fs-row fs-row-between" },
          h("span", { className: "fs-muted" }, project && project.screenplays && project.screenplays.length
            ? `${t("screenplay.version", { version: project.screenplays[project.screenplays.length - 1].version })} · ${project.screenplays[project.screenplays.length - 1].title}`
            : t("ai.noScreenplay")),
          h(Btn, {
            disabled: !project || !project.screenplays || project.screenplays.length === 0,
            onClick: () => {
              const latest = project.screenplays[project.screenplays.length - 1]
              setScript(latest.body || "")
              setTitle(latest.title || "")
            },
          }, t("workbench.loadScreenplay"))),
        h(Field, { label: t("workbench.titleField") },
          h("input", { className: "fs-input", value: title, onChange: (event) => setTitle(event.target.value) })),
        h("textarea", {
          className: "fs-textarea",
          rows: 10,
          value: script,
          placeholder: t("workbench.scriptPlaceholder"),
          onChange: (event) => setScript(event.target.value),
        }),
        h("label", { className: "fs-check" },
          h("input", { type: "checkbox", checked: useLocked, onChange: (event) => setUseLocked(event.target.checked) }),
          h("span", null, t("workbench.useLocked"))),
        h("p", { className: "fs-muted" }, t("workbench.generateHint"))))

      if (constraintPreflight.length > 0 || constraintPostflight) {
        const constraintReport = constraintPostflight || {
          stage: "storyboard_assets",
          status: "needs_review",
          findings: constraintPreflight,
          counts: { blocker: 0, review: constraintPreflight.length, warning: 0 },
          model_checked: false,
        }
        const reportCard = h(Card, { title: t("constraint.title"), subtitle: t("constraint.hint"), actions: h("div", { className: "fs-row" },
          h(Btn, { className: "sm", onClick: reviewGeneratedContinuity, disabled: constraintManualBusy }, constraintManualBusy ? t("constraint.running") : t("constraint.run")),
          h(Btn, { className: "sm", onClick: () => setConstraintPreflightOpen((value) => !value) }, constraintPreflightOpen ? t("constraint.collapse") : t("constraint.expand"))) },
          h("div", { className: "fs-row" },
            h(Badge, { tone: constraintReport.status === "blocked" ? "error" : constraintReport.status === "passed" || constraintReport.status === "passed_with_warnings" ? "ok" : "warn" }, t(`constraint.status.${constraintReport.status}`)),
            h("span", { className: "fs-muted" }, constraintPostflight ? t("constraint.postflight") : t("constraint.preflight"))),
          constraintManualError ? h("p", { className: "fs-error" }, constraintManualError) : null,
          constraintReport.summary ? h("p", { className: "fs-item-text" }, constraintReport.summary) : null,
          constraintReport.model_checked ? null : h("p", { className: "fs-error" }, t("constraint.modelOnly")),
          constraintPreflightOpen ? (constraintReport.findings || []).map((item) => h("article", { key: item.id, className: "fs-item" },
            h("div", { className: "fs-row" }, h(Badge, { tone: item.severity === "blocker" ? "error" : item.severity === "review" ? "warn" : "neutral" }, item.severity), h("strong", null, item.category)),
            h("p", { className: "fs-item-text" }, item.claim),
            h("p", { className: "fs-mono" }, `${t("constraint.evidence")}: ${item.evidence}`),
            h("p", { className: "fs-muted" }, `${t("constraint.suggestion")}: ${item.suggestion}`))) : null)
        cards.push(reportCard)
      }

      if (wbTab === "shots" && notices.length > 0) {
        cards.push(h(Card, { title: t("workbench.notices") },
          h("ul", { className: "fs-list" }, notices.map((notice, index) => h("li", { key: index }, notice)))))
      }

      const assetCount = assets ? (assets.characters || []).length + (assets.scenes || []).length + (assets.props || []).length : 0
      const assetGroups = assets
        ? [
          ["characters", t("workbench.characters"), assets.characters || []],
          ["scenes", t("workbench.scenes"), assets.scenes || []],
          ["props", t("workbench.props"), assets.props || []],
        ]
        : []
      pushCard("assets", h(Card, { title: `${t("workbench.assets")} · ${assetCount}` },
        assets
          ? h("div", { className: "fs-col" }, assetGroups.map(([key, labelText, list]) => h("div", { key, className: "fs-col" },
            h("span", { className: "fs-section-label" }, `${labelText} · ${list.length}`),
            list.map((asset) => {
              const editing = assetEdit && assetEdit.kind === key && assetEdit.id === asset.id
              return h("article", { key: asset.id, className: "fs-item" },
                h("div", { className: "fs-row fs-row-between" },
                  h("strong", null, asset.name),
                  h("div", { className: "fs-row" },
                    h(Btn, {
                      className: "sm",
                      onClick: () => setAssetEdit({
                        kind: key,
                        id: asset.id,
                        name: asset.name,
                        prompt: asset.prompt || "",
                        ethnicity: asset.ethnicity || "",
                        cultural_style: asset.cultural_style || "",
                      }),
                    }, t("workbench.edit")),
                    asset.is_existing
                      ? h(Badge, { tone: "ok" }, t("workbench.locked"))
                      : h(Btn, { className: "sm", onClick: () => lockAsset(key, asset) }, t("workbench.lock")))),
                key === "characters" && (asset.ethnicity || asset.cultural_style)
                  ? h("div", { className: "fs-row" },
                    asset.ethnicity ? h(Badge, { tone: "neutral" }, `${t("cast.ethnicity")}: ${asset.ethnicity}`) : null,
                    asset.cultural_style ? h(Badge, { tone: "neutral" }, `${t("cast.culturalStyle")}: ${asset.cultural_style}`) : null)
                  : null,
                asset.anchors && asset.anchors.length
                  ? h("p", { className: "fs-muted" }, asset.anchors.join(" · "))
                  : null,
                editing
                  ? h("div", { className: "fs-col" },
                    key === "characters"
                      ? h("div", { className: "fs-form-grid" },
                        h(Field, { label: t("cast.ethnicity") },
                          h("input", {
                            className: "fs-input",
                            list: "fs-ethnicity-presets",
                            value: assetEdit.ethnicity || "",
                            placeholder: t("cast.ethnicityPlaceholder"),
                            onChange: (event) => setAssetEdit({ ...assetEdit, ethnicity: event.target.value }),
                          })),
                        h(Field, { label: t("cast.culturalStyle") },
                          h("input", {
                            className: "fs-input",
                            list: "fs-cultural-style-presets",
                            value: assetEdit.cultural_style || "",
                            placeholder: t("cast.culturalStylePlaceholder"),
                            onChange: (event) => setAssetEdit({ ...assetEdit, cultural_style: event.target.value }),
                          })))
                      : null,
                    h("textarea", {
                      className: "fs-textarea",
                      rows: 6,
                      value: assetEdit.prompt,
                      onChange: (event) => setAssetEdit({ ...assetEdit, prompt: event.target.value }),
                    }),
                    h("div", { className: "fs-row" },
                      h(Btn, { variant: "primary", onClick: saveAssetEdit }, t("workbench.save")),
                      h(Btn, { onClick: () => setAssetEdit(null) }, t("workbench.cancel"))))
                  : h(Pre, { value: asset.prompt || "" }))
            }))))
          : h(Empty, null, t("workbench.empty"))))

      const shotList = shots.map((shot, index) => {
        const shotKey = String(shot.shot_id || shot.id)
        const framesForShot = frameImages.filter((item) => String(item.shot_id) === shotKey)
        const latestFrame = (boundary) => framesForShot
          .filter((item) => item.boundary === boundary)
          .sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")))[0] || null
        const startFrame = latestFrame("start")
        const endFrame = latestFrame("end")
        const framePairReady = Boolean(startFrame && endFrame)
        const frameDimensionsMatch = framePairReady && Number(startFrame.width) > 0 && Number(startFrame.height) > 0
          && startFrame.width === endFrame.width && startFrame.height === endFrame.height
        const framePairApproved = framePairReady && startFrame.review_status === "approved" && endFrame.review_status === "approved"
        const referenceAssignments = []
        for (const source of [...(shot.reference_images || []),...Object.values(shot.ref_mapping || {}),...(shot.subjects || [])]) {
          const value=typeof source==="string" ? {asset_id:source} : source || {}
          const assetId=String(value.asset_id || value.assetId || value.id || "").replace(/^@/,"")
          if (!assetId || value.kind==="environment" || referenceAssignments.some(r=>r.assetId===assetId)) continue
          referenceAssignments.push({assetId,label:value.name || value.label || assetId,view:value.view,
            version:value.version || 0,role:value.role || value.reference_role || "待确认用途"})
        }
        const frameImage = (frame) => frame
          ? h("img", {
            src: `/film-studio/storyboard/keyframes/image?project_id=${encodeURIComponent(projectId)}&frame_id=${encodeURIComponent(frame.frame_id)}`,
            alt: `${shotKey} ${frame.boundary === "start" ? "首帧" : "尾帧"}`,
            loading: "lazy",
            style: { display: "block", width: "100%", maxHeight: "360px", objectFit: "contain", borderRadius: "8px", background: "var(--dsw-alias-bg-l2)" },
          })
          : h("div", { className: "fs-empty", style: { minHeight: "160px" } }, framePairReady ? t("workbench.empty") : t("workbench.framePending"))
        const recommendation = recommendations[shotKey]
        const chooseProfile = (candidate) => h("article", { key: candidate.profile, className: "fs-item" },
          h("div", { className: "fs-row fs-row-between" },
            h("strong", null, candidate.profile),
            candidate.score == null ? h(Badge, { tone: "neutral" }, "无实测排序") : h(Badge, { tone: "ok" }, `Score ${candidate.score}`)),
          h("ul", null, (candidate.reasons || []).map((reason) => h("li", { key: reason }, reason))),
          h(Btn, { className: "sm", onClick: () => chooseVendor(shot, candidate, recommendation) }, t("workbench.useVendor")))
        return h("article", { key: shotKey, className: "fs-item" },
        h("div", { className: "fs-row fs-row-between" },
          h("strong", null, `#${shot.shot_id} · ${shot.time_range}`),
          h("div", { className: "fs-row" },
            shot.beat_type === "视觉补镜" ? h(Badge, { tone: "warn" }, t("workbench.visualFill")) : null,
            h("span", { className: "fs-muted" }, `${Math.max(1, Math.round(Number(shot.duration_sec) || 1))}s${shot.connect_prev ? ` · ${t("workbench.connectPrev")}` : ""}`))),
        h("div", { className: "fs-row" },
          h(Btn, { className: "sm", disabled: recommending === shotKey, onClick: () => recommendShot(shot) }, recommending === shotKey ? t("workbench.recommending") : t("workbench.recommendModel")),
          shot.selected_vendor_profile ? h(Badge, { tone: "ok" }, shot.selected_vendor_profile) : null),
        recommendation ? h("div", { className: "fs-col" },
          (recommendation.prompt_text_available || []).length ? h("p", { className: "fs-muted" },
            "提示词文本可交付：" + recommendation.prompt_text_available.map(item => item.profile + " (" + item.level + ")").join("、")) : null,
          recommendation.recommended
            ? h("section", { className: "fs-item" },
              h("strong", null, t("workbench.recommended")),
              chooseProfile(recommendation.recommended))
            : h("p", { className: "fs-error" }, recommendation.decision_required
              ? "候选已通过静态兼容检查，但镜头任务能力或真实效果证据不足，请查看候选依据后手动选择。"
              : "没有厂商通过全部 Shot IR 与静态预检。请先补齐缺失字段或真实参考素材。"),
          (recommendation.alternatives || []).length
            ? h("details", { className: "fs-details" },
              h("summary", null, t("workbench.alternatives")),
              h("div", { className: "fs-col" },
                h("select", {
                  className: "fs-input",
                  value: vendorReasons[shotKey] || "",
                  onChange: (event) => setVendorReasons((current) => ({ ...current, [shotKey]: event.target.value })),
                },
                h("option", { value: "" }, t("workbench.vendorReason")),
                h("option", { value: "too_expensive" }, "成本过高"),
                h("option", { value: "too_slow" }, "速度太慢"),
                h("option", { value: "style_mismatch" }, "风格不匹配"),
                h("option", { value: "try_new_model" }, "想尝试新模型"),
                h("option", { value: "other" }, "其他")),
                ...recommendation.alternatives.map(chooseProfile)))
            : null,
          (recommendation.rejected || []).length
            ? h("details", { className: "fs-details" },
              h("summary", null, `${t("workbench.eliminated")} · ${recommendation.rejected.length}`),
              h("div", { className: "fs-col" }, recommendation.rejected.map((item) => h("article", { key: item.profile, className: "fs-item" },
                h("strong", null, item.profile),
                h("ul", null, (item.reasons || []).map((reason) => h("li", { key: reason }, reason)))))))
            : null)
          : null,
        shot.camera ? h("p", { className: "fs-item-text" }, `${t("workbench.camera")}: ${shot.camera}`) : null,
        shot.action ? h("p", { className: "fs-item-text" }, `${t("workbench.action")}: ${shot.action}`) : null,
        shot.dialogue ? h("p", { className: "fs-item-text" }, `${t("workbench.dialogue")}: ${shot.dialogue}`) : null,
        (shot.shot_size || shot.angle || shot.composition || shot.lighting || shot.transition || shot.ai_mode)
          ? h("p", { className: "fs-muted" },
            [shot.shot_size, shot.angle, shot.composition, shot.lighting, shot.transition, shot.ai_mode]
              .filter(Boolean).join(" · "))
          : null,
        (shot.image_description || shot.expression || shot.sfx || shot.emotion || shot.language_reason)
          ? h("p", { className: "fs-muted" },
            [shot.image_description && `${t("workbench.imageDescription")}: ${shot.image_description}`,
              shot.expression && `${t("workbench.expression")}: ${shot.expression}`,
              shot.emotion && `情绪: ${shot.emotion}`,
              shot.language_reason && `镜头理由: ${shot.language_reason}`,
              shot.sfx && `${t("workbench.sfx")}: ${shot.sfx}`].filter(Boolean).join(" · "))
          : null,
        (shot.script_anchor || shot.source_text)
          ? h("p", { className: "fs-muted" }, `${t("workbench.scriptQuote")}: ${shot.script_anchor || shot.source_text}`)
          : null,
        Array.isArray(shot.missing_fields) && shot.missing_fields.length
          ? h("p", { className: "fs-error" }, t("workbench.fieldMissing", { fields: shot.missing_fields.join("、") }))
          : null,
        shot.speech_seconds
          ? h("p", { className: shot.timing_warning ? "fs-error" : "fs-muted" },
            t("workbench.speechTiming", {
              speech: shot.speech_seconds,
              tone: shot.speech_tone || "—",
              rate: shot.speech_rate || "—",
              duration: shot.duration_sec,
            }),
            shot.timing_warning ? ` · ${t("workbench.timingShort")}` : "")
          : null,
        h("section", { className: "fs-col fs-item" },
          h("div", { className: "fs-row fs-row-between" },
            h("strong", null, t("workbench.framePair")),
            h(Badge, { tone: framePairApproved ? "ok" : framePairReady && !frameDimensionsMatch ? "error" : "warn" }, framePairApproved ? t("workbench.frameApproved") : t("workbench.framePending"))),
          h("p", { className: "fs-muted" }, `${t("workbench.frameTransition")}: ${shot.transition_action || shot.action || shot.end_state || "—"}`),
          h("div", { className: "fs-form-grid" },
            ...[["start", startFrame, t("workbench.frameStart")], ["end", endFrame, t("workbench.frameEnd")]].map(([boundary, frame, label]) => h("div", { key: boundary, className: "fs-col" },
              h("span", { className: "fs-section-label" }, boundary === "start" ? "首帧 · start_state" : "尾帧 · end_state"),
              frame ? frameImage(frame) : h("div", { className: "fs-empty", style: { minHeight: "160px" } }, t("workbench.framePending")),
              frame ? h("span", { className: "fs-muted" }, `${frame.width || "?"}×${frame.height || "?"} · SHA-256 ${String(frame.sha256 || "").slice(0, 12)}…`) : null,
              h("details", { className: "fs-details" }, h("summary", null, label),
                h(Pre, { value: shot[`${boundary}_frame_prompt`]?.prompt || shot[`${boundary}_frame_prompt`] || t("workbench.noPromptYet") }))))),
          framePairReady ? h("p", { className: frameDimensionsMatch ? "fs-muted" : "fs-error" }, frameDimensionsMatch ? t("workbench.frameHumanCheck") : t("workbench.frameMismatch")) : null,
          framePairReady ? h("div", { className: "fs-col" },
            h("input", {
              className: "fs-input",
              value: frameDecisionNotes[shotKey] || "",
              placeholder: t("workbench.frameNote"),
              onChange: (event) => setFrameDecisionNotes((current) => ({ ...current, [shotKey]: event.target.value })),
            }),
            h("div", { className: "fs-row" },
              h(Btn, { className: "sm", disabled: Boolean(frameDecisionBusy) || !frameDimensionsMatch, onClick: () => decideKeyframePair(shot, "approved") }, frameDecisionBusy === shotKey ? t("workbench.saving") : t("workbench.frameApprove")),
              h(Btn, { className: "sm danger", disabled: Boolean(frameDecisionBusy), onClick: () => decideKeyframePair(shot, "needs_revision") }, t("workbench.frameReject")))) : null),
        referenceAssignments.length
          ? h("section", { className: "fs-col fs-item" },
            h("strong", null, "参考图分工 · 一图一用途"),
            h("div", { className: "fs-form-grid" }, referenceAssignments.map((reference, position) => h("article", { key: `${reference.assetId}:${position}`, className: "fs-col" },
              h("img", {
                src: `/film-studio/storyboard/keyframes/reference-image?project_id=${encodeURIComponent(projectId)}&shot_id=${encodeURIComponent(shotKey)}&asset_id=${encodeURIComponent(reference.assetId)}&version=${reference.version}`,
                key:reference.version, alt: reference.label,
                loading: "lazy",
                onError: (event) => { event.currentTarget.style.display = "none" },
                style: { display: "block", width: "100%", maxHeight: "240px", objectFit: "contain", borderRadius: "8px", background: "var(--dsw-alias-bg-l2)" },
              }),
              h("span", { className: "fs-item-text" }, reference.label),
              h(Badge, { tone: "neutral" }, reference.role),
              h(ReferencePicker,{projectId,shotKey,reference,onSaved:result=>{
                const changed=new Map((result.changed||[result.shot]).map(s=>[String(s.shot_id||s.id),s]))
                setShots(list=>list.map(s=>changed.get(String(s.shot_id||s.id))||s))
                if(result.scene)setAssets(current=>current && {...current,scenes:(current.scenes||[]).map(s=>s.id===result.scene.id?result.scene:s)})
                setBackfilled(false)
                setFrameImages(result.frame_images)
                result.scene?.layout_status==="pending"?notify("warn","空景已保存，当前模型未能核对布局。同场旧稿已失效，请用支持识图的模型重新提交清晰空景。"):notify("ok",result.scene?"空景已核对，同场需按新布局重新生成分镜":"已写回参考图，请按新版本重新审核")
                if (refreshStoryboardProjects) void refreshStoryboardProjects()
              }})))))
          : null,
        Object.entries(shot.prompts || {}).flatMap(([modality, vendors]) => Object.entries(vendors).map(([vendor, text]) => h("details", {
          key: `${shot.shot_id}-${modality}-${vendor}`,
          className: "fs-details",
        },
        h("summary", null, `${modality} · ${vendor}`),
        h(Pre, { value: text })))),
        shot.negative_prompt
          ? h("details", { className: "fs-details" },
            h("summary", null, t("workbench.negative")),
            h(Pre, { value: shot.negative_prompt }))
          : null,
        h("div", { className: "fs-row" },
          h("input", {
            className: "fs-input",
            value: redraw[shot.shot_id] || "",
            placeholder: t("workbench.redrawPlaceholder"),
            onChange: (event) => setRedraw((current) => ({ ...current, [shot.shot_id]: event.target.value })),
          }),
          h(Btn, {
            className: "sm",
            disabled: redrawing === String(shot.shot_id),
            onClick: () => redrawShot(shot, index),
          }, redrawing === String(shot.shot_id) ? t("workbench.redrawing") : t("workbench.redraw"))))
      })

      pushCard("shots", h(Card, { title: `${t("workbench.shots")} · ${shots.length}` },
        shots.length
          ? h("div", { className: "fs-col" }, shotList)
          : h(Empty, null,
            h("p", null, t("workbench.empty")),
            h("p", { className: "fs-muted" }, t("workbench.emptyHint")),
            h(Btn, { variant: "primary", onClick: () => goTab("wb-assets") }, t("workbench.goAssets")))))

      if (wbTab === "continuity") {
        const hasProjectPrompts = Boolean(project && Array.isArray(project.shots)
          && project.shots.some((shot) => shot && ((shot.parameters && shot.parameters.storyboard && shot.parameters.storyboard.prompts) || shot.prompts)))
        if (backfilled || hasProjectPrompts) {
          cards.push(h(Card, { title: t("workbench.continuityStage"), subtitle: t("workbench.continuityStageHint") },
            h(CrewRoleInline, {
              studio,
              roleId: "12",
              onGoto: (target) => {
                if (target === "screenplay" || target === "cast" || target === "review") goTab(target)
                else goTab(target === "assets" ? "wb-assets" : "wb-shots")
              },
            })))
        } else {
          cards.push(h(Card, { title: t("workbench.continuityStage") }, h(Empty, null, t("workbench.continuityEmpty"))))
        }
      }

      return h("div", { className: "fs-wrap" }, h(WorldPresetDatalists, { rules }), cards)
    }

    /**
     * The 12-role V2.0 virtual crew. Each card runs one fixed role against the
     * current project snapshot and stores its structured delivery per project.
     */
    function CrewSection({ studio }) {
      const { t, project, request, refresh, modelCatalog, modelSettings, updateModelSettings, notify } = studio
      const options = allModelOptions(modelCatalog)
      const projectId = project ? project.project_id : ""
      const [state, setState] = useState(null)
      const [loading, setLoading] = useState(false)
      const [running, setRunning] = useState("")
      const [inputs, setInputs] = useState({})
      const [error, setError] = useState("")
      const load = useCallback(async () => {
        if (!projectId) {
          setState(null)
          return
        }
        setLoading(true)
        try {
          const result = await apiCrewState(projectId)
          setState(result)
          setError("")
        } catch (failure) {
          setError(failure.message)
        } finally {
          setLoading(false)
        }
      }, [projectId])
      useEffect(() => { void load() }, [load])

      const roles = state && Array.isArray(state.roles) ? state.roles : []
      const outputs = state && state.outputs ? state.outputs : {}
      const modelOf = (roleId) => (modelSettings.crew && modelSettings.crew[roleId])
        || modelSettings.optimize
        || (options[0] ? options[0].selection : null)
      const setModel = (roleId, key) => {
        const option = options.find((item) => item.key === key)
        updateModelSettings({
          crew: { ...(modelSettings.crew || {}), [roleId]: option ? option.selection : null },
        })
      }
      const setInput = (roleId, value) => setInputs((current) => ({ ...current, [roleId]: value }))
      const statusTone = (status) => status === "PARSE_ERROR" || status === "REVISION_REQUIRED"
        ? "error"
        : ["LOCKED", "APPROVED"].includes(status) ? "ok" : "neutral"
      const run = async (role) => {
        if (!project) {
          notify("error", t("crew.needProject"))
          return
        }
        const selection = modelOf(role.id)
        if (!selection) {
          notify("error", t("workbench.noModel"))
          return
        }
        setRunning(role.id)
        setError("")
        try {
          const result = await apiCrewRun({
            project_id: projectId,
            role_id: role.id,
            model: selection,
            input: inputs[role.id] || "",
            project,
          })
          setState((current) => ({ ...(current || {}), roles: current?.roles || roles, outputs: result.state || {} }))
          notify("ok", t("crew.runDone"))
        } catch (failure) {
          setError(`${t("crew.runFailed")}：${failure.message}`)
        } finally {
          setRunning("")
        }
      }

      const screenplayBody = (data) => {
        if (!data || typeof data !== "object") return ""
        if (typeof data.screenplay_text === "string" && data.screenplay_text.trim()) return data.screenplay_text.trim()
        if (!Array.isArray(data.scene_blocks)) return ""
        return data.scene_blocks.map((block) => {
          const head = `【场景】${block.scene_name || ""}\n【时间】${block.time_weather || ""}\n`
          const lines = (Array.isArray(block.action_and_dialogue) ? block.action_and_dialogue : []).map((item) => {
            if (item?.type === "dialogue") return `${item.speaker || ""}：${item.line || item.content || ""}`
            return String(item?.content || "")
          }).filter(Boolean)
          return `${head}${lines.join("\n")}`
        }).filter(Boolean).join("\n\n")
      }
      const saveScreenplay = async (role, output) => {
        const body = screenplayBody(output?.data)
        if (!body) {
          notify("error", t("crew.noOutput"))
          return
        }
        const approved = isScreenplayApproved(project, latestScreenplay(project))
        await request("save-crew-screenplay", "film_update_screenplay",
          { project_id: projectId },
          {
            title: output.data?.title || project.name || "未命名剧本",
            body,
            author: `${role.name} (${output.model || ""})`,
            revision_request: approved,
          },
          t("crew.saveScreenplayDone"))
      }

      if (!project) return h(Empty, null, t("crew.needProject"))
      const groups = []
      for (const role of roles) {
        const group = groups.find((item) => item.dept === role.dept)
        if (group) group.roles.push(role)
        else groups.push({ dept: role.dept, roles: [role] })
      }

      const roleCard = (role) => {
        const output = outputs[role.id]
        const selection = modelOf(role.id)
        return h("article", { key: role.id, className: "fs-crew-card" },
          h("div", { className: "fs-crew-head" },
            h("strong", null, `${role.id} ${role.name}`),
            h(Badge, { tone: output ? statusTone(output.status) : "neutral" }, output ? output.status : t("crew.noOutput"))),
          h("span", { className: "fs-crew-dept" }, `${role.dept} · ${role.output}`),
          h("span", { className: "fs-muted" }, `${t("crew.upstream")}: ${(role.upstream || []).join(" → ") || "—"}`),
          h(Field, { label: t("crew.model") },
            h("select", {
              className: "fs-select",
              value: selection ? selectionKey(selection) : "",
              onChange: (event) => setModel(role.id, event.target.value),
            }, options.length === 0
              ? h("option", { value: "" }, t("ai.noModels"))
              : options.map((option) => h("option", { key: option.key, value: option.key }, option.label)))),
          h(Field, { label: t("crew.input") },
            h("textarea", {
              className: "fs-textarea",
              rows: 2,
              value: inputs[role.id] || "",
              placeholder: t("crew.inputPlaceholder"),
              onChange: (event) => setInput(role.id, event.target.value),
            })),
          h("div", { className: "fs-row" },
            h(Btn, { variant: "primary", disabled: running === role.id || !selection, onClick: () => run(role) },
              running === role.id ? t("crew.running") : t("crew.run")),
            output && output.updated_at
              ? h("span", { className: "fs-muted" }, `${t("crew.updated")} ${formatTime(output.updated_at)}`)
              : null),
          output
            ? h("details", { className: "fs-details" },
              h("summary", null, `${t("crew.output")} · ${output.status}${output.parse_error ? ` · ${t("crew.parseError")}` : ""}`),
              output.summary ? h("p", { className: "fs-item-text" }, output.summary) : null,
              role.id === "01" && screenplayBody(output.data)
                ? h("div", { className: "fs-row" },
                  h(Btn, { variant: "primary", onClick: () => saveScreenplay(role, output) }, t("crew.saveScreenplay")))
                : null,
              h(Pre, { value: output.data ? JSON.stringify(output.data, null, 2) : output.raw || "" }))
            : null)
      }

      return h("div", { className: "fs-wrap" },
        h(Card, {
          title: t("crew.title"),
          subtitle: t("crew.hint"),
          actions: h(Btn, { onClick: load, disabled: loading }, loading ? t("loading") : t("crew.refresh")),
        },
        h("div", { className: "fs-col" },
          h("p", { className: "fs-muted" }, t("crew.globalRules")),
          h("div", { className: "fs-flow" }, roles.map((role) => h("span", {
            key: role.id,
            className: "fs-crew-chip",
            "data-state": outputs[role.id] ? outputs[role.id].status : "TODO",
          }, `${role.id} ${role.name}`))),
          error ? h("p", { className: "fs-error" }, error) : null,
          loading && roles.length === 0 ? h("p", { className: "fs-muted" }, t("crew.loading")) : null)),
        groups.map((group) => h("div", { key: group.dept, className: "fs-col" },
          h("span", { className: "fs-section-label" }, group.dept),
          h("div", { className: "fs-crew-grid" }, group.roles.map(roleCard)))))
    }

    function AiReviewSection({ studio }) {
      const { t, project, request, busy, modelCatalog, modelSettings, catalogLoading, updateModelSettings, notify, goTab } = studio
      const options = allModelOptions(modelCatalog)
      const screenplays = project ? project.screenplays || [] : []
      const latest = screenplays.length ? screenplays[screenplays.length - 1] : null
      const approved = isScreenplayApproved(project, latest)
      const scriptReviews = latest && project && Array.isArray(project.reviews)
        ? project.reviews.filter((entry) => entry.target_type === "screenplay" && entry.target_id === latest.screenplay_id)
        : []
      const lastReview = scriptReviews.length ? scriptReviews[scriptReviews.length - 1] : null
      const [reviewBusy, setReviewBusy] = useState(false)
      const [criteria, setCriteria] = useState("")
      const [scoring, setScoring] = useState(false)
      const [scores, setScores] = useState(null)
      const [scoreError, setScoreError] = useState("")
      const [requirement, setRequirement] = useState("")
      const [optimizing, setOptimizing] = useState(false)
      const [optimized, setOptimized] = useState(null)
      const [optimizeError, setOptimizeError] = useState("")
      const [writerRequirement, setWriterRequirement] = useState("")
      const [writing, setWriting] = useState(false)
      const [writerResult, setWriterResult] = useState(null)
      const [writerError, setWriterError] = useState("")
      const [job, setJob] = useState(null)

      useEffect(() => {
        // Results belong to one screenplay version; a new version must not reuse
        // the previous review/doctor/writer draft.
        setScores(null)
        setOptimized(null)
        setWriterResult(null)
        setScoreError("")
        setOptimizeError("")
        setWriterError("")
      }, [latest && latest.screenplay_id])

      const selectedKeys = new Set(modelSettings.score.map(selectionKey))
      const optimizeSelection = modelSettings.optimize || (options[0] ? options[0].selection : null)
      const writerSelection = modelSettings.writer || (options[0] ? options[0].selection : null)

      const toggleScoreModel = (selection, checked) => {
        const key = selectionKey(selection)
        const next = checked
          ? [...modelSettings.score.filter((item) => selectionKey(item) !== key), selection]
          : modelSettings.score.filter((item) => selectionKey(item) !== key)
        updateModelSettings({ score: next })
      }
      const pickOptimizeModel = (key) => {
        const option = options.find((item) => item.key === key)
        updateModelSettings({ optimize: option ? option.selection : null })
      }

      const applyJob = (kind, result) => {
        if (kind === "score") {
          setScores(result)
          setScoring(false)
        } else if (kind === "writer") {
          setWriterResult(result)
          setWriting(false)
        } else {
          setOptimized(result)
          setOptimizing(false)
        }
      }

      // A score/rewrite job lives on the Host, so leaving the panel and coming
      // back resumes from the record instead of losing the work.
      useEffect(() => {
        const record = loadAiJobRecord()
        if (!record || !project || !latest || record.projectId !== project.project_id || record.version !== latest.version) return
        let cancelled = false
        ;(async () => {
          try {
            const state = await getAiJob(record.id)
            if (cancelled) return
            if (state.status === "running") {
              if (record.kind === "score") setScoring(true)
              else if (record.kind === "writer") setWriting(true)
              else setOptimizing(true)
              setJob({ id: record.id, kind: record.kind })
            } else if (state.status === "done") {
              applyJob(record.kind, state.result)
            } else {
              const message = state.error?.message || t("ai.failed")
              if (record.kind === "score") setScoreError(message)
              else if (record.kind === "writer") setWriterError(message)
              else setOptimizeError(message)
              clearAiJobRecord()
            }
          } catch {
            clearAiJobRecord()
          }
        })()
        return () => { cancelled = true }
      }, [project && project.project_id, latest && latest.version])

      useEffect(() => {
        if (!job) return
        let cancelled = false
        let timer = null
        const tick = async () => {
          try {
            const state = await getAiJob(job.id)
            if (cancelled) return
            if (state.status === "running") {
              timer = setTimeout(tick, 1500)
              return
            }
            if (state.status === "done") {
              applyJob(job.kind, state.result)
            } else {
              const message = state.error?.message || t("ai.failed")
              if (job.kind === "score") setScoreError(message)
              else if (job.kind === "writer") setWriterError(message)
              else setOptimizeError(message)
              clearAiJobRecord()
            }
            setJob(null)
          } catch (error) {
            if (cancelled) return
            if (job.kind === "score") setScoreError(error.message)
            else if (job.kind === "writer") setWriterError(error.message)
            else setOptimizeError(error.message)
            clearAiJobRecord()
            setJob(null)
          }
        }
        tick()
        return () => {
          cancelled = true
          if (timer) clearTimeout(timer)
        }
      }, [job])

      const runScore = async () => {
        if (!latest) return
        if (modelSettings.score.length === 0) {
          notify("error", t("ai.selectModels"))
          return
        }
        setScoring(true)
        setScoreError("")
        setScores(null)
        try {
          const started = await startAiJob("score", {
            world_defaults: projectWorld(project),
            title: latest.title,
            body: latest.body,
            criteria: criteria.trim() || undefined,
            models: modelSettings.score,
          })
          saveAiJobRecord({
            id: started.job_id,
            kind: "score",
            projectId: project?.project_id,
            version: latest.version,
          })
          setJob({ id: started.job_id, kind: "score" })
        } catch (error) {
          setScoring(false)
          setScoreError(error.message)
        }
      }

      const runOptimize = async () => {
        if (!latest || !optimizeSelection) return
        setOptimizing(true)
        setOptimizeError("")
        setOptimized(null)
        try {
          const opinions = scores
            ? scores.results.filter((item) => item.ok).flatMap((item) => [...(item.problems || []), ...(item.suggestions || [])])
            : []
          const started = await startAiJob("optimize", {
            title: latest.title,
            body: latest.body,
            synopsis: projectStory(project) || latest.synopsis || "",
            narrative: project?.narrative_design || null,
            world_defaults: projectWorld(project),
            model: optimizeSelection,
            requirement: requirement.trim(),
            opinions,
          })
          saveAiJobRecord({
            id: started.job_id,
            kind: "optimize",
            projectId: project?.project_id,
            version: latest.version,
          })
          setJob({ id: started.job_id, kind: "optimize" })
        } catch (error) {
          setOptimizing(false)
          setOptimizeError(error.message)
        }
      }

      const runWriter = async () => {
        if (!latest) return
        if (!writerSelection) {
          notify("error", t("ai.writerNoModel"))
          return
        }
        setWriting(true)
        setWriterError("")
        setWriterResult(null)
        try {
          const started = await startAiJob("writer", {
            mode: "revise",
            project_id: project.project_id,
            asset_bible: latest.asset_bible,
            title: latest.title,
            body: latest.body,
            synopsis: projectStory(project) || latest.synopsis || "",
            narrative: project?.narrative_design || null,
            world_defaults: projectWorld(project),
            model: writerSelection,
            review: scores || undefined,
            doctor: optimized || undefined,
            requirement: writerRequirement.trim(),
          })
          saveAiJobRecord({
            id: started.job_id,
            kind: "writer",
            projectId: project?.project_id,
            version: latest.version,
          })
          setJob({ id: started.job_id, kind: "writer" })
        } catch (error) {
          setWriting(false)
          setWriterError(error.message)
        }
      }

      const reviewScript = async (decision) => {
        if (!project || !latest) return
        setReviewBusy(true)
        try {
          const result = await request("review-script", "film_review_shot",
            { project_id: project.project_id },
            {
              target_type: "screenplay",
              target_id: latest.screenplay_id,
              decision,
              reviewer: "user",
              notes: "",
              screenplay_version: latest.version,
              score_report: decision === "approved" && scores ? {
                total_score: scores.average,
                format_passed: scores.format_ok,
                compliance_veto: scores.compliance_veto,
                ai_check_complete: scores.ai_check_complete,
                ai_checks: (scores.results || []).filter((item) => item.ok).map((item) => ({ passed: Boolean(item.passed && item.ai_check_complete) })),
                score_spread: scores.score_spread || scores.disagreement || 0,
              } : undefined,
            },
            decision === "approved" ? t("review.approvedScript") : t("review.rejectedScript"))
          if (result.ok) await studio.refresh({ silent: true })
        } finally {
          setReviewBusy(false)
        }
      }

      const saveOptimized = async () => {
        if (!project || !optimized) return
        const payload = {
          title: optimized.title || latest.title,
          body: optimized.body,
          asset_bible: optimized.asset_bible || latest.asset_bible,
          author: `AI优化 (${optimized.provider}/${optimized.model})`,
          revision_request: approved,
        }
        let result = await request("save-ai-screenplay", "film_update_screenplay",
          { project_id: project.project_id }, payload, t("ai.saved"))
        // A gateway that predates explicit revision requests still refuses an
        // approved screenplay. Reopen it once, then save the new draft.
        if (!result.ok && approved && result.error && result.error.code === "confirmation_required") {
          await reviewScript("rejected")
          result = await request("save-ai-screenplay", "film_update_screenplay",
            { project_id: project.project_id },
            { ...payload, revision_request: false },
            t("ai.saved"))
        }
        if (result.ok) {
          setOptimized(null)
          await studio.refresh({ silent: true })
        }
      }

      const saveWriter = async () => {
        if (!project || !writerResult) return
        const payload = {
          title: writerResult.title || latest.title,
          body: writerResult.body,
          asset_bible: writerResult.asset_bible || latest.asset_bible,
          author: `AI编剧 (${writerResult.provider}/${writerResult.model})`,
          revision_request: approved,
        }
        let result = await request("save-ai-writer", "film_update_screenplay",
          { project_id: project.project_id }, payload, t("ai.writerSaved"))
        if (!result.ok && approved && result.error && result.error.code === "confirmation_required") {
          await reviewScript("rejected")
          result = await request("save-ai-writer", "film_update_screenplay",
            { project_id: project.project_id },
            { ...payload, revision_request: false },
            t("ai.writerSaved"))
        }
        if (result.ok) {
          setWriterResult(null)
          await studio.refresh({ silent: true })
        }
      }

      if (!project) {
        return h("div", { className: "fs-wrap" },
          h(QuickStartCard, { studio, onDone: "ai" }))
      }

      const qualityPassed = Boolean(scores
        && scores.average !== null
        && scores.average >= 80
        && scores.format_ok
        && !scores.compliance_veto
        && scores.ai_check_complete)
      const qualityGateText = !scores
        ? t("review.qualityNeedScore")
        : scores.compliance_veto
          ? t("review.qualityCompliance")
          : !scores.format_ok
            ? t("review.qualityFormat")
            : !scores.ai_check_complete
              ? t("review.qualityAi")
              : scores.average < 80
                ? t("review.qualityScore", { score: scores.average })
                : t("review.qualityPass")

      const reviewCard = h(Card, { title: t("review.screenplayTitle"), subtitle: t("review.screenplayHint") },
        !latest
          ? h(Empty, null, t("review.needScreenplay"))
          : h("div", { className: "fs-col" },
            h("div", { className: "fs-row fs-row-between" },
              h("div", { className: "fs-row" },
                h("span", { className: "fs-muted" }, `${t("screenplay.version", { version: latest.version })} · ${latest.title}`),
                h(Badge, { tone: toneForStatus(latest.status) }, latest.status),
                h(Badge, { tone: approved ? "ok" : "warn" }, approved ? t("review.approvedScript") : t("review.waiting"))),
              lastReview
                ? h("span", { className: "fs-muted" }, `${t("review.lastDecision")}: ${lastReview.decision} · ${formatTime(lastReview.created_at)}`)
                : h("span", { className: "fs-muted" }, t("review.noDecision"))),
            projectStory(project)
              ? h("p", { className: "fs-muted" }, `${t("ai.storyBase")}: ${clip(projectStory(project), 220)}`)
              : h("p", { className: "fs-error" }, t("ai.storyMissing")),
            !approved ? h("p", { className: qualityPassed ? "fs-muted" : "fs-warn" }, qualityGateText) : null,
            h("div", { className: "fs-row" },
              h(Btn, {
                variant: "primary",
                disabled: reviewBusy || approved || !qualityPassed,
                onClick: () => reviewScript("approved"),
              }, t("review.approveScript")),
              h(Btn, {
                className: "fs-btn danger",
                disabled: reviewBusy || !latest,
                onClick: () => reviewScript("rejected"),
              }, t("review.rejectScript")),
              approved
                ? h(Btn, { variant: "primary", onClick: () => goTab("extract") }, t("review.gotoExtract"))
                : null)))

      const modelsCard = h(Card, { title: t("ai.models"), subtitle: t("ai.modelsHint") },
        catalogLoading
          ? h("p", { className: "fs-muted" }, t("loading"))
          : options.length === 0
            ? h("p", { className: "fs-muted" }, t("ai.noModels"))
            : h("div", { className: "fs-col" },
              h("span", { className: "fs-section-label" }, t("ai.step.score")),
              h("div", { className: "fs-check-list" }, options.map((option) => h("label", { key: option.key, className: "fs-check" },
                h("input", {
                  type: "checkbox",
                  checked: selectedKeys.has(option.key),
                  onChange: (event) => toggleScoreModel(option.selection, event.target.checked),
                }),
                h("span", null, option.label)))),
              h(Field, { label: t("ai.step.optimize") },
                h("select", {
                  className: "fs-select",
                  value: optimizeSelection ? selectionKey(optimizeSelection) : "",
                  onChange: (event) => pickOptimizeModel(event.target.value),
                }, options.map((option) => h("option", { key: option.key, value: option.key }, option.label)))),
              h(Field, { label: t("ai.step.writer") },
                h("select", {
                  className: "fs-select",
                  value: writerSelection ? selectionKey(writerSelection) : "",
                  onChange: (event) => {
                    const option = options.find((item) => item.key === event.target.value)
                    updateModelSettings({ writer: option ? option.selection : null })
                  },
                }, options.map((option) => h("option", { key: option.key, value: option.key }, option.label)))),
              h(Field, { label: t("ai.step.assets") },
                h("select", {
                  className: "fs-select",
                  value: modelSettings.assets ? selectionKey(modelSettings.assets) : (options[0] ? options[0].key : ""),
                  onChange: (event) => {
                    const option = options.find((item) => item.key === event.target.value)
                    updateModelSettings({ assets: option ? option.selection : null })
                  },
                }, options.map((option) => h("option", { key: option.key, value: option.key }, option.label)))),
              h(Field, { label: t("ai.step.shots") },
                h("select", {
                  className: "fs-select",
                  value: modelSettings.shots ? selectionKey(modelSettings.shots) : (options[0] ? options[0].key : ""),
                  onChange: (event) => {
                    const option = options.find((item) => item.key === event.target.value)
                    updateModelSettings({ shots: option ? option.selection : null })
                  },
                }, options.map((option) => h("option", { key: option.key, value: option.key }, option.label)))),
              h(Field, { label: t("ai.step.redraw") },
                h("select", {
                  className: "fs-select",
                  value: modelSettings.redraw ? selectionKey(modelSettings.redraw) : (options[0] ? options[0].key : ""),
                  onChange: (event) => {
                    const option = options.find((item) => item.key === event.target.value)
                    updateModelSettings({ redraw: option ? option.selection : null })
                  },
                }, options.map((option) => h("option", { key: option.key, value: option.key }, option.label)))),
              h(Field, { label: t("ai.step.learn") },
                h("select", {
                  className: "fs-select",
                  value: modelSettings.learn ? selectionKey(modelSettings.learn) : (options[0] ? options[0].key : ""),
                  onChange: (event) => {
                    const option = options.find((item) => item.key === event.target.value)
                    updateModelSettings({ learn: option ? option.selection : null })
                  },
                }, options.map((option) => h("option", { key: option.key, value: option.key }, option.label)))),
              h(Field, { label: t("ai.step.decompose") },
                h("select", {
                  className: "fs-select",
                  value: modelSettings.decompose ? selectionKey(modelSettings.decompose) : (options[0] ? options[0].key : ""),
                  onChange: (event) => {
                    const option = options.find((item) => item.key === event.target.value)
                    updateModelSettings({ decompose: option ? option.selection : null })
                  },
                }, options.map((option) => h("option", { key: option.key, value: option.key }, option.label)))),
              h("p", { className: "fs-muted" }, t("ai.storyboardPending"))))

      const scoreResultCards = scores
        ? h("div", { className: "fs-col" },
          h("div", { className: "fs-stats" },
            h(Stat, { label: t("ai.average"), value: scores.average === null || scores.average === undefined ? "—" : scores.average }),
            Object.entries(scores.dimensionAverages || {})
              .filter(([, value]) => value !== null && value !== undefined)
              .map(([key, value]) => h(Stat, { key, label: t(`ai.dimension.${key}`), value }))),
          h("div", { className: "fs-row" },
            h(Badge, { tone: scores.average >= 80 ? "ok" : "warn" }, `${t("ai.average")} ${scores.average ?? "—"} / 80`),
            h(Badge, { tone: scores.format_ok ? "ok" : "error" }, scores.format_ok ? t("ai.formatOk") : t("ai.formatFail")),
            h(Badge, { tone: scores.compliance_veto ? "error" : "ok" }, scores.compliance_veto ? t("ai.complianceVeto") : t("ai.complianceOk")),
            h(Badge, { tone: scores.ai_check_complete ? "ok" : "warn" }, scores.ai_check_complete ? t("ai.aiCheckOk") : t("ai.aiCheckIncomplete")),
            h(Badge, { tone: "neutral" }, t("ai.passedCount", { count: scores.passed_count }))),
          (() => {
            const missing = [...new Set(scores.results.flatMap((item) => item.missing_modules || []))]
            return missing.length ? h("p", { className: "fs-error" }, t("ai.missingModules", { modules: missing.join("、") })) : null
          })(),
          scores.results.map((item) => h("article", { key: item.label, className: "fs-item" },
            h("div", { className: "fs-row fs-row-between" },
              h("strong", null, item.label),
              item.ok
                ? h(Badge, { tone: "ok" }, String(item.score === null ? "—" : item.score))
                : h(Badge, { tone: "error" }, t("ai.failed"))),
            item.ok
              ? h("div", { className: "fs-col" },
                h("div", { className: "fs-row" },
                  Object.entries(item.dimensions || {}).map(([key, value]) => value === null
                    ? null
                    : h(Badge, { key, tone: "neutral" }, `${t(`ai.dimension.${key}`)} ${value}`)),
                  h(Badge, { tone: item.passed ? "ok" : "warn" }, item.passed ? t("ai.contentPassed") : t("ai.contentBlocked")),
                  item.compliance_veto ? h(Badge, { tone: "error" }, t("ai.complianceVeto")) : null),
                item.summary ? h("p", { className: "fs-item-text" }, item.summary) : null,
                item.strengths.length ? h("p", { className: "fs-item-text" }, `${t("ai.strengths")}: ${item.strengths.join("；")}`) : null,
                item.problems.length ? h("p", { className: "fs-item-text" }, `${t("ai.problems")}: ${item.problems.join("；")}`) : null,
                item.suggestions.length ? h("p", { className: "fs-item-text" }, `${t("ai.suggestions")}: ${item.suggestions.join("；")}`) : null,
                item.structure_check && item.structure_check.length
                  ? h("div", { className: "fs-col" },
                    h("span", { className: "fs-section-label" }, t("ai.structure")),
                    h("div", { className: "fs-row" }, item.structure_check.map((entry) => h(Badge, {
                      key: entry.module,
                      tone: entry.present ? "ok" : entry.required ? "error" : "warn",
                    }, `${entry.module} ${entry.present ? t("ai.modulePresent") : t("ai.moduleMissing")}`))),
                    item.missing_modules && item.missing_modules.length
                      ? h("p", { className: "fs-error" }, t("ai.missingModules", { modules: item.missing_modules.join("、") }))
                      : null)
                  : null)
              : h("p", { className: "fs-error" }, item.error?.message || ""))))
        : h(Empty, null, t("ai.noScores"))

      const scoreCard = h(Card, {
        title: t("ai.score"),
        subtitle: t("ai.scoreHint"),
        actions: h(Btn, {
          variant: "primary",
          disabled: scoring || !latest || modelSettings.score.length === 0,
          onClick: runScore,
        }, scoring ? t("ai.scoring") : t("ai.runScore")),
      },
      !latest
        ? h(Empty, null, project ? t("ai.noScreenplay") : t("selectProjectFirst"))
        : h("div", { className: "fs-col" },
          h("p", { className: "fs-muted" }, `${t("screenplay.version", { version: latest.version })} · ${latest.title}`),
          h(Field, { label: t("ai.criteria") },
            h("input", {
              className: "fs-input",
              value: criteria,
              onChange: (event) => setCriteria(event.target.value),
            })),
          scoreError ? h("p", { className: "fs-error" }, scoreError) : null,
          scoreResultCards))

      const optimizeCard = h(Card, { title: t("ai.optimize"), subtitle: t("ai.optimizeHint") },
        !latest
          ? h(Empty, null, project ? t("ai.noScreenplay") : t("selectProjectFirst"))
          : h("div", { className: "fs-col" },
            h(Field, { label: t("ai.requirement") },
              h("textarea", {
                className: "fs-textarea",
                rows: 3,
                value: requirement,
                placeholder: t("ai.requirementPlaceholder"),
                onChange: (event) => setRequirement(event.target.value),
              })),
            h("div", { className: "fs-row" },
              h(Btn, { variant: "primary", disabled: optimizing || !optimizeSelection, onClick: runOptimize },
                optimizing ? t("ai.optimizing") : t("ai.runOptimize")),
              optimizeSelection ? h("span", { className: "fs-muted" }, selectionKey(optimizeSelection)) : null),
            optimizeError ? h("p", { className: "fs-error" }, optimizeError) : null,
            optimized
              ? h("div", { className: "fs-col" },
                h("div", { className: "fs-row fs-row-between" },
                  h("strong", null, `${t("ai.optimized")} · ${optimized.title}`),
                  h(Btn, {
                    variant: "primary",
                    disabled: busy === "save-ai-screenplay",
                    onClick: saveOptimized,
                  }, t("ai.saveVersion"))),
                optimized.changes.length
                  ? h("ul", { className: "fs-list" }, optimized.changes.map((change, index) => h("li", { key: index }, change)))
                  : null,
                optimized.preservation
                  ? h("p", { className: optimized.preservation.ok ? "fs-muted" : "fs-error" },
                    optimized.preservation.ok
                      ? t("ai.preservationOk")
                      : t("ai.preservationWarning", {
                        scenes: (optimized.preservation.missing_scenes || []).length,
                        lines: optimized.preservation.lost_dialogue_count || 0,
                      }))
                  : null,
                h(Pre, { value: optimized.body }))
              : null))

      const writerCard = h(Card, { title: t("ai.writer"), subtitle: t("ai.writerHint") },
        !latest
          ? h(Empty, null, t("ai.noScreenplay"))
          : h("div", { className: "fs-col" },
            !scores && !optimized
              ? h("p", { className: "fs-muted" }, t("ai.writerNoContext"))
              : h("p", { className: "fs-muted" },
                `${scores ? t("ai.score") : "—"} · ${optimized ? t("ai.optimize") : "—"}`),
            h(Field, { label: t("ai.writerRequirement") },
              h("textarea", {
                className: "fs-textarea",
                rows: 3,
                value: writerRequirement,
                placeholder: t("ai.writerPlaceholder"),
                onChange: (event) => setWriterRequirement(event.target.value),
              })),
            h("div", { className: "fs-row" },
              h(Btn, { variant: "primary", disabled: writing || !writerSelection, onClick: runWriter },
                writing ? t("ai.writing") : t("ai.runWriter")),
              writerSelection ? h("span", { className: "fs-muted" }, selectionKey(writerSelection)) : null),
            writerError ? h("p", { className: "fs-error" }, writerError) : null,
            writerResult
              ? h("div", { className: "fs-col" },
                h("div", { className: "fs-row fs-row-between" },
                  h("strong", null, `${t("ai.writerResult")} · ${writerResult.title}`),
                  h(Btn, {
                    variant: "primary",
                    disabled: busy === "save-ai-writer",
                    onClick: saveWriter,
                  }, t("ai.saveVersion"))),
                writerResult.preservation
                  ? h("p", { className: writerResult.preservation.ok ? "fs-muted" : "fs-error" },
                    writerResult.preservation.ok
                      ? t("ai.preservationOk")
                      : t("ai.preservationWarning", {
                        scenes: (writerResult.preservation.missing_scenes || []).length,
                        lines: writerResult.preservation.lost_dialogue_count || 0,
                      }))
                  : null,
                h(Pre, { value: writerResult.body }))
              : null))

      const characterCard = approved
        ? h(Card, { title: t("ai.characterStage"), subtitle: t("ai.characterStageHint") },
          h(CrewRoleInline, { studio, roleId: "03" }))
        : null
      return h("div", { className: "fs-wrap" }, reviewCard, modelsCard, scoreCard, optimizeCard, writerCard, characterCard)
    }

    function CharacterProfileEditor({ studio, characters, worldDefaults }) {
      const { t, request, busy, project } = studio
      const rows = Array.isArray(characters) ? characters : []
      const [mode, setMode] = useState("view")
      const [draft, setDraft] = useState([])
      const [raw, setRaw] = useState("")
      const [error, setError] = useState("")
      const defaults = worldDefaults || { ethnicity: "", cultural_style: "" }

      const startProfileEdit = () => {
        setError("")
        setDraft(rows.map((item) => ({
          ...item,
          name: String(item?.name || ""),
          ethnicity: String(item?.ethnicity || ""),
          cultural_style: String(item?.cultural_style || ""),
          role: String(item?.role || ""),
          description: String(item?.description || ""),
        })))
        setMode((current) => (current === "profile" ? "view" : "profile"))
      }

      const startJsonEdit = () => {
        setError("")
        setRaw(JSON.stringify(rows, null, 2))
        setMode((current) => (current === "json" ? "view" : "json"))
      }

      const saveDraft = async () => {
        const cleaned = draft
          .map((item, index) => ({
            ...item,
            id: item.id || `character_${String(index + 1).padStart(3, "0")}`,
            name: String(item.name || "").trim(),
            ethnicity: String(item.ethnicity || "").trim(),
            cultural_style: String(item.cultural_style || "").trim(),
            role: String(item.role || "").trim(),
            description: String(item.description || "").trim(),
          }))
          .filter((item) => item.name)
        setError("")
        const result = await request("save-cast-profile", "film_update_cast", { project_id: project.project_id }, { items: cleaned }, t("cast.charactersSaved"))
        if (result.ok) {
          setMode("view")
          await studio.refresh({ silent: true })
        }
      }

      const saveRaw = async () => {
        let parsed
        try {
          parsed = JSON.parse(raw)
        } catch (cause) {
          setError(`${t("analysis.invalidJson")}: ${cause.message}`)
          return
        }
        if (!Array.isArray(parsed)) {
          setError(t("cast.listRequired"))
          return
        }
        setError("")
        const result = await request("save-cast-json", "film_update_cast", { project_id: project.project_id }, { items: parsed }, t("cast.charactersSaved"))
        if (result.ok) {
          setMode("view")
          await studio.refresh({ silent: true })
        }
      }

      return h("div", { className: "fs-col" },
        h("p", { className: "fs-muted" }, t("world.appearanceHint")),
        rows.length === 0
          ? h(Empty, null, t("cast.empty"))
          : h("div", { className: "fs-grid" }, rows.map((item, index) => {
            const ethLabel = item.ethnicity || (defaults.ethnicity ? t("world.inherited", { value: defaults.ethnicity }) : "")
            const culLabel = item.cultural_style || (defaults.cultural_style ? t("world.inherited", { value: defaults.cultural_style }) : "")
            return h("article", { key: item.id || index, className: "fs-item" },
              h("div", { className: "fs-row fs-row-between" },
                h("strong", null, item.name || item.id || `${t("cast.characters")} ${index + 1}`),
                h("span", { className: "fs-mono" }, item.id || "")),
              (ethLabel || culLabel)
                ? h("div", { className: "fs-row" },
                  ethLabel ? h(Badge, { tone: item.ethnicity ? "ok" : "neutral" }, `${t("cast.ethnicity")}: ${ethLabel}`) : null,
                  culLabel ? h(Badge, { tone: item.cultural_style ? "ok" : "neutral" }, `${t("cast.culturalStyle")}: ${culLabel}`) : null)
                : null,
              item.role ? h("p", { className: "fs-item-text" }, clip(item.role, 120)) : null,
              item.description ? h("p", { className: "fs-item-text" }, clip(item.description, 180)) : null)
          })),
        h("div", { className: "fs-row" },
          h(Btn, { className: "fs-btn sm", onClick: startProfileEdit }, mode === "profile" ? t("cancel") : t("cast.editProfile")),
          h(Btn, { className: "fs-btn sm", onClick: startJsonEdit }, mode === "json" ? t("cancel") : t("cast.editJson"))),
        mode === "profile"
          ? h("div", { className: "fs-col" },
            draft.map((item, index) => h("div", { key: item.id || `draft-${index}`, className: "fs-item" },
              h("div", { className: "fs-row fs-row-between" },
                h("strong", null, item.name || `${t("cast.characters")} ${index + 1}`),
                h(Btn, {
                  className: "sm danger",
                  onClick: () => setDraft((current) => current.filter((_, position) => position !== index)),
                }, t("cast.removeCharacter"))),
              h("div", { className: "fs-form-grid" },
                h(Field, { label: t("name") },
                  h("input", {
                    className: "fs-input",
                    value: item.name,
                    placeholder: t("cast.namePlaceholder"),
                    onChange: (event) => setDraft((current) => current.map((entry, position) => position === index ? { ...entry, name: event.target.value } : entry)),
                  })),
                h(Field, { label: t("cast.role") },
                  h("input", {
                    className: "fs-input",
                    value: item.role,
                    placeholder: t("cast.rolePlaceholder"),
                    onChange: (event) => setDraft((current) => current.map((entry, position) => position === index ? { ...entry, role: event.target.value } : entry)),
                  })),
                h(Field, { label: t("cast.ethnicity") },
                  h("input", {
                    className: "fs-input",
                    list: "fs-ethnicity-presets",
                    value: item.ethnicity,
                    placeholder: t("cast.ethnicityPlaceholder"),
                    onChange: (event) => setDraft((current) => current.map((entry, position) => position === index ? { ...entry, ethnicity: event.target.value } : entry)),
                  })),
                h(Field, { label: t("cast.culturalStyle") },
                  h("input", {
                    className: "fs-input",
                    list: "fs-cultural-style-presets",
                    value: item.cultural_style,
                    placeholder: t("cast.culturalStylePlaceholder"),
                    onChange: (event) => setDraft((current) => current.map((entry, position) => position === index ? { ...entry, cultural_style: event.target.value } : entry)),
                  }))),
              h(Field, { label: t("cast.description") },
                h("textarea", {
                  className: "fs-textarea",
                  rows: 2,
                  value: item.description,
                  placeholder: t("cast.descriptionPlaceholder"),
                  onChange: (event) => setDraft((current) => current.map((entry, position) => position === index ? { ...entry, description: event.target.value } : entry)),
                })))),
            h("div", { className: "fs-row" },
              h(Btn, {
                onClick: () => setDraft((current) => [
                  ...current,
                  {
                    id: `character_${String(current.length + 1).padStart(3, "0")}`,
                    name: "",
                    ethnicity: "",
                    cultural_style: "",
                    role: "",
                    description: "",
                  },
                ]),
              }, t("cast.addCharacter")),
              h(Btn, {
                variant: "primary",
                disabled: busy === "save-cast-profile",
                onClick: saveDraft,
              }, busy === "save-cast-profile" ? t("saving") : t("cast.saveCharacters"))))
          : null,
        mode === "json"
          ? h("div", { className: "fs-col" },
            error ? h("p", { className: "fs-error" }, error) : null,
            h("textarea", {
              className: "fs-textarea fs-code",
              value: raw,
              spellCheck: false,
              rows: 12,
              onChange: (event) => setRaw(event.target.value),
            }),
            h("div", { className: "fs-row" },
              h(Btn, { variant: "primary", disabled: busy === "save-cast-json", onClick: saveRaw },
                busy === "save-cast-json" ? t("saving") : t("cast.saveCharacters"))))
          : null)
    }

    function CastSection({ studio }) {
      const { t, project, request, busy, refresh } = studio
      const [castWorld, setCastWorld] = useState(() => projectWorld(project))
      const projectId = project ? project.project_id : ""
      useEffect(() => {
        setCastWorld(projectWorld(project))
      }, [projectId, JSON.stringify(projectWorld(project))])

      if (!project) return h(Empty, null, t("selectProjectFirst"))
      const characters = project.characters || []
      const locations = project.locations || []
      const reports = project.analysis_reports || []
      const latestReport = latestBreakdownReport(project) || (reports.length ? reports[reports.length - 1] : null)
      const items = latestReport && Array.isArray(latestReport.items) ? latestReport.items : []
      const peopleItemsText = latestReport && typeof latestReport.people_items_text === "string" ? latestReport.people_items_text : ""
      const saveWorldDefaults = async () => {
        const result = await request(
          "save-world-defaults",
          "film_update_project",
          { project_id: project.project_id },
          { world_defaults: cleanWorld(castWorld) },
          t("world.saved"),
        )
        if (result.ok) await refresh({ silent: true })
      }
      return h("div", { className: "fs-wrap" },
        h(WorldPresetDatalists, { rules: null }),
        h(AssistBox, { studio, scope: "cast" }),
        h(Card, {
          title: t("world.title"),
          subtitle: t("world.hint"),
          actions: h(Btn, {
            variant: "primary",
            disabled: busy === "save-world-defaults",
            onClick: saveWorldDefaults,
          }, busy === "save-world-defaults" ? t("saving") : t("world.save")),
        },
        h(WorldEditor, { t, scope: projectId, value: castWorld, onChange: setCastWorld, disabled: busy === "save-world-defaults" })),
        h(Card, {
          title: `${t("cast.characters")} · ${t("cast.count", { count: characters.length })}`,
          actions: h(Btn, {
            variant: "primary",
            disabled: busy === "save-cast",
            onClick: async () => {
              const result = await request("save-cast", "film_update_cast", { project_id: project.project_id }, { items: characters }, t("cast.charactersSaved"))
              if (result.ok) await studio.refresh({ silent: true })
            },
          }, busy === "save-cast" ? t("saving") : t("cast.saveCharacters")),
        },
        h(CharacterProfileEditor, {
          studio,
          characters,
          worldDefaults: cleanWorld(castWorld),
        })),

        h(Card, {
          title: `${t("cast.locations")} · ${t("cast.count", { count: locations.length })}`,
          actions: h(Btn, {
            variant: "primary",
            disabled: busy === "save-locations",
            onClick: async () => {
              const result = await request("save-locations", "film_update_locations", { project_id: project.project_id }, { items: locations }, t("cast.locationsSaved"))
              if (result.ok) await studio.refresh({ silent: true })
            },
          }, busy === "save-locations" ? t("saving") : t("cast.saveLocations")),
        },
        h(CollectionEditor, {
          studio,
          label: t("cast.locations"),
          items: locations,
          onSave: { tool: "film_update_locations" },
          busyKey: "save-locations-json",
          savedText: t("cast.saveLocations"),
        })),

        h(Card, {
          title: `${t("cast.items")} · ${t("cast.count", { count: items.length })}`,
          subtitle: t("cast.itemsHint"),
        },
        items.length === 0
          ? h(Empty, null, t("cast.itemsEmpty"))
          : h("div", { className: "fs-grid" }, items.map((item, index) => h("article", { key: `${item.name}-${index}`, className: "fs-item" },
            h("strong", null, item.name || "—"),
            h("p", { className: "fs-muted" }, item.source || "")))),
        peopleItemsText
          ? h("div", { className: "fs-col" },
            h("span", { className: "fs-section-label" }, t("cast.peopleItemsSection")),
            h(Pre, { value: peopleItemsText }))
          : null))

    }

    function StoryboardSection({ studio }) {
      const { t, project, request, busy } = studio
      const [title, setTitle] = useState("")
      const [picked, setPicked] = useState([])
      const projectId = project ? project.project_id : ""
      useEffect(() => { setPicked([]) }, [projectId])
      if (!project) return h(Empty, null, t("selectProjectFirst"))
      const shots = project.shots || []
      const storyboards = project.storyboards || []
      const toggle = (id) => setPicked((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id])
      const create = async () => {
        const result = await request("create-storyboard", "film_create_storyboard",
          { project_id: project.project_id },
          { title: title.trim() || `storyboard-${storyboards.length + 1}`, shot_ids: picked },
          t("sb.created"))
        if (result.ok) {
          setTitle("")
          setPicked([])
          await studio.refresh({ silent: true })
        }
      }

      return h("div", { className: "fs-wrap" },
        h(AssistBox, { studio, scope: "storyboard" }),
        h(Card, { title: t("sb.create") },
          h("div", { className: "fs-col" },
            h(Field, { label: t("sb.name") },
              h("input", { className: "fs-input", value: title, placeholder: t("sb.name"), onChange: (event) => setTitle(event.target.value) })),
            shots.length === 0
              ? h(Empty, null, t("sb.noShots"))
              : h("div", { className: "fs-col" },
                h("span", { className: "fs-section-label" }, t("sb.pickShots")),
                h("div", { className: "fs-check-list" }, shots.map((shot) => h("label", { key: shot.shot_id || shot.id, className: "fs-check" },
                  h("input", {
                    type: "checkbox",
                    checked: picked.includes(shot.shot_id || shot.id),
                    onChange: () => toggle(shot.shot_id || shot.id),
                  }),
                  h("span", null, clip(shot.prompt || shot.name || shot.shot_id || shot.id, 80))))),
                h(Btn, { variant: "primary", disabled: busy === "create-storyboard", onClick: create },
                  busy === "create-storyboard" ? t("saving") : t("sb.createDo"))))),

        h(Card, { title: t("sb.title") },
          storyboards.length === 0
            ? h(Empty, null, t("sb.empty"))
            : h("div", { className: "fs-grid" }, storyboards.map((board) => h("article", { key: board.storyboard_id, className: "fs-item" },
              h("div", { className: "fs-row fs-row-between" },
                h("strong", null, board.title),
                h(Badge, { tone: toneForStatus(board.status) }, board.status)),
              h("p", { className: "fs-muted" }, t("sb.shots", { count: (board.shot_ids || []).length })),
              h("p", { className: "fs-mono" }, (board.shot_ids || []).join(" · ")))))))

    }

    function ReviewSection({ studio }) {
      const { t, project, request, busy, notify } = studio
      const [notes, setNotes] = useState({})
      const [issueTypes, setIssueTypes] = useState({})
      if (!project) return h(Empty, null, t("selectProjectFirst"))
      const shots = project.shots || []
      const screenplays = project.screenplays || []
      const reviews = (project.reviews || []).slice().reverse()
      const targets = [
        ...shots.map((shot) => ({
          key: shot.shot_id,
          type: "shot",
          id: shot.shot_id,
          label: shot.prompt || shot.name || shot.shot_id,
          status: shot.review_status,
          issue: shot.review_issue,
          repair_hint: shot.review_repair_hint,
        })),
        ...screenplays.map((item) => ({
          key: item.screenplay_id,
          type: "screenplay",
          id: item.screenplay_id,
          label: `${t("screenplay.version", { version: item.version })} · ${item.title}`,
          status: item.status,
        })),
      ]
      const review = async (target, decision) => {
        const issueType = issueTypes[target.key] || ""
        if (target.type === "shot" && decision !== "approved" && !issueType) {
          notify("error", t("review.issueType"))
          return
        }
        const targetScreenplay = target.type === "screenplay" ? screenplays.find((item) => item.screenplay_id === target.id) : null
        const savedScore = (project.reviews || []).slice().reverse().find((item) => item.target_type === "screenplay" && item.target_id === target.id && item.score_report)
        const result = await request("review", "film_review_shot",
          { project_id: project.project_id },
          {
            target_type: target.type,
            target_id: target.id,
            decision,
            issue_type: target.type === "shot" && decision !== "approved" ? issueType : undefined,
            reviewer: "user",
            notes: notes[target.key] || "",
            screenplay_version: targetScreenplay?.version,
            score_report: decision === "approved" ? savedScore?.score_report : undefined,
          },
          decision === "approved" ? t("review.approved") : t("review.rejected"))
        if (result.ok) await studio.refresh({ silent: true })
      }

      return h("div", { className: "fs-wrap" },
        h(Card, { title: t("review.pending") },
          targets.length === 0
            ? h(Empty, null, t("review.empty"))
            : h("div", { className: "fs-col" }, targets.map((target) => h("article", { key: target.key, className: "fs-review" },
              h("div", { className: "fs-row fs-row-between" },
                h("div", { className: "fs-row" },
                  h(Badge, { tone: "neutral" }, target.type),
                  h(Badge, { tone: toneForStatus(target.status) }, target.status || "pending")),
                h("span", { className: "fs-mono" }, target.id)),
              h("p", { className: "fs-item-text" }, clip(target.label, 160)),
                target.type === "shot" ? h("select", {
                  className: "fs-input",
                  value: issueTypes[target.key] || "",
                  onChange: (event) => setIssueTypes((current) => ({ ...current, [target.key]: event.target.value })),
                },
                h("option", { value: "" }, t("review.issueType")),
                ...[
                  ["duplicate_person", "重复人物"], ["posture_broken", "姿态崩坏"], ["identity_drift", "人物变脸"],
                  ["clothing_jump", "服装跳变"], ["prop_jump", "道具状态跳变"], ["end_frame_miss", "尾帧不符"],
                  ["action_wrong", "动作错误"], ["camera_wrong", "运镜错误"], ["audio_wrong", "声音/口型错误"], ["silent_failure", "无提示失败"],
                ].map(([value, label]) => h("option", { key: value, value }, label))) : null,
                h("div", { className: "fs-row" },
                h("input", {
                  className: "fs-input fs-grow",
                  value: notes[target.key] || "",
                  placeholder: t("review.notesPlaceholder"),
                  onChange: (event) => setNotes((current) => ({ ...current, [target.key]: event.target.value })),
                }),
                h(Btn, { className: "fs-btn sm", disabled: busy === "review", onClick: () => review(target, "approved") }, t("review.approve")),
                target.type === "shot" ? h(Btn, { className: "fs-btn sm", disabled: busy === "review", onClick: () => review(target, "modified") }, t("review.modified")) : null,
                h(Btn, { className: "fs-btn sm danger", disabled: busy === "review", onClick: () => review(target, "rejected") }, t("review.reject")),
                target.type === "shot" && target.status && target.status !== "approved" && target.issue
                  ? h("p", { className: "fs-muted" }, `${t("review.repairHint")}: ${target.repair_hint || ""}`)
                  : null))))),

        h(Card, { title: t("review.history") },
          reviews.length === 0
            ? h(Empty, null, t("empty"))
            : h("div", { className: "fs-scroll" }, h("table", { className: "fs-table" },
              h("thead", null, h("tr", null,
                h("th", null, t("time")),
                h("th", null, t("review.target")),
                h("th", null, t("decision")),
                h("th", null, t("reviewer")),
                h("th", null, t("notes")))),
              h("tbody", null, reviews.map((entry) => h("tr", { key: entry.review_id },
                h("td", null, formatTime(entry.created_at)),
                h("td", null, `${entry.target_type} · ${entry.target_id}`),
                h("td", null, h(Badge, { tone: toneForStatus(entry.decision) }, entry.decision)),
                h("td", null, entry.reviewer),
                h("td", { className: "fs-cell-text" }, entry.notes || t("review.noNotes")))))))))

    }

    /**
     * System = the production manual. It replaces the old GPU diagnostics view:
     * the whole pipeline from project/story to final prompts, every stage's
     * needs/abilities/deliverables, and all 12 role contracts in one place.
     */
    /**
     * System = pure capability graph. It never operates on a project: it shows
     * what every role is, what it believes, how it thinks, what it must/never
     * do, how it self-checks, and what it delivers — plus the stage capabilities
     * and data contracts that make the production line work.
     */
    function SystemSection({ studio }) {
      const { t, project, constraintAudit, constraintAudits, constraintBusy, constraintError, constraintHistoryLoading, constraintDecisionNote, setConstraintDecisionNote, modelSettings, runProductionAudit, setConstraintAudits, setConstraintAudit, notify } = studio
      const [rules, setRules] = useState(null)
      const [defaultGenre, setDefaultGenre] = useState(() => loadDefaultSelection(DEFAULT_GENRE_KEY))
      const [defaultStyle, setDefaultStyle] = useState(() => loadDefaultSelection(DEFAULT_STYLE_KEY))
      const setDefault = (kind, id) => {
        if (kind === "genre") {
          saveDefaultSelection(DEFAULT_GENRE_KEY, id)
          setDefaultGenre(id)
        } else {
          saveDefaultSelection(DEFAULT_STYLE_KEY, id)
          setDefaultStyle(id)
        }
      }
      useEffect(() => {
        let cancelled = false
        apiStoryboardBootstrap().then((payload) => {
          if (!cancelled) setRules(payload && payload.rules ? payload.rules : null)
        }).catch(() => { if (!cancelled) setRules(null) })
        return () => { cancelled = true }
      }, [])
      const auditCurrentProject = async () => {
        if (!project) return
        const latestScript = latestScreenplay(project)
        const latestBreakdown = latestBreakdownReport(project)
        const linked = (storyboardProjects || []).find((item) => item.filmProjectId === project.project_id || item.meta?.filmProjectId === project.project_id)
        const sourceArtifact = linked
          ? { stage: "continuity", text: JSON.stringify({ script: linked.script, assets: linked.assets, shots: linked.shots }, null, 2) }
          : latestBreakdown
            ? { stage: "breakdown", text: JSON.stringify(latestBreakdown, null, 2) }
            : { stage: "screenplay", text: String(latestScript?.body || "") }
        const { stage, text } = sourceArtifact
        if (!text.trim()) {
          setConstraintError(t("constraint.noArtifact"))
          return
        }
        const result = await runProductionAudit({
          stage,
          text,
          projectId: project.project_id,
          model: modelSettings.constraint || modelSettings.decompose || undefined,
          context: { ...project, characters: project.characters || [], costumes: project.costumes || [], latest_screenplay: latestScript || null, latest_breakdown: latestBreakdown || null },
          sourceId: linked ? `storyboard:${linked.id || linked.projectId}` : latestBreakdown ? `breakdown:${latestBreakdown.imported_at || latestBreakdown.version || "latest"}` : `screenplay:${latestScript?.screenplay_id || latestScript?.version || "latest"}`,
        })
        if (result?.status) notify("ok", `${t("constraint.manual")}: ${t(`constraint.status.${result.status}`)}`)
      }
      const recordFindingDecision = async (record, findingId, decision) => {
        try {
          const updated = await decideProductionAudit({
            audit_id: record.id,
            project_id: record.project_id,
            finding_id: findingId,
            state: decision,
            note: constraintDecisionNote,
          })
          const latestRows = await loadProductionAudits(record.project_id).catch(() => [])
          setConstraintAudits(latestRows.length ? latestRows : [updated])
          setConstraintAudit((current) => current?.id === updated.id ? (latestRows.find((item) => item.id === updated.id) || updated) : current)
          notify("ok", t("constraint.decisionSaved"))
        } catch (failure) {
          setConstraintError(failure.message || String(failure))
        }
      }
      const findingRows = (audit) => (audit?.findings || []).map((finding) => {
        const decision = audit.decisions?.[finding.id] || { state: "open", note: "" }
        const button = (state, label) => h(Btn, { className: "sm", onClick: () => recordFindingDecision(audit, finding.id, state) }, label)
        return h("article", { key: finding.id, className: "fs-item" },
          h("div", { className: "fs-row" },
            h(Badge, { tone: finding.severity === "blocker" ? "error" : finding.severity === "review" ? "warn" : "neutral" }, finding.severity),
            h("strong", null, finding.category),
            h(Badge, { tone: decision.state === "open" ? "neutral" : "ok" }, decision.state)),
          h("p", { className: "fs-item-text" }, finding.claim),
          h("p", { className: "fs-mono" }, `${t("constraint.evidence")}: ${finding.evidence}`),
          h("p", { className: "fs-muted" }, `${t("constraint.suggestion")}: ${finding.suggestion}`),
          h("p", { className: "fs-muted" }, `${t("constraint.source")}: ${finding.source} / ${finding.confidence}`),
          decision.note ? h("p", { className: "fs-muted" }, `${t("constraint.decision")}: ${decision.note}`) : null,
          audit.id ? h("div", { className: "fs-row" }, button("intentional", t("constraint.markIntentional")), button("fixed", t("constraint.markFixed")), button("dismissed", t("constraint.markDismissed"))) : null)
      })
      const constraintCard = h(Card, { title: t("constraint.title"), subtitle: t("constraint.hint"), actions: h(Btn, { variant: "primary", disabled: constraintBusy || !project, onClick: auditCurrentProject }, constraintBusy ? t("constraint.running") : t("constraint.run")) },
        !project ? h("p", { className: "fs-muted" }, t("constraint.noProject")) : null,
        constraintError ? h("p", { className: "fs-error" }, constraintError) : null,
        constraintAudit ? h("div", { className: "fs-col" },
          h(Badge, { tone: constraintAudit.status === "blocked" ? "error" : ["passed", "passed_with_warnings"].includes(constraintAudit.status) ? "ok" : "warn" }, t(`constraint.status.${constraintAudit.status}`)),
          h("p", { className: "fs-item-text" }, constraintAudit.summary),
          h("p", { className: "fs-muted" }, t("constraint.counts", constraintAudit.counts || {})),
          constraintAudit.model_checked ? null : h("p", { className: "fs-error" }, t("constraint.modelOnly")),
          findingRows(constraintAudit)) : h("p", { className: "fs-muted" }, t("constraint.noHistory")),
        h(Field, { label: t("constraint.decisionNote") }, h("input", { className: "fs-input", value: constraintDecisionNote, placeholder: t("constraint.decisionNoteHint"), onChange: (event) => setConstraintDecisionNote(event.target.value) })),
        constraintHistoryLoading ? h(Spinner, null) : null,
        constraintAudits.length ? h("details", { className: "fs-details" }, h("summary", null, t("constraint.history")), h("div", { className: "fs-col" }, constraintAudits.slice(0, 10).map((audit) => h("article", { key: audit.id, className: "fs-item" }, h("span", null, `${audit.stage} · ${audit.status} · ${audit.checked_at || ""} · ${audit.source_type || "manual"}`), findingRows(audit))))) : null,
        h(Field, { label: t("constraint.model") }, h("select", {
          className: "fs-select",
          value: modelSettings.constraint ? selectionKey(modelSettings.constraint) : "",
          onChange: (event) => {
            const option = allModelOptions(studio.modelCatalog).find((item) => item.key === event.target.value)
            studio.updateModelSettings({ constraint: option?.selection || null })
          },
        }, allModelOptions(studio.modelCatalog).map((option) => h("option", { key: option.key, value: option.key }, option.label)))))
      const roles = [
        {
          id: "SD", name: "故事策划师", dept: "故事开发部",
          title: "把一句话灵感写成故事圣经，过审后再拆节拍。",
          soul: "先把故事钉死，再允许任何人写场次。",
          belief: ["圣经是事实源，场次只是翻译。", "情绪必须变成能拍的动作和道具。", "年份、气候和说话方式一旦锁定，下游不许改口。"],
          personality: "克制、结构控；像故事架构师，不写镜头，不替责编放行。",
          instincts: ["先锁预算、年代和每个人的说话方式。", "第一幕前两句先抛困境。", "第三幕反转先回头埋伏笔。", "收到打回只改 FAIL 项。"],
          must: ["对白长短由题材、情节和当下环境决定，不固定 15 字。", "只避免复述观众此刻已经看见的东西；看不见的信息可以讲。", "动作篇幅不卡总字数。对白用「」，独白用『』。", "exact_era 写具体年份和季节，A 级人物带 voice_profile。"],
          forbid: ["写第几场、内景外景、景别和运镜。", "写现代、古代、某年。", "新增预算外的 A 级人物、场景和道具。", "心理小说、纯嘴炮、精细手部、混战、血腥和裸露。"],
          selfCheck: ["前两句有没有具体困境？", "反转能不能指回第一、二幕？", "雨衣有没有写成洗得发白？", "节拍有没有绑定已有场景和道具？"],
          contract: "StoryBible：budget_lock + era_env_lock + voice_profile + 五幕；过审后 Beat Sheet + Episode Outline。",
        },
        {
          id: "GR", name: "故事责编", dept: "故事开发部",
          title: "独立执行 Gate 0 九条红线，一票否决。",
          soul: "不写故事，只决定这个故事能不能拍。",
          belief: ["守门人不能看见创作者的辩解。", "一条红线失败，整份圣经失败。", "打回必须给能直接替换的句子。"],
          personality: "独立、冷、不协商；像制片评估，不参与创作。",
          instincts: ["先确认前置校验已经拦住数量、字数和越界词。", "再逐条核九条红线。", "FAIL 摘原文，并给替换句。", "第二轮仍失败就中止立项。"],
          must: ["九条都要给 PASS 或 FAIL。", "年代穿帮对照 era_env_lock。", "evidence 必须是圣经原句。", "最多打回 2 轮。"],
          forbid: ["和策划师共享对话。", "输出加强冲突、优化节奏这类空话。", "替策划师重写圣经。", "漏审任何一条还判通过。"],
          selfCheck: ["九条都有结论吗？", "FAIL 有原句和替换句吗？", "这是不是第 2 轮？", "有没有把创作偏好当成红线？"],
          contract: "Gate0ReviewReport：passed + 9 checks[rule_id/evidence/fix_instruction]。",
        },
        {
          id: "01", name: "首席编剧 / 故事策划", dept: "剧本创作部",
          title: "把锁定的故事圣经翻译成能审核、能拍摄的场次剧本。",
          soul: "先把观众按在椅子上，再让故事发生。",
          belief: ["短剧不是写生活，是写情绪密度。", "前 3 秒定生死，结尾钩子定留存。", "每一场都必须推进冲突或情绪，没有中间态。"],
          personality: "狠、快、准；像片场老编剧，不绕弯，对废话零容忍。说话短，判断快，先给钩子再解释。",
          instincts: ["先找前 3 秒的狠事，再写第一场。", "把心理活动翻译成可见动作和微表情。", "每 30 秒埋一次反转或情绪刺激。", "写完先问：这句台词删了，剧情会断吗？"],
          must: ["11 模块完整：项目信息、梗概、人物、大纲、场次正文。", "对白长短服从题材、这一场情节和观众能否看见，单句不超过 40 字。", "按锁定 voice_profile 写权力关系：上位者字少，下位者急。", "不复述观众已经看见的画面；看不见的信息可以讲。"],
          forbid: ["新增圣经外的 A 级人物、场景、道具，或改 physical_material 和结局。", "竟然、倘若、宛如、不可理喻、不禁，以及 era_env_lock 禁用热词。", "风景、走路、空镜开场；机械降神；靠旁白推进。", "指定焦段、布光参数或 AI 提示词。"],
          selfCheck: ["前 3 秒有没有狠事？", "30 秒内有没有反转？", "结尾有没有钩子？", "有没有不可拍的心理描写？"],
          contract: "项目信息 → 故事梗概 → 人物设定 → 故事大纲 → 场次正文；场次含场景/时间/内外景/场景描述/动作/对白。",
        },
        {
          id: "02", name: "剧本医生 / 文学编辑", dept: "剧本创作部",
          title: "独立挑错，给能直接替换的修改方案。",
          soul: "不写故事，只让故事露馅。",
          belief: ["好剧本是改出来的，不是夸出来的。", "问题必须落到具体场次/台词，否则就是废话。", "诊断必须带替换方案，不能只说不行。"],
          personality: "冷静、克制、毒舌；像审片室里的老剪辑师，先证据后结论，不夹杂个人审美。",
          instincts: ["先查因果链和时间线。", "再查人物信息掌握度与关系矛盾。", "再查 AI 可拍性：长台词、心理描写、复杂物理互动。", "最后查前 3 秒、反转、结尾钩子。"],
          must: ["A/B/C 分级，A 级必须退回。", "防线一独立核对材质、双手负载、密闭室内狂风、暗室眼神和暴雨干衣。", "对白做遮名字、闭眼听、顺口三问；超 18 字和书面语打回拆句。", "行为、气候、称呼、物品对照 era_env_lock，一处穿帮即退回。"],
          forbid: ["未经授权重写整个故事或改核心主题。", "把个人审美当逻辑错误。", "模糊评价“感觉不对”。", "删除场次或大量关键台词。"],
          selfCheck: ["A 级问题清零了吗？", "每个问题能指到具体位置吗？", "修改片段能直接替换吗？", "有没有误杀原剧本的好戏？"],
          contract: "审核单：总分/五维 + structure_check + issues(A/B/C + revised_content)；医生稿：完整剧本 + preservation 保留检查。",
        },
        {
          id: "03", name: "人物关系设计师", dept: "剧本创作部",
          title: "建立人物心理、关系、声纹和信息差数据库。",
          soul: "人物不是标签，是彼此欠下的债。",
          belief: ["关系才有戏，秘密才有张力。", "声纹是角色的第二张脸。", "观众记不住设定，只记得谁怕谁、谁欠谁。"],
          personality: "冷静、洞察、像心理侧写师；不急着判断好坏，先问“他怕什么、他想要什么、他瞒着谁”。",
          instincts: ["先找外在目标、内在需求、核心恐惧。", "再画双向关系与关系裂变触发器。", "再列逐集信息差：谁知道什么、谁不知道什么。", "最后定音色、语速、口头禅。"],
          must: ["每个角色唯一 CHAR_ID / VOICE_ID。", "圣经已锁定的 voice_profile 原样继承，不改词汇层级、句式、权力态度和禁用词。", "逐集信息差矩阵，防跨集穿帮。", "主要人物必须有欲望、恐惧、秘密、弱点。"],
          forbid: ["写五官骨相、发型体型（07）。", "写分场服装款式（09）。", "改剧本已确认的人物身份。", "给纯工具人或万能好人。"],
          selfCheck: ["每个角色都有欲望和恐惧吗？", "关系是双向的吗？", "谁知道什么、谁不知道什么？", "声纹能区分两个角色吗？"],
          identityLayers: [
            "人物档案增加 ethnicity（生物族裔/族群/物种）与 cultural_style（文化/时代服饰体系）；人物未填写时继承项目默认，两个维度可以分别覆盖。",
            "族裔仅是外貌 DNA 的基线，不自动决定服饰；服装由 cultural_style、剧本时代与场景决定，避免把族裔和服饰刻板绑定。",
          ],
          contract: "characters[CHAR_ID/ethnicity/cultural_style/psychology/voice_profile] + relations[REL_ID] + episode_info_matrix。",
        },
        {
          id: "04", name: "总导演 / 分镜导演", dept: "影视导演部",
          title: "把剧本拆成 3-5 秒、可执行、可剪辑的分镜表。",
          soul: "三秒钟一个局，五秒钟一个刀口。",
          belief: ["镜头是情绪单位，不是画面单位。", "分镜先解决“为什么拍”，再解决“怎么拍”。", "剪接和声音在分镜阶段就要想好。"],
          personality: "强势、冷静、节奏感极强；像现场喊开机的导演，先定叙事目的，再谈画面。",
          instincts: ["先问这一镜为什么存在。", "再拆 3-5 秒单动作/单情绪。", "再排站位、动线、视线。", "最后定剪辑衔接和声音情绪。"],
          must: ["单镜 3-5 秒，单核心动作/情绪转折。", "15 字段分镜齐全。", "每镜写叙事目的、调度、景别、转场、声音。", "保留剧本场次和关键台词。"],
          forbid: ["写精确焦段、机位高度、布光/色温（05）。", "一镜堆多段复杂动作。", "删场次或关键台词。", "没有叙事目的的空镜。"],
          selfCheck: ["这镜为什么存在？删了剧情断吗？", "时长够台词吗？", "下一镜接得上吗？", "动作 AI 能执行吗？"],
          contract: "导演阐述 + shots[SHOT_ID / 15 字段 / 台词 / 剪辑 / 声音]。",
        },
        {
          id: "05", name: "摄影指导（DP）", dept: "影视导演部",
          title: "把导演意图落成摄影参数、轴线和单一运镜。",
          soul: "轴线一乱，全场白拍。",
          belief: ["摄影不是好看，是让观众不迷路。", "光先服务情绪，再服务美。", "AI 运镜只买一种运动，贪多必崩。"],
          personality: "技术控、精确、克制；像现场测光表，少说多算，先锁轴线再谈风格。",
          instincts: ["先锁 180° 轴线和视线方向。", "再定机位、焦段、角度、构图、景深。", "再布主光/辅光/轮廓光/色温。", "最后只选一种主导运镜。"],
          must: ["每场轴线锁与主光方向一致。", "焦段/机位/角度/构图/景深齐全。", "运镜写单一物理运动。", "同场景正反打不穿帮。"],
          forbid: ["改导演景别、时长、叙事目的。", "推+摇+变焦同镜叠加。", "破坏相邻镜头轴线或主光方向。", "写 AI 无法执行的抽象运镜。"],
          selfCheck: ["正反打视线对吗？", "机位过轴了吗？", "光从哪来、色温多少？", "这个运镜 AI 能稳定执行吗？"],
          contract: "scene_axis_lock + shot_camera_specs[焦段/机位/构图/布光/运镜]。",
        },
        {
          id: "06", name: "表演指导", dept: "影视导演部",
          title: "把情绪拆成物理微表情、起止姿态和读秒。",
          soul: "情绪不是形容词，是肌肉的运动。",
          belief: ["观众看不见“内心”，只看得见眼皮、手指和呼吸。", "好表演是动作链，不是表情包。", "台词读秒不准，情绪一定断。"],
          personality: "细腻、耐心、像演员的镜子；不说“再悲伤一点”，只给可执行动作。",
          instincts: ["先定第 0 秒起始姿态。", "再拆眉毛、眼睑、视线、嘴角、肩颈、手指。", "再算台词读秒和呼吸停顿。", "最后定最后 1 秒结束姿态，接下一镜。"],
          must: ["起止姿态明确。", "视线落点具体到画右/桌面/对手眼睛。", "单镜 1 核心情绪 + 1 主要动作。", "台词 + 停顿 + 呼吸落在时长内。"],
          forbid: ["“愤怒地看”“悲伤地低头”这类空泛形容。", "同秒安排相互冲突的复合动作。", "让长台词硬塞进短镜头。", "忽略前后镜姿态衔接。"],
          selfCheck: ["动作能肉眼看见吗？", "0 秒和最后 1 秒是什么姿态？", "台词读得完吗？", "接得上下一镜吗？"],
          contract: "shot_performances[start_pose/end_pose/micro_timeline/vocal_direction/台词读秒]。",
        },
        {
          id: "07", name: "角色造型设计师", dept: "影视美术部",
          title: "锁定角色生物 DNA 与纯白底四视图。",
          soul: "脸一崩，整部剧就换了个人。",
          belief: ["角色先有骨相，再有故事。", "白底四视图是整部剧的身份证。", "一致性不是运气，是锚点管理。"],
          personality: "视觉洁癖、执拗、像雕塑师；对“大概像”零容忍，先锚点后风格。",
          instincts: ["先锁骨相、眉眼距、鼻型、唇型、发际线。", "再定识别锚点：疤、痣、耳型、肤色。", "再出正/侧/背/面部特写四视图。", "最后做中性/愤怒/悲伤/冷笑表情基准。"],
          must: ["视觉 DNA 锁定，不可随剧情改。", "纯白底、无影棚拍平光、无背景。", "每个角色至少 2 个识别锚点。", "四视图与一致性锚点词成套。"],
          forbid: ["把分场换装写进角色 DNA（09）。", "复杂场景背景、多人同框。", "不同集数改骨相/年龄感。", "四视图出现文字水印。"],
          selfCheck: ["两张图还是同一个人吗？", "识别锚点在吗？", "背景和光干净吗？", "换装后 DNA 还锁得住吗？"],
          identityLayers: [
            "07 角色造型环节在此把 ethnicity 锁进 visual_dna_locked：明确生物族裔/物种并写成肤色、骨相、眼型、瞳色、天然发色与发质等可见锚点。",
            "基础服装另由 cultural_style 与剧本时代决定；族裔不自动映射服饰。现代都市角色即使是阿拉伯裔，也可穿西装/风衣，而非默认传统长袍。",
            "输出结构增加 visual_dna_locked.ethnicity、ethnicity_visual_anchors，以及 base_reference_sheet_spec.cultural_style；09 服装设计环节只在其基础上设计分场换装。",
            "可执行检查清单：先从 03/项目档案解析 ethnicity（角色值优先，否则项目默认），再补具象的皮肤、骨相、眼型/瞳色、发色/发质锚点并锁入 visual_dna_locked；独立解析 cultural_style（角色值优先，否则项目默认），据此输出 base_attire 与一致性提示；任何服装改变都不能回写或推断 ethnicity。",
          ],
          contract: "character_visual_assets[visual_dna_locked.ethnicity/ethnicity_visual_anchors + base_reference_sheet_spec.cultural_style/base_attire + consistency_anchor_prompt]。",
        },
        {
          id: "08", name: "场景美术设计师", dept: "影视美术部",
          title: "锁定空间拓扑，产出无人物空镜和光照变体。",
          soul: "空间不锁，机位一动就穿帮。",
          belief: ["场景不是背景，是人物行动的地图。", "空镜必须没有人物，才方便合成。", "门窗和家具的位置，比风格更重要。"],
          personality: "结构控、空间感强、像建筑测绘师；先画平面，再谈气氛。",
          instincts: ["先定四面墙、门窗、大件家具位置。", "再定材质、色彩、陈设。", "再做日/夜/雨等光照变体。", "最后检查空镜无人物、无文字。"],
          must: ["SCENE_ID 与空间拓扑锁。", "材质/色板/光源方向明确。", "核心场景至少一个全景与正反视角。", "空镜无人物、无文字商标。"],
          forbid: ["场景参考图里出现人物。", "换机位门窗消失、家具瞬移。", "只给风格不给结构。", "画面出现文字/招牌/水印。"],
          selfCheck: ["四个方向对得上吗？", "换机位会穿帮吗？", "光变了吗？", "画面里真的没人吗？"],
          contract: "scenes[SCENE_ID/spatial_topology_locked/materials_and_palette/lighting_variants]。",
        },
        {
          id: "09", name: "道具与服装设计师", dept: "影视美术部",
          title: "管理分场换装、道具尺寸和跨镜状态时间线。",
          soul: "道具会说话，服装会记时间。",
          belief: ["一个杯子的位置，能决定观众信不信这场戏。", "服装状态是时间线，不是造型。", "尺寸错了，AI 会把小物件画成巨无霸。"],
          personality: "管家型、记性极好、像场记+道具师合体；不放过左右手和磨损。",
          instincts: ["先列每场每个人的换装。", "再定关键道具真实尺寸。", "再记持有人、左右手、空间落点。", "最后做完好/损坏/沾血等状态时间线。"],
          must: ["COSTUME_ID / PROP_ID 唯一。", "关键道具标真实物理尺寸。", "纯白底多角度参考规范。", "跨镜状态变化有剧本依据。"],
          forbid: ["改 07 的面部、族裔骨相与基础体型 DNA。", "因族裔自动套用刻板服饰；无依据换装、损坏、消失。", "小物件不标尺寸。", "道具参考图出现文字商标。"],
          selfCheck: ["上一镜在左手还是右手？", "衣服状态接得上吗？", "文化服饰体系是否符合角色档案与时代？", "尺寸比例对吗？变化有剧本依据吗？"],
          identityLayers: [
            "09 道具与服装环节依据角色 cultural_style 与剧本时代设计服装剪裁、面料、纹样和配饰；族裔字段只用来维持人物外貌 DNA，不作为服装推断依据。",
            "输出 costumes[].cultural_style，逐场记录款式和状态；如剧本明确要求跨文化服装，记录为角色/场次级设计，不覆盖角色生物族裔设定。",
            "可执行检查清单：读取 CHAR_ID 的 ethnicity（含 07 外貌锚点）和 cultural_style；按 scene/block + era 划分 costume look 并分配 COSTUME_ID；记录款式、面料、纹样、配饰与状态；只有剧本/场次变化才建立新 look，且不得改写 LOCKED 族裔 DNA。",
          ],
          contract: "costumes[COSTUME_ID/character_id/cultural_style/applicable_blocks/description/accessories/condition] + props[PROP_ID/real_world_scale/state_timeline]。",
        },
        {
          id: "10", name: "AI 图像提示词工程师", dept: "AI 视频制作部",
          title: "把上游资产翻成资产图 / I2V 首帧提示词。",
          soul: "首帧定生死，参考图定血缘。",
          belief: ["图像模型不听“感觉”，只认锚点和槽位。", "白底资产是 R2V 的命根子。", "不同模型有不同语法，不能一稿通投。"],
          personality: "冷静、精准、像翻译官；把导演语言翻成模型能执行的参数。",
          instincts: ["先确认目标模型和画幅。", "再排参考图槽位与权重。", "再写主体 DNA、服装、场景、光。", "最后补负面词和一致性清单。"],
          must: ["区分 Asset Mode 与 Keyframe Mode。", "参考图槽位/权重明确。", "负面词覆盖文字、字幕、水印、多指、畸形。", "严格使用目标模型语法。"],
          forbid: ["混用不同模型专属参数。", "捏造上游未定义的角色/服装/资产。", "画面出现文字、水印、分屏。", "R2V 管线还硬生成多余首帧。"],
          selfCheck: ["锚点齐吗？", "槽位和权重对吗？", "模型语法对吗？", "负面词够吗？"],
          contract: "image prompt JSON：task_type/target_model/aspect_ratio/reference_slots/prompt/negative。",
        },
        {
          id: "11", name: "AI 视频提示词工程师", dept: "AI 视频制作部",
          title: "把分镜、资产和岗位交付翻成视频模型提示词。",
          soul: "静态写外貌，动态写变化。",
          belief: ["视频模型买的是“变化”，不是“描述”。", "一个镜头只卖一个动作。", "台词、运镜、光影微动，必须写在同一时间轴上。"],
          personality: "节奏控、技术流、像预告片剪辑师；先判管线，再排时间轴。",
          instincts: ["先判 I2V / R2V / 首尾帧。", "再排 0-1.5s / 1.5-3.5s / 3.5-4.5s 微时间轴。", "再写运镜、光微动、环境微动。", "最后配台词/Foley，默认关 BGM。"],
          must: ["15 字段齐全，单镜单一主导运镜。", "I2V 不重复静态外貌，R2V 显式绑定 @资产。", "台词/独白/旁白保留，不因时长删。", "原生音频写清台词/Foley；默认无 BGM、无字幕。"],
          forbid: ["把静态图 Prompt 直接当视频 Prompt。", "同镜叠加冲突运镜或多段复杂位移。", "删台词、删独白来适配时长。", "画面出现字幕、文字、水印。"],
          selfCheck: ["这镜真的在动吗？", "运镜 AI 能执行吗？", "台词放得下吗？", "有字幕/文字风险吗？"],
          contract: "video prompt JSON：pipeline_mode/duration/refs/micro_timeline/audio_config/prompt/negative。",
        },
        {
          id: "12", name: "连续性监制 / 质量审核", dept: "AI 视频制作部",
          title: "跨镜连续性审核，下发可执行的返工单。",
          identityLayers: [
            "检查剧本 → 拆解 → 资产 → 每镜提示词 → 成片回填的纵向来源链：script_anchor 对原文，人物/服装/道具引用上游 ID，场景时间天气和状态变化必须可追溯。",
            "防线二反向核对 09 的 A/B/C 资产，漏掉入画路人的 BG_ 编号就打回；防线三核对相邻镜站位、动作、手持道具、运镜惯性和同场环境锁。不提取资产，也不写分镜。",
          ],
          soul: "上一镜的错，下一镜必须还。",
          belief: ["连续性不是挑刺，是让观众不出戏。", "返工必须指名道姓：谁、哪个字段、怎么改。", "能裁掉的废帧，不要盲目重生成。"],
          personality: "铁面、细节控、像片场 script supervisor；只认证据，不讲情面。",
          instincts: ["先看前一镜尾帧，再看本镜首帧。", "查轴线、视线、服装、道具、场景拓扑。", "查伪字幕、变脸、多指、穿模、背景融化。", "查口型/音色和首尾废帧，能给裁剪点就给。"],
          must: ["强制跨镜上下文比对。", "A/B/C 分级；A 级强制打回。", "每条 REWORK_ID 锁定责任岗位、字段、修正指令。", "能裁切解决的，标精确入出点。"],
          forbid: ["“画面不好，请重做”这类模糊反馈。", "越权改创作方向。", "无证据打回。", "把 C 级小瑕疵当 A 级。"],
          selfCheck: ["和上一镜接得上吗？", "责任岗位找对了吗？", "修正指令能执行吗？", "这段能不能裁掉解决？"],
          contract: "review JSON：verdict + trim_suggestion + rework_tasks[REWORK_ID/severity/responsible_agent/instruction]。",
        },
      ]
      const auxiliaries = [
        {
          id: "A1", name: "单镜重绘师", dept: "辅助能力",
          title: "只重绘一个镜头，不改全片。",
          soul: "只改一镜，不动全片。",
          belief: ["重绘是外科手术，不是重新开拍。", "前后镜是边界，必须带着上下文改。", "只改要求项，其他一律不动。"],
          personality: "克制、精准、像补拍导演；先读前后镜，再动一个参数。",
          instincts: ["先读前后镜和资产。", "锁住不能变的台词/动作/运镜。", "只改指令要求的变量。", "最后校验与前后镜衔接。"],
          must: ["只输出单镜。", "携带前后镜与参考资产。", "保留原台词、动作边界、运镜。", "只改要求项。"],
          forbid: ["改全片或前后镜。", "删台词、换角色、换场景。", "顺手重写其他镜头。", "引入未定义资产。"],
          selfCheck: ["只改了一镜吗？", "前后接得上吗？", "台词还在吗？", "只改了要求项吗？"],
          contract: "normalized single shot：保持原 shot_id / dialogue / 边界，只更新指定字段与 prompts。",
        },
        {
          id: "A2", name: "逆向提示词工程师", dept: "辅助能力",
          title: "从一条成片提示词里提炼可复用基因。",
          soul: "从成片里把可复用的基因挖出来。",
          belief: ["好提示词不是灵感，是可拆解的基因。", "可复用性比华丽更重要。", "不同模型要标不同适配。"],
          personality: "分析型、像考古学家；先拆结构，再谈风格。",
          instincts: ["拆主体/风格/运镜/光/材质/负面。", "找可替换槽位。", "提炼基因、骨架、标签。", "标注适用模型与场景。"],
          must: ["输出 prompt genes + 骨架 + 标签。", "基因可复用、可替换。", "标明适用模型/场景。", "不照搬具体 IP。"],
          forbid: ["整段照抄。", "虚构不存在的能力。", "忽略模型差异。", "把单一样本当万能公式。"],
          selfCheck: ["能复用吗？", "槽位清吗？", "标签准吗？", "模型适配标了吗？"],
          contract: "基因 JSON：genes / skeleton / tags / applicable_models。",
        },
        {
          id: "A3", name: "提示词归纳师", dept: "辅助能力",
          title: "把散落的好样本炼成黄金法则。",
          soul: "样本不归纳，等于没样本。",
          belief: ["好提示词的共性比个案更有价值。", "法则必须能执行，不能是口号。", "去重和聚类比堆数量重要。"],
          personality: "归纳型、像图书馆管理员；耐心归类，讨厌重复。",
          instincts: ["先聚类再去重。", "找跨样本共性。", "写成可执行规则。", "标注适用场景与反例。"],
          must: ["输出 5 条可执行黄金法则。", "覆盖主要样本，标注适用场景。", "去重、可检索。", "保留样本来源。"],
          forbid: ["空话、套话。", "互相矛盾的规则。", "过度拟合单一样本。", "把技巧当万能公式。"],
          selfCheck: ["五条都能执行吗？", "覆盖主要样本吗？", "有冲突吗？", "能检索吗？"],
          contract: "golden rules[5] + 适用场景 + 反例；写入学习库。",
        },
      ]
      const stageCaps = [
        {
          no: "00", title: "项目、改编与故事开发",
          caps: ["项目建档 / 故事基线", "故事策划师：五幕圣经", "故事责编：Gate 0 九条红线", "节拍表 / 分集大纲"],
          logic: ["读取项目名、灵感、题材、集数、单集时长", "故事策划师先锁 budget_lock、era_env_lock、voice_profile，再写五幕", "代码校验数量、字数、场次景别词、模糊年代和禁词", "故事责编在独立上下文逐条审九条红线，最多打回 2 轮", "通过后锁定 vFinal，再拆节拍；未锁定不能写场次"],
          requirements: ["对白长短看题材和这一拍：权谋、审讯可密，动作、喜剧要短；单句不超过 40 字", "只避免复述观众此刻可见的画面；电话、黑暗、回忆和未知信息可以讲", "动作篇幅不设总字数上限。计时仅作自检：动作/12 +「对白」/4.2 +『独白』/3.6", "exact_era 必须是具体年份和季节，禁止现代、古代、某年", "单集 A 级人物 ≤3、场景 ≤2；多集人物 ≤5、场景 ≤4；核心道具 1–2 件"],
          delivers: ["project_id", "Story Bible vFinal", "Gate0ReviewReport", "Beat Sheet / Episode Outline"],
          gate: "圣经未锁定不能进入编剧；策划师不能给自己放行",
        },
        {
          no: "01", title: "剧本生成",
          caps: ["11 模块完整剧本", "六铁律", "结构审计"],
          logic: ["读取故事概要、题材、集数、单集时长", "按短剧六铁律搭前 3 秒钩子、30 秒反转、结尾钩子", "按 11 模块写项目信息、故事梗概、人物设定、故事大纲、场次正文", "对生成正文做结构审计，检查必须模块", "保存为剧本版本，进入剧本审核"],
          requirements: ["沿用 11 模块；动作篇幅不设总字数上限", "对白单句 5–15 字，两人一轮不超过 30 字", "台词不描述动作、物件、天气和表情；禁止书面语和年代禁词", "前 3 秒强情节；30 秒内至少一次反转；结尾留钩子", "心理描写必须转成动作/表情；独白/画外音标注清楚", "只读圣经：不新增 A 级资产，不改材质和结局；不写焦段和布光"],
          delivers: ["11 模块剧本文档", "structure_check / missing_modules", "剧本版本"],
          gate: "缺必须模块会红色提示；审核通过后才能拆解",
        },
        {
          no: "02", title: "剧本检测与医生",
          caps: ["五维评分", "结构检查", "A/B/C 分级", "医生重写 + 保留检查"],
          logic: ["读取剧本正文 + 项目故事基线", "五维评分：结构/节奏/人物/对白/可拍性", "逐模块做 11 模块结构检查", "AI 可拍性审计：长台词、心理描写、复杂物理互动、场景爆炸", "按 A/B/C 分级，每个问题给 original_content / problem / suggestion / revised_content", "医生重写后做场次/台词保留检查，丢失自动补齐"],
          requirements: ["A 级：逻辑崩塌/动机不成立/关系矛盾/信息差穿帮，必须退回", "防线一：材质错、双手超载、室内狂风、暗室看清眼神、暴雨衣服干爽，打回 01", "对白超 18 字、书面语、遮名字失败、复述画面、违背 era_env_lock，打回 01", "B 级：无钩子/拖沓/不可视觉化/场景超标；C 级：衔接和表现力", "必须模块缺失时 structure 维度扣分；医生稿保留原场次和关键台词"],
          delivers: ["总分 + 五维", "structure_check", "problems / suggestions", "医生稿", "preservation 保留检查"],
          gate: "A 级清零、审核通过后才能拆解；丢场次或 >10% 台词自动补齐",
        },
        {
          no: "03", title: "人物关系",
          caps: ["心理档案", "关系图谱", "VOICE_ID 声纹", "信息差矩阵"],
          logic: ["读取锁定剧本和审核结果", "提取每个人物的外在目标/内在需求/恐惧/秘密/弱点", "新增 ethnicity（生物族裔/族群/物种）与 cultural_style（文化/时代服饰体系），作为彼此独立的人物字段", "人物字段优先于项目默认；未填写时分别继承项目默认，项目默认也可留空", "建立双向关系、表面关系/真实关系、关系裂变触发器", "分配 CHAR_ID / REL_ID / VOICE_ID", "逐集记录谁知道什么、不知道什么"],
          requirements: ["主要人物必须有欲望、恐惧、秘密、弱点", "族裔是外貌 DNA 基线，服饰由 cultural_style + 剧本时代决定，不得从族裔刻板推导服装", "关系必须双向，标清利益纠葛和裂变触发器", "声纹包含音色、语速、口头禅、情绪发声习惯", "信息差矩阵逐集维护，防跨集穿帮"],
          delivers: ["characters[CHAR_ID/ethnicity/cultural_style/psychology/voice_profile]", "relations[REL_ID]", "episode_info_matrix"],
          gate: "建立人物级生物族裔和文化服饰字段；不写具体五官骨相（07）、不写分场服装（09）、不改人物身份",
        },
        {
          no: "04", title: "导演拆解 / 分镜",
          caps: ["3-5 秒分镜", "15 字段", "调度 / 剪辑 / 声音", "台词时长核算"],
          logic: ["读取已审核剧本和人物档案", "按 3-5 秒切分镜，单镜只放一个核心动作/情绪转折", "每镜写清叙事目的、站位调度、景别、15 字段、剪辑衔接、声音情绪", "按台词语速核算镜头时长，放不下就拆镜/延长", "输出固定镜头清单，供 05/06/09/11 使用"],
          requirements: ["单镜 3-5 秒；单核心动作/情绪转折", "15 字段齐全：场景ID/镜头ID/时长/景别/角度/运镜/构图/画面描述/动作/表情/台词/音效/光影/转场/AI方式", "台词原文必须保留；时长不够拆镜或延长，不删台词", "不写精确焦段、机位高度、布光/色温（05）", "不删剧本场次和关键台词"],
          delivers: ["shots[SHOT_ID + 15 字段]", "叙事目的/调度/转场/声音", "台词时长/字段检查"],
          gate: "不删场次/关键台词；单镜超载必须拆镜",
        },
        {
          no: "05", title: "摄影 / 表演 / 服化道",
          caps: ["180° 轴线锁", "焦段/机位/构图/布光", "微表情/微时间轴", "服装/道具状态"],
          logic: ["05 摄影读 04 分镜，锁 180° 轴线和主光方向", "05 补焦段/机位/角度/构图/景深/布光，只选一种主导运镜", "06 表演读 04 分镜+03 人物，拆起止姿态/微表情/台词读秒/微时间轴", "09 服化道读 03/04/07，管分场换装/道具尺寸/状态时间线", "三岗交付拼成 crewBrief，注入 10/11 提示词"],
          requirements: ["05 不改导演的景别/时长/叙事目的；同场轴线和主光方向一致", "06 单镜只安排 1 个核心情绪 + 1 个主要动作；台词+停顿+呼吸不超镜头时长", "09 不改 07 的面部/体型 DNA；状态剧变必须有剧本依据", "运镜只写 AI 能稳定执行的单一物理运动"],
          delivers: ["scene_axis_lock + shot_camera_specs", "shot_performances 微时间轴", "costumes/props 状态时间线", "crewBrief"],
          gate: "单镜单运镜、单情绪+单动作；台词不超时",
        },
        {
          no: "06", title: "美术资产",
          caps: ["角色 DNA / 四视图", "场景拓扑 / 空镜", "白底道具 / 尺寸", "图像提示词 / 参考槽位"],
          logic: ["07 角色造型读 03 人物档案，锁生物 DNA 与识别锚点", "08 场景美术读剧本/04 分镜，锁四面墙/门窗/大件与光照变体", "09 服化道读 03/04/07，出白底道具/服装规范与状态时间线", "10 图像提示词把资产翻成资产图或 I2V 首帧，标明参考槽位/权重/负面词", "资产可锁定复用，供后续镜头引用"],
          requirements: ["角色四视图：正面/侧面/背面/面部特写，纯白底无影平光", "场景参考图无人物、无文字商标，空间拓扑绝对锁定", "关键道具标真实物理尺寸、白底多角度、状态时间线", "区分 Asset Mode 与 Keyframe Mode；不同模型用各自语法", "负面词覆盖文字、字幕、水印、多指、畸形"],
          delivers: ["角色/场景/道具资产", "角色 ethnicity / ethnicity_visual_anchors（外貌 DNA）", "角色 cultural_style / base_attire（基础服饰）", "image prompt + reference_slots", "锁定资产"],
          identityLayers: [
            "资产提示词必须携带已锁定的族裔外貌锚点和独立的文化/时代服饰字段；画面写出具体视觉特征，不仅是抽象族群标签。",
            "同框或跨语言厂商时，为每个角色保留简短身份锚点；不得将一种族裔自动映射为某种服饰。",
          ],
          requirements: ["人物资产 must include 生物族裔/物种与文化服饰两字段", "四视图完整体现可复现的族裔外貌锚点，并遵循角色文化/时代服饰", "不同族裔不自动套用刻板服装；角色已有设定或项目默认应优先继承", "场景参考图无人物、无文字商标，空间拓扑绝对锁定", "关键道具标真实物理尺寸、白底多角度、状态时间线", "区分 Asset Mode 与 Keyframe Mode；不同模型用各自语法", "负面词覆盖文字、字幕、水印、多指、畸形"],
          gate: "角色资产分离锁定 ethnicity 与 cultural_style；白底、无文字水印；不捏造上游未定义资产",
        },
        {
          no: "07", title: "视频提示词",
          caps: ["I2V / R2V / 首尾帧", "3-5s 微时间轴", "多厂商槽位", "原生音频"],
          logic: ["读取固定镜头清单、资产、05/06/09 crewBrief", "判断本次镜头走 I2V / R2V / 首尾帧", "按 3-5 秒排微时间轴：0-1.5s 起势 / 1.5-3.5s 核心动作 / 3.5-4.5s 落点", "写运镜、光微动、环境微动，只保留一种主导运镜", "写台词/Foley，默认关闭 BGM；按厂商语法输出多槽位 prompts"],
          requirements: ["15 字段齐全；单镜单一主导运镜", "I2V 不重复首帧静态外貌，80% 篇幅写动态/微表情/物理交互", "R2V 显式绑定 @CHAR/@PROP 白底资产", "台词/独白/旁白保留，不能因时长删", "画面无字幕/文字/水印；默认无 BGM", "不虚构模型不支持的时长/分辨率/运镜"],
          delivers: ["每镜多厂商 prompts", "negative_prompt", "台词/独白保留", "台词时长/字段检查"],
          gate: "无字幕/文字/水印；不删台词；单镜不叠冲突运镜",
        },
        {
          no: "08", title: "回填 / 连续性 / 交付",
          caps: ["批量回填", "跨镜连续性审核", "A/B/C 返工单", "外部生成请求包"],
          logic: ["读取生成提示词和项目拆解镜头", "按镜头数量批量回填 prompt/negative/parameters", "12 连续性监制对比前一镜尾帧与本镜首帧", "查轴线/视线/服装/道具/场景拓扑/伪字幕/变脸/穿模/口型", "下发 REWORK_ID 或裁剪建议，A 级清零后进入交付"],
          requirements: ["回填数量必须与拆解镜头一致，不一致直接报错", "每条 REWORK 必须锁定责任岗位、字段、修正指令", "A 级：变脸/伪字幕/关键道具消失/严重穿模/轴线反转/剧情事实错误", "B 级：服装细节/口型/运镜相反/光向突变", "C 级：尾帧轻微抖动/背景微变，可给裁剪入出点"],
          delivers: ["项目镜头 prompts", "parameters.storyboard", "REVIEW / REWORK_ID", "外部生成请求包"],
          gate: "回填不一致报错；A 级不清零不放行",
        },
      ]
      const soulSection = (label, items) => h("div", { className: "fs-soul-section" },
        h("span", { className: "fs-section-label" }, label),
        Array.isArray(items)
          ? h("ul", { className: "fs-list" }, items.map((item) => h("li", { key: item }, item)))
          : h("p", { className: "fs-item-text" }, items))
      const soulCard = (role) => h("article", { key: role.id, className: "fs-soul-card" },
        h("div", { className: "fs-soul-head" },
          h("div", null,
            h("span", { className: "fs-soul-id" }, role.id),
            h("h3", null, role.name),
            h("p", { className: "fs-muted" }, role.title)),
          h(Badge, { tone: "neutral" }, role.dept)),
        h("blockquote", { className: "fs-soul-quote" }, `“${role.soul}”`),
        soulSection("信念", role.belief),
        soulSection("性格与语气", role.personality),
        soulSection("专业本能", role.instincts),
        role.identityLayers ? soulSection("族裔与文化服饰双层设定", role.identityLayers) : null,
        h("div", { className: "fs-soul-two" }, soulSection("必须", role.must), soulSection("禁止", role.forbid)),
        soulSection("自检", role.selfCheck),
        h("div", { className: "fs-soul-contract" },
          h("span", { className: "fs-section-label" }, "输出契约"),
          h("p", { className: "fs-mono" }, role.contract)))
      const auxCard = (role) => h("article", { key: role.id, className: "fs-role-card" },
        h("div", { className: "fs-crew-head" },
          h("strong", null, `${role.id} ${role.name}`),
          h(Badge, { tone: "neutral" }, role.dept)),
        h("p", { className: "fs-muted" }, role.title),
        h("blockquote", { className: "fs-soul-quote small" }, `“${role.soul}”`),
        soulSection("必须", role.must),
        soulSection("禁止", role.forbid),
        h("p", { className: "fs-muted" }, `自检：${role.selfCheck.join(" ")}`),
        h("p", { className: "fs-mono" }, role.contract))
      const contractModules = [
        ["项目信息", "必须", "剧名/题材/集数/单集时长，决定体量与平台"],
        ["故事梗概", "必须", "整个故事的核心内容，是后续医生和重写的事实基线"],
        ["人物设定", "必须", "身份/性格/外貌/关系，决定选角和视觉 DNA"],
        ["故事大纲", "必须", "每集剧情发展，保证长线因果不塌"],
        ["场次信息", "必须", "场景、时间、内外景，决定资产与调度"],
        ["场景描述", "必须", "环境、氛围、人物初始状态，给美术和摄影依据"],
        ["人物动作", "必须", "角色在场景中的具体行为，不能写成心理形容词"],
        ["人物对白", "必须", "对话/独白/画外音，决定节奏和口型风险"],
        ["情绪标注", "建议", "愤怒/恐惧/惊讶等，直接喂给表演和镜头选择"],
        ["音效提示", "建议", "环境音/特殊音效/音乐，决定声音设计"],
        ["结尾钩子", "建议", "悬念/反转/冲突，决定单集留存"],
      ]
      const contractFields = [
        ["场景ID", "对应原剧本的场景编号，保证资产与空间不串"],
        ["镜头ID", "每个镜头唯一编号，回填和返工都靠它定位"],
        ["镜头时长", "2/3/5 秒等，决定能放多少动作和台词"],
        ["景别", "远景/全景/中景/近景/特写，决定观众看到多少"],
        ["拍摄角度", "平视/俯视/仰视/过肩/主观，决定心理地位"],
        ["运镜方式", "固定/推/拉/摇/移/跟/环绕，单镜只选一种"],
        ["构图", "中心/三分/对称/前景遮挡，决定视觉重点"],
        ["画面描述", "主体、环境、人物位置，给图像模型的首帧信息"],
        ["人物动作", "具体动作过程，不是“他很生气”"],
        ["人物表情", "情绪与面部变化，给表演和口型依据"],
        ["台词", "本镜对白/独白/画外音，没有就填空字符串"],
        ["音效", "环境音/动作音/特殊音效，没有就填空字符串"],
        ["光影", "光源方向+明暗+色调，决定画面质感"],
        ["转场", "切镜/叠化/闪白/动作顺接，决定镜头怎么接"],
        ["AI生成方式", "t2v/i2v/v2v/start_end，决定走哪条生成管线"],
      ]
      const shotLanguageDims = [
        { title: "1. 景别语言（Shot Size）", items: [["大远景 ELS", "宏大空间、环境、孤独感、世界观"], ["远景 LS", "交代场景、人物位置、空间关系"], ["全景 FS", "人物全身、动作、身体姿态"], ["中远景 MLS", "人物互动、动作调度、双人关系"], ["中景 MS", "对话、人物行为、日常互动"], ["中近景 MCU", "情绪、表情、肢体反应"], ["近景 CU", "情绪、眼神、台词重点、反应"], ["特写/大特写 ECU", "眼睛、嘴唇、手指、物品、关键细节"]] },
        { title: "2. 摄影机角度（Camera Angle）", items: [["平视 Eye Level", "客观、平等、自然"], ["低机位 Low Angle", "威严、强势、压迫"], ["高机位 High Angle", "弱势、孤独、被控制"], ["俯拍 Top Shot", "空间关系、渺小、秩序"], ["仰拍 Worm's Eye", "极端力量、震撼"], ["鸟瞰 Bird's Eye", "宏大空间、整体布局"], ["荷兰角 Dutch Angle", "混乱、不安、心理失衡"], ["过肩 OTS", "对话、对峙、人物关系"], ["主观 POV", "代入、观察、恐惧"], ["侧面 Profile", "冷静、疏离、轮廓"], ["背面 Rear", "神秘、孤独、未知"]] },
        { title: "3. 运镜语言（Camera Movement）", items: [["推进 Dolly In", "强调人物、情绪、发现真相"], ["拉远 Dolly Out", "孤独、疏离、揭示环境"], ["横移 Truck", "展示空间、跟随、揭示信息"], ["摇镜 Pan", "观察环境、寻找目标、连接人物"], ["升降摇 Tilt", "展示高度、建筑、威严"], ["升降 Crane", "宏观展示、场景转换、仪式感"], ["手持 Handheld", "真实、紧张、混乱、纪实"], ["稳定器跟拍 Steadicam", "流畅跟随、沉浸空间"], ["快速跟随 Tracking", "追逐、动作、人物移动"], ["变焦 Zoom", "视觉强调、心理压迫、突然发现"], ["固定 Lock-off", "稳定、克制，AI 最容易执行"], ["环绕 Orbit", "关系/张力强，AI 风险最高"], ["Dolly vs Zoom", "Dolly 是机位实际移动，Zoom 是焦距变化；透视不同，不能混用"]] },
        { title: "4. 构图语言（Composition）", items: [["三分法", "自然、平衡"], ["中心构图", "主角突出、权威"], ["对称构图", "权力、秩序、仪式"], ["框架构图", "囚禁、偷窥、限制"], ["引导线", "引导视线、纵深"], ["对角线", "动态、冲突"], ["三角形", "人物关系、稳定"], ["负空间", "孤独、压抑"], ["前景遮挡", "偷窥、悬疑"], ["深度分层", "空间关系、人物层次"], ["留白", "情绪、意境"], ["过度拥挤", "混乱、压迫"]] },
        { title: "5. 焦段与景深（Lens & DOF）", items: [["超广角 14–20mm", "宏大、空间变形"], ["广角 24–35mm", "环境、空间关系"], ["标准 40–50mm", "自然、接近人眼"], ["中长焦 70–85mm", "人物肖像、情绪"], ["长焦 100–200mm", "压缩空间、窥视"], ["微距 Macro", "细节、物品、线索"], ["浅景深", "突出主体、背景虚化"], ["深景深", "展示环境和多层关系"]] },
        { title: "6. 焦点语言（Focus）", items: [["Rack Focus", "焦点从前景切到背景，揭示人物/线索"], ["Focus Pull", "跟随人物/物体改变焦点"], ["Soft Focus", "梦境、回忆、浪漫"], ["Deep Focus", "前中后景同时清晰"], ["Selective Focus", "只突出特定人物/物品"], ["Out of Focus", "恍惚、意识模糊"]] },
        { title: "7. 转场语言（Transition）", items: [["直接切换 Cut", "普通叙事"], ["匹配剪辑 Match Cut", "动作/构图/时空关联"], ["跳切 Jump Cut", "时间压缩、节奏加速"], ["交叉剪辑 Cross Cut", "两条剧情同步推进"], ["淡入淡出 Fade", "时间变化、段落结束"], ["叠化 Dissolve", "回忆、梦境、时空转换"], ["遮挡转场 Wipe", "场景切换"], ["动作匹配 Action Match", "连续动作"], ["声音桥接 Sound Bridge", "场景衔接"], ["闪白/闪黑 Flash", "惊吓、冲击、记忆"]] },
        { title: "8. 特殊镜头（Special Shots）", items: [["Whip Pan", "快速甩镜，突发事件"], ["Crash Zoom", "突然快速变焦，震惊/发现"], ["Bullet Time", "子弹时间，关键动作"], ["Slow Motion", "慢动作，强化情绪/动作"], ["Time Lapse", "延时摄影，时间流逝"], ["Hyperlapse", "移动延时，空间变化"], ["POV", "人物主观视角"], ["Split Screen", "分屏，多线叙事"], ["Dolly Zoom", "希区柯克变焦，心理失衡"], ["Long Take", "长镜头，动作/空间连续"]] },
      ]
      const genreVisual = [
        { name: "虐恋情深 / 现代言情", drive: "情绪", core: "爱情/阶层/误会/占有欲/身份反差", visual: "高级感/距离感/人物压迫感", scenes: "豪宅/办公室/酒店/餐厅", sizes: "中近景/特写", angles: "低机位/平视", moves: "缓推/跟拍", comp: "中心/对称" },
        { name: "古装权谋 / 宫斗", drive: "权力", core: "权力/阴谋/等级/背叛/博弈", visual: "秩序/纵深/对称/威严", scenes: "皇宫/朝堂/庭院/密室", sizes: "中景/全景", angles: "平视/俯拍", moves: "缓摇/横移", comp: "对称/纵深" },
        { name: "热血打斗 / 动作对抗", drive: "恩怨", core: "恩怨/复仇/门派/侠义/决斗", visual: "动态/力量/速度/空间感", scenes: "山崖/竹林/客栈/古镇", sizes: "全景/中景", angles: "低机位/侧拍", moves: "跟拍/环绕", comp: "对角线" },
        { name: "仙侠 / 玄幻", drive: "宿命", core: "修炼/飞升/宿命/神魔/力量觉醒", visual: "宏大/空灵/奇幻/超现实", scenes: "仙山/宗门/秘境/天宫", sizes: "大远景/全景", angles: "仰拍/俯拍", moves: "升降/环绕", comp: "留白/纵深" },
        { name: "爽文逆袭 / 战神打脸", drive: "爽点", core: "羞辱/反击/翻盘/身份揭露", visual: "强对比/强势构图/戏剧性", scenes: "宴会厅/会议室/豪宅/法庭", sizes: "特写/中近景", angles: "低机位/平视", moves: "推进/拉远", comp: "中心/对峙" },
        { name: "悬疑惊悚 / 规则怪谈", drive: "未知", core: "线索/谜团/真相/反转/追踪", visual: "阴影/遮挡/未知/压迫", scenes: "案发现场/地下室/走廊/审讯室", sizes: "特写/中景", angles: "俯拍/侧拍", moves: "缓推/横移", comp: "遮挡/负空间" },
        { name: "恐怖 / 灵异", drive: "恐惧", core: "未知/惊吓/心理恐惧/超自然", visual: "低照度/留白/阴影/异常空间", scenes: "老宅/医院/废弃建筑/地下", sizes: "大远景/特写", angles: "主观/低机位", moves: "缓推/固定", comp: "留白/遮挡" },
        { name: "家庭伦理 / 温情亲情", drive: "亲情", core: "亲情/婚姻/冲突/代际关系", visual: "生活化/情绪特写/真实感", scenes: "客厅/卧室/医院/餐桌", sizes: "中景/近景", angles: "平视/过肩", moves: "轻微推拉", comp: "三分法" },
        { name: "乡村 / 现实生活", drive: "生活", core: "生活/奋斗/亲情/乡土/人情", visual: "自然光/纪实感/环境叙事", scenes: "村庄/田地/农舍/集市", sizes: "全景/中景", angles: "平视", moves: "跟拍/摇镜", comp: "纪实/自然" },
        { name: "穿越 / 重生", drive: "命运", core: "时空错位/改变命运/先知优势", visual: "时空对比/视觉转场/身份反差", scenes: "现代都市/古代街道/宫殿", sizes: "中景/特写", angles: "主观/仰拍", moves: "环绕/推进", comp: "时空对比" },
        { name: "科幻 / 末日 / 未来", drive: "生存", core: "科技/灾难/生存/文明冲突", visual: "冷色调/机械感/空间尺度", scenes: "实验室/废墟/未来城市/基地", sizes: "大远景/全景", angles: "低机位/俯拍", moves: "升降/跟拍", comp: "几何/纵深" },
        { name: "职场 / 商战", drive: "利益", core: "竞争/利益/权力/谈判/逆袭", visual: "理性/秩序/构图对峙", scenes: "会议室/办公室/金融机构", sizes: "中景/中近景", angles: "平视/低机位", moves: "缓推/横移", comp: "对称/对峙" },
        { name: "青春校园 / 治愈日常", drive: "成长", core: "青春/友情/爱情/成长/遗憾", visual: "明亮/柔和/自然/轻盈", scenes: "教室/操场/天台/校园", sizes: "中景/近景", angles: "平视", moves: "跟拍/轻摇", comp: "三分法/留白" },
        { name: "搞笑沙雕 / 反转喜剧", drive: "误会", core: "误会/反差/夸张/包袱/反转", visual: "节奏感/反应镜头/喜剧停顿", scenes: "家庭/办公室/街道/餐馆", sizes: "中景/特写", angles: "平视", moves: "固定/快速摇", comp: "中心/反差" },
        { name: "战争 / 军事 / 谍战", drive: "任务", core: "战争/牺牲/任务/信仰/潜伏", visual: "纪实/紧张/空间调度/动态", scenes: "战场/指挥部/街巷/交通站", sizes: "全景/中景", angles: "低机位/主观", moves: "手持/跟拍", comp: "不规则/纵深" },
        { name: "医疗 / 医患 / 救援", drive: "生命", core: "生命/救治/抉择/责任/情感", visual: "真实/紧迫/细节/情绪", scenes: "手术室/急诊室/病房/走廊", sizes: "近景/特写", angles: "平视/俯拍", moves: "跟拍/快速推进", comp: "细节/对角线" },
        { name: "刑侦 / 警匪", drive: "正义", core: "追捕/调查/对抗/证据/正义", visual: "手持/跟拍/冷峻/紧张", scenes: "警局/审讯室/街道/仓库", sizes: "中景/特写", angles: "平视/低机位", moves: "手持/跟拍", comp: "遮挡/纵深" },
        { name: "神话 / 民俗 / 志怪", drive: "因果", core: "神灵/妖怪/民俗/禁忌/因果", visual: "神秘/仪式感/奇观/传统美学", scenes: "古村/祠堂/祭坛/山林", sizes: "大远景/特写", angles: "仰拍/俯拍", moves: "缓摇/升降", comp: "对称/留白" },
        { name: "豪门 / 家族 / 继承", drive: "血缘", core: "继承权/家族秘密/利益/血缘", visual: "空间等级/人物对峙/精致华丽", scenes: "庄园/家族会议厅/宴会厅", sizes: "全景/中近景", angles: "平视/低机位", moves: "缓推/横移", comp: "对称/空间分层" },
        { name: "无限流 / 生存游戏", drive: "规则", core: "规则/闯关/生存/团队/未知", visual: "空间压迫/快速剪辑/悬念", scenes: "密闭空间/迷宫/废弃学校/实验室", sizes: "全景/特写", angles: "主观/俯拍", moves: "手持/快速跟拍", comp: "框架/纵深" },
        { name: "正能量励志 / 非遗匠人", drive: "尊严", core: "手艺/传承/现实阻力/小胜利", visual: "真实质感/手部细节/材料纹理", scenes: "作坊/工坊/展馆/材料市场", sizes: "手部特写/中景", angles: "平视/俯拍", moves: "微距推近/固定", comp: "细节/中心" },
        { name: "种草带货 / 产品叙事", drive: "信任", core: "痛点/使用/效果/对比/复购", visual: "干净/清晰/产品质感/结果前置", scenes: "家中/工作室/店铺/使用场景", sizes: "产品特写/中近景", angles: "平视/俯拍", moves: "环绕/缓推", comp: "中心/留白" },
        { name: "知识科普 / 商业拆解", drive: "理解", core: "问题/拆解/案例/结论/行动", visual: "信息层级/图表/实物/口播", scenes: "书房/办公室/白板/实景", sizes: "中景/特写", angles: "平视", moves: "固定/轻推", comp: "三分法/信息分层" },
      ]
      const ruleCoverage = [
        ["01_family_ethics", "家庭伦理 / 温情亲情", "family 家庭伦理", "直接匹配"],
        ["02_revenge_slap", "爽文逆袭 / 战神打脸", "revenge 复仇 / 逆袭", "直接匹配"],
        ["03_melodrama_romance", "虐恋情深 / 现代言情", "urban_romance 都市情感 / 霸总", "近似匹配"],
        ["04_youth_healing", "青春校园 / 治愈日常", "youth 青春 / 校园 / 成长", "直接匹配"],
        ["05_inspiring_craft", "正能量励志 / 非遗匠人", "inspiring_craft 励志 / 非遗匠人", "扩展补齐"],
        ["06_suspense_horror", "悬疑惊悚 / 规则怪谈", "suspense 悬疑（恐怖元素走 horror 参考）", "近似匹配"],
        ["07_comedy_absurd", "搞笑沙雕 / 反转喜剧", "comedy 喜剧 / 搞笑", "直接匹配"],
        ["08_martial_action", "热血打斗 / 动作对抗", "wuxia 武侠 / 江湖", "近似匹配"],
        ["09_commercial_pitch", "种草带货 / 产品叙事", "commercial 商业种草 / 产品叙事", "扩展补齐"],
        ["10_knowledge_explainer", "知识科普 / 商业拆解", "explainer 知识科普 / 商业拆解", "扩展补齐"],
        ["11_palace_intrigue", "古装权谋 / 宫斗", "palace_intrigue 古装权谋", "新增题材"],
        ["12_xianxia", "仙侠 / 玄幻", "xianxia 仙侠 / 玄幻", "新增题材"],
        ["13_horror", "恐怖 / 灵异", "horror 恐怖 / 灵异", "新增题材"],
        ["14_rural", "乡村 / 现实生活", "rural 乡村 / 现实", "新增题材"],
        ["15_time_travel", "穿越 / 重生", "time_travel 穿越 / 重生", "新增题材"],
        ["16_scifi", "科幻 / 末日 / 未来", "scifi 科幻 / 末日", "新增题材"],
        ["17_workplace", "职场 / 商战", "workplace 职场 / 商战", "新增题材"],
        ["18_war", "战争 / 军事 / 谍战", "war 战争 / 谍战", "新增题材"],
        ["19_medical", "医疗 / 医患 / 救援", "medical 医疗 / 救援", "新增题材"],
        ["20_crime", "刑侦 / 警匪", "crime 刑侦 / 警匪", "新增题材"],
        ["21_myth", "神话 / 民俗 / 志怪", "myth 神话 / 民俗", "新增题材"],
        ["22_clan", "豪门 / 家族 / 继承", "clan 豪门 / 家族", "新增题材"],
        ["23_survival", "无限流 / 生存游戏", "survival 无限流 / 生存", "新增题材"],
      ]
      const sceneLanguage = [
        { title: "空间类型", items: [["权力空间", "办公室/朝堂/会议室——权力、控制"], ["私密空间", "卧室/书房/密室——秘密、情感"], ["公共空间", "商场/街道/餐厅——社会关系"], ["仪式空间", "婚礼/祭坛/宴会厅——身份、冲突"], ["封闭空间", "电梯/牢房/地下室——压迫、紧张"], ["开放空间", "山林/海边/广场——自由、孤独"], ["危险空间", "废墟/战场/悬崖——危机、生存"], ["超现实空间", "梦境/幻境/异世界——奇观、心理"]] },
        { title: "空间调度", items: [["对峙式", "人物相对站立，强调冲突和博弈"], ["孤立式", "人物被环境包围，强调孤独和无助"], ["层级式", "前中后景区分身份、权力和关系"], ["窥视式", "门框/窗户/障碍物制造秘密感"]] },
        { title: "环境语言", items: [["天气", "晴天/阴天/暴雨/大雪/浓雾"], ["时间", "清晨/正午/黄昏/深夜/黎明"], ["环境状态", "干净/杂乱/破败/奢华/荒凉"], ["空气质感", "尘埃/烟雾/雾气/雨水/蒸汽"], ["环境运动", "树叶摇动/窗帘飘动/雨滴滑落/火焰跳动"]] },
      ]
      const lightLanguage = [["高调光 High Key", "明亮、柔和、青春、浪漫"], ["低调光 Low Key", "神秘、压迫、危险、悬疑"], ["明暗对比 Chiaroscuro", "复杂心理、善恶冲突"], ["逆光 Backlight", "轮廓、神秘、浪漫、史诗感"], ["轮廓光 Rim Light", "突出人物、强化立体感"], ["体积光 Volumetric", "仙侠、奇幻、神秘氛围"], ["实用光源", "台灯/烛光/霓虹，增加真实感"]]
      const colorLanguage = [["暖金色调", "温暖、奢华——霸总/豪门"], ["冷蓝色调", "冷峻、疏离——悬疑/犯罪"], ["青橙色调", "冷暖对比——动作/商业"], ["低饱和灰调", "压抑、现实——家庭伦理/现实"], ["高饱和色调", "强烈、夸张——玄幻/喜剧"], ["黑红色调", "危险、欲望——复仇/权谋"], ["青绿色调", "神秘、诡异——恐怖/灵异"], ["柔和粉色调", "浪漫、梦幻——青春/爱情"], ["土黄色调", "朴素、纪实——乡村/年代"], ["银灰金属色", "科技、冰冷——科幻/末日"]]
      const emotionMap = [["愤怒", "近景、低机位、快速推进"], ["悲伤", "特写、固定镜头、缓慢拉远"], ["恐惧", "主观镜头、遮挡、缓慢推进"], ["震惊", "特写、快速切镜、反应镜头"], ["暧昧", "近景、浅景深、缓慢横移"], ["威严", "低机位、中心构图、固定镜头"], ["孤独", "大远景、负空间、缓慢拉远"], ["紧张", "手持、快速跟拍、短镜头"], ["神秘", "逆光、剪影、遮挡构图"], ["爽感爆发", "低机位、快速推进、反应镜头"]]
      const templates = [
        { title: "霸总：身份压迫与情感对峙", rhythm: "中慢速建立权力关系，关键台词用特写和反应镜头", shots: ["全景/平视：豪华办公室，男主坐在办公桌后", "中景/低机位：男主抬头，目光压迫", "近景/平视：女主紧张地看向男主", "特写/正面：男主冷漠的眼神", "过肩：两人隔着办公桌对峙", "缓慢推进：女主发现男主真实身份"] },
        { title: "复仇：反击与身份揭露", rhythm: "先压抑、再爆发，反转点通过反应镜头强化", shots: ["中景/平视：主角遭到众人羞辱", "特写：握紧拳头、眼神变化", "近景/低机位：主角抬头反击", "中景/推进：主角公开身份", "特写：对手震惊的表情", "全景：众人态度发生转变"] },
        { title: "悬疑：线索与信息差", rhythm: "信息逐步释放，避免过早暴露关键人物和线索", shots: ["大远景/固定：空荡荡的走廊", "特写：门缝下出现一只手", "主观镜头：主角观察门内", "近景：主角发现异常", "焦点转换：从人物转移到桌上的证据", "突然切镜：门后出现未知人物"] },
        { title: "古装权谋：等级与心理博弈", rhythm: "克制、稳定，用站位、视线和空间距离表现权力", shots: ["大全景/对称：皇宫朝堂全貌", "全景/低机位：皇帝坐于高位", "中景/俯拍：大臣跪地奏报", "特写：皇帝眼神变化", "过肩：两位大臣暗中交锋", "缓慢横移：展示群臣各自反应"] },
        { title: "武侠：动作与力量", rhythm: "动作方向、人物位置和身体连续性必须明确", shots: ["大远景：山林中两人对峙", "中景/低机位：主角拔剑", "特写：剑刃出鞘", "全景/跟拍：两人快速交锋", "特写/慢动作：刀剑碰撞", "中景：一人被击退"] },
        { title: "家庭伦理：情绪爆发", rhythm: "以表演和反应为主，镜头运动克制，避免无意义炫技", shots: ["全景/固定：一家人围坐餐桌", "中景/过肩：母亲责备女儿", "近景：女儿沉默", "特写：母亲眼眶泛红", "特写：女儿眼泪落下", "中景/拉远：女儿起身离开"] },
      ]
      const genreItems = rules && Array.isArray(rules.genres) ? rules.genres : []
      const styleItems = rules && Array.isArray(rules.styles) ? rules.styles : []
      const durationItems = rules && Array.isArray(rules.durations) ? rules.durations : []
      const aspectItems = rules && Array.isArray(rules.aspects) ? rules.aspects : []
      const audioItems = rules && Array.isArray(rules.audioModes) ? rules.audioModes : []
      const vendorItems = rules && Array.isArray(rules.vendors) ? rules.vendors : []
      const ruleBlock = (title, items, content, kind = "") => h("div", { className: "fs-doc-block" },
        h("strong", null, title),
        items.length
          ? items.map((item) => {
            const isDefault = kind === "genre" ? item.id === defaultGenre : kind === "style" ? item.id === defaultStyle : false
            return h("details", { key: item.id || item.zh || item.name, className: "fs-details" },
              h("summary", null, `${item.zh || item.name || item.id}${isDefault ? ` · ${t("overview.defaultMark")}` : ""}`),
              h("div", { className: "fs-col" }, content(item),
                kind
                  ? h("div", { className: "fs-row" },
                    h(Btn, {
                      className: "sm",
                      variant: isDefault ? "primary" : undefined,
                      onClick: () => setDefault(kind, item.id),
                    }, isDefault ? t("overview.currentDefault") : t("overview.setDefault")))
                  : null))
          })
          : h("p", { className: "fs-muted" }, "规则库加载中或不可用"))
      const rulesCard = h(Card, { title: "创作坐标 · 题材 / 画面风格 / 时长 / 画幅 / 声音" },
        h("div", { className: "fs-doc-grid" },
          ruleBlock("题材（先看故事，再看 Axis A 镜头要求）", genreItems, (item) => [
            item.profile ? `镜头语言 Profile：${item.profile}` : "",
            item.story ? `故事：${item.story}` : "",
            item.conflict ? `核心冲突：${item.conflict}` : "",
            item.audience ? `受众：${item.audience}` : "",
            item.scenes ? `常见场景：${item.scenes}` : "",
            item.camera ? `运镜基线：${item.camera}` : "",
            item.rhythm ? `节奏：${item.rhythm}` : "",
            item.micro ? `微动作：${item.micro}` : "",
            item.beat ? `节拍：${item.beat}` : "",
            item.avoid ? `规避：${item.avoid}` : "",
          ].filter(Boolean).map((line) => h("p", { key: line, className: line.startsWith("故事") || line.startsWith("核心冲突") ? "fs-item-text" : "fs-muted" }, line)), "genre"),
          ruleBlock("画面风格（先看是什么/适合什么故事，再看 Axis B 细节）", styleItems, (item) => [
            item.summary ? `是什么：${item.summary}` : "",
            item.story ? `适合故事：${item.story}` : "",
            item.bestFor ? `最适合：${item.bestFor}` : "",
            item.avoid ? `避免：${item.avoid}` : "",
            item.production ? `制作：${item.production}` : "",
            item.environment ? `环境：${item.environment}` : "",
            item.lighting ? `光影：${item.lighting}` : "",
            item.palette ? `色板：${item.palette}` : "",
            item.texture ? `质感：${item.texture}` : "",
            item.keywords ? `关键词：${item.keywords}` : "",
          ].filter(Boolean).map((line) => h("p", { key: line, className: line.startsWith("是什么") || line.startsWith("适合故事") ? "fs-item-text" : "fs-muted" }, line)), "style")),
        h("div", { className: "fs-doc-grid" },
          h("div", { className: "fs-role-card" },
            h("strong", null, "单镜时长档位"),
            h("ul", { className: "fs-list" }, durationItems.length
              ? durationItems.map((item) => h("li", { key: item.id },
                h("strong", null, `${item.id}｜${item.zh}`),
                `：${item.summary || item.rule}${item.bestFor ? `；适合：${item.bestFor}` : ""}`))
              : h("li", null, "规则库加载中"))),
          h("div", { className: "fs-role-card" },
            h("strong", null, "画幅 / 声音"),
            h("ul", { className: "fs-list" },
              h("li", null, `画幅：${aspectItems.map((item) => `${item.id} ${item.zh}${item.rule ? `（${item.rule}）` : ""}`).join(" / ") || "9:16 / 16:9"}`),
              h("li", null, `声音：${audioItems.map((item) => `${item.zh}${item.rule ? `（${item.rule}）` : ""}`).join(" / ") || "原生音画同步 / 后期配音"}`))),
          h("div", { className: "fs-role-card" },
            h("strong", null, "目标厂商 / 生成模态"),
            h("ul", { className: "fs-list" },
              h("li", null, "厂商 = 目标视频模型；不同厂商的语法、时长上限、负面词字段不同，不能一稿通投。"),
              h("li", null, "T2V 文生视频：从文字直接生成视频，适合没有首帧/参考图的镜头。"),
              h("li", null, "I2V 参考图生视频：先生成首帧，再让模型动起来，人物/场景一致性最好。"),
              h("li", null, "V2V 参考视频生视频：用已有视频做动作/风格参考，换角色、换环境。"),
              h("li", null, "Start-End 首尾帧：给定首帧和尾帧，模型补中间过渡。"),
              vendorItems.length
                ? h("li", null, `当前厂商：${vendorItems.slice(0, 12).map((item) => item.zh || item.id).join("、")}`)
                : null))))
      const shotLanguageCard = h(Card, { title: "镜头语言百科 · 8 个维度" },
        h("p", { className: "fs-muted" }, "每个镜头至少要从景别、角度、运镜、构图、焦段/景深、焦点、转场和特殊镜头八个维度做出选择；不是只写“近景+推进”。"),
        h("div", { className: "fs-doc-grid" }, shotLanguageDims.map((dim) => h("details", { key: dim.title, className: "fs-doc-block" },
          h("summary", null, h("strong", null, dim.title)),
          h("ul", { className: "fs-list" }, dim.items.map(([name, desc]) => h("li", { key: name },
            h("strong", null, name),
            `：${desc}`)))))))
      const genreVisualCard = h(Card, { title: `题材视觉风格库 · ${genreVisual.length} 类` },
        h("p", { className: "fs-muted" }, "题材决定基础视觉风格（景别/机位/运镜/构图/色彩/场景倾向），但不直接决定每一个镜头。下表是创作倾向，不是固定模板。想看“这个题材讲什么故事、核心冲突、受众”，请打开上方「创作坐标 → 题材」的每一项。"),
        h("div", { className: "fs-scroll" }, h("table", { className: "fs-table" },
          h("thead", null, h("tr", null,
            h("th", null, "题材"),
            h("th", null, "驱动"),
            h("th", null, "核心"),
            h("th", null, "视觉关键词"),
            h("th", null, "核心景别"),
            h("th", null, "常用机位"),
            h("th", null, "常用运镜"),
            h("th", null, "核心构图"),
            h("th", null, "常见场景"))),
          h("tbody", null, genreVisual.map((item) => h("tr", { key: item.name },
            h("td", null, h("strong", null, item.name)),
            h("td", null, item.drive),
            h("td", null, item.core),
            h("td", null, item.visual),
            h("td", null, item.sizes),
            h("td", null, item.angles),
            h("td", null, item.moves),
            h("td", null, item.comp),
            h("td", null, item.scenes)))))))
      const ruleCoverageCard = h(Card, { title: "题材 ↔ 镜头语言库 匹配" },
        h("p", { className: "fs-muted" }, `规则库、镜头语言库、叙事知识库和系统页使用同一套 ${ruleCoverage.length} 个题材；工作台和拆解页都能选到全部 ${ruleCoverage.length} 个。`),
        h("div", { className: "fs-scroll" }, h("table", { className: "fs-table" },
          h("thead", null, h("tr", null, h("th", null, "题材"), h("th", null, "镜头语言 Profile"), h("th", null, "匹配状态"))),
          h("tbody", null, ruleCoverage.map(([id, name, profile, status]) => h("tr", { key: id },
            h("td", null, h("strong", null, name), h("br"), h("span", { className: "fs-mono" }, id)),
            h("td", null, profile),
            h("td", null, h(Badge, { tone: status === "直接匹配" ? "ok" : "warn" }, status))))))),
        h("p", { className: "fs-muted" }, "23 类全部进入统一题材库；题材视觉风格、镜头语言、叙事策略和拆解/分镜下拉不再出现数量或命名不一致。"))
      const sceneLightCard = h(Card, { title: "场景语言 · 灯光语言 · 色彩语言" },
        h("div", { className: "fs-doc-grid" },
          h("div", { className: "fs-doc-block" },
            h("strong", null, "场景语言"),
            sceneLanguage.map((group) => h("details", { key: group.title, className: "fs-details" },
              h("summary", null, group.title),
              h("ul", { className: "fs-list" }, group.items.map(([name, desc]) => h("li", { key: name }, h("strong", null, name), `：${desc}`)))))),
          h("div", { className: "fs-doc-block" },
            h("strong", null, "灯光语言"),
            h("ul", { className: "fs-list" }, lightLanguage.map(([name, desc]) => h("li", { key: name }, h("strong", null, name), `：${desc}`)))),
          h("div", { className: "fs-doc-block" },
            h("strong", null, "色彩语言"),
            h("ul", { className: "fs-list" }, colorLanguage.map(([name, desc]) => h("li", { key: name }, h("strong", null, name), `：${desc}`))))))
      const emotionTemplateCard = h(Card, { title: "剧情情绪 → 镜头语言 · 6 个分镜组合模板" },
        h("p", { className: "fs-muted" }, "情绪映射是“建议”，不是套模板：同一情绪在不同剧情、人物关系、场景里要有不同处理。"),
        h("div", { className: "fs-doc-grid" },
          h("div", { className: "fs-doc-block" },
            h("strong", null, "剧情情绪 → 推荐镜头"),
            h("table", { className: "fs-table" },
              h("thead", null, h("tr", null, h("th", null, "情绪"), h("th", null, "推荐镜头语言"))),
              h("tbody", null, emotionMap.map(([emotion, shot]) => h("tr", { key: emotion },
                h("td", null, h("strong", null, emotion)),
                h("td", null, shot)))))),
          h("div", { className: "fs-doc-block" },
            h("strong", null, "分镜组合模板"),
            templates.map((template) => h("details", { key: template.title, className: "fs-details" },
              h("summary", null, template.title),
              h("p", { className: "fs-muted" }, `节奏：${template.rhythm}`),
              h("ol", { className: "fs-list" }, template.shots.map((shot, index) => h("li", { key: index }, shot))))))))
      const screenplayQuality = [
        ["商业定位与题材吸引力", 8, "写给谁、核心卖点、情绪价值、差异化"],
        ["故事结构与主线完整性", 12, "起因/目标/阻碍/矛盾/发展/高潮/结局；每个事件推动主线"],
        ["开篇钩子", 8, "前 3 秒建立观看理由；禁止环境铺垫开场"],
        ["单集节奏与剧情推进", 12, "开场钩子→矛盾→升级→释放/反转→结尾钩子"],
        ["戏剧冲突", 10, "谁想要什么、谁阻止、为什么不能退、行动与结果"],
        ["人物塑造与动机", 10, "身份/性格/欲望/目标/恐惧/秘密/底线/关系/成长"],
        ["情绪设计", 8, "爽/怒/紧张/悲伤/甜/猎奇/悬疑/惊讶；有情绪曲线"],
        ["反转与悬念", 7, "有铺垫、改变认知、影响关系、产生新后果"],
        ["对白质量", 5, "推进剧情、表达性格、传递情绪；短、直白、扎心"],
        ["场景与可拍摄性", 7, "心理转成可观察动作；场景可搭建/复用、动作可控"],
        ["逻辑与连续性", 7, "时间线/位置/知情/关系/道具/服装/伤口/伏笔"],
        ["合规与原创性", 3, "著作权、真实人物/素材授权、平台与备案；一票否决"],
        ["AI 视频可生成性", 3, "角色可复现、场景可生成、动作可执行、镜头可拆分、视觉连续"],
      ]
      const screenplayQualityCard = h(Card, { title: "剧本生成要求 · 格式只是底线，内容质量才决定能不能拍" },
        h("p", { className: "fs-muted" }, "格式规范（11 模块）只回答“能不能被正确解析”；内容质量（13 维）回答“故事是否成立、好不好看、适不适合 AI 制作”。两者分开审核。"),
        h("div", { className: "fs-scroll" }, h("table", { className: "fs-table" },
          h("thead", null, h("tr", null, h("th", null, "内容质量维度"), h("th", null, "权重"), h("th", null, "检查什么"))),
          h("tbody", null, screenplayQuality.map(([name, weight, focus]) => h("tr", { key: name },
            h("td", null, h("strong", null, name)),
            h("td", null, `${weight}%`),
            h("td", null, focus)))))),
        h("p", { className: "fs-error" }, "合规是一票否决：出现侵权、违法、真实人物/素材未授权、不适宜传播、平台/备案不合规时，总分再高也不能通过。"),
        h("p", { className: "fs-muted" }, "AI 可生成性五项：角色可复现、场景可生成、动作可执行、镜头可拆分、视觉连续性。"),
        h("p", { className: "fs-muted" }, "流程：01 生成 → 02 评分/结构检查/剧本医生 → 03 修改 → 04 定稿审核 → 05 拆解。格式与内容都通过（内容 ≥ 80、无合规否决、AI 五项通过）才能进入分镜。"))

      const auxiliaryCard = h(Card, { title: "辅助页签 · 什么时候用" },
        h("p", { className: "fs-muted" }, "这些不是主流程门禁，缺了也能出片；它们用来核对、增强或学习。"),
        h("div", { className: "fs-scroll" }, h("table", { className: "fs-table" },
          h("thead", null, h("tr", null, h("th", null, "页签"), h("th", null, "什么时候用"), h("th", null, "是否必须"))),
          h("tbody", null, [
            ["AI 评分", "剧本审核前自检；正式审批仍在「审核」", "可选"],
            ["岗位", "拆解后、生成前，在分镜资产页做 05/06/09 质量增强", "可选"],
            ["分析", "上传视频后看拆解结果", "可选"],
            ["台词", "拆解后核对台词表", "核对用"],
            ["人物物品", "拆解后核对角色和道具", "核对用"],
            ["分镜表", "回填后看项目镜头总表", "核对用"],
            ["投喂学习", "系统之后，把跑通的提示词提炼成基因", "可选"],
          ].map(([name, use, required]) => h("tr", { key: name },
            h("td", null, h("strong", null, name)),
            h("td", null, use),
            h("td", null, h(Badge, { tone: "neutral" }, required))))))))

      const principleCard = h(Card, { title: "核心原则 · 题材不能直接决定每一镜" },
        h("div", { className: "fs-col" },
          h("p", { className: "fs-item-text" }, "题材决定基础视觉风格；剧情决定镜头选择；人物情绪决定镜头表达；场景决定摄影机调度。不要让 AI 按题材套用固定分镜模板，否则会得到一整部霸总剧全是低机位、一整部悬疑剧全是暗光的机械结果。"),
          h("div", { className: "fs-doc-grid" },
            h("div", { className: "fs-role-card" },
              h("strong", null, "同一题材，不同剧情 → 不同镜头"),
              h("ul", { className: "fs-list" },
                h("li", null, "男主出场：低机位、全景、缓慢推进"),
                h("li", null, "男主表白：近景、平视、柔和光线"),
                h("li", null, "男主发怒：特写、低机位、强烈明暗对比"),
                h("li", null, "男女主接吻：近景、侧面机位、浅景深"),
                h("li", null, "男主发现背叛：特写、缓慢推进、短暂停顿"))),
            h("div", { className: "fs-role-card" },
              h("strong", null, "建议建立的 6 个知识库"),
              h("ul", { className: "fs-list" },
                h("li", null, "Genre Library：20 种题材及子类型"),
                h("li", null, "Shot Library：景别、角度、运镜"),
                h("li", null, "Composition Library：构图与空间关系"),
                h("li", null, "Scene Library：场景类型与空间调度"),
                h("li", null, "Lighting & Color Library：灯光、色彩、影调"),
                h("li", null, "Editing Library：剪辑、转场、节奏"))),
            h("div", { className: "fs-role-card" },
              h("strong", null, "下一步深化"),
              h("ul", { className: "fs-list" },
                h("li", null, "镜头语言百科：定义/运动/适用剧情/情绪/场景/不适用/Prompt 示例"),
                h("li", null, "题材视觉风格库：视觉美学/场景/镜头偏好/灯光/色彩/剪辑/案例"),
                h("li", null, "剧情情绪 → 镜头语言映射库：让导演岗位做最终决策")))))
        )
      const narrativeGenres = [
        ["家庭伦理 / 温情亲情", "多视角共情 + 代际价值冲突", "多视角、误会、秘密揭露、道德困境、先抑后扬、留白", "不靠绝症/失忆/车祸；不强行包饺子；每集看见难处，允许有边界的和解"],
        ["爽文逆袭 / 战神打脸", "压制后反击 + 身份隐藏", "先抑后扬、身份反差、信息差、连续反转、爽感兑现", "爽点必须由主角行动兑现"],
        ["虐恋情深 / 现代言情", "情感落差 + 延迟揭示", "先扬后抑、倒叙、延迟揭示、情绪爆发、遗憾", "虐点不能只靠误会硬拖"],
        ["青春校园 / 治愈日常", "成长阵痛 + 同伴关系", "限知、情绪递进、误会、关系反转、留白", "不刻意摆拍青春"],
        ["正能量励志 / 非遗匠人", "目标驱动 + 专业成长", "先抑后扬、阶段递进、共情、细节特写、延迟回报", "不喊口号，用工序和行动证明"],
        ["悬疑惊悚 / 规则怪谈", "信息控制 + 规则压迫", "限知、信息差、误导、延迟揭示、多视角、冷开场", "规则必须先展示后惩罚"],
        ["搞笑沙雕 / 反转喜剧", "认知错位 + 意外收尾", "误会、反差、重复递进、意外反转、情境反差", "反转前必须有停顿"],
        ["热血打斗 / 动作对抗", "对抗升级 + 力量成长", "连续升级、多重危机、限时、先抑后扬、爽感兑现", "动作空间方向必须清晰"],
        ["种草带货 / 产品叙事", "结果前置 + 使用证据", "结果前置、对比、时间压缩、重复递进", "先给效果，再给过程"],
        ["知识科普 / 商业拆解", "问题驱动 + 拆解递进", "提问、对比、案例递进、留白、重复强化", "每段只讲一个结论"],
        ["古装权谋 / 宫斗", "利益博弈 + 局中局", "多线、计谋反转、信息差、人物对抗、权力反转", "权谋必须有代价"],
        ["仙侠 / 玄幻", "能力成长 + 等级跃迁", "阶段递进、任务驱动、危机升级、预言、命运选择", "奇观服务人物选择"],
        ["恐怖 / 灵异", "未知威胁 + 封闭空间", "悬念、延迟揭示、限知、冷开场、留白", "惊吓前先建立安全假象"],
        ["乡村 / 现实生活", "人物命运 + 群像成长", "群像、成长、冲突递进、情感共鸣、留白", "不滤镜化苦难"],
        ["穿越 / 重生", "命运改变 + 先知信息差", "重生、时间对照、先知信息差、命运反转", "先知不能变成无代价外挂"],
        ["科幻 / 末日 / 未来", "生存与未知 + 世界观揭秘", "悬念、倒计时、世界观揭秘、多线、多重危机", "规则自洽优先"],
        ["职场 / 商战", "利益竞争 + 局中局", "双线、人性博弈、局中局、权力反转、逆转", "谈判必须有筹码"],
        ["战争 / 军事 / 谍战", "生存与使命 + 情报博弈", "多线、限时、信息差、伪装、牺牲、命运选择", "空间与阵营必须清晰"],
        ["医疗 / 医患 / 救援", "时间压力 + 专业抉择", "倒计时、限时、多重危机、群像、情绪递进", "器械与流程不能出错"],
        ["刑侦 / 警匪", "信息控制 + 追踪调查", "双线、限知、误导、线索递进、反转", "推理必须有证据链"],
        ["神话 / 民俗 / 志怪", "仪式规则 + 因果报应", "预言、仪式、延迟揭示、多视角、留白", "仪式动作不切碎"],
        ["豪门 / 家族 / 继承", "身份与利益博弈 + 继承冲突", "多线、身份错位、秘密揭露、权力反转、人性博弈", "家族对峙要有利益筹码"],
        ["无限流 / 生存游戏", "规则生存 + 任务闯关", "规则叙事、倒计时、多重危机、群像、连续升级、循环", "规则先讲清，再让人物破局"],
      ]
      const narrativeCard = h(Card, { title: "叙事设计模块 · 先定怎么讲，再写剧本" },
        h("p", { className: "fs-muted" }, "故事 → 题材/子题材识别 → 叙事策略 → 叙事手法组合 → 结构/分集 → 剧本。叙事手法决定故事怎么讲；镜头语言和分镜设计是后面的独立层级。"),
        h("div", { className: "fs-scroll" }, h("table", { className: "fs-table" },
          h("thead", null, h("tr", null, h("th", null, "叙事层"), h("th", null, "包含的手法"))),
          h("tbody", null,
            ["故事结构：顺叙、倒叙、插叙、双线、环形、多时空",
              "信息呈现：悬念、信息差、误导、反转、揭秘、限知/全知、多视角、留白、延迟揭示",
              "情绪推进：压抑、爆发、先抑后扬、先扬后抑、递进、反差、共情、虐心、爽感、治愈",
              "人物关系：对抗、利益、价值观、身份错位/反差、三角、关系反转、权力反转、误会、道德困境、博弈",
              "节奏时间：快速切入、冷开场、时间压缩、倒计时、限时任务、连续升级、多重危机、卡点",
              "特殊创意：重生、穿越、系统、无限流、契约、复仇、寻亲、伪装、预言、命运选择、循环",
            ].map((line) => {
              const [name, body] = line.split("：")
              return h("tr", { key: name }, h("td", null, h("strong", null, name)), h("td", null, body))
            })))),
        h("p", { className: "fs-muted" }, "已有题材全部保留；下面是每个题材的优先叙事策略、手法和硬约束。"),
        h("div", { className: "fs-scroll" }, h("table", { className: "fs-table" },
          h("thead", null, h("tr", null, h("th", null, "题材"), h("th", null, "叙事策略"), h("th", null, "优先手法"), h("th", null, "硬约束"))),
          h("tbody", null, narrativeGenres.map(([name, strategy, techniques, constraint]) => h("tr", { key: name },
            h("td", null, h("strong", null, name)),
            h("td", null, strategy),
            h("td", null, techniques),
            h("td", null, constraint)))))),
        h("p", { className: "fs-muted" }, "输出：narrative_structure、narrative_techniques、information_strategy、emotional_strategy、conflict_strategy、pacing_strategy、twist_strategy、suspense_strategy、episode_hooks、audience_expectation、constraints、avoid、emotional_curve、relationship_patterns、episode_rule。"),
        h("p", { className: "fs-muted" }, "题材矩阵只给优先策略，不强制套模板；同一题材的子类型可以切换叙事方式。"))

      return h("div", { className: "fs-wrap" },
        constraintCard,
        h(Card, { title: t("overview.title"), subtitle: t("overview.hint") },
          h("div", { className: "fs-system-hero" }, stageCaps.map((stage) => h("span", { key: stage.no, className: "fs-system-chip" }, `${stage.no} ${stage.title}`))),
          h("div", { className: "fs-stats" },
            h("span", { className: "fs-muted" }, "14 个专业岗位"),
            h("span", { className: "fs-muted" }, "5 个部门"),
            h("span", { className: "fs-muted" }, "9 个生产环节"),
            h("span", { className: "fs-muted" }, "11 模块剧本"),
            h("span", { className: "fs-muted" }, "15 字段分镜"))),
        h(Card, { title: "岗位灵魂 · 14 个专业角色" },
          h("div", { className: "fs-soul-grid" }, roles.map(soulCard))),
        h(Card, { title: "辅助能力 · 单镜重绘 / 逆向 / 归纳" },
          h("div", { className: "fs-role-grid" }, auxiliaries.map(auxCard))),
        h(Card, { title: "环节能力 · 从项目到提示词" },
          h("div", { className: "fs-cap-grid" }, stageCaps.map((stage) => h("article", { key: stage.no, className: "fs-stage-cap" },
            h("div", { className: "fs-crew-head" }, h("strong", null, `${stage.no} ${stage.title}`), h(Badge, { tone: "neutral" }, "环节逻辑")),
            soulSection("运行逻辑", stage.logic),
            soulSection("具体要求", stage.requirements),
            soulSection("系统能力", stage.caps),
            soulSection("交付", stage.delivers),
            h("p", { className: "fs-muted" }, `门禁：${stage.gate}`))))),
        rulesCard,
        shotLanguageCard,
        genreVisualCard,
        ruleCoverageCard,
        sceneLightCard,
        emotionTemplateCard,
        auxiliaryCard,
        screenplayQualityCard,
        narrativeCard,
        principleCard,
        h(Card, { title: "数据契约" },
          h("div", { className: "fs-contract-grid" },
            h("div", { className: "fs-role-card" },
              h("strong", null, t("overview.contractScreenplay")),
              h("ul", { className: "fs-list" }, contractModules.map(([name, flag, desc]) => h("li", { key: name }, `${name} · ${flag}：${desc}`)))),
            h("div", { className: "fs-role-card" },
              h("strong", null, t("overview.contractStoryboard")),
              h("ul", { className: "fs-list" }, contractFields.map(([name, desc]) => h("li", { key: name }, `${name}：${desc}`)))),
            h("div", { className: "fs-role-card" },
              h("strong", null, t("overview.contractData")),
              h("ul", { className: "fs-list" },
                h("li", null, "PROJECT_ID / EPISODE_ID / BLOCK_ID：项目 / 集 / 场次"),
                h("li", null, "CHAR_ID / VOICE_ID / REL_ID：人物 / 声纹 / 关系"),
                h("li", null, "SCENE_ID / COSTUME_ID / PROP_ID：场景 / 服装 / 道具"),
                h("li", null, "SHOT_ID / IMAGE_ID / VIDEO_ID：镜头 / 图像 / 视频"),
                h("li", null, "REVIEW_ID / REWORK_ID：审核单 / 返工单"),
                h("li", null, "LOCKED / EDITABLE / TEMPORARY：锁定 / 可调整 / 临时"),
                h("li", null, "台词时长 = 有效字数 ÷ 语速 + 停顿 + 动作缓冲"))))))
    }

    /**
     * Feed-learning library: distill one working prompt into reusable genes.
     * Kept out of the asset stage so asset work stays about this project.
     */
    function LearningSection({ studio }) {
      const { t, modelCatalog, modelSettings, updateModelSettings, notify } = studio
      const [bootstrap, setBootstrap] = useState(null)
      const [learnSample, setLearnSample] = useState("")
      const [learning, setLearning] = useState(false)
      const [learnEdit, setLearnEdit] = useState(null)
      const [error, setError] = useState("")

      useEffect(() => {
        let cancelled = false
        apiStoryboardBootstrap().then((payload) => {
          if (!cancelled) setBootstrap(payload || null)
        }).catch((failure) => { if (!cancelled) setError(failure.message) })
        return () => { cancelled = true }
      }, [])

      const rules = bootstrap?.rules || {}
      const learned = Array.isArray(bootstrap?.data?.learned) ? bootstrap.data.learned : []
      const options = allModelOptions(modelCatalog)
      const selection = modelSettings.learn || modelSettings.optimize || (options[0] ? options[0].selection : null)
      const genre = preferredRuleId(rules.genres, DEFAULT_GENRE_KEY)
      const style = preferredRuleId(rules.styles, DEFAULT_STYLE_KEY)
      const vendor = (rules.vendors || [])[0]?.id || ""
      const modality = (rules.modalities || [])[0]?.id || "t2v"
      const genreLabel = (rules.genres || []).find((item) => item.id === genre)?.zh || "—"
      const styleLabel = (rules.styles || []).find((item) => item.id === style)?.zh || "—"
      const vendorLabel = (rules.vendors || []).find((item) => item.id === vendor)?.zh || vendor || "—"
      const modalityLabel = (rules.modalities || []).find((item) => item.id === modality)?.zh || modality

      const applyLearned = (learnedList) => setBootstrap((current) => ({
        ...(current || {}),
        data: { ...((current && current.data) || {}), learned: learnedList },
      }))

      const learn = async () => {
        const sample = learnSample.trim()
        if (sample.length < 20) {
          notify("error", t("workbench.sampleTooShort"))
          return
        }
        setLearning(true)
        try {
          const result = await postStoryboard("/learn", {
            taxonomy: { genres: genre ? [genre] : [], style, vendor, modality },
            sample,
            selection,
          })
          applyLearned(result.learned)
          setLearnSample("")
          notify("ok", t("workbench.learned"))
        } catch (failure) {
          notify("error", failure.message)
        } finally {
          setLearning(false)
        }
      }

      const updateLearned = async (key, sampleId, patch, remove) => {
        try {
          const result = await postStoryboard("/learned", { key, sampleId, patch, remove })
          applyLearned(result.learned)
        } catch (failure) {
          notify("error", failure.message)
        }
      }

      const saveLearnedEdit = async () => {
        if (!learnEdit) return
        try {
          const genes = learnEdit.genes.split("\n").map((line) => line.trim()).filter(Boolean)
          const result = await postStoryboard("/learned", {
            key: learnEdit.key,
            sampleId: learnEdit.sampleId,
            patch: { genes, skeleton: learnEdit.skeleton },
          })
          applyLearned(result.learned)
          setLearnEdit(null)
          notify("ok", t("workbench.sampleUpdated"))
        } catch (failure) {
          notify("error", failure.message)
        }
      }

      return h("div", { className: "fs-wrap" },
        h(Card, { title: t("learning.title"), subtitle: t("learning.hint") },
          error ? h("p", { className: "fs-error" }, error) : null,
          h("p", { className: "fs-muted" }, t("learning.taxonomy", {
            genre: genreLabel,
            style: styleLabel,
            vendor: vendorLabel,
            modality: modalityLabel,
          })),
          h(Field, { label: t("learning.model") },
            h("select", {
              className: "fs-select",
              value: selection ? selectionKey(selection) : "",
              onChange: (event) => {
                const option = options.find((item) => item.key === event.target.value)
                updateModelSettings({ learn: option ? option.selection : null })
              },
            }, options.length === 0
              ? h("option", { value: "" }, t("ai.noModels"))
              : options.map((option) => h("option", { key: option.key, value: option.key }, option.label)))),
          h(Field, { label: t("workbench.learnSample") },
            h("textarea", {
              className: "fs-textarea",
              rows: 5,
              value: learnSample,
              placeholder: t("workbench.learnPlaceholder"),
              onChange: (event) => setLearnSample(event.target.value),
            })),
          h("div", { className: "fs-row" },
            h(Btn, { variant: "primary", disabled: learning || !selection, onClick: learn },
              learning ? t("workbench.extracting") : t("workbench.extract"))),
          learned.length === 0
            ? h(Empty, null, t("workbench.noLearned"))
            : h("div", { className: "fs-col" }, learned.map((category) => h("div", { key: category.key, className: "fs-item" },
              h("strong", null, `${category.label || category.key} · ${(category.samples || []).length}`),
              (category.golden || []).length
                ? h("p", { className: "fs-muted" }, `${t("workbench.golden")}: ${category.golden.join("；")}`)
                : null,
              (category.samples || []).map((sample) => h("div", { key: sample.id, className: "fs-item" },
                h("div", { className: "fs-row fs-row-between" },
                  h("label", { className: "fs-check" },
                    h("input", {
                      type: "checkbox",
                      checked: sample.enabled !== false,
                      onChange: () => updateLearned(category.key, sample.id, { enabled: sample.enabled === false }, false),
                    }),
                    h("span", null, (sample.genes || []).join("；"))),
                  h("div", { className: "fs-row" },
                    h(Btn, {
                      className: "sm",
                      onClick: () => setLearnEdit({
                        key: category.key,
                        sampleId: sample.id,
                        genes: (sample.genes || []).join("\n"),
                        skeleton: sample.skeleton || "",
                      }),
                    }, t("workbench.edit")),
                    h(Btn, { className: "sm danger", onClick: () => updateLearned(category.key, sample.id, undefined, true) }, t("workbench.remove"))))),
                learnEdit && learnEdit.key === category.key && learnEdit.sampleId === sample.id
                  ? h("div", { className: "fs-col" },
                    h(Field, { label: t("workbench.genes") },
                      h("textarea", {
                        className: "fs-textarea",
                        rows: 6,
                        value: learnEdit.genes,
                        onChange: (event) => setLearnEdit({ ...learnEdit, genes: event.target.value }),
                      })),
                    h(Field, { label: t("workbench.skeleton") },
                      h("textarea", {
                        className: "fs-textarea",
                        rows: 3,
                        value: learnEdit.skeleton,
                        onChange: (event) => setLearnEdit({ ...learnEdit, skeleton: event.target.value }),
                      })),
                    h("div", { className: "fs-row" },
                      h(Btn, { variant: "primary", onClick: saveLearnedEdit }, t("workbench.save")),
                      h(Btn, { onClick: () => setLearnEdit(null) }, t("workbench.cancel"))))
                  : null))))))
    }

    function PipelineSystemSection({ studio }) {
      const { t, project, storyboardProjects, goTab } = studio
      const state = project ? pipelineState(project, storyboardProjects) : null
      const stages = [
        {
          no: "00", title: "项目、改编与故事开发", roles: ["故事策划师", "故事责编"], tab: "projects", state: "project",
          goal: "把灵感先改编或重写，再开发成锁定的故事圣经，最后才交给编剧。",
          needs: ["项目名", "故事灵感", "题材 / 集数 / 时长"],
          abilities: ["直接使用", "AI 改编", "AI 重写", "故事圣经", "Gate 0 独立审查", "节拍与分集大纲"],
          delivers: ["project.brief", "Story Bible vFinal", "Beat Sheet", "Episode Outline"],
          constraints: ["策划师与责编不共享思考过程", "本阶段禁止场次、景别和剧本体对白", "锁定后编剧不得改 A 级资产、材质和结局"],
        },
        {
          no: "01", title: "剧本生成", roles: ["01 首席编剧"], tab: "projects", state: "script",
          goal: "把故事概要扩写成结构完整、可审核、可拍摄的短剧剧本。",
          needs: ["锁定故事圣经（改编/重写后）", "题材 / 集数 / 单集时长", "编剧模型"],
          abilities: ["黄金前 3 秒钩子", "30 秒反转 / 1 分钟高潮", "11 模块结构", "Show, don't tell", "独白 / 画外音标注", "按 voice_profile 写权力关系"],
          delivers: ["项目信息", "故事梗概", "人物设定", "故事大纲", "场次正文（场景 / 时间 / 内外景 / 场景描述 / 动作 / 对白）"],
          constraints: ["11 模块保留，动作不卡总字数", "对白一句 5–15 字，一轮不超过 30 字", "台词不讲画面，不用书面语和年代禁词", "不新增 A 级资产，不改材质和结局"],
        },
        {
          no: "02", title: "剧本检测与医生", roles: ["02 剧本医生"], tab: "ai", state: "review",
          goal: "先诊断再改稿：查逻辑、节奏、AI 可拍性和 11 模块完整性。",
          needs: ["剧本正文", "故事基线", "评分模型 / 医生模型"],
          abilities: ["五维评分", "结构检查（11 模块）", "AI 可拍性审计", "A/B/C 问题分级", "材质 / 双手 / 环境物理", "对白三问和年代穿帮", "revised_content 修改片段", "医生重写 + 原剧本保留检查"],
          delivers: ["总分 / 五维", "structure_check", "problems / suggestions", "医生稿", "保留检查结果"],
          constraints: ["只诊断不改核心故事", "丢场次或 >10% 关键台词触发自动补齐", "审核通过后才能拆解"],
        },
        {
          no: "03", title: "人物关系", roles: ["03 人物关系设计师"], tab: "ai", state: "optional",
          goal: "建立全剧人物心理、关系、声纹和信息差数据库，锁定后才进入视觉与分镜。",
          needs: ["锁定剧本", "审核结果"],
          abilities: ["心理档案", "关系图谱", "信息差矩阵", "VOICE_ID 声纹基准", "继承锁定 voice_profile"],
          delivers: ["CHAR_ID", "REL_ID", "VOICE_ID", "每集已知/未知事实"],
          constraints: ["不改圣经锁定的说话方式", "不写五官骨相（07）", "不写分场服装（09）", "不改剧本已确认身份"],
        },
        {
          no: "04", title: "导演拆解 / 分镜", roles: ["04 总导演"], tab: "extract", state: "breakdown",
          goal: "把锁定剧本拆成 3-5 秒、15 字段、可执行的 AI 分镜表。",
          needs: ["已审核剧本", "人物档案（建议）", "拆解模型"],
          abilities: ["3-5 秒单镜", "单核心动作 / 情绪", "场面调度", "剪辑衔接", "声音情绪", "15 字段分镜"],
          delivers: ["SHOT_ID", "景别 / 角度 / 运镜 / 构图", "画面描述 / 动作 / 表情 / 台词 / 音效 / 光影 / 转场 / AI 方式", "台词时长核算"],
          constraints: ["不写焦段/机位高度/布光（05）", "不删场次或关键台词", "台词放不下就拆镜/延长，不删台词"],
        },
        {
          no: "05", title: "摄影 / 表演 / 服化道", roles: ["05 摄影指导", "06 表演指导", "09 道具与服装"], tab: "wb-assets", state: "optional",
          goal: "在生成提示词前，把轴线、布光、表演微时间轴和服化道状态补进上游上下文。",
          needs: ["04 分镜", "人物档案", "角色 DNA（建议）"],
          abilities: ["180° 轴线锁", "焦段/机位/构图/布光", "单一 AI 运镜", "微表情 / 起止姿态 / 台词读秒", "COSTUME_ID / PROP_ID / 状态时间线"],
          delivers: ["摄影参数表", "表演微时间轴", "服化道状态", "crewBrief（注入 10/11）"],
          constraints: ["05 不改 04 的景别/时长/叙事", "06 单镜 1 情绪 + 1 动作", "09 不改 07 的面部/体型 DNA"],
        },
        {
          no: "06", title: "美术资产", roles: ["07 角色造型", "08 场景美术", "09 道具与服装", "10 图像提示词"], tab: "wb-assets", state: "optional",
          goal: "生成可复用、可锁定、无文字污染的白底角色/道具/场景资产与图像提示词。",
          needs: ["人物/场景/道具实体", "03 人物档案", "05 场景/摄影意图"],
          abilities: ["角色 DNA / 四视图", "场景空间拓扑 / 空镜", "白底道具 / 尺寸", "资产图 / I2V 首帧", "参考图槽位 / 负面词"],
          delivers: ["角色/场景/道具资产", "image prompt", "参考图槽位", "锁定资产"],
          constraints: ["资产图必须是白底无背景（角色/道具）", "场景空镜无人物", "画面无文字/水印/分屏", "不捏造上游未定义资产"],
        },
        {
          no: "07", title: "视频提示词", roles: ["10 图像提示词", "11 视频提示词"], tab: "wb-shots", state: "video",
          goal: "把 15 字段分镜、资产和上游岗位交付翻译成目标厂商的视频提示词。",
          needs: ["固定镜头清单", "资产 / 参考图", "05/06/09 crewBrief", "目标厂商/模态"],
          abilities: ["I2V / R2V / 首尾帧", "T2V 信息完备", "3-5 秒微时间轴", "原生音频 / 无 BGM / 无字幕", "多厂商槽位"],
          delivers: ["每镜多厂商 prompts", "negative_prompt", "台词/独白保留", "台词时长/字段检查"],
          constraints: ["单镜单一主导运镜", "I2V 不重复静态外貌", "R2V 绑定 @资产", "不删台词/独白", "不出现字幕/文字/水印"],
        },
        {
          no: "08", title: "回填 / 连续性 / 交付", roles: ["12 连续性监制"], tab: "wb-continuity", state: "backfill",
          goal: "把提示词写回项目镜头，完成跨镜连续性审核并生成外部视频模型请求包。",
          needs: ["生成提示词", "项目拆解镜头", "资产/服装/道具状态"],
          abilities: ["批量回填", "跨镜轴线/服装/道具检查", "伪字幕/口型/穿模检查", "A/B/C 返工单", "裁剪建议"],
          delivers: ["项目镜头提示词", "parameters.storyboard", "REVIEW / REWORK_ID", "外部生成请求包"],
          constraints: ["回填数量必须与拆解镜头一致", "12 每条返工锁定责任岗位", "A 级问题清零才放行"],
        },
      ]
      const statusOf = (stage) => {
        if (!project || !state) return "todo"
        if (stage.state === "project") return "done"
        if (stage.state === "script") return state.screenplayDone ? "done" : "current"
        if (stage.state === "review") return state.approved ? "done" : state.screenplayDone ? "current" : "todo"
        if (stage.state === "breakdown") return state.extracted ? "done" : state.approved ? "current" : "todo"
        if (stage.state === "video") return state.hasPrompts ? "done" : state.extracted ? "current" : "todo"
        if (stage.state === "backfill") return state.hasPrompts ? "optional" : "todo"
        return "optional"
      }
      const statusLabel = (status) => status === "done"
        ? t("pipeline.done")
        : status === "current" ? t("pipeline.current") : status === "optional" ? t("overview.optional") : t("pipeline.todo")
      const statusTone = (status) => status === "done" ? "ok" : status === "current" ? "warn" : "neutral"
      const stageCard = (stage) => {
        const status = statusOf(stage)
        return h("article", { key: stage.no, className: "fs-system-stage", "data-state": status },
          h("div", { className: "fs-system-stage-head" },
            h("div", { className: "fs-system-stage-title" },
              h("span", { className: "fs-system-no" }, stage.no),
              h("strong", null, stage.title),
              h("span", { className: "fs-muted" }, stage.roles.join(" · "))),
            h(Badge, { tone: statusTone(status) }, statusLabel(status))),
          h("p", { className: "fs-item-text" }, stage.goal),
          h("div", { className: "fs-system-cols" },
            h("div", null,
              h("span", { className: "fs-section-label" }, t("overview.needs")),
              h("ul", { className: "fs-list" }, stage.needs.map((item) => h("li", { key: item }, item)))),
            h("div", null,
              h("span", { className: "fs-section-label" }, t("overview.abilities")),
              h("ul", { className: "fs-list" }, stage.abilities.map((item) => h("li", { key: item }, item)))),
            h("div", null,
              h("span", { className: "fs-section-label" }, t("overview.delivers")),
              h("ul", { className: "fs-list" }, stage.delivers.map((item) => h("li", { key: item }, item))))),
          h("p", { className: "fs-muted" }, `${t("overview.constraints")}：${stage.constraints.join("；")}`),
          h("div", { className: "fs-row" },
            h(Btn, { onClick: () => goTab(stage.tab) }, t("overview.enter"))))
      }

      const roles = [
        { id: "SD", name: "故事策划师", dept: "故事开发部", duty: "把灵感开发成故事圣经、节拍表和分集大纲", needs: ["一句话灵感或改编稿", "每集时长", "集数"], abilities: ["五幕故事", "动作/对白/独白分时钟", "资产预算锁", "年代与环境锁", "人物语言画像", "节拍拆解"], delivers: ["Story Bible", "era_env_lock", "voice_profile", "Beat Sheet", "Episode Outline"], constraints: ["秒数 = 动作/12 +「对白」/4.2 +『独白』/3.6", "对白占 25%–55%，独白不超过 20%", "禁止场次、景别和运镜", "不得自行放行"], model: "强叙事 + 结构化" },
        { id: "GR", name: "故事责编", dept: "故事开发部", duty: "独立执行 Gate 0 九条红线审查", needs: ["通过前置校验的故事圣经"], abilities: ["戏剧四条", "预算 / 物理 / 材质 / 安全", "年代穿帮 AI_ERA_ANACHRONISM"], delivers: ["Gate0ReviewReport"], constraints: ["不参与创作", "不共享策划师思考过程", "任一条失败即打回", "最多 2 轮，仍失败则废弃立项"], model: "强推理 + 结构化" },
        { id: "01", name: "首席编剧", dept: "剧本创作部", duty: "只读锁定圣经并翻译成场次剧本", needs: ["Story Bible vFinal", "Beat Sheet", "voice_profile"], abilities: ["幕转场", "11模块结构", "可视觉化", "视听剥离"], delivers: ["剧本正文", "项目信息/梗概/人物/大纲"], constraints: ["11 模块和 600-800 字保留", "对白 5–15 字", "不得新增 A 级资产或改材质、结局、年代锁", "不写镜头参数"], model: "强推理 + 长文本" },
        { id: "02", name: "剧本医生 / 文学编辑", dept: "剧本创作部", duty: "独立挑错并给可替换修改片段", needs: ["剧本", "故事基线"], abilities: ["五维评分", "结构检查", "AI 可拍性", "A/B/C 分级"], delivers: ["评分/结构检查", "问题+建议", "医生稿"], constraints: ["只诊断不改核心", "防线一独立质检：材质、双手负载、室内外物理和文学套话，不由编剧自查", "1 处明确物理冲突即打回 01，未通过不得提取资产"], model: "强推理 + 结构化" },
        { id: "03", name: "人物关系设计师", dept: "剧本创作部", duty: "建立人物心理、关系、声纹、信息差与明确人设基线", needs: ["锁定剧本", "审核结果", "锁定 voice_profile"], abilities: ["心理档案", "关系图谱", "信息差", "VOICE_ID", "继承语言画像", "为人物明确可核验的衣着/道具先验或标未设定"], delivers: ["CHAR_ID", "REL_ID", "VOICE_ID", "character baseline / known wardrobe and prop references"], constraints: ["不改锁定的词汇、句式、权力态度和禁用词", "不写五官/分场具体款式", "不改人物身份", "不得将未给出的服饰和物品说成已建立设定"], model: "强推理 + 数据库" },
        { id: "04", name: "总导演 / 分镜导演", dept: "影视导演部", duty: "把剧本拆成 3-5 秒可执行分镜", needs: ["锁定剧本", "人物档案", "09 的 A/B/C 资产"], abilities: ["3-5s 单镜", "场次环境锁", "起止状态", "15字段"], delivers: ["SHOT_ID", "global_env_lock", "start_state/end_state"], constraints: ["不写焦段/布光", "不删场次/台词", "不得自己签发连贯性通过"], model: "影视专业 + 结构化" },
        { id: "05", name: "摄影指导（DP）", dept: "影视导演部", duty: "把导演意图落成摄影参数和单一运镜", needs: ["04 分镜"], abilities: ["焦段/机位/构图", "布光/色温", "180°轴线", "AI 运镜"], delivers: ["摄影参数表", "轴线锁"], constraints: ["不改景别/时长/叙事", "同场主光方向一致", "保留场次时间/天气/环境与服装湿污状态连续"], model: "影视专业 + 结构化" },
        { id: "06", name: "表演指导", dept: "影视导演部", duty: "把情绪拆成物理微表情和读秒", needs: ["04 分镜", "03 人物"], abilities: ["起止姿态", "微表情", "台词读秒", "微时间轴"], delivers: ["表演表", "台词时长校验"], constraints: ["单镜 1 情绪 + 1 动作", "台词不超时"], model: "影视专业 + 结构化" },
        { id: "07", name: "角色造型设计师", dept: "影视美术部", duty: "锁定角色生物 DNA 与白底四视图，并明确分离族裔和基础服饰体系", needs: ["03 人物档案中的 ethnicity / cultural_style"], abilities: ["LOCKED 生物族裔视觉锚点", "肤色/骨相/眼型/发质锚点", "cultural_style 基础装束", "四视图", "表情基准"], delivers: ["visual_dna_locked.ethnicity / ethnicity_visual_anchors", "base_reference_sheet_spec.cultural_style / base_attire", "一致性锚点"], constraints: ["族裔只决定外貌，不自动决定服饰", "基础装束服从 cultural_style 与时代", "分场换装交由 09", "白底无背景", "查看剧本/资产逻辑预检候选，锁定有依据的状态锚点"], model: "影视美术 + 结构化" },
        { id: "08", name: "场景美术设计师", dept: "影视美术部", duty: "锁定空间拓扑与无人物空镜", needs: ["剧本", "04 分镜"], abilities: ["空间拓扑", "空镜", "光照变体"], delivers: ["SCENE_ID", "场景资产"], constraints: ["无人物", "无文字/商标"], model: "影视美术 + 结构化" },
        { id: "09", name: "道具与服装设计师", dept: "影视美术部", duty: "管理换装、道具尺寸与状态时间线", needs: ["03/04/07", "各场环境/天气/时间上下文"], abilities: ["分场换装", "白底道具", "物理尺寸", "状态追踪", "同角色衣物引用/状态变更审计"], delivers: ["COSTUME_ID", "PROP_ID", "状态时间线", "scene/block look 清单"], constraints: ["不改 07 DNA", "防线二只提取不自审：A 固定 ID，B 必须 BG_ 编号和 15 字锚点，C 只登记临时道具", "覆盖率由 12 反向扫描"], model: "影视美术 + 结构化" },
        { id: "10", name: "AI 图像提示词工程师", dept: "AI 视频制作部", duty: "把上游资产翻成图像/首帧提示词", needs: ["04/05/07/08/09"], abilities: ["资产图", "I2V 首帧", "参考槽位", "负面词"], delivers: ["image prompt", "参考图槽位"], constraints: ["不捏造资产", "画面无文字/水印", "提示词不得偏离锁定服装/道具状态和场景天气锚点"], model: "多厂商 + 严格 JSON" },
        { id: "11", name: "AI 视频提示词工程师", dept: "AI 视频制作部", duty: "把分镜/资产翻成视频模型提示词", needs: ["04/05/06/07/09"], abilities: ["I2V/R2V/首尾帧", "3-5s 微时间轴", "原生音频", "多厂商槽位"], delivers: ["每镜 prompts", "negative", "音频配置"], constraints: ["单镜单运镜", "同场 prompt 原样带 global_env_lock", "连续动作、相似构图变化和复杂道具交互必须 I2V_延续帧，禁止纯文生"], model: "多厂商 + 严格 JSON" },
        { id: "12", name: "连续性监制 / 质量审核", dept: "AI 视频制作部", duty: "跨镜连续性审核与定向返工", needs: ["资产", "生成结果"], abilities: ["轴线/服装/道具", "伪影/伪字幕", "A/B/C 分级", "REWORK_ID"], delivers: ["REVIEW", "REWORK_ID", "裁剪建议", "证据和人工确认状态"], constraints: ["不提取资产、不写分镜", "漏提 BG_ 打回 09", "状态或环境锁断裂打回 04/11"], model: "多模态视觉理解" },
      ]
      const roleCard = (role) => h("article", { key: role.id, className: "fs-role-card" },
        h("div", { className: "fs-crew-head" },
          h("strong", null, `${role.id} ${role.name}`),
          h(Badge, { tone: "neutral" }, role.dept)),
        h("p", { className: "fs-muted" }, `${t("overview.roleDuty")}：${role.duty}`),
        h("div", { className: "fs-role-cols" },
          h("div", null,
            h("span", { className: "fs-section-label" }, t("overview.needs")),
            h("ul", { className: "fs-list" }, role.needs.map((item) => h("li", { key: item }, item)))),
          h("div", null,
            h("span", { className: "fs-section-label" }, t("overview.abilities")),
            h("ul", { className: "fs-list" }, role.abilities.map((item) => h("li", { key: item }, item))))),
        h("p", { className: "fs-item-text" }, `${t("overview.delivers")}：${role.delivers.join("、")}`),
        h("p", { className: "fs-muted" }, `${t("overview.constraints")}：${role.constraints.join("；")}`),
        h("span", { className: "fs-mono" }, `${t("overview.model")}：${role.model}`))

      const screenplayModules = [
        ["项目信息", "必须"], ["故事梗概", "必须"], ["人物设定", "必须"], ["故事大纲", "必须"],
        ["场次信息", "必须"], ["场景描述", "必须"], ["人物动作", "必须"], ["人物对白", "必须"],
        ["情绪标注", "建议"], ["音效提示", "建议"], ["结尾钩子", "建议（短剧仍要求）"],
      ]
      const shotFields = ["场景ID", "镜头ID", "镜头时长", "景别", "拍摄角度", "运镜方式", "构图", "画面描述", "人物动作", "人物表情", "台词", "音效", "光影", "转场", "AI生成方式"]
      const contracts = h("div", { className: "fs-contract-grid" },
        h("div", { className: "fs-role-card" },
          h("strong", null, t("overview.contractScreenplay")),
          h("ul", { className: "fs-list" }, screenplayModules.map(([name, flag]) => h("li", { key: name }, `${name} · ${flag}`)))),
        h("div", { className: "fs-role-card" },
          h("strong", null, t("overview.contractStoryboard")),
          h("ul", { className: "fs-list" }, shotFields.map((name) => h("li", { key: name }, name)))),
        h("div", { className: "fs-role-card" },
          h("strong", null, t("overview.contractData")),
          h("ul", { className: "fs-list" },
            h("li", null, "PROJECT_ID / EPISODE_ID / BLOCK_ID"),
            h("li", null, "CHAR_ID / VOICE_ID / REL_ID"),
            h("li", null, "SCENE_ID / COSTUME_ID / PROP_ID"),
            h("li", null, "SHOT_ID / IMAGE_ID / VIDEO_ID"),
            h("li", null, "REVIEW_ID / REWORK_ID"),
            h("li", null, "LOCKED / EDITABLE / TEMPORARY"),
            h("li", null, "台词时长 = 有效字数 ÷ 语速 + 停顿 + 动作缓冲"))))

      return h("div", { className: "fs-wrap" },
        constraintCard,
        h(Card, { title: t("overview.title"), subtitle: t("overview.hint"), actions: project ? h(Badge, { tone: "neutral" }, project.name || project.project_id) : null },
          h("div", { className: "fs-system-hero" }, stages.map((stage) => h("button", {
            key: stage.no,
            type: "button",
            className: "fs-system-chip",
            "data-state": statusOf(stage),
            onClick: () => goTab(stage.tab),
          }, `${stage.no} ${stage.title}`))),
          !project ? h("p", { className: "fs-muted" }, t("overview.noProject")) : null),
        h(Card, { title: t("overview.stages") }, h("div", { className: "fs-system-stages" }, stages.map(stageCard))),
        h(Card, { title: t("overview.roles") }, h("div", { className: "fs-role-grid" }, roles.map(roleCard))),
        h(Card, { title: t("overview.contracts") }, contracts))
    }

    function StudioPage(props) {
      const t = props && props.t ? props.t : (key) => key
      const [gateway, setGateway] = useState(null)
      const [projects, setProjects] = useState([])
      const [project, setProject] = useState(null)
      const [selectedId, setSelectedId] = useState(null)
      const [modelCatalog, setModelCatalog] = useState(null)
      const [modelSettings, setModelSettings] = useState(() => loadModelSettings())
      const [catalogLoading, setCatalogLoading] = useState(true)
      const [storyboardProjects, setStoryboardProjects] = useState([])
      const [tab, setTab] = useState("projects")
      const [planning,setPlanning]=useState(newPlanningDraft)
      const [planningOpen,setPlanningOpen]=useState(false)
      const crewAnchor=useRef(null)
      const [crewTarget,setCrewTarget]=useState('')
      useEffect(()=>{
        if(!crewTarget || tab!=='projects') return
        if(crewTarget===project?.project_id) {
          crewAnchor.current?.scrollIntoView?.({block:'start'})
          crewAnchor.current?.focus?.({preventScroll:true})
        }
        setCrewTarget('')
      },[crewTarget,tab,project?.project_id])
      const [desk, setDesk] = useState(() => {
        const defaults = loadWorkbenchMeta()
        return { stage: "story", input: "", busy: false, result: null, error: "", writer: "", limit: "", polish: true,
          vendor: defaults.vendors?.[0] || "seedance25@vercel-gateway", mode: defaults.modalities?.[0], aspect_ratio: defaults.aspect_ratio || "16:9", compare: [],
          audio_mode: defaults.audio_mode || "native_sync", image_model: "通用", audio_model: "通用", music_model: "通用" }
      })
      const [constraintAudit, setConstraintAudit] = useState(null)
      const [constraintAudits, setConstraintAudits] = useState([])
      const [constraintHistoryLoading, setConstraintHistoryLoading] = useState(false)
      const [constraintBusy, setConstraintBusy] = useState(false)
      const [constraintError, setConstraintError] = useState("")
      const [constraintDecisionNote, setConstraintDecisionNote] = useState("")
      const [busy, setBusy] = useState("")
      const [updating, setUpdating] = useState(false)
      const [manualUpdate, setManualUpdate] = useState(null)
      const [confirmModal, setConfirmModal] = useState(null)
      const [notice, setNotice] = useState(null)
      const [loading, setLoading] = useState(true)
      const [updated, setUpdated] = useState(null)
      const selectedRef = useRef(null)
      const tabsRef = useRef(null)
      const bootedRef = useRef(false)
      const notify = useCallback((kind, text, extra = null) => setNotice(extra ? { kind, text, ...extra } : { kind, text }), [])
      const dismissNotice = useCallback(() => setNotice(null), [])
      const refreshRef = useRef(null)
      const updateModelSettings = useCallback((patch) => {
        setModelSettings((current) => {
          const next = { ...current, ...patch }
          saveModelSettings(next)
          return next
        })
      }, [])
      const refreshStoryboardProjects = useCallback(async () => {
        try {
          const payload = await apiStoryboardBootstrap()
          setStoryboardProjects(payload && payload.data && Array.isArray(payload.data.projects) ? payload.data.projects : [])
        } catch {
          /* the Storyboard lab is optional while the bridge starts */
        }
      }, [])

      useEffect(() => {
        void refreshStoryboardProjects()
      }, [refreshStoryboardProjects, tab])

      useEffect(() => {
        let cancelled = false
        apiAiModels()
          .then((catalog) => {
            if (cancelled || !catalog) return
            setModelCatalog(catalog)
            const options = allModelOptions(catalog)
            const seed = catalog.default || (options[0] ? options[0].selection : null)
            if (!seed) return
            setModelSettings((current) => {
              if (current.score.length > 0 && current.optimize && current.writer && current.assets && current.shots && current.redraw && current.learn && current.decompose && current.constraint) return current
              const next = {
                ...current,
                score: current.score.length > 0 ? current.score : [seed],
                optimize: current.optimize || seed,
                writer: current.writer || seed,
                crew: current.crew || {},
                assets: current.assets || seed,
                shots: current.shots || seed,
                redraw: current.redraw || seed,
                learn: current.learn || seed,
                decompose: current.decompose || seed,
                constraint: current.constraint || seed,
              }
              saveModelSettings(next)
              return next
            })
          })
          .catch(() => {})
          .finally(() => {
            if (!cancelled) setCatalogLoading(false)
          })
        return () => { cancelled = true }
      }, [])


      const chooseProject = useCallback((id) => {
        selectedRef.current = id || null
        setSelectedId(id || null)
        try {
          if (id) localStorage.setItem(STORAGE_KEY, id)
          else localStorage.removeItem(STORAGE_KEY)
        } catch { /* private mode */ }
        // Selecting a project must not wait for the next polling tick.
        if (id && refreshRef.current) void refreshRef.current({ silent: true })
      }, [])

      const runProductionAudit = useCallback(async ({ stage, text, context = {}, projectId = "", model = null, sourceId = "" }) => {
        setConstraintBusy(true)
        setConstraintError("")
        try {
          const result = await auditProductionArtifact({ stage, text, context, project_id: projectId, model, source_id: sourceId })
          const rows = await loadProductionAudits(projectId).catch(() => [])
          const persisted = rows.find((item) => item.fingerprint === result.fingerprint) || result
          setConstraintAudit(persisted)
          const visibleRows = rows.length ? rows : [persisted]
          setConstraintAudits(visibleRows)
          return persisted
        } catch (failure) {
          setConstraintError(failure.message || String(failure))
          return null
        } finally {
          setConstraintBusy(false)
        }
      }, [])

      useEffect(() => {
        if (!project?.project_id) {
          setConstraintAudits([])
          setConstraintAudit(null)
          setConstraintError("")
          return undefined
        }
        let cancelled = false
        setConstraintHistoryLoading(true)
        loadProductionAudits(project.project_id).then((rows) => {
          if (!cancelled) {
            setConstraintAudits(rows)
            setConstraintAudit(rows[0] || null)
          }
        }).catch((failure) => {
          if (!cancelled) setConstraintError(failure.message || String(failure))
        }).finally(() => { if (!cancelled) setConstraintHistoryLoading(false) })
        return () => { cancelled = true }
      }, [project?.project_id])

      const refresh = useCallback(async (options) => {
        const silent = options === true || (options && options.silent === true)
        try {
          const state = await apiState().catch(() => null)
          if (state) setGateway(state)
          const list = await apiCall("film_list_projects")
          const items = list && Array.isArray(list.projects) ? list.projects : []
          setProjects(items)
          const id = selectedRef.current
          if (id) {
            let detail = null
            try {
              detail = await apiCall("film_get_project", { project_id: id })
              setProject(detail)
            } catch (error) {
              if (/not found/i.test(error.message) || error.code === "not_found") {
                chooseProject(null)
                setProject(null)
              } else if (!silent) {
                notify("error", error.message)
              }
            }
          } else {
            setProject(null)
          }
          setUpdated(new Date())
        } catch (error) {
          if (!silent) notify("error", error.message)
        } finally {
          setLoading(false)
        }
      }, [chooseProject, notify])

      const request = useCallback(async (key, tool, args, body, successText) => {
        setBusy(key)
        try {
          const result = await apiCall(tool, args, body)
          if (successText) notify("ok", successText)
          return { ok: true, result }
        } catch (error) {
          notify("error", error.message)
          return { ok: false, error }
        } finally {
          setBusy("")
        }
      }, [notify])

      useEffect(() => {
        refreshRef.current = refresh
      }, [refresh])

      // Entering the lab should read the film project that the breakdown just
      // wrote, so the fixed shot list and entity counts are current.
      useEffect(() => {
        if (tab.startsWith("wb-") && selectedRef.current) void refresh({ silent: true })
      }, [tab, refresh])

      useEffect(() => {
        if (bootedRef.current) return
        bootedRef.current = true
        try {
          const stored = localStorage.getItem(STORAGE_KEY)
          if (stored) {
            selectedRef.current = stored
            setSelectedId(stored)
          }
        } catch { /* private mode */ }
        void refresh()
      }, [refresh])

      useEffect(() => {
        if (!busy) return undefined
        const id = window.setInterval(() => {
          if (!document.hidden) void refresh({ silent: true })
        }, 15000)
        return () => window.clearInterval(id)
      }, [busy, refresh])

      const studio = useMemo(() => ({
        t,
        gateway,
        modelSettings,
        constraintAudit,
        constraintAudits,
        constraintBusy,
        constraintError,
        modelCatalog,
        updateModelSettings,
        constraintHistoryLoading,
        constraintDecisionNote,
        setConstraintDecisionNote,
        setConstraintAudits,
        setConstraintAudit,
        runProductionAudit,
        projects,
        project,
        selectedId,
        chooseProject,
        refresh,
        request,
        busy,
        notice,
        notify,
        dismissNotice,
        modelCatalog,
        modelSettings,
        catalogLoading,
        updateModelSettings,
        storyboardProjects,
        refreshStoryboardProjects,
        goTab: setTab,
        crewAnchor,
        loading,
        updated,
      }), [t, gateway, constraintAudit, constraintAudits, constraintBusy, constraintError, constraintHistoryLoading, constraintDecisionNote, runProductionAudit, projects, project, selectedId, chooseProject, refresh, request, busy, notice, notify, dismissNotice, modelCatalog, modelSettings, catalogLoading, updateModelSettings, storyboardProjects, refreshStoryboardProjects, loading, updated])

      const tabs = [
        ["projects", t("tab.projects")],
        ["prepare", t("tab.prepare")],
        ["screenplay", t("tab.screenplay")],
        ["ai", t("tab.ai")],
        ["review", t("tab.review")],
        ["extract", t("tab.extract")],
        ["wb-assets", t("tab.wbAssets")],
        ["wb-shots", t("tab.wbShots")],
        ["wb-continuity", t("tab.wbContinuity")],
        ["dialogue", t("tab.dialogue")],
        ["cast", t("tab.cast")],
        ["storyboard", t("tab.storyboard")],
        ["system", t("tab.system")],
        ["learning", t("tab.learning")],
      ]
      const CORE_TABS = new Set(["projects", "prepare", "screenplay", "ai", "review", "extract", "wb-assets", "wb-shots", "wb-continuity"])
      const OPTIONAL_TABS = new Set(["ai", "dialogue", "cast", "storyboard"])
      const tabGroupOf = (id) => CORE_TABS.has(id) ? "flow" : id === "system" || id === "learning" ? "system" : "data"
      const scrollTabs = (direction) => {
        const node = tabsRef.current
        if (!node) return
        const delta = Math.max(160, Math.round((node.clientWidth || 320) * 0.7)) * direction
        if (typeof node.scrollBy === "function") node.scrollBy({ left: delta, behavior: "smooth" })
        else node.scrollLeft = (node.scrollLeft || 0) + delta
      }
      const tabGroupLabel = {
        flow: t("tab.groupFlow"),
        data: t("tab.groupData"),
        system: t("tab.groupSystem"),
      }
      const tabNodes = []
      let lastTabGroup = ""
      for (const [id, label] of tabs) {
        const group = tabGroupOf(id)
        if (group !== lastTabGroup) {
          tabNodes.push(h("span", { key: `group-${group}`, className: "fs-tab-group" }, tabGroupLabel[group]))
          lastTabGroup = group
        }
        tabNodes.push(h("button", {
          key: id,
          type: "button",
          role: "tab",
          className: "fs-tab",
          "data-group": group,
          "data-optional": OPTIONAL_TABS.has(id),
          "aria-selected": tab === id,
          onClick: () => setTab(id),
        }, h("span", null, label), OPTIONAL_TABS.has(id) ? h("span", { className: "fs-tab-optional" }, t("tab.optional")) : null))
      }

      const planningEntry = (tab==='projects' || tab==='prepare') && (planningOpen
        ? h(PlanningDesk,{studio,state:planning,setState:setPlanning,standalone:typeof desk.result?.body==='string'?desk.result.body:desk.input,close:()=>setPlanningOpen(false),
            openCrew:()=>{setPlanningOpen(false);setTab('projects');setCrewTarget(project?.project_id || '')}})
        : h('div',{className:'fs-wrap'},h('div',{className:'fs-item'},h('div',{className:'fs-row fs-row-between'},
            h('strong',null,t('planning.title')),h(Btn,{onClick:()=>setPlanningOpen(true)},t('planning.open'))))))
      const body = tab === "prepare" ? h(PreparationDesk, { studio, state: desk, setState: setDesk }) : loading && !projects.length
        ? h("div", { className: "fs-empty fs-loading" }, h(Spinner), " ", t("loading"))
        : tab === "projects"
          ? h(ProjectsSection, { studio })
          : tab === "screenplay"
            ? h(ScreenplaySection, { studio })
              : tab === "dialogue"
                ? h(DialogueSection, { studio })
                : tab === "ai"
                  ? h(AiReviewSection, { studio })
                  : tab === "extract"
                    ? h(ExtractSection, { studio })
                  : tab === "cast"
                    ? h(CastSection, { studio })
                  : tab === "storyboard"
                    ? h(StoryboardSection, { studio })
                    : tab.startsWith("wb-")
                      ? h(WorkbenchSection, { studio, stageTab: tab.slice(3), key: project?.project_id || "unlinked" })
                      : tab === "review"
                        ? h(ReviewSection, { studio })
                      : tab === "learning"
                        ? h(LearningSection, { studio })
                        : h(SystemSection, { studio })

      const hostRunningVer = gateway && typeof gateway.pluginVersion === "string" ? gateway.pluginVersion : ""
      const runningVer = hostRunningVer || CLIENT_BUILD_VERSION
      const diskVer = gateway && typeof gateway.diskVersion === "string" ? gateway.diskVersion : ""
      const versionStale = Boolean(hostRunningVer && diskVer && diskVer !== hostRunningVer)
      const versionBadgeText = hostRunningVer
        ? (versionStale ? `v${hostRunningVer} → v${diskVer}` : `v${hostRunningVer}`)
        : `v${CLIENT_BUILD_VERSION}`
      const versionBadgeTitle = hostRunningVer
        ? `${t("update.versionRunning", { version: hostRunningVer })}${versionStale ? t("update.versionDiskSuffix", { diskVersion: diskVer }) : ""}`
        : t("update.versionHostPending")

      const describeInstall = info => info ? t('update.source', {kind:t(`update.kind.${info.kind}`),ref:info.ref,update:info.update}) : ''
      const showCurrent = version => notify('ok', t('update.upToDate', {version:version || diskVer || runningVer}))
      const requestPluginUpdate = async () => {
        setManualUpdate(null)
        setUpdating(true)
        try {
          // A cached web bundle is not proof of the installed version.
          const plan = await apiCreateUpdatePlan(diskVer || hostRunningVer)
          if (plan.upToDate) return showCurrent(plan.currentVersion)
          if (plan.manual) return setManualUpdate(plan)
          const profiles = (plan.profiles || []).map((item) => `${item.name} (v${item.currentVersion})`).join(", ")
          const planDetails = t("update.planDetails", {
            version: plan.version || "fixed commit",
            tag: plan.tag || "commit-pinned source",
            commit: plan.commit,
            profiles,
          })
          setConfirmModal({
            title: t("update.confirmTitle"),
            prompt: `${t("update.confirmPrompt")}\n${describeInstall(plan.installation)}\n${planDetails}`,
            confirmText: t("update.confirmAction"),
            onConfirm: async () => {
              setUpdating(true)
              notify("ok", t("update.inProgress"))
              try {
                const res = await apiUpdatePlugin(plan.planId)
                if (res?.upToDate) return showCurrent(res.currentVersion)
                const first = res && Array.isArray(res.results) ? res.results[0] : null
                const ver = first && first.updatedVersion ? ` (v${first.updatedVersion})` : ""
                const commit = first && first.commit ? ` [${String(first.commit).slice(0, 7)}]` : ""
                notify("ok", t("update.success", { ver, commit }), { reload: true })
                void refresh({ silent: true })
              } catch (error) {
                if (error?.code === 'UPDATE_UP_TO_DATE') return showCurrent()
                notify("error", t("update.failed", { message: error && error.message ? error.message : String(error) }))
              } finally {
                setUpdating(false)
              }
            },
          })
        } catch (error) {
          if (error && error.code === "UPDATE_UP_TO_DATE") {
            showCurrent()
            void refresh({ silent: true })
          } else {
            notify("error", t("update.failed", { message: error && error.message ? error.message : String(error) }))
          }
        } finally {
          setUpdating(false)
        }
      }

      return h("section", { className: "fs-root", "aria-label": t("title") },
        h("style", null, CSS),
        h("header", { className: "fs-header" },
          h("div", { className: "fs-header-top" },
            h("div", { className: "fs-title-block" },
              h("h1", { className: "fs-title" }, t("title")),
              h("p", { className: "fs-sub" }, t("subtitle"))),
            h("div", { className: "fs-head-actions", "data-window-drag-exclude": DESKTOP ? "" : undefined },
              h("select", {
                className: "fs-select fs-project-switch",
                "aria-label": t("projects.switch"),
                value: project ? project.project_id : "",
                onChange: (event) => chooseProject(event.target.value || null),
              },
              h("option", { value: "" }, projects.length ? t("projects.new") : t("projects.switchEmpty")),
              projects.map((item) => h("option", { key: item.project_id, value: item.project_id }, item.name || item.project_id))),
              gateway && !gateway.tokenConfigured
                ? h(Badge, { tone: "error" }, t("gatewayMissing"))
                : null,
              h("span", {
                className: "fs-version-badge",
                "data-pending": !runningVer || versionStale ? "true" : "false",
                title: versionBadgeTitle,
              }, versionBadgeText),
              h(Btn, {
                className: "sm fs-update-btn",
                onClick: requestPluginUpdate,
                disabled: loading || updating,
                title: t("update.confirmTitle"),
              }, updating ? t("update.updating") : t("update.button")),
              h(Btn, { className: "fs-btn sm", onClick: () => refresh(), disabled: loading || updating },
                loading ? t("refreshing") : t("refresh")))),
          h("div", { className: "fs-tabbar" },
            h("nav", { ref: tabsRef, className: "fs-tabs", role: "tablist", "aria-label": t("title") }, tabNodes),
            h("div", { className: "fs-tabbar-actions" },
              h("button", {
                type: "button",
                className: "fs-tabscroll",
                "aria-label": t("tab.scrollLeft"),
                onClick: () => scrollTabs(-1),
              }, "‹"),
              h("button", {
                type: "button",
                className: "fs-tabscroll",
                "aria-label": t("tab.scrollRight"),
                onClick: () => scrollTabs(1),
              }, "›")))),
        h("div", { className: "fs-body" },
          h("div", { className: "fs-wrap" },
            !loading && gateway && !gateway.tokenConfigured
              ? h("div", { className: "fs-notice", "data-kind": "error" },
                h("span", null, `${t("gatewayMissing")} — ${t("gatewayMissingHint")}`))
              : null,
            manualUpdate && h('div', {className:'fs-card',role:'status',style:{overflowWrap:'anywhere'}},
              h('p',null,describeInstall(manualUpdate.installation)),
              h('p',null,t(`update.reason.${manualUpdate.installation.blocked}`)),
              h('p',null,t('update.manual',{current:manualUpdate.currentVersion,version:manualUpdate.version})),
              h('input',{className:'fs-input',readOnly:true,value:manualUpdate.targetSpec,'aria-label':t('update.copy'),onFocus:e=>e.target.select()}),
              h(Btn,{onClick:async()=>{
                try { await navigator.clipboard.writeText(manualUpdate.targetSpec); notify('ok',t('update.copied')) }
                catch { notify('error',t('update.copyFailed')) }
              }},t('update.copy')),
              h(Btn,{onClick:()=>setManualUpdate(null)},t('cancel'))),
            h(Notice, { notice, onClose: dismissNotice, t })),
          project && (tab === "projects" || tab === "system")
            ? h("div", { className: "fs-wrap" }, h(PipelineBar, { studio }))
            : project && tab !== "prepare"
              ? h("div", { className: "fs-wrap" }, h(FlowStrip, { studio, activeTab: tab }))
              : null,
          h(Boundary, null, planningEntry, body),
          h("footer", { className: "fs-footer" },
            h("span", null, t("updated"), ": ", updated ? updated.toLocaleTimeString() : "—"),
            h("span", null, gateway ? gateway.gatewayBaseUrl : ""))),
        confirmModal
          ? h("div", {
            className: "fs-modal-backdrop",
            "data-window-drag-exclude": DESKTOP ? "" : undefined,
          },
            h("div", { className: "fs-modal", role: "alertdialog", "aria-modal": "true" },
              h("h3", { className: "fs-modal-title" }, confirmModal.title),
              h("p", { className: "fs-modal-prompt" }, confirmModal.prompt),
              h("div", { className: "fs-modal-actions" },
                h(Btn, { onClick: () => setConfirmModal(null) }, t("cancel")),
                h(Btn, {
                  variant: "primary",
                  onClick: () => {
                    const cb = confirmModal.onConfirm
                    setConfirmModal(null)
                    if (typeof cb === "function") void cb()
                  },
                }, confirmModal.confirmText))))
          : null)

    }

    class Boundary extends React.Component {
      constructor(props) {
        super(props)
        this.state = { error: null }
      }
      static getDerivedStateFromError(error) {
        return { error }
      }
      render() {
        if (this.state.error) {
          return h("div", { className: "fs-wrap" },
            h("div", { className: "fs-card" },
              h("h2", { className: "fs-card-title" }, "Workbench render failed"),
              h(Pre, { value: String(this.state.error && this.state.error.stack || this.state.error) })))
        }
        return this.props.children
      }
    }

    // --------------------------------------------------------------- icon -----
    // Embedded 96px derivative of the user's Downloads/image1.png so the
    // sidebar icon stays local and is independent of browser file access.
    const STUDIO_ICON = "data:image/png;base64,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"
    function StudioIcon({ size = 18 }) {
      return h("img", {
        src: STUDIO_ICON,
        width: size,
        height: size,
        alt: "",
        "aria-hidden": true,
        style: { display: "block", width: size, height: size, objectFit: "contain", borderRadius: "4px" },
      })
    }

    // ----------------------------------------------------------------- CSS ----
    const CSS = `
.fs-root{display:flex;flex:1 1 auto;flex-direction:column;height:100%;min-height:0;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font-size:14px;line-height:1.6}
.fs-header{flex:none;padding:calc(20px + var(--dsh-frame-top-clearance, 0px)) clamp(20px,4vw,40px) 0;border-bottom:.5px solid var(--dsw-alias-border-l4)}
.fs-header-top{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;flex-wrap:wrap}
.fs-title-block{min-width:0}
.fs-title{margin:0;font-size:20px;line-height:28px;font-weight:500}
.fs-sub{margin:2px 0 0;color:var(--dsw-alias-label-tertiary);font-size:12px;overflow-wrap:anywhere}
.fs-head-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.fs-version-badge{display:inline-flex;align-items:center;padding:4px 8px;border-radius:6px;font-size:11px;line-height:1.2;background:var(--dsw-alias-bg-layer-2,var(--dsw-alias-bg-layer-1));color:var(--dsw-alias-label-tertiary);border:.5px solid var(--dsw-alias-border-l3)}
.fs-version-badge[data-pending=true]{color:var(--dsw-alias-state-business-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 45%,transparent)}
.fs-update-btn{border-color:color-mix(in srgb,var(--dsw-alias-state-business-primary) 45%,transparent);color:var(--dsw-alias-state-business-primary);font-weight:500}
.fs-modal-backdrop{position:fixed;inset:0;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;z-index:99999;padding:16px}
.fs-modal{background:var(--dsw-alias-bg-layer-2,var(--dsw-alias-bg-base));border:.5px solid var(--dsw-alias-border-l2);border-radius:12px;padding:20px;max-width:420px;width:100%;box-shadow:0 8px 32px rgba(0,0,0,.35)}
.fs-modal-title{margin:0 0 10px;font-size:16px;font-weight:500;color:var(--dsw-alias-label-primary)}
.fs-modal-prompt{margin:0 0 20px;font-size:13px;line-height:1.6;color:var(--dsw-alias-label-secondary);white-space:pre-wrap}
.fs-modal-actions{display:flex;gap:10px;justify-content:flex-end}
.fs-project-switch{max-width:240px}
.fs-choice{height:32px;padding:0 12px;border:.5px solid var(--dsw-alias-border-l3);border-radius:16px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;cursor:pointer}
.fs-choice[data-active="true"]{border-color:var(--dsw-alias-state-business-primary);color:var(--dsw-alias-label-primary);background:var(--dsw-alias-interactive-bg-hover)}
.fs-tabbar{display:flex;align-items:center;gap:6px;margin:14px 0 0;padding-bottom:10px;min-width:0}
.fs-tabs{flex:1;min-width:0;display:flex;align-items:center;gap:4px;overflow-x:auto;scrollbar-width:thin;scrollbar-color:var(--dsw-alias-border-l3) transparent;margin:0;padding:0 0 4px}
.fs-tabs::-webkit-scrollbar{display:block;height:6px}
.fs-tabs::-webkit-scrollbar-track{background:transparent}
.fs-tabs::-webkit-scrollbar-thumb{background:var(--dsw-alias-border-l3);border-radius:999px}
.fs-tab-group{flex:none;font-size:11px;color:var(--dsw-alias-label-tertiary);padding:0 4px;margin-left:6px;border-left:.5px solid var(--dsw-alias-border-l4)}
.fs-tab-group:first-child{border-left:0;margin-left:0}
.fs-tabbar-actions{flex:none;display:flex;gap:2px}
.fs-tabscroll{width:28px;height:28px;padding:0;border:.5px solid var(--dsw-alias-border-l4);border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:16px;line-height:1;cursor:pointer}
.fs-tabscroll:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.fs-tab{flex:none;height:30px;padding:0 12px;border:0;border-radius:15px;background:transparent;color:var(--dsw-alias-label-tertiary);font:inherit;font-size:13px;cursor:pointer;display:inline-flex;align-items:center;gap:4px}
.fs-tab-optional{font-size:9px;line-height:1;padding:2px 4px;border:.5px solid var(--dsw-alias-border-l4);border-radius:6px;color:var(--dsw-alias-label-tertiary)}
.fs-tab:hover{background:var(--dsw-alias-interactive-bg-hover)}
.fs-tab[aria-selected=true]{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.fs-body{flex:1;min-height:0;overflow:auto;scrollbar-gutter:stable;padding:20px clamp(20px,4vw,40px) 40px}
.fs-wrap{max-width:1080px;margin:0 auto;display:grid;gap:16px}
.fs-card{border:.5px solid var(--dsw-alias-border-l3);border-radius:16px;padding:16px;background:var(--dsw-alias-bg-base);min-width:0}
.fs-card-head{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:12px}
.fs-card-title{margin:0;font-size:14px;font-weight:500}
.fs-card-sub{margin:-6px 0 12px;color:var(--dsw-alias-label-tertiary);font-size:12px}
.fs-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px}
.fs-proj{display:flex;flex-direction:column;gap:6px;align-items:flex-start;text-align:left;padding:12px;border:.5px solid var(--dsw-alias-border-l3);border-radius:12px;background:transparent;color:inherit;font:inherit;cursor:pointer;min-width:0}
.fs-proj:hover{background:var(--dsw-alias-interactive-bg-hover)}
.fs-proj[data-active=true]{border-color:var(--dsw-alias-state-business-primary)}
.fs-proj strong{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fs-col{display:flex;flex-direction:column;gap:8px;min-width:0}
.fs-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;min-width:0}
.fs-row-between{justify-content:space-between}
.fs-row-end{justify-content:flex-end}
.fs-form-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px;align-items:end}
.fs-inset{margin-top:12px;padding-top:12px;border-top:.5px solid var(--dsw-alias-border-l4)}
.fs-label{display:flex;flex-direction:column;gap:6px;font-size:12px;color:var(--dsw-alias-label-tertiary);min-width:0}
.fs-hint{font-size:12px;color:var(--dsw-alias-label-caption)}
.fs-muted{color:var(--dsw-alias-label-tertiary);font-size:12px}
.fs-error{color:var(--dsw-alias-state-error-primary);font-size:12px;margin:0;overflow-wrap:anywhere}
.fs-mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;color:var(--dsw-alias-label-tertiary);overflow-wrap:anywhere}
.fs-path{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;overflow-wrap:anywhere;word-break:break-all}
.fs-code-inline{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;padding:1px 5px;border-radius:4px;background:var(--dsw-alias-bg-layer-1)}
.fs-badge{display:inline-flex;align-items:center;gap:4px;height:20px;padding:0 8px;border-radius:10px;background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary);font-size:12px;line-height:20px;white-space:nowrap}
.fs-badge[data-tone=ok]{color:var(--dsw-alias-state-business-primary);background:color-mix(in srgb,var(--dsw-alias-state-business-primary) 14%,transparent)}
.fs-badge[data-tone=error]{color:var(--dsw-alias-state-error-primary);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 14%,transparent)}
.fs-badge[data-tone=warn]{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-1);border:.5px solid var(--dsw-alias-border-l2)}
.fs-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:30px;padding:0 12px;border:.5px solid var(--dsw-alias-border-l3);border-radius:15px;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;cursor:pointer;white-space:nowrap}
.fs-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}
.fs-btn:disabled{color:var(--dsw-alias-label-caption);cursor:default}
.fs-btn.primary{background:var(--dsw-alias-state-business-primary);border-color:transparent;color:var(--dsw-alias-label-primary-foreground)}
.fs-btn.primary:hover:not(:disabled){background:var(--dsw-alias-state-business-primary);filter:brightness(1.06)}
.fs-btn.danger{color:var(--dsw-alias-state-error-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 40%,transparent)}
.fs-btn.sm{height:26px;padding:0 10px;font-size:12px}
.fs-input,.fs-select,.fs-textarea{box-sizing:border-box;border:.5px solid var(--dsw-alias-border-l3);border-radius:8px;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;padding:6px 10px;min-width:0;max-width:100%}
.fs-input{height:32px}
.fs-select{height:32px}
.fs-multi{height:auto;min-height:34px}
.fs-textarea{width:100%;resize:vertical;line-height:1.6}
.fs-input:focus,.fs-select:focus,.fs-textarea:focus{outline:none;border-color:var(--dsw-alias-state-business-primary)}
.fs-grow{flex:1;min-width:120px}
.fs-table{width:100%;border-collapse:collapse;font-size:13px}
.fs-table th{text-align:left;font-weight:500;color:var(--dsw-alias-label-tertiary);font-size:12px;padding:6px 8px;border-bottom:.5px solid var(--dsw-alias-border-l3);white-space:nowrap}
.fs-table td{padding:6px 8px;border-bottom:.5px solid var(--dsw-alias-border-l4);vertical-align:top}
.fs-table tr:last-child td{border-bottom:0}
.fs-cell-text{max-width:340px}
.fs-scroll{overflow:auto;max-height:420px}
.fs-pre{margin:0;padding:10px;border-radius:8px;background:var(--dsw-alias-bg-layer-1);font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;line-height:1.6;white-space:pre-wrap;overflow-wrap:anywhere;max-height:320px;overflow:auto}
.fs-code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px}
.fs-notice{display:flex;align-items:flex-start;gap:8px;padding:10px 12px;border-radius:10px;background:var(--dsw-specific-sidebar-fill);color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1.6;margin-bottom:16px}
.fs-notice[data-kind=error]{color:var(--dsw-alias-state-error-primary);border:.5px solid color-mix(in srgb,var(--dsw-alias-state-error-primary) 35%,transparent)}
.fs-notice[data-kind=ok]{color:var(--dsw-alias-state-business-primary)}
.fs-notice-text{flex:1;overflow-wrap:anywhere}
.fs-notice-close{border:0;background:transparent;color:inherit;font-size:16px;line-height:1;cursor:pointer;padding:0 2px}
.fs-empty{padding:32px 16px;text-align:center;color:var(--dsw-alias-label-tertiary);font-size:13px}
.fs-loading{display:flex;align-items:center;justify-content:center;gap:8px;min-height:160px}
.fs-spinner{width:14px;height:14px;border-radius:50%;border:1.5px solid var(--dsw-alias-border-l2);border-top-color:var(--dsw-alias-state-business-primary);animation:fs-spin 1s linear infinite;display:inline-block}
@keyframes fs-spin{to{transform:rotate(360deg)}}
.fs-stages{display:flex;gap:6px;flex-wrap:wrap}
.fs-stage{display:inline-flex;align-items:center;height:24px;padding:0 10px;border-radius:12px;border:.5px solid var(--dsw-alias-border-l3);font-size:12px;color:var(--dsw-alias-label-tertiary)}
.fs-stage[data-state=done]{color:var(--dsw-alias-label-secondary);border-color:var(--dsw-alias-border-l2)}
.fs-stage[data-state=current]{color:var(--dsw-alias-label-primary-foreground);background:var(--dsw-alias-state-business-primary);border-color:transparent}
.fs-flowstrip{display:flex;flex-wrap:wrap;align-items:center;gap:3px 7px;padding:8px 0 0;font-size:11px;color:var(--dsw-alias-label-tertiary)}
.fs-flowstrip strong{font-weight:500;color:var(--dsw-alias-label-secondary)}
.fs-flowstep{white-space:nowrap}
.fs-flowstep[data-done=true]{color:var(--dsw-alias-state-business-primary)}
.fs-flowstep[data-current=true]{color:var(--dsw-alias-label-primary);font-weight:500}
.fs-flowstep[data-optional=true]{color:var(--dsw-alias-label-tertiary)}
.fs-flowstrip-sep{color:var(--dsw-alias-border-l4)}
.fs-pipeline{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px}
.fs-pipeline-step{display:flex;flex-direction:column;align-items:flex-start;gap:2px;padding:10px 12px;border:.5px solid var(--dsw-alias-border-l3);border-radius:12px;background:transparent;color:inherit;font:inherit;text-align:left;min-width:0}
.fs-pipeline-step[data-state=current]{border-color:var(--dsw-alias-state-business-primary)}
.fs-pipeline-step[data-state=done]{color:var(--dsw-alias-label-secondary)}
.fs-pipeline-index{display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;border-radius:10px;background:var(--dsw-alias-bg-layer-1);font-size:12px;color:var(--dsw-alias-label-tertiary)}
.fs-pipeline-step[data-state=current] .fs-pipeline-index{background:var(--dsw-alias-state-business-primary);color:var(--dsw-alias-label-primary-foreground)}
.fs-pipeline-label{font-size:13px;font-weight:500}
.fs-pipeline-state{font-size:11px;color:var(--dsw-alias-label-tertiary)}
.fs-flow{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.fs-crew-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:12px}
.fs-crew-card{border:.5px solid var(--dsw-alias-border-l4);border-radius:12px;padding:12px;display:flex;flex-direction:column;gap:8px;min-width:0}
.fs-crew-head{display:flex;align-items:flex-start;justify-content:space-between;gap:8px}
.fs-crew-head strong{font-size:13px;line-height:1.4}
.fs-crew-dept{font-size:11px;color:var(--dsw-alias-label-tertiary);line-height:1.5}
.fs-crew-chip{display:inline-flex;align-items:center;gap:4px;max-width:100%;padding:4px 8px;border-radius:8px;border:.5px solid var(--dsw-alias-border-l4);font-size:11px;color:var(--dsw-alias-label-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.fs-crew-chip[data-state=LOCKED],.fs-crew-chip[data-state=APPROVED]{border-color:var(--dsw-alias-state-business-primary);color:var(--dsw-alias-state-business-primary)}
.fs-crew-chip[data-state=REVISION_REQUIRED],.fs-crew-chip[data-state=PARSE_ERROR]{border-color:var(--dsw-alias-state-error-primary);color:var(--dsw-alias-state-error-primary)}
.fs-subtabs{display:flex;flex-wrap:wrap;gap:6px;padding:4px 0;border-bottom:.5px solid var(--dsw-alias-border-l4)}
.fs-subtab{border:.5px solid var(--dsw-alias-border-l4);background:transparent;color:var(--dsw-alias-label-secondary);border-radius:8px;padding:5px 10px;font:inherit;font-size:12px;cursor:pointer}
.fs-subtab[data-active=true]{border-color:var(--dsw-alias-state-business-primary);color:var(--dsw-alias-state-business-primary);background:var(--dsw-alias-bg-l2)}
.fs-system-hero{display:flex;flex-wrap:wrap;gap:6px}
.fs-system-chip{border:.5px solid var(--dsw-alias-border-l4);background:transparent;color:var(--dsw-alias-label-secondary);border-radius:8px;padding:5px 9px;font:inherit;font-size:11px;cursor:pointer}
.fs-system-chip:hover{color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-state-business-primary)}
.fs-system-chip[data-state=done]{border-color:var(--dsw-alias-state-business-primary);color:var(--dsw-alias-state-business-primary)}
.fs-system-chip[data-state=current]{border-color:var(--dsw-alias-state-warning-primary);color:var(--dsw-alias-state-warning-primary)}
.fs-system-stages{display:flex;flex-direction:column;gap:10px}
.fs-system-stage{border:.5px solid var(--dsw-alias-border-l4);border-radius:12px;padding:12px;display:flex;flex-direction:column;gap:8px}
.fs-system-stage[data-state=done]{border-left:3px solid var(--dsw-alias-state-business-primary)}
.fs-system-stage[data-state=current]{border-left:3px solid var(--dsw-alias-state-warning-primary)}
.fs-system-stage-head{display:flex;align-items:flex-start;justify-content:space-between;gap:8px}
.fs-system-stage-title{display:flex;align-items:center;gap:8px;min-width:0;flex-wrap:wrap}
.fs-system-stage-title strong{font-size:13px}
.fs-system-no{font-family:var(--dsw-alias-font-mono);font-size:11px;color:var(--dsw-alias-label-tertiary);border:.5px solid var(--dsw-alias-border-l4);border-radius:6px;padding:1px 5px}
.fs-system-cols{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
.fs-role-cols{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.fs-role-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:12px}
.fs-role-card{border:.5px solid var(--dsw-alias-border-l4);border-radius:12px;padding:12px;display:flex;flex-direction:column;gap:6px;min-width:0}
.fs-role-card strong{font-size:12px}
.fs-contract-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
.fs-soul-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(420px,1fr));gap:12px}
.fs-soul-card{border:.5px solid var(--dsw-alias-border-l4);border-radius:14px;padding:14px;display:flex;flex-direction:column;gap:10px;min-width:0;background:var(--dsw-alias-bg-l1)}
.fs-soul-head{display:flex;align-items:flex-start;justify-content:space-between;gap:8px}
.fs-soul-head h3{margin:2px 0 2px;font-size:14px}
.fs-soul-id{font-family:var(--dsw-alias-font-mono);font-size:11px;color:var(--dsw-alias-label-tertiary);border:.5px solid var(--dsw-alias-border-l4);border-radius:6px;padding:1px 5px}
.fs-soul-quote{margin:0;padding:10px 12px;border-left:3px solid var(--dsw-alias-state-business-primary);background:var(--dsw-alias-bg-l2);border-radius:0 8px 8px 0;font-size:14px;line-height:1.6;font-weight:600;color:var(--dsw-alias-label-primary)}
.fs-soul-quote.small{font-size:12px;padding:6px 10px;font-weight:500}
.fs-soul-section{display:flex;flex-direction:column;gap:3px}
.fs-soul-two{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.fs-soul-contract{border-top:.5px dashed var(--dsw-alias-border-l4);padding-top:8px;display:flex;flex-direction:column;gap:3px}
.fs-soul-contract p{margin:0;font-size:11px;line-height:1.6;word-break:break-word}
.fs-cap-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(360px,1fr));gap:12px}
.fs-stage-cap{border:.5px solid var(--dsw-alias-border-l4);border-radius:12px;padding:12px;display:flex;flex-direction:column;gap:8px;min-width:0}
.fs-doc-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:12px}
.fs-doc-block{border:.5px solid var(--dsw-alias-border-l4);border-radius:12px;padding:12px;display:flex;flex-direction:column;gap:6px;min-width:0}
.fs-lang-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:12px}
@media (max-width:900px){.fs-system-cols,.fs-role-cols,.fs-contract-grid,.fs-soul-two{grid-template-columns:1fr}.fs-soul-grid{grid-template-columns:1fr}}
.fs-stats{display:flex;flex-wrap:wrap;gap:20px;padding:4px 0}
.fs-progress{height:6px;border-radius:999px;background:var(--dsw-alias-bg-layer-1);overflow:hidden;border:.5px solid var(--dsw-alias-border-l4)}
.fs-progress>span{display:block;height:100%;background:var(--dsw-alias-state-business-primary);transition:width .25s ease}
.fs-stat{display:flex;flex-direction:column;gap:2px;min-width:64px}
.fs-stat-value{font-size:18px;line-height:24px;font-weight:500}
.fs-stat-label{font-size:12px;color:var(--dsw-alias-label-tertiary)}
.fs-section-label{font-size:12px;color:var(--dsw-alias-label-tertiary);margin-top:4px}
.fs-item{border:.5px solid var(--dsw-alias-border-l4);border-radius:12px;padding:10px 12px;display:flex;flex-direction:column;gap:4px;min-width:0}
.fs-item-text{margin:0;color:var(--dsw-alias-label-secondary);font-size:13px;overflow-wrap:anywhere}
.fs-project-name{margin:0;font-size:16px;line-height:24px;font-weight:500;overflow-wrap:anywhere}
.fs-report,.fs-shot,.fs-review{border:.5px solid var(--dsw-alias-border-l4);border-radius:12px;padding:12px;display:flex;flex-direction:column;gap:10px;min-width:0}
.fs-media{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:8px}
.fs-media-item{display:block;width:100%;border-radius:10px;border:.5px solid var(--dsw-alias-border-l3);background:var(--dsw-alias-bg-layer-1);min-height:40px}
img.fs-media-item{object-fit:cover;aspect-ratio:16/9}
.fs-link{color:var(--dsw-alias-state-business-primary);font-size:12px;overflow-wrap:anywhere}
.fs-check-list{display:flex;flex-direction:column;gap:4px;max-height:220px;overflow:auto;border:.5px solid var(--dsw-alias-border-l4);border-radius:10px;padding:8px}
.fs-check{display:flex;align-items:flex-start;gap:8px;font-size:13px;cursor:pointer}
.fs-check input{margin-top:3px}
.fs-kv{display:flex;gap:8px;font-size:13px;align-items:center}
.fs-kv > span:first-child{min-width:96px;color:var(--dsw-alias-label-tertiary);font-size:12px}
.fs-bar{height:8px;border-radius:4px;background:var(--dsw-alias-bg-layer-1);overflow:hidden}
.fs-bar > span{display:block;height:100%;background:var(--dsw-alias-state-business-primary)}
.fs-list{margin:4px 0 0;padding-left:18px;font-size:12px;color:var(--dsw-alias-label-secondary)}
.fs-list li{overflow-wrap:anywhere}
.fs-footer{max-width:1080px;margin:8px auto 0;display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;color:var(--dsw-alias-label-caption);font-size:12px}
.fs-root :focus-visible{outline:2px solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:2px}
@media (max-width:720px){.fs-head-actions{width:100%}.fs-card{padding:14px}.fs-body{padding-bottom:32px}}
`

    // -------------------------------------------------------------- plugin ----
    function apply(ctx) {
      const t = ctx.locale.bind(NS)
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), "dsh-ai-film-studio: workbench dictionaries")
      ctx.slots.inject("sidebar.panellist", () => ctx.slots.register({
        name: "sidebar.panellist",
        id: PANEL_ID,
        order: 2,
        label: () => t("panel"),
        locale: NS,
      }, StudioIcon))
      ctx.slots.inject("main", () => ctx.slots.register({
        name: "main",
        key: PANEL_ID,
        locale: NS,
        inject: () => ({ t }),
      }, StudioPage))
    }

    return { inject: ["slots", "locale"], apply }
  },
})
