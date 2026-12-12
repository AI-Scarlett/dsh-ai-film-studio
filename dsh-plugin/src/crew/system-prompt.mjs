import { PRODUCTION_CONSTRAINTS } from "../production-constraints.mjs"
import { physicalRules, narrativePolicy, buildShortDramaLawsText } from "../rules-config.mjs"
import { slotRules } from "../storyboard/intent-rules.mjs"
import { GLOBAL_RULES, ROLES } from "./roles.mjs"

const ruleIndexes = {
  screenplay: [1, 2, 3, 4, 6], breakdown: [1, 3, 4, 5, 6], character_architecture: [1, 2, 6],
  storyboard_assets: [1, 2, 3, 4, 6], camera: [1, 4, 5, 6], performance: [1, 3, 5, 6],
}

export function buildSystemPrompt({ role, stage = role?.audit_stage || role?.stage, project = {}, objective, repair = false }) {
  const selected = ruleIndexes[stage] || [1, 2, 3, 4, 5, 6]
  const constraints = PRODUCTION_CONSTRAINTS.split("\n").filter(line =>
    selected.some(index => line.startsWith(index + "."))).join("\n")
  const rules = [objective || role?.system, constraints]
  if (repair) return [...rules, "只改有逐字证据的问题，保留未受影响的事件、场景、人物、动作、对白、锁定字段及标识。无法确定的内容原样保留。"].join("\n")
  if (role) {
    rules.unshift(GLOBAL_RULES, "【你的岗位】" + role.id + role.name)
    const downstream = ROLES.filter(next => next.upstream.includes(role.id)).map(next => next.id)
    rules.push("本岗交付约定 " + JSON.stringify({
      inputs: role.context, upstream: role.upstream, output: role.output, downstream,
      evidence: "关键判断须定位原文、场次、镜号或资产 ID，逐项核对版本和来源",
      self_check: "核对覆盖率、起落状态、角色归属和下游字段。缺少事实标 REVISION_REQUIRED，给出问题定位与修复建议",
    }))
  }
  if (stage === "screenplay") rules.push(buildShortDramaLawsText(project.genre || ""))
  if (["director","breakdown","camera","performance","storyboard_shots","continuity"].includes(stage)) rules.push(slotRules())
  rules.push(physicalRules(), narrativePolicy(project))
  return [...new Set(rules.filter(Boolean))].join("\n")
}
