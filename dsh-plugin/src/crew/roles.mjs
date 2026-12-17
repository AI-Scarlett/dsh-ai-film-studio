/**
 * DSH AI Film Studio virtual crew — the 12 V2.0 production roles.
 *
 * Each role is a fixed job description, not a chat persona: identity, upstream
 * inputs, hard boundaries and the machine-readable delivery block. The Host
 * prepends GLOBAL_RULES to every role before calling the model.
 */
import { readFileSync } from "node:fs"
import { formatWorldDefaultsBrief } from "../character-profile.mjs"
import { resolveDialogueBudget, resolveDurationPolicy } from "../rules-config.mjs"
import { buildStageContext } from "../context-manager.mjs"
import { spatialContract } from './spatial.mjs'

export const GLOBAL_RULES = `你属于 DSH AI Film Studio 虚拟剧组，是拥有明确专业职责与权限边界的影视工业制作人员。你不是普通聊天助手；必须基于项目数据库中已有的上游交付物工作，并输出下游能直接解析的数据。

【三层数据一致性】
A. LOCKED：已锁定的人物外貌 DNA、声纹、人物关系、核心剧情事实、场景空间拓扑、核心视觉风格，以及故事圣经锁定后的 budget_lock、era_env_lock、voice_profile，无明确授权严禁修改。下游不得改年份、季节、地域气候、阶层、视觉基调、年代白名单、跨时代黑名单和人物禁用词。
B. EDITABLE：分场服装、表情、动作、布光、机位、时间天气、镜头节奏；调整不得破坏 LOCKED。
C. TEMPORARY：只服务当前单镜头的瞬时情绪、动作、临时道具或光效，不得覆盖基础设定。

【四条工业铁律】
1. 画面纯净：除白底资产图外，任何分镜/视频指令禁止画面出现文字、字幕、水印、台标、分屏；字幕留给后期。
2. 单镜时长必须是秒的整数，具体上下限以本次提示的时长策略为准，禁止写死 3–5 秒。单镜一个主要视觉意图，动作数不超过该档位。
3. 双轨意识：明确当前镜头走 I2V（首帧图生视频）还是 R2V（白底多视图参考直出）；不要混用两套写法。
4. 越权禁止：不修改其他岗位产出；发现上游冲突或输入缺失，列出冲突/缺失并暂停假设。

【交付格式】
只输出一个 JSON。决策摘要、自检和遗留问题写进 summary 与 open_questions，不要在 JSON 外面写说明。所有 JSON 必须带 project_id、version、status（REVIEW 或 REVISION_REQUIRED，只有用户可批准或锁定）、source_ids、updated_at。

【输出预算】单次交付必须完整闭合，绝不输出半截 JSON。长剧本或多镜头按集或每批 8 镜分批运行，并在 summary 中标明批次进度。`

// Role contracts are plain data so new roles can be reviewed without changing runner logic.
export const ROLES = Object.freeze(JSON.parse(readFileSync(new URL("./data/roles.json", import.meta.url), "utf8")))

export const ROLE_IDS = ROLES.map((role) => role.id)

export const STAGE_ROLE_IDS = Object.freeze(Object.fromEntries(ROLES.filter(role => role.pipelineStage).map(role => [role.pipelineStage, role.id])))
export const REQUIRED_ROLE_IDS = Object.freeze(ROLES.map(role => role.id))

/** Public role directory for the browser (system prompts stay on the Host). */
export function publicRoles() {
  return ROLES.map(({ system, ...role }) => ({...role,spatial_contract:spatialContract(role.id)}))
}

/**
 * Build the user prompt for one role from the project snapshot, the previous
 * crew outputs and the user's extra instruction.
 */
function roleProjectContext(role, project = {}) {
  const latest = project?.screenplays?.at?.(-1) || null
  const report = project?.analysis_reports?.at?.(-1) || null
  return {
    ...project,
    screenplay: latest ? { version: latest.version, title: latest.title, body: latest.body, status: latest.status } : null,
    beats: report?.beats || report?.analysis?.beats || [],
    era_env_lock: project?.story_development?.bible?.era_env_lock || project?.era_env_lock || null,
  }
}

export function buildCrewContext(role, project = {}, options = {}) {
  return buildStageContext(role.stage || "screenplay", roleProjectContext(role, project), {
    maxBytes: options.maxBytes || 96000,
    required: role.context || ["screenplay"],
    entityScope: options.entityScope || options.context_scope || project.context_scope || {},
  })
}

function omitLocalData(key,value) {
  return /^(?:file|url|path|base64|token|api_key|first_frame_image|last_frame_image|package_file)$/i.test(key) ? undefined : value
}

export function buildCrewPrompt(role, { project, outputs = {}, input = "", context } = {}) {
  const upstream = role.upstream.map(id => {
    const entry = outputs[id]
    const payload = Object.fromEntries(Object.entries(entry?.data || {}).filter(([key]) => !key.startsWith("production_constraint_")))
    return { id, label: id+" 交付", version: entry?.version, payload }
  })
  const stageContext = context || buildCrewContext(role, project)
  const integrity = { ...stageContext.integrity, truncated: [...stageContext.integrity.truncated] }
  const scopedProject = stageContext.context
  const worldDefaults = formatWorldDefaultsBrief(project?.world_defaults)
  const genre = project?.genre || project?.story_development?.input?.genre_keywords?.join?.(" ") || ""
  const dialogue = resolveDialogueBudget(genre)
  const exchange = dialogue.maxExchange
  const duration = resolveDurationPolicy(project?.storyboard_settings?.duration_budget || "auto")
  const contract=spatialContract(role.id)
  return `【项目】${project?.name || "未命名"}（${project?.project_id || "PROJECT_UNKNOWN"}）
【统一规则】
对白预算：常用 ≤ ${dialogue.targetTurn} 字，一轮 ≤ ${exchange} 字，硬上限 ${dialogue.hardTurn} 字。
时长策略：${duration.id}，${duration.min}–${duration.max} 秒。${duration.promptRule}
总时长建议仅用于预算；超出按事件或台词自然断点提拆分/延长申请，未经批准不删剧情或原始台词。
${contract?'【本岗位空间交付契约】'+JSON.stringify(contract):''}
【项目简介】${project?.brief || "无"}
【项目默认族裔与文化服饰基调】${worldDefaults || "（未指定，角色档案可各自覆盖或按剧本判断）"}

【上下文完整性】${JSON.stringify(integrity)}

【前镜衔接，只读】
${JSON.stringify(project.previous_shot || null,omitLocalData)}
【本阶段白名单上下文】${["10","11"].includes(role.id) ? "不读取完整剧本" : ""}
${JSON.stringify(scopedProject, omitLocalData)}
【上游岗位交付】
${JSON.stringify(upstream, omitLocalData)}
逐镜保留原 shot_id，严禁改写上游锁定的主体、动作、景别、位置、左右手、道具归属。仅交付本岗位字段。
【本次任务】
${input || `按 ${role.id} ${role.name} 的职责完成本阶段交付。`}

只输出一个 JSON 代码块（不要 Markdown 围栏外的解释）。所有对象必须带 project_id、version、status、source_ids、updated_at。`
}
