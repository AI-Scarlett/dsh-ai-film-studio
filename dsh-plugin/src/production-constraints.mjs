import { createHash, randomUUID } from "node:crypto"
import { resolveDialogueBudget } from "./rules-config.mjs"
import { mkdir, readFile, rename, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { join } from "node:path"
import { formatWorldDefaultsBrief } from "./character-profile.mjs"

const MAX_AUDIT_TEXT = 48_000
const MAX_FINDINGS = 80
const SEVERITY = new Set(["blocker", "review", "warning", "info"])

export const CONSTRAINT_STAGES = Object.freeze([
  "screenplay",
  "breakdown",
  "storyboard_assets",
  "storyboard_shots",
  "continuity",
])

export const PRODUCTION_CONSTRAINTS = `生产逻辑约束（所有阶段必须遵守）：
1. 只把用户剧本、已批准人物/场景/道具档案和明确的项目设定当作事实；不得为了“合理”擅自补造来源、角色关系、物件、天气、时间或剧情。缺少依据时标记待确认。
2. 服装与人物外貌连续：引用“那件/这身/原来的”等特定服装，必须能在人物档案、前文或场次服装记录中找到同一件/同一套的来源和可识别特征；颜色、材质、磨损、湿润/污渍等状态必须有来源，或明确标为本镜新增状态。
3. 动作和物理交互连续：写清谁拿/交接/放置/擦拭了什么，动作对象和工具是否匹配；状态变化（如钱沾污、袖口留痕、物品湿/破）要进入后续连续性，不可无因恢复。
4. 场景、环境、天气和服化道相容：地点内外、季节、时间、温度、雨雪/风沙与服装、湿痕、光线、地面/道具状态一致；有意反差可保留，但须由剧情、人物选择或明确设定解释，不能按刻板印象推断文化服饰。
5. 镜头须忠实承接其 script_anchor、场景 opening_anchor、上游角色/道具/服装档案和前后镜头；不得新增剧情、角色、对白、衣物或物件状态。生成只补足表现，不改事实。
6. 每个自动检查问题必须给出被检查文本中的逐字 evidence；不能引用原文的位置不能报确定错误。区分：明确矛盾=blocker，证据不足/高风险含混=review，建议优化=warning。不得仅凭一种族、性别、地区标签推断衣着、性格或背景。

【三道防线 · 生产与质检分离】
- 防线一（剧本定稿后、资产提取前）：02 剧本医生独立做物理逻辑质检，01 编剧只改稿、不得自审放行。08 场景美术只在特殊材质或年代道具时复核。检出材质-状态冲突、双手超载、密闭室内狂风、暗室无光源却看清眼神、暴雨室外仍干爽，或“沧桑/充满故事感”这类无法拍摄的套话，必须打回 01，未通过不得进入资产提取。
- 防线二（资产提取、分镜拆解前）：09 道具服装设计师按 A/B/C 提取资产；12 连续性监制反向扫描动作主语和宾语，核对实体覆盖率。A 级是跨场有名角色与核心道具，必须有固定 ID；B 级是入画、对视、肢体或台词互动的路人/店员/保安/围观人群，必须实例化 BG_ 编号和不超过 15 字的视觉锚点，下游禁止只写“一个路人”；C 级是单镜一次性环境物件，登记在场次临时道具栏、不建参考图。漏提不得进入分镜。
- 防线三（分镜与提示词）：04 分镜导演写每镜起止状态和动线，05 摄影指导锁定同场时间、主光方向、色温、天气介质和核心背景材质，11 视频提示词工程师把该环境常量原样写入每镜。12 独立核对相邻镜的站位朝向、动作终点、手持道具和运镜惯性。同一空间连续动作、构图相似的细微状态变化、不能穿帮的复杂道具交互，必须标 I2V_延续帧，禁止纯文生视频硬切。`

function textOf(value) {
  if (typeof value === "string") return value
  if (value == null) return ""
  try { return JSON.stringify(value, null, 2) } catch { return String(value) }
}

function evidenceExcerpt(text, match, radius = 100) {
  const start = Math.max(0, match.index - radius)
  const end = Math.min(text.length, match.index + match[0].length + radius)
  return text.slice(start, end).trim()
}

function stableId(stage, category, evidence) {
  return `pc_${createHash("sha1").update(`${stage}\n${category}\n${evidence}`).digest("hex").slice(0, 12)}`
}

/** Bounded, deterministic tripwires. They report review candidates, never claim semantic certainty. */
export function detectDeterministicFindings({ stage, text, context = {} }) {
  const source = String(text ?? "").slice(0, MAX_AUDIT_TEXT)
  const referencedEntries = [
    ...(Array.isArray(context.characters) ? context.characters : []),
    ...(Array.isArray(context.costumes) ? context.costumes : []),
    ...(Array.isArray(context.assets?.characters) ? context.assets.characters : []),
    ...(Array.isArray(context.assets?.props) ? context.assets.props : []),
    ...(Array.isArray(context.analysis_reports) ? context.analysis_reports.flatMap((item) => [...(item.characters || []), ...(item.items || []), ...(item.shots || [])]) : []),
    ...(Array.isArray(context.shots) ? context.shots : []),
  ]
  const contextEntries = referencedEntries.map((entry) => ({ searchable: textOf(entry) })).filter((item) => item.searchable)
  const garmentSource = contextEntries.map((item) => item.searchable).join("\n")
  const knownGarments = new Set(contextEntries.flatMap(({ searchable }) => {
    const values = []
    for (const match of searchable.matchAll(/(?:雨衣|外套|衬衫|衣服|风衣|制服|裙子|大衣|袍子|西装)/gu)) values.push(match[0])
    return values
  }))
  if (!source) return []
  const findings = []
  const push = (category, severity, claim, suggestion, match) => {
    const evidence = evidenceExcerpt(source, match)
    findings.push({
      id: stableId(stage, category, evidence),
      stage,
      category,
      severity,
      claim,
      evidence,
      suggestion,
      source: "rule",
      confidence: "candidate",
    })
  }

  const garment = /(?:那件|这件|那身|这身|原来那件|同一件)(?:洗得发白的|发白的|湿透的|沾满[^，。；\n]{0,12}的|破旧的|脏污的)?(?:雨衣|外套|衬衫|衣服|风衣|制服|裙子|大衣|袍子|西装)/gu
  for (const match of source.matchAll(garment)) {
    const garmentName = match[0].replace(/^(?:那件|这件|那身|这身|原来那件|同一件)/, "")
    const known = [...knownGarments].some((kind) => garmentName.includes(kind) && garmentSource.includes(garmentName))
    if (!known) push("wardrobe_reference", "review", "出现有明确指代但未能在提供的人物/服装档案中确认来源的服装；检查是否为前文已建立的同一件衣物，并锁定颜色、磨损和归属。", "补充 COSTUME_ID/人物及服装状态来源；如果这是首次出现，改成完整引入，而不是无来源的‘那件’。", match)
  }

  const action = /(?:接过|拿起|收到|捡起)[^，。；\n]{0,24}(?:钱|钞票|纸币)[^，。；\n]{0,18}(?:在|用)(?:袖口|衣袖|袖子)[^，。；\n]{0,12}(?:蹭|擦|抹)(?:了|着|一下|两下|几下)?/gu
  for (const match of source.matchAll(action)) {
    push("action_object_affordance", "review", "钱币与衣袖的接触动作可能造成意外污渍/损坏，或动作对象/动机不清；需结合人物意图和道具状态核验，不能直接判定错误。", "明确是在擦手、藏钱还是故意留下痕迹；若钱或袖口状态改变，写入道具/服装状态并在后续镜头保持连续。", match)
  }

  const abruptState = /(?:转眼|下一秒|随即|突然|立刻)[^，。；\n]{0,30}(?:干爽|干净|一尘不染|恢复如新|毫无痕迹)/gu
  for (const match of source.matchAll(abruptState)) {
    push("state_reset", "review", "时间/动作连接词后出现清洁或干燥状态，可能使先前湿、脏、磨损状态无因复原。", "注明换衣/清洁/时间经过等剧情依据；没有依据时保持状态延续。", match)
  }

  const weather = /(?:暴雨|大雨|倾盆雨|大雪|暴雪|风沙|沙尘暴|严寒|冰天雪地)[^。；\n]{0,100}(?:晴朗|烈日|干燥|衣服干爽|地面干燥|毫无雨痕)/gu
  for (const match of source.matchAll(weather)) {
    push("weather_environment", "review", "同一片段同时出现强烈天气和相反的环境/衣物状态，检查是否有明确的时间、空间切换或遮蔽依据。", "统一同一时空的天气、衣物湿润/保暖状态、地面与光照；若切场，明确标出场次或时间变化。", match)
  }

  const materialState = /(?:洗得发白|褪色|起球|磨毛|发白)的(?:雨衣|塑料|PVC|尼龙|玻璃|金属|漆面)|(?:玻璃|金属|漆面)[^，。；\n]{0,8}(?:起皱|撕裂)|(?:透明玻璃杯|玻璃杯)[^，。；\n]{0,8}掉漆/gu
  for (const match of source.matchAll(materialState)) {
    push("material_state", "blocker", "防线一：修饰词与物体材质不匹配。布料可褪色发白，塑料/尼龙/雨衣应写泛黄、发硬、起雾、划痕或开裂；玻璃和金属不能按布料起皱撕裂。", "交给 02 剧本医生打回 01 编剧：按材质替换修饰词。01 不得自审放行。", match)
  }
  const indoorWind = /(?:密闭|关上(?:门窗|窗户|门)|室内)[^。；\n]{0,40}(?:衣角|衣摆|头发|裙摆)[^，。；\n]{0,8}(?:狂飘|狂舞|猎猎)/gu
  for (const match of source.matchAll(indoorWind)) {
    push("physical_environment", "blocker", "防线一：密闭室内出现无风源的大幅飘动。", "写明风扇、破窗或切到室外；否则去掉狂飘。由 02 独立质检，不由编剧自查。", match)
  }
  const dryRain = /(?:暴雨|倾盆大雨)[^。；\n]{0,50}(?:室外|户外|雨中)[^。；\n]{0,30}(?:衣服干爽|衣衫干爽|毫无湿痕)/gu
  for (const match of source.matchAll(dryRain)) {
    push("physical_environment", "blocker", "防线一：暴雨室外衣物仍保持干爽，缺少遮蔽或换衣依据。", "改为湿透贴身/滴水，或写明雨棚、车内、换衣。", match)
  }

  const visualDialogue = /\[对白\][^[\n]{0,40}(?:我看见|我看到|你看).{0,12}(?:手里|拿着|站着|坐着|脸色|衣服|这扇门|这盏灯|下着雨)/gu
  for (const match of source.matchAll(visualDialogue)) {
    push("dialogue_visual", "review", "防线一：这句可能在复述观众此刻已经看见的动作或物件。电话、黑暗、回忆和角色未知信息不算复述。", "先看这一场观众能不能看见。能看见就删掉复述；不能看见就保留并注明环境。", match)
  }
  const literaryDialogue = /\[对白\][^[\n]{0,80}(?:竟然|倘若|宛如|不可理喻|毋庸置疑|显而易见|罢了|不禁)/gu
  for (const match of source.matchAll(literaryDialogue)) {
    push("dialogue_diction", "blocker", "防线一：对白命中书面语或翻译腔。", "改成符合人物身份的口语，删掉竟然、倘若、宛如、不可理喻、不禁。", match)
  }
  const dialogueBudget = resolveDialogueBudget(context.genre || context.genre_keywords || "")
  for (const match of source.matchAll(/\[对白\]([^\n[\]]+)/gu)) {
    const line = match[1].trim()
    if (line.length > dialogueBudget.hardTurn) {
      push("dialogue_length", "blocker", `防线一：单句 ${line.length} 字，超过【${dialogueBudget.genre}】硬上限 ${dialogueBudget.hardTurn} 字。`, `拆句，尽量收进 ${dialogueBudget.targetTurn} 字。`, match)
    } else if (line.length > dialogueBudget.targetTurn) {
      push("dialogue_length", "review", `防线一：单句 ${line.length} 字，高于【${dialogueBudget.genre}】常用 ${dialogueBudget.targetTurn} 字。`, "按这一场的情节和观众能否看见决定留或拆，不自动否决。", match)
    }
  }

  return findings.slice(0, MAX_FINDINGS)
}

function normalizeModelFindings(raw, stage, text, deterministic, { model = null, errors = [] } = {}) {
  const findings = [...deterministic]
  const seen = new Map(findings.map((item, index) => [`${item.category}\n${item.evidence}`, index]))
  for (const [index, item] of (Array.isArray(raw?.findings) ? raw.findings : []).slice(0, MAX_FINDINGS).entries()) {
    const category = String(item?.category || "logic_consistency").slice(0, 64)
    const evidence = String(item?.evidence || "").trim().slice(0, 1000)
    if (!evidence || !text.includes(evidence)) continue // Require a verbatim source quote.
    const key = `${category}\n${evidence}`
    if (seen.has(key)) {
      const existing = findings[seen.get(key)]
      existing.claim = String(item?.claim || item?.problem || existing.claim).slice(0, 500)
      existing.suggestion = String(item?.suggestion || existing.suggestion).slice(0, 800).trim()
      existing.severity = SEVERITY.has(String(item?.severity || "").toLowerCase()) ? String(item.severity).toLowerCase() : existing.severity
      existing.source = "rule+model"
      existing.confidence = String(item?.confidence || "medium").slice(0, 32)
      existing.location = String(item?.location || existing.location || "").slice(0, 120)
      continue
    }
    seen.set(key, findings.length)
    const requested = String(item?.severity || "review").toLowerCase()
    findings.push({
      id: `pc_${createHash("sha1").update(`${stage}\n${category}\n${evidence}`).digest("hex").slice(0, 12)}`,
      stage,
      category,
      severity: SEVERITY.has(requested) ? requested : "review",
      claim: String(item?.claim || item?.problem || "待核验的场景逻辑问题").slice(0, 500),
      evidence,
      suggestion: String(item?.suggestion || "检查上游设定、剧情依据与前后状态；无法确定时标记待确认，不要擅自改写事实。 ").slice(0, 800).trim(),
      source: "model",
      confidence: String(item?.confidence || "medium").slice(0, 32),
      location: String(item?.location || "").slice(0, 120),
    })
  }
  const order = { blocker: 0, review: 1, warning: 2, info: 3 }
  findings.sort((a, b) => (order[a.severity] - order[b.severity]) || a.id.localeCompare(b.id))
  const counts = Object.fromEntries([...SEVERITY].map((severity) => [severity, findings.filter((item) => item.severity === severity).length]))
  const status = errors.length ? "partial" : counts.blocker ? "blocked" : counts.review ? "needs_review" : counts.warning ? "passed_with_warnings" : "passed"
  return {
    version: 1,
    stage,
    fingerprint: createHash("sha256").update(`${stage}\n${text}`).digest("hex"),
    status,
    summary: String(raw?.summary || "逻辑约束检查完成；请结合证据和原始设定确认候选问题。 ").slice(0, 500).trim(),
    counts,
    findings,
    errors: errors.slice(0, 5).map((value) => String(value).slice(0, 300)),
    generation_contract: String(raw?.generation_contract || "").slice(0, 1200),
    model_checked: Boolean(model),
    ...(model ? { model: { provider: String(model.provider || "").slice(0, 100), model: String(model.model || "").slice(0, 160) } } : {}),
    checked_at: new Date().toISOString(),
  }
}

function auditPrompt({ stage, text, context, deterministic }) {
  const compactContext = {
    production_rules: PRODUCTION_CONSTRAINTS,
    world_defaults: context?.world_defaults || {},
    synopsis: String(context?.synopsis || context?.brief || "").slice(0, 4000),
    characters: (context?.characters || []).slice(0, 80),
    costumes: (context?.costumes || []).slice(0, 80),
    locations: (context?.locations || context?.scenes || []).slice(0, 80),
    shots: (context?.shots || []).slice(0, 80),
    assets: context?.assets ? {
      characters: (context.assets.characters || []).slice(0, 80),
      scenes: (context.assets.scenes || []).slice(0, 80),
      props: (context.assets.props || []).slice(0, 80),
    } : undefined,
  }
  return `检查生产流程的约束一致性。只报告有明确原文证据的问题。意图不明时标 review，不要擅自把创作选择当错误。将确定矛盾标 blocker；需要用户澄清标 review；可优化项标 warning。服装指代、人物外貌 DNA、场次服饰、道具交互、物品状态、天气/内外景/时间/环境匹配是重点。\n\n阶段：${stage}\n当前产物（最多 ${MAX_AUDIT_TEXT} 字符）：\n${text}\n\n可用上游上下文（JSON）：\n${JSON.stringify(compactContext).slice(0, 16000)}\n\n规则引擎已发现的候选（仅供复核，不要盲目重复）：\n${JSON.stringify(deterministic).slice(0, 12000)}\n\n输出 JSON：{"summary":"不超过 300 字","generation_contract":"下一阶段必须遵守的简明硬约束","findings":[{"category":"wardrobe_reference|weather_environment|costume_change|action_object_affordance|state_continuity|scene_continuity|character_identity|logic_consistency|other","severity":"blocker|review|warning|info","claim":"问题说明","evidence":"从当前产物逐字复制的一段连续文本","suggestion":"最小修复或需确认事项","location":"可选场景/镜头/模块","confidence":"high|medium|low"}]}\n禁止输出无逐字 evidence 的推断。` 
}

/**
 * Audit one production artifact. Deterministic checks always run; a configured
 * DSH model adds semantic review. Model findings require exact quoted evidence.
 */
export async function auditProductionArtifact({ bridge, stage, text, context = {}, selection, signal } = {}) {
  const validStage = CONSTRAINT_STAGES.includes(stage) ? stage : "screenplay"
  const content = String(textOf(text)).slice(0, MAX_AUDIT_TEXT)
  if (!content.trim()) throw Object.assign(new Error("待检查内容为空"), { code: "BAD_REQUEST" })
    const deterministic = detectDeterministicFindings({ stage: validStage, text: content, context })
  if (!bridge) {
    return normalizeModelFindings({ summary: "仅执行本地确定性规则；未配置模型，语义核验未运行。" }, validStage, content, deterministic, { errors: ["LLM_UNAVAILABLE"] })
  }
  const chosen = selection || bridge.current?.()
  if (!chosen) {
    return normalizeModelFindings({ summary: "仅执行本地确定性规则；未选择模型，语义核验未运行。" }, validStage, content, deterministic, { errors: ["LLM_NO_MODEL"] })
  }
  let raw
  try {
    raw = await bridge.completeJson({
      selection: chosen,
      system: `你是影视制作流程的连续性与逻辑审校员。${PRODUCTION_CONSTRAINTS}\n只审核，不改写。所有 finding.evidence 必须是当前产物的逐字连续引用。没有证据的不输出。`,
      prompt: `${context?.world_defaults ? `【世界观默认族裔与文化服饰基调】${formatWorldDefaultsBrief(context.world_defaults)}\n` : ""}${auditPrompt({ stage: validStage, text: content, context, deterministic })}`,
      signal,
      maxTokens: 4096,
      label: `生产约束检查 · ${validStage}`,
    })
  } catch (error) {
    return normalizeModelFindings(
      { summary: "语义审校模型调用失败；仍保留本地规则发现，请稍后手动重试。" },
      validStage,
      content,
      deterministic,
      { errors: [error?.message || error?.code || "LLM_FAILED"] },
    )
  }
  return normalizeModelFindings(raw, validStage, content, deterministic, { model: chosen })
}

export class ProductionAuditStore {
  constructor({ dataDir = "" } = {}) {
    const home = process.env.DSH_HOME || join(homedir(), ".dsh")
    this.dir = dataDir || join(home, "film-studio-audits")
    this.path = join(this.dir, "audits.json")
    this.state = { version: 1, audits: {} }
    this.pending = Promise.resolve()
  }

  async open() {
    await mkdir(this.dir, { recursive: true })
    try {
      const value = JSON.parse(await readFile(this.path, "utf8"))
      if (value?.version === 1 && value.audits && typeof value.audits === "object") this.state = value
    } catch { /* First run or malformed file: start with empty audit history. */ }
    return this
  }

  async #flush() {
    const temp = `${this.path}.${process.pid}.tmp`
    await writeFile(temp, `${JSON.stringify(this.state, null, 2)}\n`, "utf8")
    await rename(temp, this.path)
  }

  async save({ projectId = "", audit, fingerprint = "", sourceType = "manual", sourceId = "" } = {}) {
    const id = `audit_${randomUUID()}`
    const record = { ...audit, id, project_id: String(projectId).slice(0, 120), fingerprint: String(fingerprint || audit?.fingerprint || "").slice(0, 64) }
    record.id = id
    record.project_id = String(projectId).slice(0, 120)
    record.fingerprint = String(fingerprint || audit?.fingerprint || "").slice(0, 64)
    record.source_type = String(sourceType || "manual").slice(0, 32)
    record.source_id = String(sourceId || "").slice(0, 160)
    record.decision = record.decision && typeof record.decision === "object" ? record.decision : { state: "open", note: "" }
    record.decisions = record.decisions && typeof record.decisions === "object" ? record.decisions : {}
    const key = record.project_id || "_unattached"
    const list = Array.isArray(this.state.audits[key]) ? this.state.audits[key] : []
    const existing = list.find((entry) => entry.fingerprint === record.fingerprint)
    if (existing) {
      record.decisions = existing.decisions || {}
      record.created_at = existing.created_at || record.created_at
      record.id = existing.id || record.id
    }
    this.state.audits[key] = [record, ...list.filter((entry) => entry.fingerprint !== record.fingerprint)].slice(0, 30)
    this.pending = this.pending.then(() => this.#flush(), () => this.#flush())
    await this.pending
    return record
  }

  async decide({ projectId = "", auditId, findingId = "", state = "accepted", note = "" } = {}) {
    if (!new Set(["accepted", "fixed", "intentional", "dismissed", "open"]).has(state)) {
      throw Object.assign(new Error("decision state is invalid"), { code: "BAD_REQUEST" })
    }
    const key = String(projectId || "_unattached").slice(0, 120)
    const record = (this.state.audits[key] || []).find((item) => item.id === auditId)
    if (!record) throw Object.assign(new Error("audit not found"), { code: "NOT_FOUND", status: 404 })
    if (findingId && !(record.findings || []).some((item) => item.id === findingId)) {
      throw Object.assign(new Error("finding not found in this audit"), { code: "NOT_FOUND", status: 404 })
    }
    const previous = record.decisions && typeof record.decisions === "object" ? record.decisions : {}
    const target = findingId || "_audit"
    record.decisions = {
      ...previous,
      [target]: { state, note: String(note).slice(0, 1000), updated_at: new Date().toISOString() },
    }
    record.decision = { state: "reviewed", note: "逐条结论已保存。", updated_at: new Date().toISOString() }
    this.pending = this.pending.then(() => this.#flush(), () => this.#flush())
    await this.pending
    return JSON.parse(JSON.stringify(record))
  }

  list(projectId = "") {
    const key = String(projectId || "_unattached").slice(0, 120)
    return JSON.parse(JSON.stringify(this.state.audits[key] || []))
  }

  static fingerprint(stage, text) {
    return createHash("sha256").update(`${stage}\n${String(textOf(text)).slice(0, MAX_AUDIT_TEXT)}`).digest("hex")
  }
}
