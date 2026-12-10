import { runProductionStage } from "./stage-engines.mjs"

const ORDER = ["director", "camera", "performance"]

export async function runProductionPipeline({ bridge, project, selections = {}, signal, persist, audit = true } = {}) {
  const results = []
  let working = structuredClone(project || {})
  for (const stage of ORDER) {
    const result = await runProductionStage({ bridge, stage, project: working, selection: selections[stage], signal, audit })
    results.push(result)
    if (!result.output || result.status === "blocked") return { status: "blocked", completed_stages: results, project: working }
    working[stage === "director" ? "director_plan" : stage === "camera" ? "camera_plan" : "performance_plan"] = result.output
    if (stage === "director" && Array.isArray(result.output.shots)) working.shots = result.output.shots
    if (typeof persist === "function") await persist({ stage, result, project: working })
  }
  return { status: results.some((item) => item.status === "partial") ? "partial" : "completed", completed_stages: results, project: working }
}
