import { auditGate } from "../audit-status.mjs"
import { digest } from "./workflow.mjs"
import { STAGE_ROLE_IDS } from "./roles.mjs"
import { runProductionStage } from "./stage-engines.mjs"

const ORDER = Object.keys(STAGE_ROLE_IDS)

export function persistStagePlan(working, stage, output) {
  if (!working || !output) return working
  const key = stage === "director" ? "director_plan" : stage === "camera" ? "camera_plan" : "performance_plan"
  working[key] = output
  if (stage === "director" && Array.isArray(output.shots)) {
    working.shots = output.shots
  }
  return working
}

export async function runProductionPipeline({
  bridge,
  project,
  selections = {},
  signal,
  persist,
  audit = true,
  human_approvals = {},
  start_stage = null,
} = {}) {
  const results = []
  const source = digest([project?.project_id,project?.screenplay || project?.screenplays?.at(-1),project?.beats || project?.analysis_reports?.at(-1),project?.world_defaults,project?.assets,project?.characters,project?.locations,project?.story_development])
  let working = structuredClone(project || {})
  const startIndex = start_stage && ORDER.includes(start_stage) ? ORDER.indexOf(start_stage) : 0
  for (const prior of ORDER.slice(0,startIndex)) {
    if (working.stage_reviews?.[prior]?.source !== source || !working[prior+"_plan"] || !working.stage_reviews?.[prior]?.approved ||
        working.stage_reviews[prior].fingerprint !== digest(working[prior+"_plan"]) || (prior==="director" && digest(working.shots)!==digest(working.director_plan.shots))) {
      return { status:"blocked",blocked_stage:prior,completed_stages:results,project:working }
    }
  }
  for (const stage of ORDER.slice(startIndex)) {
    const checkpoint = working.pending_stage
    const bound = digest([source,stage,working.shots,working.director_plan,working.camera_plan,selections[stage] || bridge.current?.(),audit])
    const cached = checkpoint?.stage===stage && checkpoint.bound===bound && checkpoint.fingerprint===digest([bound,checkpoint.result])
    const result = cached ? checkpoint.result : await runProductionStage({bridge,stage,project:working,selection:selections[stage],signal,audit})
    results.push(result)
    const output = result.output || result.pending_output
    const approval = human_approvals[stage]
    const fingerprint = digest([bound,result])
    const gate = auditGate(result.audit)
    if (!audit || !output || !["completed","needs_review"].includes(result.status) || result.input_completeness?.status==="partial" ||
        (!gate.may_formal_deliver && gate.status!=="needs_review") || result.audit?.findings?.some(f=>f.severity==="blocker")) {
      return {status:"blocked",blocked_stage:stage,completed_stages:results,project:working}
    }
    if (!cached || approval?.fingerprint!==fingerprint || !String(approval.approved_by || "").trim() || !String(approval.reason || "").trim()) {
      working.pending_stage = {stage,bound,result,fingerprint}
      return {status:"needs_review",pending_stage:stage,pending_output:output,fingerprint,completed_stages:results,project:working}
    }
    result.output=output
    result.status="completed"
    result.audit={...result.audit,
      human_approval:{...approval, stage_fingerprint:fingerprint, fingerprint:result.audit.fingerprint, approved_at:new Date().toISOString()}}
    delete working.pending_stage
    working.stage_reviews ||= {}
    working.stage_reviews[stage] = {approved:true, source, fingerprint:digest(result.output),audit:result.audit}
    persistStagePlan(working, stage, result.output)
    if (typeof persist === "function") await persist({ stage, result, project: working })
  }
  return {
    status: results.some((item) => item.status === "partial") ? "partial" : "completed",
    completed_stages: results,
    project: working,
  }
}
