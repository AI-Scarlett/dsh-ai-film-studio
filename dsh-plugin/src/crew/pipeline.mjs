import { runProductionStage } from "./stage-engines.mjs"

const ORDER = ["director", "camera", "performance"]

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
  let working = structuredClone(project || {})
  const startIndex = start_stage && ORDER.includes(start_stage) ? ORDER.indexOf(start_stage) : 0
  for (const stage of ORDER.slice(startIndex)) {
    const result = await runProductionStage({
      bridge,
      stage,
      project: working,
      selection: selections[stage],
      signal,
      audit,
      humanApproval: human_approvals?.[stage] || null,
    })
    results.push(result)
    if (result.status === "needs_review") {
      return {
        status: "needs_review",
        pending_stage: stage,
        pending_output: result.pending_output ?? null,
        completed_stages: results,
        project: working,
      }
    }
    if (!result.output || result.status === "blocked") {
      return {
        status: "blocked",
        blocked_stage: stage,
        completed_stages: results,
        project: working,
      }
    }
    persistStagePlan(working, stage, result.output)
    if (typeof persist === "function") await persist({ stage, result, project: working })
  }
  return {
    status: results.some((item) => item.status === "partial") ? "partial" : "completed",
    completed_stages: results,
    project: working,
  }
}
