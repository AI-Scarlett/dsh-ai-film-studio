/**
 * Single source of truth for audit status enums and gating policy across
 * production-constraints, crew runner, stage-engines, pipeline, and delivery-gate.
 */
import { createHash } from "node:crypto"

export const AUDIT_STATUSES = Object.freeze([
  "not_run",              // 未审（audit=false 或无报告时显式产出，不再用 null 代替）
  "partial",              // 审核本身未跑完（模型失败/超时/截断）
  "blocked",              // 有 blocker，硬停
  "needs_review",         // 有 review 项，等人工确认
  "passed_with_warnings", // 只有 warning，按级别决定
  "passed",
])

export const AUDIT_POLICY = Object.freeze({
  hard_stop: new Set(["blocked", "partial", "not_run"]),
  wait_human: new Set(["needs_review"]),
  formal_delivery: new Set(["passed", "passed_with_warnings"]),
})

export function normalizeAuditStatus(review) {
  if (!review || typeof review !== "object") return "not_run"
  if(review.status==="blocked" || review.findings?.some?.(item=>item?.severity==="blocker") || Number(review.counts?.blocker)>0)return "blocked"
  if(review.errors?.length && review.status!=="not_run")return "partial"
  return AUDIT_STATUSES.includes(review.status) ? review.status : "not_run"
}

export function createNotRunAudit({ stage = "unknown", reason = "未执行审核", screenplay_version = null, shots_fingerprint = null, covered_artifact_ids = [] } = {}) {
  return {
    version: 1,
    stage,
    status: "not_run",
    summary: reason,
    counts: { blocker: 0, review: 0, warning: 0, info: 0 },
    findings: [],
    errors: [],
    model_checked: false,
    screenplay_version,
    shots_fingerprint,
    covered_artifact_ids,
    checked_at: new Date().toISOString(),
  }
}

export function auditGate(review) {
  const status = normalizeAuditStatus(review)
  const approval = review?.human_approval
  const confirmed = status === "needs_review" && Boolean(approval?.reason?.trim?.() && approval?.fingerprint &&
    approval.fingerprint === review.fingerprint && (approval.at || approval.approved_at)) &&
    !review.errors?.length && !review.findings?.some(item => item.severity === "blocker")
  return {
    status,
    may_proceed: confirmed || !AUDIT_POLICY.hard_stop.has(status) && !AUDIT_POLICY.wait_human.has(status),
    may_formal_deliver: confirmed || AUDIT_POLICY.formal_delivery.has(status),
    reason: confirmed ? null : status === "not_run" ? "未执行审核"
      : status === "partial" ? "审核未跑完"
      : status === "blocked" ? "审核存在 blocker"
      : status === "needs_review" ? "审核存在待人工确认项"
      : null,
  }
}

export function shotsFingerprint(project = {}) {
  const shots = Array.isArray(project?.shots) ? project.shots : []
  const canonical = shots.map(shot => Object.fromEntries(Object.entries(shot)
    .filter(([key]) => !["updated_at","versions","compiled_prompts","compilation_reports","review_status","retry_plan","constraint_audit"].includes(key))
    .sort(([a],[b]) => a.localeCompare(b))))
  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex")
}
