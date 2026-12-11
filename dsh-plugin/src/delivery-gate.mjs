/**
 * Final delivery gate. Formal packs require a clean gate; otherwise only a
 * clearly marked draft preview may be exported.
 */

function hasText(value) {
  if (typeof value === "string") return Boolean(value.trim())
  if (value && typeof value === "object") return Object.values(value).some(hasText)
  return false
}

export function evaluateDeliveryGate(project = {}, compiled = []) {
  const shots = Array.isArray(project.shots) ? project.shots : []
  const hardFailures = []
  const missing = []
  const warnings = []
  if (!project.project_id) missing.push("project_id")
  if (!shots.length) missing.push("shots")
  if (Array.isArray(project.meta?.blocked_shots) && project.meta.blocked_shots.length) hardFailures.push(`项目记录中存在${project.meta.blocked_shots.length}个blocked镜头`)
  if (Array.isArray(project.meta?.retry_pending) && project.meta.retry_pending.length) hardFailures.push(`项目记录中有${project.meta.retry_pending.length}个待重试厂商slot`)
  if (Array.isArray(project.meta?.asset_quality_failures) && project.meta.asset_quality_failures.length) hardFailures.push(`有${project.meta.asset_quality_failures.length}个人物资产未通过质量复核`)
  for (const report of project.meta?.compiler_reports || []) if (report?.status !== "success") hardFailures.push(`编译报告${report?.vendor_id || report?.vendor || "unknown"}/${report?.shot_id || "unknown"}状态不是success`)
  if (Array.isArray(project.assets?.characters) && project.assets.characters.some((item) => item?.prompt_quality?.valid === false || item?.missing_anchors)) hardFailures.push("人物资产提示词或视觉锚点质检失败")
  for (const [index, shot] of shots.entries()) {
    const id = shot.shot_id || shot.id || index + 1
    const prompt = shot.prompts && hasText(shot.prompts) ? shot.prompts : shot.prompt
    if (!hasText(prompt) && !compiled.some((item) => (item.shot_id === id || item.source_prompt_id === id) && item.compiled_prompt)) {
      hardFailures.push(`镜头 ${id} 空提示词`)
    }
    if (shot.placeholder_anchors || shot.missing_anchors) hardFailures.push(`镜头 ${id} 存在占位锚点`)
  }
  for (const item of compiled) {
    if (item.status === "failed" || (item.errors || []).length) {
      hardFailures.push(`${item.vendor_id || item.vendor}/${item.shot_id || item.source_prompt_id}: ${(item.errors || []).join("；")}`)
      if (item.retry_required && item.retry_completed !== true) hardFailures.push(`镜头 ${item.shot_id || item.source_prompt_id} 的模型能力冲突尚未拆镜重试或换模`)
    }
    if ((item.warnings || []).length) warnings.push(...item.warnings)
  }
  const assets = project.assets || {}
  const unreviewed = [...(assets.characters || []), ...(assets.scenes || []), ...(assets.props || [])]
    .filter((item) => item && item.review_status && !["approved", "locked"].includes(item.review_status))
  if (unreviewed.length) hardFailures.push(`未审核资产 ${unreviewed.length} 项`)
  const unreviewedShots = shots.filter((shot) => shot.review_status && !["approved", "locked"].includes(shot.review_status))
  if (unreviewedShots.length) hardFailures.push(`未审核镜头 ${unreviewedShots.length} 个`)
  const audit = project.constraint_audit || project.continuity_review || null
  if (audit?.status === "blocked") hardFailures.push("连续性/生产约束审核阻断")
  else if (audit?.status === "pending" || audit?.status === "partial") warnings.push("语义审计未完成或仅执行确定性规则")
  const passed = hardFailures.length === 0 && missing.length === 0
  return {
    status: passed ? "passed" : "blocked",
    pack_kind: passed ? "formal" : "draft_preview",
    hard_failures: hardFailures,
    missing,
    warnings,
    shot_count: shots.length,
    compiled_count: compiled.length,
  }
}

export function markDraftFilename(name, gate) {
  if (gate?.pack_kind === "formal") return name
  return name.replace(/(\.[^.]+)$/, ".DRAFT$1")
}
