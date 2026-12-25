import { inheritProject } from "../crew/inheritance.mjs"
import { reviewDelivery } from "./quality.mjs"
import { deliverAssets } from "./asset-delivery.mjs"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { createHash } from "node:crypto"
import { join, relative, resolve, isAbsolute } from "node:path"
import { realpath, stat } from "node:fs/promises"
import { compileProjectPrompts } from "../storyboard/video-prompt-compiler.mjs"
import { capabilityFor } from "../storyboard/vendor-capabilities.mjs"
import { evaluateDeliveryGate, markDraftFilename } from "../delivery-gate.mjs"
import { modelCapability } from "../storyboard/vendor-capabilities.mjs"
import { createArtifact } from "../artifact-contracts.mjs"
import { buildStructuredPromptPack, renderPromptPackMarkdown } from "./prompt-pack-markdown.mjs"
import { localizePack } from './prompt-language.mjs'

const PACKAGE_DIRS = ["00_brief", "01_story", "02_screenplay", "03_review", "04_beats", "04_shots", "05_crew", "06_assets", "07_shots", "07_prompts", "08_prompts", "09_qc", "10_delivery"]

function cell(value) {
  if (typeof value === "number" && !Number.isFinite(value)) return ""
  const text = String(value ?? "")
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

function latest(items) {
  return Array.isArray(items) ? items.at(-1) || null : null
}

function mergeStoryboard(project, storyboard) {
  const current = project.storyboard_meta || project.meta || {}
  const incoming = storyboard?.meta || {}
  const sourceShots = Array.isArray(project.shots) && project.shots.length ? project.shots : storyboard?.shots || []
  const extraShots = new Map((storyboard?.shots || []).map((shot) => [String(shot.shot_id || shot.id), shot]))
  const frameImages = Array.isArray(project.storyboard_frame_images)
    ? project.storyboard_frame_images
    : Array.isArray(project.frame_images) ? project.frame_images : storyboard?.frame_images || []
  const shots = sourceShots.map((source) => {
    const shotId = String(source?.shot_id || source?.id || "")
    const nested = source?.parameters?.storyboard && typeof source.parameters.storyboard === "object" ? source.parameters.storyboard : {}
    const merged = { ...source, ...nested, ...(extraShots.get(shotId) || {}), shot_id: source?.shot_id || source?.id || nested.shot_id }
    const frames = frameImages.filter((item) => String(item.shot_id) === shotId)
    const latest = (boundary) => frames.filter((item) => item.boundary === boundary)
      .sort((a, b) => Number(b.version||0)-Number(a.version||0) || String(b.created_at || "").localeCompare(String(a.created_at || "")))[0]
    const first = latest("start"), last = latest("end")
    if (first?.package_file || first?.file) {
      merged.first_frame_image = first.package_file || first.file
      merged.first_frame_sha256 = first.sha256 || ""
    }
    if (last?.package_file || last?.file) {
      merged.last_frame_image = last.package_file || last.file
      merged.last_frame_sha256 = last.sha256 || ""
    }
    return merged
  })
  const assets = { ...storyboard?.assets, ...project.assets }
  for (const kind of ["characters", "scenes", "props"]) {
    if (!project.assets?.[kind]?.length && storyboard?.assets?.[kind]?.length) assets[kind] = storyboard.assets[kind]
  }
  const assetQualityFailures = ["characters", "scenes", "props"].flatMap((kind) =>
    (assets[kind] || [])
      .filter((asset) => asset?.status === "rejected" || asset?.prompt_quality?.valid === false || asset?.missing_anchors)
      .map((asset) => `${kind}:${asset.id || asset.asset_id || asset.name || "unknown"}`))
  const meta = {
    ...current,
    ...incoming,
    partial: incoming.partial ?? current.partial ?? false,
    blocked_shots: shots.filter((shot) => shot.generation_status === "blocked").map((shot) => shot.shot_id),
    compiler_reports: shots.flatMap((shot) => shot.compilation_reports || []),
    retry_pending: shots.flatMap((shot) => shot.retry_plan || []),
    asset_quality_failures: assetQualityFailures,
  }
  return {
    ...project,
    meta,
    storyboard_meta: meta,
    shots,
    storyboard_frame_images: frameImages,
    assets: Array.isArray(project.assets) ? project.assets : assets,
    constraint_audit: project.constraint_audit || storyboard?.constraint_audit || null,
  }
}

function safeName(value) {
  return String(value || "shot").replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 100) || "shot"
}

async function prepareFrameAssets(project, packageRoot, frameImageRoot) {
  const records = Array.isArray(project.storyboard_frame_images) ? project.storyboard_frame_images : []
  if (!records.length) return { project, pathMap: new Map() }
  const assetsDir = join(packageRoot, "06_assets", "keyframes")
  await mkdir(assetsDir, { recursive: true })
  let realRoot = ""
  try { realRoot = await realpath(resolve(frameImageRoot)) } catch { /* mark each asset unavailable below */ }
  const pathMap = new Map()
  const prepared = []
  for (const record of records) {
    const path = String(record.relative_path || "")
    let packagePath = ""
    let fileVerified = false
    let error = "frame file is unavailable or invalid"
    try {
      if (!realRoot || !/^frame-images\/[A-Za-z0-9_-]+\/frame_[A-Fa-f0-9]+\.png$/u.test(path)) throw new Error("invalid frame path")
      const source = resolve(realRoot, ...path.split("/"))
      const lexical = relative(realRoot, source)
      if (!lexical || lexical.startsWith(`..${requireSeparator()}`) || lexical === ".." || isAbsolute(lexical)) throw new Error("frame path escapes root")
      const realSource = await realpath(source)
      const canonical = relative(realRoot, realSource)
      if (!canonical || canonical.startsWith(`..${requireSeparator()}`) || canonical === ".." || isAbsolute(canonical)) throw new Error("frame symlink escapes root")
      const info = await stat(realSource)
      if (!info.isFile() || info.size < 24 || info.size > 20 * 1024 * 1024) throw new Error("frame size is invalid")
      const bytes = await readFile(realSource)
      const hash = createHash("sha256").update(bytes).digest("hex")
      if (!bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) || hash !== record.sha256 || bytes.length !== Number(record.bytes)) throw new Error("frame content or SHA-256 does not match")
      const filename = `${safeName(record.shot_id)}_${record.boundary}_${safeName(record.frame_id)}.png`
      packagePath = `06_assets/keyframes/${filename}`
      const packageFile = join(packageRoot, ...packagePath.split("/"))
      await writeFile(packageFile, bytes, { flag: "wx" })
      fileVerified = true
      error = ""
      pathMap.set(resolve(realSource), packagePath)
      pathMap.set(resolve(source), packagePath)
      pathMap.set(resolve(packageFile), packagePath)
    } catch { /* a draft package still records the failed file gate */ }
    prepared.push({ ...record, package_path: packagePath || null, package_file: packagePath ? join(packageRoot, ...packagePath.split("/")) : null, file_verified: fileVerified, ...(error ? { file_error: error } : {}) })
  }
  const hydrated = mergeStoryboard({ ...project, storyboard_frame_images: prepared }, null)
  for (const item of prepared) {
    if (item.file_verified) continue
    const shot = hydrated.shots.find((entry) => String(entry.shot_id || entry.id) === String(item.shot_id))
    if (shot && item.boundary === "start") { delete shot.first_frame_image; delete shot.first_frame_sha256 }
    if (shot && item.boundary === "end") { delete shot.last_frame_image; delete shot.last_frame_sha256 }
  }
  return { project: { ...hydrated, storyboard_frame_images: prepared }, pathMap }
}

async function packageReferenceAssets(pack, packageRoot, frameImageRoot, pathMap) {
  const allowedExtensions = new Set([".png", ".jpg", ".jpeg", ".webp", ".mp4", ".mov", ".mp3", ".wav", ".m4a", ".aac"])
  const referencesDir = join(packageRoot, "06_assets", "references")
  await mkdir(referencesDir, { recursive: true })
  let root = ""
  try { root = await realpath(resolve(frameImageRoot)) } catch { /* each file will be marked unavailable */ }
  const copied = new Map()
  const failures = []
  for (const item of pack.prompts || []) {
    for (const asset of item.asset_manifest || []) {
      const sourceName = String(asset.file || "")
      if (!sourceName || /^https?:\/\//iu.test(sourceName)) {
        failures.push(`镜头 ${item.shot_id} 的参考素材 ${asset.asset_id || asset.label || "unknown"} 未打包成本地文件`)
        continue
      }
      const source = resolve(sourceName)
      if (pathMap.has(source)) continue
      try {
        if (!root) throw new Error("asset root unavailable")
        const realSource = await realpath(source)
        const canonical = relative(root, realSource)
        if (!canonical || canonical === ".." || canonical.startsWith(`..${requireSeparator()}`) || isAbsolute(canonical)) throw new Error("asset is outside the project data root")
        const extension = String(realSource.split(".").at(-1) || "").replace(/^/, ".").toLowerCase()
        if (!allowedExtensions.has(extension)) throw new Error("asset extension is not supported")
        const info = await stat(realSource)
        if (!info.isFile() || info.size <= 0 || info.size > 200 * 1024 * 1024) throw new Error("asset size is invalid")
        const bytes = await readFile(realSource)
        const hash = createHash("sha256").update(bytes).digest("hex")
        if (asset.sha256 && asset.sha256 !== hash) throw new Error("asset SHA-256 does not match its record")
        const existing = copied.get(hash)
        let packagePath = existing
        if (!packagePath) {
          const filename = `${safeName(asset.asset_id || item.shot_id)}_${safeName(asset.role || "reference")}_${hash.slice(0, 12)}${extension}`
          packagePath = `06_assets/references/${filename}`
          await writeFile(join(packageRoot, ...packagePath.split("/")), bytes, { flag: "wx" })
          copied.set(hash, packagePath)
        }
        pathMap.set(resolve(realSource), packagePath)
        pathMap.set(source, packagePath)
        asset.sha256 = hash
        asset.bytes = bytes.length
        asset.size_mb = Number((bytes.length / 1024 / 1024).toFixed(3))
        asset.package_path = packagePath
      } catch (error) {
        const safeReasons = new Set(["asset is outside the project data root", "asset extension is not supported", "asset size is invalid", "asset SHA-256 does not match its record"])
        const reason = safeReasons.has(error?.message) ? error.message : "asset file is missing or unreadable"
        failures.push(`镜头 ${item.shot_id} 的参考素材 ${asset.asset_id || asset.label || "unknown"} 无法打包：${reason}`)
      }
    }
  }
  if (failures.length) {
    const unique = [...new Set(failures)]
    pack.delivery_gate.hard_failures = [...new Set([...(pack.delivery_gate.hard_failures || []), ...unique])]
    pack.delivery_gate.status = "blocked"
    pack.delivery_gate.pack_kind = "draft_preview"
    pack.pack_kind = "draft_preview"
    pack.draft = true
    if (pack.artifacts?.[0]) {
      pack.artifacts[0].status = "draft"
      pack.artifacts[0].content = { ...(pack.artifacts[0].content || {}), gate_status: "blocked" }
    }
    for (const item of pack.prompts || []) {
      const related = (item.asset_manifest || []).some((asset) => !asset.package_path && !pathMap.has(resolve(String(asset.file || ""))))
      if (!related) continue
      item.status = "failed"
      item.errors = [...new Set([...(item.errors || []), "参考素材没有作为本地文件写入交付包"])]
      item.preflight = { ...(item.preflight || {}), ok: false, status: "failed", errors: [...new Set([...(item.preflight?.errors || []), "参考素材没有作为本地文件写入交付包"])] }
    }
  }
  return failures
}

function requireSeparator() {
  return process.platform === "win32" ? "\\" : "/"
}

function usePackageAssetPaths(pack, pathMap) {
  const mapPath = (value) => {
    if (typeof value !== "string") return value
    const mapped = pathMap.get(resolve(value))
    if (mapped) return mapped
    return isAbsolute(value) || /^[A-Za-z]:[\\/]/u.test(value) || /^file:\/\//iu.test(value) ? "" : value
  }
  const mapAssetValue = (value) => Array.isArray(value)
    ? value.map(mapAssetValue)
    : value && typeof value === "object"
      ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, mapAssetValue(item)]))
      : mapPath(value)
  for (const shot of pack.shots || []) {
    for (const key of ["reference_images","reference_assets","reference_videos","reference_audios","compiled_prompts"]) {
      if (shot[key]) shot[key] = mapAssetValue(shot[key])
    }
    shot.first_frame_image = mapPath(shot.first_frame_image)
    shot.last_frame_image = mapPath(shot.last_frame_image)
  }
  for (const item of pack.prompts || []) {
    item.request = mapAssetValue(item.request || {})
    item.compiled_parameters = mapAssetValue(item.compiled_parameters || {})
    item.asset_manifest = (item.asset_manifest || []).map((asset) => ({ ...asset, file: mapPath(asset.file) }))
  }
  pack.assets = mapAssetValue(pack.assets || {})
  pack.crew = mapAssetValue(pack.crew || {})
}

function vendorFolder(id) {
  return String(id || "unknown").replace(/[^A-Za-z0-9._@-]/g, "_")
}

function requiredSection(label, value, field) {
  if (value == null || value === "" || (Array.isArray(value) && value.length === 0)) return `## ${label}\n\n缺失：${field}`
  return `## ${label}\n\n\`\`\`json\n${JSON.stringify(value, null, 2)}\n\`\`\``
}

export function buildProductionPack(inputProject = {}, vendor = "", options = {}) {
  if(!vendor && options.deliveryKind==='prompt_text') vendor=inputProject.storyboard_meta?.vendors?.[0] || inputProject.meta?.vendors?.[0] || inputProject.shots?.[0]?.selected_vendor_profile || 'seedance25@vercel-gateway'
  if (!String(vendor || "").trim()) throw Object.assign(new Error("导出前必须通过推荐或用户选择确定厂商"), { code: "VENDOR_REQUIRED", status: 400 })
  const deliveryKind = options.deliveryKind ?? "api_request_package"
  if (!["prompt_text", "api_request_package"].includes(deliveryKind)) throw Object.assign(new Error(`未知交付类型：${String(deliveryKind)}`), { code: "UNKNOWN_DELIVERY_KIND", status: 400 })
  const inherited = inheritProject(mergeStoryboard(inputProject, options.storyboard),options.crewOutputs,options.originalProject || inputProject)
  const boardMeta = inherited.storyboard_meta || inherited.meta || {}
  const prompts = compileProjectPrompts(inherited, vendor, { ...options, deliveryKind,
    aspect: options.aspect || boardMeta.aspect_ratio, audioMode: options.audioMode || boardMeta.audio_mode })
  const reportRows = prompts.map(({shot_id,vendor_id,status,errors,warnings,preflight}) => ({shot_id,vendor_id,status,errors,warnings,preflight}))
  const failed = new Set(prompts.filter(item=>item.status!=="success").map(item=>item.shot_id))
  const meta = {
    ...boardMeta,
    blocked_shots:[...failed],
    compiler_reports:reportRows,
    retry_pending:prompts.filter(item=>item.status!=="success").map(item=>({shot_id:item.shot_id,vendor:item.vendor_id,status:"PENDING",errors:item.errors})),
  }
  const project = {...inherited,meta,storyboard_meta:meta}
  const promptPack = buildStructuredPromptPack({project,shots:project.shots,assets:project.assets,meta,prompts}, { ...options, vendor })
  const gate = evaluateDeliveryGate(project, prompts, { modality: options.modality || null, vendorProfile: capabilityFor(vendor), artifacts: options.artifacts || null, deliveryKind, promptPack })
  const capability = modelCapability(capabilityFor(vendor) || {})
  const formal = gate.status === "ready"
  const screenplay = latest(project.screenplays)
  const review = latest(project.reviews)
  const report = latest(project.analysis_reports)
  const story = project.story_development || null
  const assets = project.assets || {}
  const pack = {
    schema_version: "dsh-film-studio-pack/4.0",
    exported_at: new Date().toISOString(),
    pack_kind: gate.pack_kind,
    submittable: gate.submittable === true,
    delivery_kind: deliveryKind,
    vendor_selection: options.vendorSelection || null,
    draft: !formal,
    delivery_gate: gate,
    model_capability: capability,
    delivery_claims: {
      prompt_text: capability.deliverables.includes("prompt_text"),
      api_request_package: deliveryKind === "api_request_package" && capability.deliverables.includes("api_request_package"),
      provider_accepted: capability.provider_accepted,
      generation_validated: capability.generation_validated,
    },
    project: { project_id: project.project_id || "", name: project.name || "", brief: project.brief || "", stage: project.stage || "" },
    meta,
    story,
    narrative: project.narrative_design || null,
    screenplay,
    review,
    score_report: review?.score_report || report?.score_report || null,
    beats: report?.beats || [],
    crew: { versions:project.crew_versions, director_plan: project.director_plan || null, camera_plan: project.camera_plan || null, performance_plan: project.performance_plan || null },
    assets,
    shots: project.shots || [],
    storyboard_frame_images: (project.storyboard_frame_images || []).map(({ package_file: _packageFile, relative_path: _relativePath, ...item }) => item),
    prompts,
    artifacts: [createArtifact({
      artifactId: `ART_PACK_${project.project_id || "unknown"}`,
      artifactType: "production_pack",
      projectId: project.project_id || "unknown",
      status: formal ? "approved" : "draft",
      content: { vendor, prompt_count: prompts.length, gate_status: gate.status },
    })],
  }
  pack.prompt_pack = { ...promptPack, scope: "production", draft: !formal || promptPack.draft }
  return pack
}

export function renderPackMarkdown(pack) {
  const title = pack.draft ? `${pack.project.name || "未命名项目"}（草稿预览）` : pack.project.name
  const rows = pack.prompts.map((item) => `| ${item.shot_id || item.source_prompt_id || ""} | ${item.vendor_id || item.vendor || ""} | ${item.model_id || ""} | ${item.duration_sec ?? ""} | ${item.status || ""} |`)
  const promptTable = ["| 镜头 | 厂商档案 | 模型 | 秒 | 状态 |", "|---|---|---|---:|---|", ...rows].join("\n")
  const sections = [
    requiredSection("项目简报", pack.project, "project.name / project.brief"),
    requiredSection("故事圣经与交接", pack.story, "story_development"),
    requiredSection("剧本", pack.screenplay, "screenplays.latest"),
    requiredSection("评审与评分", { review: pack.review, score_report: pack.score_report }, "reviews.latest.score_report"),
    requiredSection("节拍与拆解", pack.beats, "analysis_reports.latest.beats"),
    requiredSection("剧组计划", pack.crew, "director_plan / camera_plan / performance_plan"),
    requiredSection("视觉资产", pack.assets, "assets"),
    requiredSection("Shot IR", pack.shots, "shots"),
    `## 厂商编译包\n\n${promptTable}`,
    requiredSection("模型能力与交付声明", {
      capability: pack.model_capability,
      claims: pack.delivery_claims,
      note: "L2 只代表本地适配器与请求映射检查通过；L3 需要厂商接受证据；L4 需要实际生成样本及质量标准证据。",
    }, "model_capability / delivery_claims"),
    requiredSection("质量检查与交付门禁", pack.delivery_gate, "delivery_gate"),
    requiredSection("交付清单", { schema_version: pack.schema_version, exported_at: pack.exported_at, pack_kind: pack.pack_kind }, "manifest"),
  ]
  return [`# ${title}`, "", pack.draft ? "> 本包未通过正式交付门禁，仅供预览，不得当作正式制作包。" : "> 正式制作包：所有服务端交付门禁均已通过。", "", ...sections].join("\n\n")
}

export function renderPackCsv(pack) {
  const header = ["episode", "scene_id", "shot_id", "beat_id", "mode", "vendor_id", "model_id", "duration_sec", "ref_assets", "compiled_prompt", "negative_prompt", "review_status"]
  const rows = pack.prompts.map((item) => {
    const shot = (pack.shots || []).find((entry) => String(entry.shot_id || entry.id) === String(item.shot_id || item.source_prompt_id)) || {}
    return [shot.episode ?? "", shot.scene_id || "", item.shot_id || item.source_prompt_id || "", shot.beat_id || "", item.modality || "", item.vendor_id || item.vendor || "", item.model_id || "", item.duration_sec ?? "", JSON.stringify(item.request?.reference_images || shot.refs || []), item.compiled_prompt || item.prompt || "", item.negative_prompt || "", shot.review_status || ""].map(cell).join(",")
  })
  return `\uFEFF${[header.join(","), ...rows].join("\n")}\n`
}

async function writeJson(path, value) {
  await writeFile(path, `${JSON.stringify(value ?? null, null, 2)}\n`, "utf8")
}

export async function writeProductionPack(project, destination, vendor = "", options = {}) {
  if(!vendor && options.deliveryKind==='prompt_text') vendor=project.storyboard_meta?.vendors?.[0] || project.meta?.vendors?.[0] || project.shots?.[0]?.selected_vendor_profile || 'seedance25@vercel-gateway'
  if (!String(vendor || "").trim()) throw Object.assign(new Error("导出前必须通过推荐或用户选择确定厂商"), { code: "VENDOR_REQUIRED", status: 400 })
  const base = join(destination, "Production_Package")
  await Promise.all(PACKAGE_DIRS.map((directory) => mkdir(join(base, directory), { recursive: true })))
  const merged = mergeStoryboard(project,options.storyboard)
  const prepared = await prepareFrameAssets(merged, base, options.frameImageRoot || destination)
  const pack = buildProductionPack(prepared.project, vendor, {...options,storyboard:null,originalProject:project})
  const referenceFailures = pack.delivery_kind === "prompt_text" ? [] : await packageReferenceAssets(pack, base, options.frameImageRoot || destination, prepared.pathMap)
  usePackageAssetPaths(pack, prepared.pathMap)
  if (pack.delivery_kind === "api_request_package") await deliverAssets(pack.prompts,base,options)
  const finalProject = { ...inheritProject(prepared.project,options.crewOutputs,project), shots:pack.shots }
  if (pack.delivery_kind === 'prompt_text') await localizePack(pack.prompt_pack, options.promptLanguage || merged.storyboard_meta?.prompt_language || merged.meta?.prompt_language, options)
  finalProject.constraint_audit = await reviewDelivery(finalProject,pack.prompts,options)
  if (options.currentCrew && JSON.stringify(options.currentCrew()) !== JSON.stringify(options.crewOutputs))
    finalProject.inheritance_issues.push("导出期间岗位版本已变化，请重新审核")
  const deliveryKind = options.deliveryKind ?? "api_request_package"
  if (!["prompt_text", "api_request_package"].includes(deliveryKind)) throw Object.assign(new Error(`未知交付类型：${String(deliveryKind)}`), { code: "UNKNOWN_DELIVERY_KIND", status: 400 })
  const gate = evaluateDeliveryGate(finalProject,pack.prompts,{modality:options.modality,vendorProfile:capabilityFor(vendor),artifacts:options.artifacts || finalProject.artifacts || [],deliveryKind,promptPack:pack.prompt_pack})
  pack.delivery_gate = gate
  pack.constraint_audit = finalProject.constraint_audit
  pack.draft = gate.status !== "ready"
  pack.pack_kind = gate.pack_kind
  pack.submittable = gate.submittable === true && deliveryKind === "api_request_package"
  pack.artifacts[0].status = pack.draft ? "draft":"approved"
  pack.artifacts[0].content.gate_status = gate.status
  for (const item of pack.prompts) {
    item.submittable = !pack.draft && deliveryKind === "api_request_package"
    if (pack.draft || deliveryKind === "prompt_text") item.request = {}
  }
  // Never re-render or rewrite approved text after intent review.
  pack.prompt_pack.draft = pack.draft || !pack.prompt_pack.format_check.ok || pack.prompt_pack.preproduction.issues.some(row => row.severity === "blocker")
  const name = (file) => markDraftFilename(file, pack.delivery_gate)
  const projectFilePrefix = String(pack.project?.name || "未命名项目").replace(/[\\/:*?"<>|]/g, "_").trim() || "未命名项目"
  const files = {
    json: join(base, "10_delivery", name("production-pack.json")),
    markdown: join(base, "10_delivery", name("production-pack.md")),
    prompt_pack_markdown: join(base, "10_delivery", name(`${projectFilePrefix}_分镜提示词包.md`)),
    prompt_pack_json: join(base, "10_delivery", name("prompt-pack.json")),
    csv: join(base, "07_shots", name("shots.csv")),
    gate: join(base, "09_qc", name("delivery-gate.json")),
    manifest: join(base, "10_delivery", name("manifest.json")),
    root: base,
  }
  await writeJson(join(base, "00_brief", "brief.json"), pack.project)
  await writeJson(join(base, "01_story", "story-bible.json"), pack.story?.bible || null)
  await writeJson(join(base, "01_story", "screenwriter-handoff.json"), pack.story?.handoff?.screenwriter || null)
  await writeJson(join(base, "02_screenplay", "screenplay.json"), pack.screenplay)
  await writeFile(join(base, "02_screenplay", "screenplay.md"), pack.screenplay?.body || "缺失：screenplays.latest.body\n", "utf8")
  await writeJson(join(base, "03_review", "review.json"), { review: pack.review, score_report: pack.score_report })
  await writeJson(join(base, "04_beats", "beats.json"), pack.beats)
  for (const [key, value] of Object.entries(pack.crew)) await writeJson(join(base, "05_crew", `${key}.json`), value)
  await writeJson(join(base, "06_assets", "assets.json"), pack.assets)
  await writeJson(join(base, "06_assets", "keyframes.json"), pack.storyboard_frame_images || [])
  await writeJson(join(base, "07_shots", "shots.json"), pack.shots)
  await writeFile(files.csv, renderPackCsv(pack), "utf8")
  const profileDir = join(base, "07_prompts", vendorFolder(vendor))
  await mkdir(profileDir, { recursive: true })
  const shotFilesDir = join(base, "04_shots")
  const filenames = new Set()
  const namesByShot = new Map()
  for (const shot of pack.shots || []) {
    const key = String(shot.shot_id || shot.id || "shot")
    const stem = safeName(key)
    let shotId = stem, suffix = 1
    while (filenames.has(shotId.toLowerCase())) shotId = `${stem}_${++suffix}`
    filenames.add(shotId.toLowerCase())
    namesByShot.set(key, shotId)
    await writeJson(join(shotFilesDir, `${shotId}.json`), shot)
  }
  for (const item of pack.prompts) {
    const shotId = namesByShot.get(String(item.shot_id || item.source_prompt_id || "shot")) || safeName(item.shot_id)
    const draftSuffix = pack.draft ? ".DRAFT" : ""
    await writeJson(join(profileDir, `${shotId}${draftSuffix}.json`), {
      shot_id: item.shot_id || item.source_prompt_id || "",
      source_version: item.source_version, submittable:item.submittable,
      vendor_profile: item.vendor_id || vendor,
      mode: item.modality || "",
      compiled_prompt: item.compiled_prompt || "",
      prompt_fingerprint: item.executability_audit?.prompt_fingerprint,
      prompt_measure: item.prompt_measure,
      format_check: item.format_check,
      request: item.request || item.compiled_parameters || {},
      assets: item.asset_manifest || [],
      shot_ir_ref: `04_shots/${shotId}.json`,
      preflight: item.preflight || { ok: false, errors: ["preflight result missing"] },
      compilation: { compilation_id: item.compilation_id || "", preserved_intents: item.preserved_intents || [], transformed_fields: item.transformed_fields || [], dropped_fields: item.dropped_fields || [], warnings: item.warnings || [], errors: item.errors || [] },
      submit_steps: deliveryKind === "prompt_text" ? ["核对制作备注、素材与正文；草稿先修复再投喂。"] : ["打开该厂商对应的视频生成入口", "使用 request 对象中的字段值与参考素材映射", "预检未通过时先处理错误，不要提交"],
      fallback: "无提示失败时先保存完整 request 快照，再按 09_qc/failure-playbook.md 逐项最小复现；同一请求不要原样重提。",
    })
    await writeFile(join(profileDir, `${shotId}${draftSuffix}.prompt.txt`), item.compiled_prompt || "", "utf8")
  }
  await writeFile(join(profileDir, "README.md"), `# ${vendor}\n\n档案：${vendor}\n请求文件以每镜单独 JSON 保存。只提交预检通过的请求包。\n`, "utf8")
  await writeFile(join(base, "08_prompts", "README.md"), "# 提示词目录\n\n最终逐镜请求包位于 `07_prompts/<vendor>/`。\n", "utf8")
  await writeJson(files.gate, pack.delivery_gate)
  await writeJson(join(base,"09_qc","shot-reviews.json"),pack.prompts.map(({shot_id,source_version,structured_review,semantic_review,rework_tasks,prompt_measure,vendor_evidence,asset_delivery}) =>
    ({shot_id,source_version,structured_review,semantic_review,rework_tasks,prompt_measure,vendor_evidence,asset_delivery})))
  await writeJson(join(base, "09_qc", "compiler-reports.json"), pack.prompts.map(({ shot_id, vendor_id, status, errors, warnings, preflight }) => ({ shot_id, vendor_id, status, errors, warnings, preflight })))
  await writeFile(join(base, "09_qc", "failure-playbook.md"), "# 生成失败最小复现\n\n1. 保存请求字段、参考素材清单、提交时间与平台任务 ID。\n2. 用纯文本和默认参数验证账号与渠道。\n3. 逐项加入参考图、首尾帧、音频和更长时长，记录首次失败的字段。\n4. 修复该字段后再提交；同一请求不要原样重提超过一次。\n", "utf8")
  const promptPackMarkdownPath = relative(base, files.prompt_pack_markdown).replaceAll("\\", "/")
  await writeJson(files.manifest, { schema_version: pack.schema_version, project_id: pack.project.project_id, exported_at: pack.exported_at, pack_kind: pack.pack_kind, gate: "09_qc/delivery-gate.json", prompt_pack_markdown: promptPackMarkdownPath, prompt_pack_json:relative(base, files.prompt_pack_json).replaceAll("\\", "/"), directories: PACKAGE_DIRS, prompt_count: pack.prompts.length })
  await writeJson(files.prompt_pack_json, pack.prompt_pack)
  await writeJson(files.json, pack)
  await writeFile(files.markdown, renderPackMarkdown(pack), "utf8")
  await writeFile(files.prompt_pack_markdown, renderPromptPackMarkdown(pack, { vendor, ...options }), "utf8")
  files.keyframes = join(base, "06_assets", "keyframes")
  files.references = join(base, "06_assets", "references")
  files.prompts = join(base, "07_prompts", vendorFolder(vendor))
  files.reference_failures = referenceFailures
  return { pack, files, gate: pack.delivery_gate }
}
