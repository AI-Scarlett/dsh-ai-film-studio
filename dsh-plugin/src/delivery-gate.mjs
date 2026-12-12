import { isApproved } from "./artifact-contracts.mjs"

function hasText(value) {
  if (typeof value === "string") return Boolean(value.trim())
  if (Array.isArray(value)) return value.some(hasText)
  if (value && typeof value === "object") return Object.values(value).some(hasText)
  return false
}

function latest(items) {
  return Array.isArray(items) ? items.at(-1) || null : null
}

export function evaluateDeliveryGate(project = {}, compiled = []) {
  const shots = (Array.isArray(project.shots) ? project.shots : []).map((source) => {
    const nested = source?.parameters?.storyboard && typeof source.parameters.storyboard === "object"
      ? source.parameters.storyboard
      : {}
    return { ...source, ...nested, shot_id: source?.shot_id || source?.id || nested.shot_id }
  })
  const failures = []
  const missing = []
  const warnings = []
  const story = project.story_development
  const screenplay = latest(project.screenplays)
  const report = latest(project.analysis_reports)
  const storyStatus = String(story?.status || "").toUpperCase()

  for (const [key, value] of Object.entries({ project_id: project.project_id, name: project.name, brief: project.brief })) {
    if (!hasText(value)) missing.push(key)
  }
  if (!story) missing.push("story_development")
  else if (storyStatus === "ABORTED") failures.push("故事开发已 ABORTED")
  else if (storyStatus !== "COMPLETED") failures.push("故事开发尚未完成")
  if (!story?.bible) missing.push("story_development.bible")
  if (!story?.handoff?.screenwriter) missing.push("story_development.handoff.screenwriter")
  if (!screenplay?.body) missing.push("screenplays.latest.body")
  if (screenplay && !isApproved({ status: screenplay.status })) {
    const skipped = (project.skipped_stages || []).find((item) =>
      ["review", "screenplay_review"].includes(item?.stage)
      && Number(item?.screenplay_version) === Number(screenplay.version)
      && String(item?.reason || "").trim())
    if (skipped) warnings.push(`剧本评审按理由跳过：${skipped.reason}`)
    else failures.push("最新剧本未批准或锁定")
  }
  if (!report) missing.push("analysis_reports.latest")
  if (report && screenplay && Number(report.screenplay_version ?? report.source?.screenplay_version) !== Number(screenplay.version)) {
    failures.push("拆解报告与最新剧本版本不一致")
  }
  if (!Array.isArray(report?.beats) || !report.beats.length) missing.push("analysis_reports.latest.beats")
  if (!shots.length) missing.push("shots")

  const meta = project.storyboard_meta || project.meta || {}
  for (const key of ["blocked_shots", "retry_pending", "asset_quality_failures"]) {
    if (Array.isArray(meta[key]) && meta[key].length) failures.push(`${key} 有 ${meta[key].length} 项未解决`)
  }
  for (const item of meta.compiler_reports || []) {
    if (item?.status !== "success" || (item?.errors || []).length) failures.push(`编译报告 ${item?.vendor_id || item?.vendor || "unknown"}/${item?.shot_id || "unknown"} 未通过`)
  }
  if (!compiled.length) missing.push("compiled_prompts")
  const byShot = new Map()
  for (const item of compiled) {
    const id = String(item?.shot_id || item?.source_prompt_id || "")
    if (!id) failures.push("编译产物缺少 shot_id")
    else byShot.set(id, [...(byShot.get(id) || []), item])
    if (item?.status !== "success" || (item?.errors || []).length) failures.push(`镜头 ${id || "unknown"} 编译失败`)
    if (item?.preflight?.ok !== true) failures.push(`镜头 ${id || "unknown"} 厂商预检未通过`)
  }

  const seen = new Set()
  const frameImages = Array.isArray(project.storyboard_frame_images)
    ? project.storyboard_frame_images
    : Array.isArray(project.frame_images) ? project.frame_images : []
  for (const [index, shot] of shots.entries()) {
    const id = String(shot.shot_id || shot.id || index + 1)
    if (seen.has(id)) failures.push(`镜头 ID 重复：${id}`)
    seen.add(id)
    if (!hasText(shot.beat_id)) failures.push(`镜头 ${id} 缺少 beat_id`)
    if (!hasText(shot.start_state)) failures.push(`镜头 ${id} 缺少 start_state`)
    if (!hasText(shot.end_state)) failures.push(`镜头 ${id} 缺少 end_state`)
    if (shot.placeholder_anchors || shot.missing_anchors) failures.push(`镜头 ${id} 有占位锚点`)
    if (!byShot.has(id)) failures.push(`镜头 ${id} 缺少成功的厂商编译包`)
    if (shot.generation_status === "blocked") failures.push(`镜头 ${id} 处于 blocked 状态`)
    const forShot = frameImages.filter((frame) => String(frame?.shot_id) === id)
    const latestFrame = (boundary) => forShot
      .filter((frame) => frame.boundary === boundary)
      .sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")))[0]
    for (const [boundary, label] of [["start", "首帧"], ["end", "尾帧"]]) {
      const frame = latestFrame(boundary)
      if (!frame) {
        missing.push(`镜头 ${id} ${label}`)
        continue
      }
      if (!/^[a-f0-9]{64}$/iu.test(String(frame.sha256 || "")) || frame.mime_type !== "image/png" || !Number(frame.bytes)) {
        failures.push(`镜头 ${id} ${label} 文件或 SHA-256 元数据无效`)
      }
      if (frame.file_verified === false) failures.push(`镜头 ${id} ${label} 文件缺失或完整性校验失败`)
      if (frame.review_status !== "approved") failures.push(`镜头 ${id} ${label} 尚未通过人工检查`)
    }
    const start = latestFrame("start"), end = latestFrame("end")
    if (start && end && (Number(start.width) !== Number(end.width) || Number(start.height) !== Number(end.height))) {
      failures.push(`镜头 ${id} 首尾帧分辨率不一致`)
    }
  }

  const assets = project.assets || {}
  for (const kind of ["characters", "scenes", "props"]) {
    const list = Array.isArray(assets[kind]) ? assets[kind] : []
    for (const item of list) {
      if (item?.status === "rejected" || item?.prompt_quality?.valid === false || item?.missing_anchors) {
        failures.push(`${kind} 资产 ${item.id || item.asset_id || item.name || "unknown"} 未通过校验`)
      }
      if (item?.status && !["ready", "approved", "locked"].includes(item.status)) failures.push(`${kind} 资产 ${item.id || item.asset_id || "unknown"} 状态为 ${item.status}`)
    }
  }
  const unreviewedShots = shots.filter((shot) => shot.review_status && !["approved", "locked"].includes(shot.review_status))
  if (unreviewedShots.length) failures.push(`未审核镜头 ${unreviewedShots.length} 个`)
  const audit = project.constraint_audit || project.continuity_review || null
  if (audit?.status === "blocked") failures.push("连续性/生产约束审核阻断")
  else if (audit?.status === "pending" || audit?.status === "partial") failures.push("连续性/生产约束语义审核未完成")

  const uniqueFailures = [...new Set(failures)]
  const uniqueMissing = [...new Set(missing)]
  const ready = uniqueFailures.length === 0 && uniqueMissing.length === 0
  return {
    status: ready ? "ready" : "blocked",
    pack_kind: ready ? "formal" : "draft_preview",
    hard_failures: uniqueFailures,
    missing: uniqueMissing,
    warnings,
    shot_count: shots.length,
    compiled_count: compiled.length,
    screenplay_version: screenplay?.version ?? null,
    checked_at: new Date().toISOString(),
  }
}

export function markDraftFilename(name, gate) {
  if (gate?.status === "ready" || gate?.pack_kind === "formal") return name
  return name.replace(/(\.[^.]+)$/, ".DRAFT$1")
}
