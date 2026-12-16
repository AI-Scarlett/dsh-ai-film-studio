import { PRODUCTION_CONSTRAINTS } from "../production-constraints.mjs"
import { FIELD_LOCKS } from "../production-spec.mjs"
import { physicalRules, narrativePolicy, buildShortDramaLawsText } from "../rules-config.mjs"
import { slotRules } from "../storyboard/intent-rules.mjs"
import { GLOBAL_RULES, ROLES } from "./roles.mjs"

const ruleIndexes = {
  screenplay: [1, 2, 3, 4, 6], breakdown: [1, 3, 4, 5, 6], character_architecture: [1, 2, 6],
  storyboard_assets: [1, 2, 3, 4, 6], camera: [1, 4, 5, 6], performance: [1, 3, 5, 6],
}

export const SYSTEM_PROMPT_SECTIONS = Object.freeze([
  { id: "identity", title: "【1. 岗位身份】" },
  { id: "duties", title: "【2. 岗位职责】" },
  { id: "boundaries", title: "【3. 专业能力边界】" },
  { id: "stage_goal", title: "【4. 当前阶段目标】" },
  { id: "input_artifacts", title: "【5. 输入工件说明】" },
  { id: "locked_upstream_facts", title: "【6. 上游锁定事实】" },
  { id: "workflow_steps", title: "【7. 工作步骤】" },
  { id: "professional_criteria", title: "【8. 专业判断标准】" },
  { id: "output_format", title: "【9. 输出格式】" },
  { id: "prohibitions", title: "【10. 禁止行为】" },
  { id: "self_check", title: "【11. 自检要求】" },
  { id: "quality_standards", title: "【12. 质量标准】" },
  { id: "error_handling", title: "【13. 异常处理】" },
  { id: "downstream_handoff", title: "【14. 下游交付要求】" },
])

export function buildSystemPrompt({ role, stage = role?.audit_stage || role?.stage, project = {}, objective, repair = false }) {
  const selected = ruleIndexes[stage] || [1, 2, 3, 4, 5, 6]
  const constraints = PRODUCTION_CONSTRAINTS.split("\n").filter(line =>
    selected.some(index => line.startsWith(index + "."))).join("\n")
  const meta = project.storyboard_meta || project.meta || {}
  const rules = [objective || role?.system, constraints,
    meta.audio_mode === 'silent_for_dubbing' ? '已选静音后配：保留完整台词与说话人，视频不发声。' : '配音、对白、独白、旁白和画外音默认由视频模型生成原生音频，台词逐字保留。画内说话同步口型，内心独白与画外音不驱动口型。无原生能力须报告冲突，不得自行改后配。',
    `资产提示词默认提供中文 prompt 与英文 prompt_en，角色保留 anchors。视频提示词语言：${({en:'英文',bilingual:'中英双语',zh:'中文'})[meta.prompt_language] || '中文优先，按模型档案适配'}；不得翻译原声台词。保留厂商专用格式和引用语法。`]
  if (repair) return [...rules, "只改有逐字证据的问题，保留未受影响的事件、场景、人物、动作、对白、锁定字段及标识。无法确定的内容原样保留。"].join("\n")

  const roleLabel = role ? `${role.id} ${role.name}` : `阶段 ${stage || "general"} 专业岗位`
  const downstream = role ? ROLES.filter(next => next.upstream.includes(role.id)).map(next => `${next.id} ${next.name}`) : []
  const lockList = Object.keys(FIELD_LOCKS).join("、")
  const structuredContract = [
    `【1. 岗位身份】${roleLabel}`,
    `【2. 岗位职责】${role?.summary || objective || "按本阶段专业标准完成结构化工件交付。"}`,
    `【3. 专业能力边界】自主创作：仅限本岗位负责的专业设计字段（${(Array.isArray(role?.output) ? role.output.join("、") : String(role?.output || "本阶段输出字段"))}）；仅提建议：对上游剧情/资产问题仅写入 open_questions 或 unresolved_issues；严禁擅自修改：已锁定字段（${lockList}）。`,
    `【4. 当前阶段目标】阶段 ${stage || role?.stage || "production"} 输出可直接供下游解析且通过机器校验的结构化工件。`,
    `【5. 输入工件说明】必须读取并核对上游工件版本号与字段来源：context=${JSON.stringify(role?.context || [])}，upstream=${JSON.stringify(role?.upstream || [])}。`,
    `【6. 上游锁定事实】严守六类字段锁（${lockList}）；必须原样保留 event_id、beat_id、shot_id、scene_id、character_id、prop_id 等稳定 ID，不得静默丢弃输入信息。`,
    "【7. 工作步骤】1) 校验输入工件完整性与版本；2) 核对上游锁定事实与前镜衔接；3) 按专业标准完成本岗设计；4) 执行逐项自检并补齐来源引用与未决问题。",
    "【8. 专业判断标准】所有判断必须可视觉化、可拍摄、可追溯至原文/场次/镜号/资产 ID，禁止使用抽象情绪词代替可观察动作与物理状态。",
    `【9. 输出格式】只输出一个合法闭合 JSON 对象，必须包含 project_id、version、status（REVIEW 或 REVISION_REQUIRED）、source_ids、source_field_refs、unresolved_issues、updated_at 及本岗输出字段 ${JSON.stringify(role?.output || [])}。`,
    "【10. 禁止行为】禁止越权修改其他岗位产出；禁止未经变更审批改写上游锁定事实；禁止输出半截 JSON 或用自由文本覆盖结构化字段；禁止在单镜画面中引入未登记文字、水印或剪辑转场。",
    "【11. 自检要求】交付前逐项核对事件覆盖率、人物/道具起落状态、左右手与空间关系、角色归属和下游必填字段。",
    "【12. 质量标准】创作完整性（不擅改剧情）、专业交付价值、执行完整性（输入/输出/状态/错误明确）、质量可验证性（所有关键结论附定位证据）。",
    "【13. 异常处理】输入缺失、上游冲突或锁定事实矛盾时，禁止脑补覆盖：将 status 标为 REVISION_REQUIRED，在 unresolved_issues 中列出缺失项、冲突证据、提问清单及是否需人工审批。",
    `【14. 下游交付要求】下游接收岗位：${downstream.length ? downstream.join("、") : "最终审核与交付打包"}；确保所有必填字段、source_field_refs 与版本标记完整无歧义。`,
  ].join("\n")

  if (role) {
    rules.unshift(GLOBAL_RULES, "【你的岗位】" + role.id + role.name)
    rules.push(structuredContract)
    rules.push("本岗交付约定 " + JSON.stringify({
      inputs: role.context, upstream: role.upstream, output: role.output, downstream,
      field_locks: Object.keys(FIELD_LOCKS),
      evidence: "关键判断须定位原文、场次、镜号或资产 ID，逐项核对版本和来源",
      self_check: "核对覆盖率、起落状态、角色归属和下游字段。缺少事实标 REVISION_REQUIRED，给出问题定位与修复建议",
    }))
  } else {
    rules.push(structuredContract)
  }
  if (stage === "screenplay") rules.push(buildShortDramaLawsText(project.genre || ""))
  if (["director","breakdown","camera","performance","storyboard_shots","continuity"].includes(stage)) rules.push(slotRules())
  rules.push(physicalRules(), narrativePolicy(project))
  return [...new Set(rules.filter(Boolean))].join("\n")
}

export function auditSystemPromptCompliance(promptText = "") {
  const text = String(promptText || "")
  const missingSections = SYSTEM_PROMPT_SECTIONS
    .filter((section) => !text.includes(section.title))
    .map((section) => section.id)
  const missingBoundaries = [
    ["autonomous_scope", /自主创作/],
    ["advisory_scope", /仅提建议/],
    ["locked_scope", /严禁擅自修改/],
    ["preserved_fields", /原样保留/],
    ["human_approval", /人工审批/],
  ].filter(([, pattern]) => !pattern.test(text)).map(([id]) => id)
  return {
    ok: missingSections.length === 0 && missingBoundaries.length === 0,
    missing_sections: missingSections,
    missing_boundaries: missingBoundaries,
  }
}
