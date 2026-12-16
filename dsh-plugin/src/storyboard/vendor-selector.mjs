import { matchShotTask, normalizeModality, vendorCapabilities } from "./vendor-capabilities.mjs"
import { compileShotPrompt } from "./video-prompt-compiler.mjs"

function clamp01(value) {
  return Math.max(0, Math.min(1, Number(value)))
}

/**
 * Hard-filter profiles through the real compiler, then rank only with evidence
 * that exists. Missing costs, latency, or outcome samples remain unknown.
 */
export function recommendVendorProfiles(shot, {
  modality = shot?.modality || shot?.ai_mode || "",
  aspect = "16:9",
  audioMode = "native_sync",
  previousProfile = "",
  outcomes = {},
  assets = shot?.assets || {},
  catalog,
  deliveryKind = "api_request_package",
} = {}) {
  const mode = normalizeModality(modality)
  if (!modality) throw Object.assign(new Error("请选择生成模式 modality 后再推荐模型"), { code: "MODALITY_REQUIRED", status: 400 })
  if (!mode) throw Object.assign(new Error(`未知生成模式：${String(modality)}`), { code: "UNKNOWN_MODALITY", status: 400 })
  const profiles = vendorCapabilities(catalog)
  const prompt_text_available = profiles.filter(profile => profile.capability?.deliverables?.includes("prompt_text"))
    .map(profile => ({ profile: profile.profile_id || profile.id, level: profile.capability.level,
      label: profile.capability.label, status_badge: profile.status_badge }))
  const candidates = []
  const rejected = []
  if (!["prompt_text", "api_request_package"].includes(deliveryKind)) {
    throw Object.assign(new Error(`未知交付类型：${deliveryKind}`), { code: "UNKNOWN_DELIVERY_KIND", status: 400 })
  }
  for (const profile of profiles) {
    if (profile.archived) { rejected.push({profile:profile.id,reasons:["历史模板，不推荐用于新任务"]}); continue }
    const supportedDeliverables = profile.capability?.deliverables || []
    if (deliveryKind === "prompt_text" ? !supportedDeliverables.includes("prompt_text") : !profile.deliverable || !supportedDeliverables.includes("api_request_package")) {
      rejected.push({profile:profile.id,reasons:[profile.status_badge || "不支持所需交付类型"]}); continue
    }
    const taskMatch = matchShotTask(profile, shot)
    if (taskMatch.status === "incompatible") {
      rejected.push({ profile: profile.profile_id, reasons: taskMatch.incompatible.map(item =>
        "镜头任务不兼容：" + item.task + "（" + item.capability + "）") })
      continue
    }
    const compiled = compileShotPrompt(shot, {
      vendor: profile.profile_id,
      modality: mode,
      aspect,
      audioMode,
      catalog,
      assets,
      deliveryKind,
    })
    if (compiled.status !== "success" || (deliveryKind !== "prompt_text" && compiled.preflight?.ok !== true)) {
      rejected.push({ profile: profile.profile_id, reasons: compiled.errors || ["静态预检未通过"] })
      continue
    }
    const rate = typeof outcomes === "function" ? outcomes(profile) : outcomes[profile.profile_id]
    const evidence = []
    if (taskMatch.status === "unknown") {
      evidence.push("镜头任务能力缺少证据：" + taskMatch.unknown.map(item => item.task).join("、"))
    } else if (taskMatch.status === "supported") {
      evidence.push("镜头所需的多人、接触、交接、连续动作、身份和摄影能力均有档案声明")
    }
    let weighted = 0
    let weights = 0
    if (rate && Number(rate.total) >= 3 && Number.isFinite(Number(rate.success_rate))) {
      weighted += 0.4 * clamp01(rate.success_rate)
      weights += 0.4
      evidence.push(`本项目同模态成功率 ${Math.round(Number(rate.success_rate) * 100)}%（${rate.total} 次）`)
    } else {
      evidence.push("本项目同类成片样本不足 3 次，成功率未知")
    }
    const refCount = Array.isArray(shot?.reference_images) ? shot.reference_images.length : Array.isArray(shot?.refs) ? shot.refs.length : 0
    if (refCount > 0) {
      weighted += 0.2
      weights += 0.2
      evidence.push(`支持本镜 ${refCount} 张参考图`)
    }
    const cost = Number(profile.cost_per_second_usd)
    if (Number.isFinite(cost) && cost >= 0) {
      weighted += 0.2 * (1 / (1 + cost))
      weights += 0.2
      evidence.push(`档案成本估算 ${cost} USD/秒`)
    } else {
      evidence.push("没有可核验的成本估算")
    }
    const latency = Number(profile.latency_seconds)
    if (Number.isFinite(latency) && latency > 0) {
      weighted += 0.1 * (1 / (1 + latency / 60))
      weights += 0.1
      evidence.push(`档案平均生成时间 ${latency} 秒`)
    } else {
      evidence.push("没有可核验的速度数据")
    }
    if (previousProfile) {
      const consistent = profile.profile_id === previousProfile
      weighted += 0.1 * (consistent ? 1 : 0)
      weights += 0.1
      evidence.push(consistent ? "与相邻镜头使用同一模型档案" : "与相邻镜头模型档案不同")
    }
    const taskUnknown = taskMatch.status === "unknown"
    candidates.push({
      profile: profile.profile_id,
      delivery_kind: deliveryKind,
      model_id: profile.model_id,
      channel: profile.channel,
      score: taskUnknown ? null : weights ? Number((weighted / weights).toFixed(3)) : null,
      score_basis: taskUnknown ? "task_capability_unknown" : weights ? "available_evidence_only" : "compatibility_only",
      task_match: taskMatch,
      reasons: [deliveryKind === 'prompt_text' ? '通过本地分镜文本检查，未提交生成' : '通过厂商能力、Shot IR 编译与提交前预检', ...evidence],
      compiled_prompt: compiled.compiled_prompt,
      request: compiled.request,
      preflight: compiled.preflight,
    })
  }
  candidates.sort((left, right) => {
    if (left.score == null && right.score != null) return 1
    if (right.score == null && left.score != null) return -1
    return (right.score ?? 0) - (left.score ?? 0)
  })
  const first = candidates[0] || null
  const canRecommend = Boolean(first && (first.score !== null || candidates.length === 1 && ["supported", "not_required"].includes(first.task_match.status)))
  const recommended = canRecommend ? first : null
  return {
    modality: mode,
    delivery_kind: deliveryKind,
    decision_required: candidates.length > 0 && !canRecommend,
    recommended, prompt_text_available,
    alternatives: canRecommend ? candidates.slice(1) : candidates,
    rejected,
    compatible_count: candidates.length,
    checked_at: new Date().toISOString(),
  }
}
