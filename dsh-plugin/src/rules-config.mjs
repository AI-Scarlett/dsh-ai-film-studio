/**
 * Shared production rules.
 *
 * Story development, the screenwriter, scoring and the local gate all read
 * dialogue length from here. A genre sets the usual ceiling; 40 characters is
 * the only hard line that fails every genre.
 */

export const GENRE_NARRATIVE_STRATEGIES = Object.freeze([
  {
    id: "urban_romance",
    name: "都市情感",
    pattern: /都市|情感|家庭|家庭伦理|伦理|亲情|现实|温情|生活/u,
    coreFocus: "情感冲突、人物关系、情绪递进与真实生活细节",
    dialogueBudget: { targetTurn: 24, maxExchange: 48, hardTurn: 40 },
    requireGoldenFinger: false,
    laws: [
      "开篇给核心关系危机或情绪反差，禁止无意义风景空镜。",
      "冲突由利益、尊严或情感软肋驱动，不靠降智误会凑戏。",
      "结尾留关系抉择或未揭晓的秘密。",
    ],
  },
  {
    id: "revenge_shuang",
    name: "复仇爽剧",
    pattern: /复仇|爽剧|逆袭|打脸|战神|首富/u,
    coreFocus: "压迫、隐忍、反击、身份反转与即时爽点兑现",
    dialogueBudget: { targetTurn: 18, maxExchange: 36, hardTurn: 32 },
    requireGoldenFinger: true,
    laws: [
      "开篇直接是羞辱、狠话或冲突，禁止铺垫开场。",
      "用隐藏身份、底牌或信息差让反杀成立，金手指必须有代价。",
      "结尾停在反杀将落未落，或更大的危机出现。",
    ],
  },
  {
    id: "suspense_mystery",
    name: "悬疑推理",
    pattern: /悬疑|推理|刑侦|警匪|谍战|犯罪/u,
    coreFocus: "线索铺设、合理误导、信息差控制与真相揭示",
    dialogueBudget: { targetTurn: 28, maxExchange: 56, hardTurn: 40 },
    requireGoldenFinger: false,
    laws: [
      "开篇给异常现场、致命疑点或反常行为。",
      "写清观众、主角和对手各自知道什么。",
      "反转必须能指回前面的台词或可见细节，禁止机械降神。",
    ],
  },
  {
    id: "ceo_romance",
    name: "霸总爱情",
    pattern: /霸总|甜宠|恋爱|豪门|先婚后爱/u,
    coreFocus: "人物吸引、身份差异、关系拉扯与高糖或高虐",
    dialogueBudget: { targetTurn: 20, maxExchange: 40, hardTurn: 35 },
    requireGoldenFinger: false,
    laws: [
      "开篇给身份反差或高张力对峙。",
      "每场推进试探、偏爱或误解，心动写成可见微动作。",
      "结尾停在亲密被打断，或身份秘密濒临暴露。",
    ],
  },
  {
    id: "rebirth_transmigration",
    name: "穿越重生",
    pattern: /穿越|重生|系统|末世|玄幻|修仙/u,
    coreFocus: "前世或异世信息差、身份变化、规则博弈与因果改写",
    dialogueBudget: { targetTurn: 22, maxExchange: 44, hardTurn: 38 },
    requireGoldenFinger: true,
    laws: [
      "开篇给生死节点、身份骤变或规则激活。",
      "先知或系统必须有边界和代价，不能无代价改命。",
      "结尾让原时间线之外出现新变数。",
    ],
  },
  {
    id: "comedy",
    name: "喜剧",
    pattern: /喜剧|搞笑|沙雕|青春|校园|轻喜/u,
    coreFocus: "反差、错位误会、节奏卡点与包袱兑现",
    dialogueBudget: { targetTurn: 14, maxExchange: 28, hardTurn: 26 },
    requireGoldenFinger: false,
    laws: [
      "开篇用反常识行为或尴尬错位破冰。",
      "包袱靠动作反差和停顿，不靠解释笑话。",
      "先建立预期，再打破预期。",
    ],
  },
  {
    id: "historical_intrigue",
    name: "古装权谋",
    pattern: /古装|权谋|宫斗|宅斗|朝堂|历史|商战|法庭|谈判/u,
    coreFocus: "利益博弈、权力关系、信息控制与言外之意",
    dialogueBudget: { targetTurn: 28, maxExchange: 56, hardTurn: 40 },
    requireGoldenFinger: false,
    laws: [
      "开篇切入杀机、失势或当众发难。",
      "每句台词服务于试探、施压或交换，称谓和器物服从年代锁。",
      "结尾揭示表面示弱背后的另一手。",
    ],
  },
  {
    id: "action",
    name: "动作对抗",
    pattern: /动作|打斗|热血|战争|末日/u,
    coreFocus: "对抗升级、空间方向与动作代价",
    dialogueBudget: { targetTurn: 12, maxExchange: 24, hardTurn: 26 },
    requireGoldenFinger: false,
    laws: [
      "开篇给正在发生的对抗，不先讲背景。",
      "台词极短，方向、距离和后果写在动作里。",
      "结尾停在下一击之前。",
    ],
  },
])

const GENERAL_STRATEGY = Object.freeze({
  id: "general_drama",
  name: "通用短剧",
  coreFocus: "清晰目标、强冲突推进、情绪曲线与视觉可执行性",
  dialogueBudget: { targetTurn: 20, maxExchange: 40, hardTurn: 36 },
  requireGoldenFinger: false,
  laws: [
    "开篇切入核心事件或冲突动作，禁止纯环境铺垫。",
    "每场有戏剧目标，删掉不推进人物关系的废戏。",
    "情绪落到动作、表情和道具，结尾留未完成抉择。",
  ],
})

export function resolveGenreStrategy(genreInput = "") {
  const text = String(genreInput || "").trim()
  return GENRE_NARRATIVE_STRATEGIES.find((strategy) => strategy.pattern.test(text)) || {
    ...GENERAL_STRATEGY,
    name: text || GENERAL_STRATEGY.name,
  }
}

/** The only dialogue-length contract shared by story, script and gates. */
export function resolveDialogueBudget(genreInput = "") {
  const strategy = resolveGenreStrategy(genreInput)
  return {
    genre: strategy.name,
    genreId: strategy.id,
    requireGoldenFinger: strategy.requireGoldenFinger,
    ...strategy.dialogueBudget,
  }
}

export const DURATION_POLICIES = Object.freeze({
  "2-3s": { id: "2-3s", min: 2, max: 3, maxActions: 1, promptRule: "2–3 秒只放一个瞬时微动作或表情反应" },
  "3-5s": { id: "3-5s", min: 3, max: 5, maxActions: 2, promptRule: "3–5 秒放一个主动作，或一句短对白加反应" },
  "6-8s": { id: "6-8s", min: 6, max: 8, maxActions: 3, promptRule: "6–8 秒最多三个有因果关系的动作，分成前后两段" },
  "8-10s+": { id: "8-10s+", min: 8, max: 10, maxActions: 3, promptRule: "8–10 秒按三段写动作和运镜变化" },
  auto: { id: "auto", min: 2, max: 15, maxActions: 2, flexible: true, promptRule: "按对白 4.2 字/秒加动作缓冲反推整数秒，超上限拆镜，不删台词" },
})

export function resolveDurationPolicy(budgetKey = "auto", customMaxSec = null) {
  const base = DURATION_POLICIES[budgetKey] || DURATION_POLICIES.auto
  const requested = Number(customMaxSec)
  const max = Number.isInteger(requested) && requested >= base.min ? Math.min(20, requested) : base.max
  return { ...base, max }
}

/** Genre-specific laws. A golden finger is required only for genres that need one. */
export function buildShortDramaLawsText(genreInput = "") {
  const strategy = resolveGenreStrategy(genreInput)
  const { targetTurn, hardTurn } = strategy.dialogueBudget
  const lines = [
    `【题材叙事策略：${strategy.name}】`,
    `核心驱动：${strategy.coreFocus}`,
    ...strategy.laws.map((law, index) => `${index + 1}. ${law}`),
    `${strategy.laws.length + 1}. 对白：本题材常用一句不超过 ${targetTurn} 字，任何题材硬上限 ${hardTurn} 字。只避免复述观众此刻已经看见的内容；电话、黑暗、回忆和未知信息可以讲。`,
  ]
  if (!strategy.requireGoldenFinger) {
    lines.push(`${strategy.laws.length + 2}. 本题材不要求金手指、系统或隐藏身份。不要为了爽感硬加。`)
  }
  return lines.join("\n")
}

export const PHYSICAL_FIELDS = Object.freeze(["force_direction","resistance","object_state_before","object_state_after","movement_distance","body_balance"])
export const HANDOFF_ORDER = Object.freeze(["giver_contact","receiver_contact","shared_hold","giver_release","receiver_hold"])
export function physicalRules() {
  return "复杂受力、开合、交接动作须在对应 action_phases 中填写 "+PHYSICAL_FIELDS.join("、")+" 和 contact_points。递交另写 handoff 对象，含 giver、receiver、giver_contact、receiver_contact（分别写明左右手和接触点）、object_id、final_holder 和按顺序的 interaction_order 数组 "+JSON.stringify(HANDOFF_ORDER)+"。双方接触后共同持有，交出方松手后归接收方。简单动作无需虚构受力信息。"
}
export function narrativePolicy(project = {}) {
  const input = { ...project, ...project.story_development?.input }
  const genre = input.genre_keywords?.join?.(" ") || input.genre || ""
  const platform = input.target_platform || input.platform || "未指定平台"
  const audience = input.target_audience || "一般观众"
  const format = input.content_type || input.format_type || "剧情"
  const seconds = parseFloat(input.duration_per_episode_sec || input.duration || input.target_duration_sec)
  const slow = /纪录|文艺|疗愈|儿童|科普|历史/.test([genre,format,audience].join(" "))
  const mobile = /短剧|短视频|抖音|快手|竖屏/.test([format,platform].join(" "))
  const opening = slow ? "用具体细节建立人物关系或观察视角，允许环境铺垫" : mobile ? "开场优先可见冲突、结果或悬念" : "以人物目标和情境建立观看理由"
  const rhythm = seconds <= 60 ? "聚焦单一事件及落点" : slow ? "随信息和情绪自然推进" : "按因果和时长分配转折，避免机械重复"
  return [genre,format,platform,audience,input.duration || (seconds ? seconds+"秒" : ""),opening,rhythm].filter(Boolean).join("；")
}
