/**
 * Narrative Design Agent.
 *
 * This module sits between the story synopsis and the screenwriter. It turns a
 * genre + story into a concrete narrative strategy: structure, information
 * release, emotional curve, conflict design, pacing, twists, suspense and
 * per-episode hooks. The screenwriter receives the resulting design as a hard
 * upstream contract instead of inventing a new structure on every run.
 */

/** The six layers the design agent must cover. */
export const NARRATIVE_LAYERS = [
  ["story_structure", "故事结构", "顺叙、倒叙、插叙、双线、环形、多时空"],
  ["information", "信息呈现", "悬念、信息差、误导、反转、揭秘、限知/全知、多视角、留白、延迟揭示"],
  ["emotion", "情绪推进", "压抑、爆发、先抑后扬、先扬后抑、递进、反差、共情、虐心、爽感、治愈"],
  ["relationship", "人物关系", "对抗、利益、价值观、身份错位/反差、三角、关系反转、权力反转、误会、道德困境、博弈、群体对立"],
  ["pacing", "节奏与时间", "快速切入、冷开场、时间压缩/跳跃、倒计时、限时任务、连续升级、多重危机、高密度、断点、卡点、交替剪辑"],
  ["special", "特殊创意", "重生、穿越、系统、无限流、契约、复仇、寻亲、伪装、寄生、预言、命运选择、无限循环"],
]

/**
 * Genre -> preferred narrative strategy + techniques.
 * These are recommendations, not hard restrictions; a project may combine
 * several genre labels.
 */
export const GENRE_MATRIX = {
  "都市逆袭": {
    strategy: ["压制后反击", "身份隐藏", "观众期待兑现"],
    techniques: ["先抑后扬", "身份反差", "信息差", "连续反转", "爽感兑现"],
  },
  "豪门恩怨": {
    strategy: ["身份与利益博弈", "秘密分层揭露"],
    techniques: ["身份错位", "多线叙事", "秘密揭露", "权力反转", "关系反转"],
  },
  "甜宠爱情": {
    strategy: ["关系递进", "误会消除"],
    techniques: ["双线叙事", "误会冲突", "情绪递进", "关系反转", "甜蜜兑现"],
  },
  "虐恋情感": {
    strategy: ["情感落差", "延迟揭示"],
    techniques: ["先扬后抑", "延迟揭示", "倒叙", "情绪爆发", "遗憾叙事"],
  },
  "悬疑推理": {
    strategy: ["信息控制", "逐步揭秘", "多重误导"],
    techniques: ["限知叙事", "信息差", "误导叙事", "多视角叙事", "反转叙事"],
    subgenres: {
      "本格推理": ["线索铺设", "逻辑推演", "真相揭示"],
      "心理悬疑": ["限知叙事", "主观视角", "认知误导"],
      "犯罪悬疑": ["双线叙事", "追踪调查", "层层揭秘"],
      "密室悬疑": ["封闭空间", "时间限制", "线索拼图"],
      "身份悬疑": ["身份错位", "信息差", "身份反转"],
      "复仇悬疑": ["倒叙", "秘密揭露", "动机反转"],
    },
  },
  "惊悚恐怖": {
    strategy: ["未知威胁", "封闭空间"],
    techniques: ["悬念叙事", "延迟揭示", "限知叙事", "多重危机", "冷开场"],
  },
  "复仇爽剧": {
    strategy: ["目标驱动", "隐忍爆发"],
    techniques: ["倒叙", "隐忍爆发", "身份隐藏", "连续打脸", "爽感兑现"],
  },
  "古装权谋": {
    strategy: ["利益博弈", "局中局"],
    techniques: ["多线叙事", "计谋反转", "信息差", "人物对抗", "权力反转"],
  },
  "重生穿越": {
    strategy: ["命运改变", "先知信息差"],
    techniques: ["重生叙事", "时间对照", "先知信息差", "命运反转", "复仇兑现"],
  },
  "玄幻修仙": {
    strategy: ["能力成长", "阶段跃迁"],
    techniques: ["阶段递进", "任务驱动", "等级跃迁", "危机升级", "爽感兑现"],
  },
  "家庭伦理": {
    strategy: ["人物关系冲突", "价值观碰撞"],
    techniques: ["多视角叙事", "误会冲突", "秘密揭露", "道德困境", "情感和解"],
  },
  "职场商战": {
    strategy: ["利益竞争", "局中局"],
    techniques: ["双线叙事", "人性博弈", "局中局", "权力反转", "逆转兑现"],
  },
  "喜剧搞笑": {
    strategy: ["认知错位", "意外收尾"],
    techniques: ["误会", "反差", "重复递进", "意外反转", "情境反差"],
  },
  "军事战争": {
    strategy: ["生存与使命", "限时任务"],
    techniques: ["多线叙事", "限时叙事", "牺牲叙事", "命运选择", "连续升级"],
  },
  "乡村现实": {
    strategy: ["人物命运", "群像成长"],
    techniques: ["群像叙事", "成长叙事", "冲突递进", "情感共鸣", "留白叙事"],
  },
  "科幻末世": {
    strategy: ["生存与未知", "世界观揭秘"],
    techniques: ["悬念叙事", "倒计时叙事", "世界观揭秘", "多线叙事", "多重危机"],
  },
}

const ALIASES = {
  "都市": "都市逆袭",
  "逆袭": "都市逆袭",
  "豪门": "豪门恩怨",
  "爱情": "甜宠爱情",
  "甜宠": "甜宠爱情",
  "虐恋": "虐恋情感",
  "悬疑": "悬疑推理",
  "推理": "悬疑推理",
  "恐怖": "惊悚恐怖",
  "惊悚": "惊悚恐怖",
  "复仇": "复仇爽剧",
  "古装": "古装权谋",
  "权谋": "古装权谋",
  "重生": "重生穿越",
  "穿越": "重生穿越",
  "玄幻": "玄幻修仙",
  "修仙": "玄幻修仙",
  "家庭": "家庭伦理",
  "伦理": "家庭伦理",
  "职场": "职场商战",
  "商战": "职场商战",
  "喜剧": "喜剧搞笑",
  "搞笑": "喜剧搞笑",
  "军事": "军事战争",
  "战争": "军事战争",
  "乡村": "乡村现实",
  "现实": "乡村现实",
  "科幻": "科幻末世",
  "末世": "科幻末世",
}

export function resolveGenre(value) {
  const text = String(value || "").trim()
  if (!text) return { genre: "都市逆袭", entry: GENRE_MATRIX["都市逆袭"], matched: false }
  if (GENRE_MATRIX[text]) return { genre: text, entry: GENRE_MATRIX[text], matched: true }
  for (const [alias, genre] of Object.entries(ALIASES)) {
    if (text.includes(alias)) return { genre, entry: GENRE_MATRIX[genre], matched: true }
  }
  return { genre: "都市逆袭", entry: GENRE_MATRIX["都市逆袭"], matched: false }
}

export function narrativeKnowledge(genre) {
  const resolved = resolveGenre(genre)
  const subgenres = resolved.entry.subgenres || {}
  return {
    genre: resolved.genre,
    matched: resolved.matched,
    strategy: resolved.entry.strategy,
    techniques: resolved.entry.techniques,
    subgenres: Object.entries(subgenres).map(([name, techniques]) => ({ name, techniques })),
  }
}

const NARRATIVE_SYSTEM = `你是短剧叙事设计总监。你的任务不是写剧本，而是在剧本之前确定“怎么讲这个故事”。
你必须先识别题材/子题材，再选择叙事策略和叙事手法，最后输出可直接交给首席编剧执行的结构方案。

叙事手法分六层：
${NARRATIVE_LAYERS.map(([key, name, examples]) => `- ${name}（${key}）：${examples}`).join("\n")}

硬性规则：
1. 叙事设计必须服务故事事实，不能改动故事梗概里的人物、事件、结局。
2. 题材只决定优先策略，不是限制；故事内容决定最终手法组合。
3. 短剧必须在前 3 秒建立观看理由，每集有相对完整的冲突推进，结尾有钩子。
4. 不能所有题材都套同一种爽剧模板；要从题材矩阵出发，结合故事做选择。
5. 反转必须有铺垫并在之后产生新后果；悬念必须有信息控制，不是单纯藏答案。
6. 输出只返回 JSON，不要 Markdown，不要解释。

输出 JSON 字段：
{
  "genre": "主题材",
  "sub_genre": "子题材；没有就写主题材",
  "narrative_structure": "整体结构，例如：倒叙框架 + 双线交汇 + 环形收尾",
  "narrative_strategy": ["压制后反击", "身份隐藏"],
  "narrative_techniques": ["先抑后扬", "信息差", "连续反转"],
  "information_strategy": ["观众知道身份，角色不知道", "关键证据延迟到第3集"],
  "emotional_strategy": ["先压抑", "中段爆发", "结尾兑现"],
  "conflict_strategy": ["赵明夺箱", "沈聿用规则反制"],
  "pacing_strategy": ["冷开场", "每集一个升级", "卡点收尾"],
  "twist_strategy": ["第1集三块钱反杀", "第3集琴箱归属反转"],
  "suspense_strategy": ["箱底刻字", "沈聿为什么懂琴"],
  "episode_hooks": [{"episode": 1, "hook": "具体结尾钩子"}],
  "audience_expectation": "观众被承诺什么，何时兑现",
  "structure_outline": [{"act": "第一幕", "purpose": "建立压制", "beats": ["..."]}],
  "episode_outline": [{"episode": 1, "conflict": "...", "turn": "...", "hook": "..."}],
  "relationship_arc": [{"characters": "顾言/沈聿", "from": "...", "to": "..."}]
}`

function asList(value, limit = 12) {
  if (Array.isArray(value)) return value.map((item) => String(item).trim()).filter(Boolean).slice(0, limit)
  if (typeof value === "string" && value.trim()) return [value.trim()]
  return []
}

function asObjects(value, keys, limit = 20) {
  if (!Array.isArray(value)) return []
  return value.slice(0, limit).map((item) => {
    const source = item && typeof item === "object" ? item : { text: String(item ?? "") }
    const result = {}
    for (const key of keys) {
      const raw = source[key] ?? source[key.replace(/_/g, "")] ?? ""
      result[key] = Array.isArray(raw) ? raw.map(String) : String(raw ?? "")
    }
    return result
  }).filter((item) => Object.values(item).some((value) => Array.isArray(value) ? value.length : value.trim()))
}

export function normalizeNarrative(payload, fallback = {}) {
  const source = payload && typeof payload === "object" ? payload : {}
  const genre = String(source.genre || fallback.genre || "都市逆袭").trim()
  const knowledge = narrativeKnowledge(genre)
  return {
    genre,
    sub_genre: String(source.sub_genre || knowledge.genre).trim(),
    narrative_structure: String(source.narrative_structure || "顺叙 + 单集卡点 + 结尾留钩").trim(),
    narrative_strategy: asList(source.narrative_strategy).length ? asList(source.narrative_strategy) : knowledge.strategy,
    narrative_techniques: asList(source.narrative_techniques).length ? asList(source.narrative_techniques) : knowledge.techniques,
    information_strategy: asList(source.information_strategy),
    emotional_strategy: asList(source.emotional_strategy),
    conflict_strategy: asList(source.conflict_strategy),
    pacing_strategy: asList(source.pacing_strategy),
    twist_strategy: asList(source.twist_strategy),
    suspense_strategy: asList(source.suspense_strategy),
    episode_hooks: asObjects(source.episode_hooks, ["episode", "hook"], 40),
    audience_expectation: String(source.audience_expectation || "").trim(),
    structure_outline: asObjects(source.structure_outline, ["act", "purpose", "beats"], 12),
    episode_outline: asObjects(source.episode_outline, ["episode", "conflict", "turn", "hook"], 40),
    relationship_arc: asObjects(source.relationship_arc, ["characters", "from", "to"], 20),
    generated_at: new Date().toISOString(),
  }
}

export function buildNarrativePrompt({ title, synopsis, genre, episodeCount, duration, requirement }) {
  const knowledge = narrativeKnowledge(genre)
  const matrix = knowledge.subgenres.length
    ? `\n子题材优先手法：\n${knowledge.subgenres.map((item) => `- ${item.name}：${item.techniques.join("、")}`).join("\n")}`
    : ""
  return `请为下面的短剧设计叙事方案。

【标题】${title || "未命名"}
【题材】${genre || "未指定"}
【系统推荐策略】${knowledge.strategy.join("、")}
【系统推荐手法】${knowledge.techniques.join("、")}${matrix}
【集数】${episodeCount || 1}
【单集时长】${duration || "90-120 秒"}
【额外要求】${requirement || "无"}

【故事梗概（事实基线，不能改）】
${synopsis}

请先判断主题材和子题材，再决定叙事结构、信息释放、情绪推进、冲突、节奏、反转、悬念和每集钩子。`
}

/** Run one narrative-design call. */
export async function designNarrative(bridge, request = {}) {
  const synopsis = String(request.synopsis ?? "").trim()
  if (!synopsis) throw new Error("故事梗概为空，无法做叙事设计")
  const selection = request.model || bridge.current()
  if (!selection) throw new Error("没有可用的叙事设计模型")
  const resolved = resolveGenre(request.genre)
  const prompt = buildNarrativePrompt({
    title: request.title,
    synopsis,
    genre: resolved.genre,
    episodeCount: request.episodeCount,
    duration: request.duration,
    requirement: request.requirement,
  })
  const payload = await bridge.completeJson({
    selection,
    system: NARRATIVE_SYSTEM,
    prompt,
    maxTokens: 12000,
    label: "叙事设计",
  })
  return normalizeNarrative(payload, { genre: resolved.genre })
}

export function narrativeBrief(narrative) {
  if (!narrative || typeof narrative !== "object") return ""
  const lines = [
    `结构：${narrative.narrative_structure || ""}`,
    `策略：${(narrative.narrative_strategy || []).join("、")}`,
    `手法：${(narrative.narrative_techniques || []).join("、")}`,
    `信息：${(narrative.information_strategy || []).join("；")}`,
    `情绪：${(narrative.emotional_strategy || []).join("；")}`,
    `冲突：${(narrative.conflict_strategy || []).join("；")}`,
    `节奏：${(narrative.pacing_strategy || []).join("；")}`,
    `反转：${(narrative.twist_strategy || []).join("；")}`,
    `悬念：${(narrative.suspense_strategy || []).join("；")}`,
  ]
  const hooks = (narrative.episode_hooks || []).map((item) => `第${item.episode}集：${item.hook}`)
  if (hooks.length) lines.push(`每集钩子：${hooks.join(" / ")}`)
  return lines.filter((line) => !/：$/.test(line)).join("\n")
}
