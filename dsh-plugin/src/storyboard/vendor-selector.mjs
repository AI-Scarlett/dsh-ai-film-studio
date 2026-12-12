import { normalizeModality, vendorCapabilities } from "./vendor-capabilities.mjs"
import { compileShotPrompt } from "./video-prompt-compiler.mjs"

function clamp01(value) {
  return Math.max(0, Math.min(1, Number(value)))
}

/**
 * Hard-filter profiles through the real compiler, then rank only with evidence
 * that exists. Missing costs, latency, or outcome samples remain unknown.
 */
export function recommendVendorProfiles(shot, {
  modality = shot?.modality || "t2v",
  aspect = "9:16",
  audioMode = "native_sync",
  previousProfile = "",
  outcomes = {},
  assets = shot?.assets || {},
  catalog,
  deliveryKind = "api_request_package",
} = {}) {
  const mode = normalizeModality(modality)
  const profiles = vendorCapabilities(catalog)
  const candidates = []
  const rejected = []
  if (!["prompt_text", "api_request_package"].includes(deliveryKind)) {
    return { modality: mode, delivery_kind: deliveryKind, decision_required: false, recommended: null, alternatives: [],
      rejected: profiles.map((profile) => ({ profile: profile.profile_id, reasons: [`未知交付类型：${deliveryKind}`] })),
      compatible_count: 0, checked_at: new Date().toISOString() }
  }
  for (const profile of profiles) {
    const supportedDeliverables = profile.capability?.deliverables || []
    if (deliveryKind === "prompt_text" ? !supportedDeliverables.includes("prompt_text") : !profile.deliverable || !supportedDeliverables.includes("api_request_package")) {
      rejected.push({profile:profile.id,reasons:[profile.status_badge || "不支持所需交付类型"]}); continue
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
    candidates.push({
      profile: profile.profile_id,
      delivery_kind: deliveryKind,
      model_id: profile.model_id,
      channel: profile.channel,
      score: weights ? Number((weighted / weights).toFixed(3)) : null,
      score_basis: weights ? "available_evidence_only" : "compatibility_only",
      reasons: ["通过厂商能力、Shot IR 编译与提交前预检", ...evidence],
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
  const recommended = candidates[0] || null
  return {
    modality: mode,
    delivery_kind: deliveryKind,
    decision_required: candidates.length > 1 && candidates.every((item) => item.score_basis === "compatibility_only"),
    recommended,
    alternatives: candidates.slice(1),
    rejected,
    compatible_count: candidates.length,
    checked_at: new Date().toISOString(),
  }
}
