const QUALITY_DIMENSIONS = ["story_logic", "dramatic_quality", "visual_expression", "ai_producibility", "structural_completeness"]

export function validateScreenplayReview(review = {}, { screenplay = "", beats = [] } = {}) {
  const hardFailures = []
  const issues = Array.isArray(review.issues) ? review.issues : []
  for (const issue of issues) {
    const evidence = String(issue?.evidence || "")
    const severity = String(issue?.severity || "review").toLowerCase()
    if (!evidence || !String(screenplay).includes(evidence)) {
      hardFailures.push({ code: "REVIEW_EVIDENCE_MISSING", issue_id: issue.issue_id || "", message: "问题缺少可逐字定位的剧本文本证据" })
      continue
    }
    if (["blocker", "critical", "a"].includes(severity)) hardFailures.push({ code: "REVIEW_BLOCKER", issue_id: issue.issue_id || "", message: issue.problem || "存在阻断问题" })
  }
  if (Array.isArray(review.dimensions)) {
    for (const dimension of review.dimensions) if (!QUALITY_DIMENSIONS.includes(dimension.key)) hardFailures.push({ code: "REVIEW_DIMENSION_UNKNOWN", message: `未知审查维度 ${dimension.key}` })
  }
  const missingBeatIds = beats.filter((beat) => !beat.beat_id).map((beat) => beat.event_id || beat.summary || "unknown")
  if (missingBeatIds.length) hardFailures.push({ code: "BEAT_ID_MISSING", message: `节拍缺失 ID：${missingBeatIds.join("、")}` })
  return { status: hardFailures.length ? "blocked" : issues.length ? "needs_review" : "passed", hard_failures: hardFailures, issues, quality_dimensions: QUALITY_DIMENSIONS }
}
