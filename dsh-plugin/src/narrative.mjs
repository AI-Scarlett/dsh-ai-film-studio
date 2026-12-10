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

/**
 * Coverage for the genre library shipped with the plugin. The first matrix
 * above follows the generic short-drama taxonomy; this block adds the formats
 * that exist in the product's 23-item genre picker and deepens 家庭伦理/温情.
 * Existing genres are preserved; aliases below map their full picker labels.
 */
Object.assign(GENRE_MATRIX, {
  "家庭伦理": {
    strategy: ["多视角共情", "代际价值冲突", "秘密与边界修复"],
    techniques: ["多视角叙事", "误会冲突", "秘密揭露", "道德困境", "先抑后扬", "情感留白", "关系反转"],
    subgenres: {
      "温情亲情": ["日常细节共情", "小善意", "误会与解释", "有边界的和解"],
      "养老照护": ["照护分工", "老人尊严", "时间压力", "家庭会议"],
      "亲子关系": ["控制与独立", "代际语言差", "迟到的道歉", "选择权归还"],
      "婚姻修复": ["信息差", "责任分配", "信任重建", "不强行大团圆"],
      "婆媳/姻亲": ["边界冲突", "面子与里子", "中间人困境", "价值让步"],
      "遗产/赡养": ["利益冲突", "旧账揭露", "公平与偏爱", "法律与亲情"],
    },
    constraints: [
      "核心不是制造恶人，而是让每个家庭成员都有自己的难处和可理解的动机。",
      "冲突必须落在具体家庭事务：照护、钱、房子、遗产、婚姻边界、子女教育、老人尊严。",
      "每集至少有一次“看见对方的难处”的时刻；不能只靠吵架推进。",
      "秘密可以延迟揭示，但误会不能靠角色集体不说话硬拖超过一集。",
      "反转优先是“理解反转/立场反转”，不是突然加私生子、绝症、失忆。",
      "和解不等于强行大团圆；允许保留边界、遗憾和未解决的问题。",
      "老人、儿童、照护者不能工具化；要写他们的主动选择。",
      "对白生活化、留白，少金句说教；情绪靠动作、停顿、物件承载。",
      "不美化不孝、家暴、重男轻女、操控；不拿疾病/死亡做廉价刺激。",
      "结尾要给一个具体选择或代价，而不是所有人突然想通。",
    ],
    avoid: ["绝症/失忆/车祸三件套", "全员恶人", "长镜头嚎哭", "说教式台词", "强行包饺子大团圆"],
    emotional_curve: ["日常压力", "小冲突", "看见难处", "选择代价", "有边界的和解"],
    relationship_patterns: ["代际照护", "夫妻责任分配", "兄弟姐妹旧账", "姻亲边界", "亲子控制与独立"],
    audience_expectation: "被理解、被看见；在家庭难题里看到自己的处境，而不是被教育。",
    episode_rule: "每集一个具体家庭事件 + 一次关系变化 + 一个未解决的选择/秘密。",
  },
  "青春校园": {
    strategy: ["成长阵痛", "同伴关系", "自我认同"],
    techniques: ["限知叙事", "情绪递进", "误会冲突", "关系反转", "留白叙事", "时间压缩"],
    subgenres: { "治愈日常": ["小事件", "同伴支持", "自我接纳"], "校园暗恋": ["信息差", "错过", "延迟揭示"], "升学压力": ["倒计时", "家庭期待", "选择"] },
  },
  "正能量励志": {
    strategy: ["目标驱动", "手艺/专业成长", "尊严兑现"],
    techniques: ["先抑后扬", "阶段递进", "共情叙事", "细节特写", "延迟回报"],
    subgenres: { "非遗匠人": ["工序", "传承", "时间"], "基层奋斗": ["现实阻力", "互助", "小胜利"], "体育竞技": ["训练蒙太奇", "倒计时", "团队"] },
  },
  "悬疑惊悚": {
    strategy: ["信息控制", "规则压迫", "逐步揭秘"],
    techniques: ["限知叙事", "信息差", "误导叙事", "延迟揭示", "多视角叙事", "反转叙事", "冷开场"],
    subgenres: {
      "本格推理": ["线索铺设", "逻辑推演", "真相揭示"],
      "心理悬疑": ["限知叙事", "主观视角", "认知误导"],
      "犯罪悬疑": ["双线叙事", "追踪调查", "层层揭秘"],
      "密室悬疑": ["封闭空间", "时间限制", "线索拼图"],
      "身份悬疑": ["身份错位", "信息差", "身份反转"],
      "复仇悬疑": ["倒叙", "秘密揭露", "动机反转"],
      "规则怪谈": ["规则展示", "违规则代价", "循环"],
    },
  },
  "恐怖": {
    strategy: ["未知威胁", "封闭空间", "感官压迫"],
    techniques: ["悬念叙事", "延迟揭示", "限知叙事", "冷开场", "留白叙事", "多重危机"],
    subgenres: { "灵异": ["民俗禁忌", "仪式", "不可解释"], "心理恐怖": ["幻觉", "创伤", "不可靠叙述"], "生存恐怖": ["倒计时", "资源耗尽", "空间封锁"] },
  },
  "热血打斗": {
    strategy: ["对抗升级", "力量成长", "目标夺回"],
    techniques: ["连续升级", "多重危机", "限时任务", "先抑后扬", "爽感兑现"],
    subgenres: { "动作对抗": ["一对一", "力量差", "反击"], "竞技": ["赛制", "倒计时", "团队"], "复仇": ["目标", "隐忍", "清算"] },
  },
  "仙侠玄幻": {
    strategy: ["能力成长", "等级跃迁", "宿命选择"],
    techniques: ["阶段递进", "任务驱动", "等级跃迁", "危机升级", "预言叙事", "命运选择"],
    subgenres: { "仙侠": ["师门", "因果", "渡劫"], "玄幻": ["等级", "血脉", "势力"], "志怪": ["规则", "民俗", "报应"] },
  },
  "种草带货": {
    strategy: ["结果前置", "使用证据", "信任建立"],
    techniques: ["结果前置", "对比叙事", "时间压缩", "重复递进", "爽感兑现"],
    subgenres: { "产品叙事": ["痛点", "使用", "效果"], "测评": ["对比", "实验", "结论"], "剧情带货": ["生活场景", "问题", "解决"] },
  },
  "知识科普": {
    strategy: ["问题驱动", "拆解递进", "结论回收"],
    techniques: ["提问叙事", "对比叙事", "案例递进", "留白叙事", "重复强化"],
    subgenres: { "商业拆解": ["现象", "拆解", "结论"], "生活科普": ["误区", "解释", "行动"], "历史人文": ["时间线", "人物", "因果"] },
  },
  "医疗救援": {
    strategy: ["时间压力", "专业抉择", "生命尊严"],
    techniques: ["倒计时叙事", "限时任务", "多重危机", "群像叙事", "情绪递进"],
    subgenres: { "急诊": ["分诊", "抢救", "家属"], "医患": ["信息差", "信任", "选择"], "救援": ["空间", "资源", "牺牲"] },
  },
  "刑侦警匪": {
    strategy: ["信息控制", "追踪调查", "证据揭示"],
    techniques: ["双线叙事", "限知叙事", "误导叙事", "线索递进", "反转叙事"],
    subgenres: { "刑侦": ["案件", "证据", "审讯"], "警匪": ["追捕", "卧底", "身份"], "法医": ["尸检", "细节", "时间线"] },
  },
  "神话民俗": {
    strategy: ["仪式规则", "因果报应", "命运选择"],
    techniques: ["预言叙事", "仪式叙事", "延迟揭示", "多视角叙事", "留白叙事"],
    subgenres: { "神话": ["神性", "试炼", "牺牲"], "民俗": ["禁忌", "仪式", "乡土"], "志怪": ["异闻", "规则", "因果"] },
  },
  "豪门家族": {
    strategy: ["身份与利益博弈", "继承冲突", "秘密分层揭露"],
    techniques: ["多线叙事", "身份错位", "秘密揭露", "权力反转", "关系反转", "人性博弈"],
    subgenres: { "继承": ["遗嘱", "股权", "站队"], "家族恩怨": ["旧账", "血缘", "联姻"], "豪门婚恋": ["契约", "误会", "权力"] },
  },
  "无限流": {
    strategy: ["规则生存", "任务闯关", "人性博弈"],
    techniques: ["规则叙事", "倒计时叙事", "多重危机", "群像叙事", "连续升级", "无限循环"],
    subgenres: { "生存游戏": ["规则", "淘汰", "联盟"], "副本闯关": ["关卡", "线索", "代价"], "循环": ["重复", "变量", "破局"] },
  },
  "战争谍战": {
    strategy: ["生存与使命", "情报博弈", "牺牲选择"],
    techniques: ["多线叙事", "限时叙事", "信息差", "伪装叙事", "牺牲叙事", "命运选择"],
    subgenres: { "战争": ["任务", "阵地", "牺牲"], "谍战": ["卧底", "情报", "反转"], "军事": ["指挥", "团队", "时限"] },
  },
  "都市爱情": {
    strategy: ["关系递进", "现实阻力", "双向成长"],
    techniques: ["双线叙事", "误会冲突", "情绪递进", "关系反转", "延迟揭示", "留白叙事"],
    subgenres: { "甜宠": ["关系升温", "小误会", "兑现"], "虐恋": ["先扬后抑", "错过", "遗憾"], "职场爱情": ["利益冲突", "边界", "选择"] },
  },
})

export const PRODUCT_GENRES = [
  "家庭伦理", "爽文逆袭", "虐恋情深", "青春校园", "正能量励志",
  "悬疑惊悚", "搞笑沙雕", "热血打斗", "种草带货", "知识科普",
  "古装权谋", "仙侠玄幻", "恐怖", "乡村现实", "穿越重生",
  "科幻末世", "职场商战", "战争谍战", "医疗救援", "刑侦警匪",
  "神话民俗", "豪门家族", "无限流",
]

Object.assign(GENRE_MATRIX, {
  "爽文逆袭": {
    strategy: ["压制后反击", "身份隐藏", "观众期待兑现"],
    techniques: ["先抑后扬", "身份反差", "信息差", "连续反转", "爽感兑现"],
    subgenres: { "战神打脸": ["羞辱", "隐忍", "身份揭露", "反制"], "都市逆袭": ["低谷", "机会", "翻盘"], "复仇": ["目标", "布局", "清算"] },
  },
  "虐恋情深": {
    strategy: ["情感落差", "延迟揭示", "关系反转"],
    techniques: ["先扬后抑", "倒叙", "延迟揭示", "误会冲突", "情绪爆发", "遗憾叙事"],
    subgenres: { "现代言情": ["相遇", "误会", "错过", "重逢"], "霸总爱情": ["阶层", "契约", "占有欲", "平等"], "虐恋": ["先甜后虐", "牺牲", "遗憾"] },
  },
  "搞笑沙雕": {
    strategy: ["认知错位", "误会升级", "意外收尾"],
    techniques: ["误会", "反差", "重复递进", "意外反转", "情境反差"],
    subgenres: { "反转喜剧": ["铺垫", "停顿", "反转"], "沙雕日常": ["错位", "夸张", "回收"], "职场喜剧": ["规则", "误会", "打脸"] },
  },
  "穿越重生": {
    strategy: ["命运改变", "时间对照", "先知信息差"],
    techniques: ["重生叙事", "时间对照", "先知信息差", "命运反转", "复仇兑现"],
    subgenres: { "重生": ["前世", "节点", "改命"], "穿越": ["时空", "身份", "适应"], "穿书": ["剧情", "角色", "反套路"] },
  },
})

for (const key of Object.keys(GENRE_MATRIX)) {
  if (!PRODUCT_GENRES.includes(key)) delete GENRE_MATRIX[key]
}

const ALIASES = {
  "家庭伦理": "家庭伦理",
  "温情": "家庭伦理",
  "亲情": "家庭伦理",
  "伦理": "家庭伦理",
  "青春": "青春校园",
  "校园": "青春校园",
  "励志": "正能量励志",
  "非遗": "正能量励志",
  "匠人": "正能量励志",
  "悬疑惊悚": "悬疑惊悚",
  "规则怪谈": "悬疑惊悚",
  "悬疑": "悬疑惊悚",
  "推理": "悬疑惊悚",
  "恐怖": "恐怖",
  "灵异": "恐怖",
  "惊悚": "悬疑惊悚",
  "热血": "热血打斗",
  "打斗": "热血打斗",
  "动作": "热血打斗",
  "种草": "种草带货",
  "带货": "种草带货",
  "产品": "种草带货",
  "知识": "知识科普",
  "科普": "知识科普",
  "拆解": "知识科普",
  "仙侠": "仙侠玄幻",
  "玄幻": "仙侠玄幻",
  "修仙": "仙侠玄幻",
  "古装": "古装权谋",
  "权谋": "古装权谋",
  "宫斗": "古装权谋",
  "豪门": "豪门家族",
  "家族": "豪门家族",
  "继承": "豪门家族",
  "都市": "爽文逆袭",
  "逆袭": "爽文逆袭",
  "爽文": "爽文逆袭",
  "爱情": "虐恋情深",
  "甜宠": "虐恋情深",
  "虐恋": "虐恋情深",
  "现代言情": "虐恋情深",
  "复仇": "爽文逆袭",
  "重生": "穿越重生",
  "穿越": "穿越重生",
  "职场": "职场商战",
  "商战": "职场商战",
  "喜剧": "搞笑沙雕",
  "搞笑": "搞笑沙雕",
  "军事": "战争谍战",
  "战争": "战争谍战",
  "谍战": "战争谍战",
  "医疗": "医疗救援",
  "医患": "医疗救援",
  "救援": "医疗救援",
  "刑侦": "刑侦警匪",
  "警匪": "刑侦警匪",
  "神话": "神话民俗",
  "民俗": "神话民俗",
  "志怪": "神话民俗",
  "无限流": "无限流",
  "生存": "无限流",
  "乡村": "乡村现实",
  "现实": "乡村现实",
  "科幻": "科幻末世",
  "末世": "科幻末世",
}

export function resolveGenre(value) {
  const text = String(value || "").trim()
  if (!text) return { genre: "爽文逆袭", entry: GENRE_MATRIX["爽文逆袭"], matched: false }
  if (GENRE_MATRIX[text]) return { genre: text, entry: GENRE_MATRIX[text], matched: true }
  for (const [alias, genre] of Object.entries(ALIASES)) {
    if (text.includes(alias)) return { genre, entry: GENRE_MATRIX[genre], matched: true }
  }
  return { genre: text, entry: { strategy: ["通用短剧结构"], techniques: ["冲突推进", "情绪曲线"], subgenres: {} }, matched: false, unmatched: true }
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
    constraints: resolved.entry.constraints || [],
    avoid: resolved.entry.avoid || [],
    emotional_curve: resolved.entry.emotional_curve || [],
    relationship_patterns: resolved.entry.relationship_patterns || [],
    audience_expectation: resolved.entry.audience_expectation || "",
    episode_rule: resolved.entry.episode_rule || "",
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
6. 输出格式铁律：只输出一个合法、完整闭合的 JSON 对象。第一个字符必须是 {，最后一个字符必须是 }。严禁输出 Markdown 标题（###）、列表、代码块围栏（\`\`\`）、开场白、说明或总结。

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
  "constraints": ["本题材必须做到的硬约束"],
  "avoid": ["本题材必须避免的写法"],
  "emotional_curve": ["日常压力", "小冲突", "看见难处", "选择代价", "有边界的和解"],
  "relationship_patterns": ["代际照护", "夫妻责任分配"],
  "episode_rule": "每集必须完成的关系变化和钩子",
  "structure_outline": [{"act": "第一幕", "purpose": "建立压制", "beats": ["..."]}],
  "episode_outline": [{"episode": 1, "conflict": "...", "turn": "...", "hook": "..."}],
  "relationship_arc": [{"characters": "顾言/沈聿", "from": "...", "to": "..."}]
}

再次提醒：不要写 Markdown 分析报告，只返回单个合法 JSON 对象。`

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
  const knowledge = narrativeKnowledge(source.genre || fallback.genre || "爽文逆袭")
  const genre = knowledge.genre
  return {
    genre,
    genre_source: knowledge.matched ? "matched" : (knowledge.genre ? "unmatched_generic" : "missing"),
    field_sources: {
      narrative_strategy: asList(source.narrative_strategy).length ? "model" : "matrix_default",
      narrative_techniques: asList(source.narrative_techniques).length ? "model" : "matrix_default",
    },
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
    audience_expectation: String(source.audience_expectation || knowledge.audience_expectation || "").trim(),
    constraints: asList(source.constraints).length ? asList(source.constraints) : knowledge.constraints,
    avoid: asList(source.avoid).length ? asList(source.avoid) : knowledge.avoid,
    emotional_curve: asList(source.emotional_curve).length ? asList(source.emotional_curve) : knowledge.emotional_curve,
    relationship_patterns: asList(source.relationship_patterns).length ? asList(source.relationship_patterns) : knowledge.relationship_patterns,
    episode_rule: String(source.episode_rule || knowledge.episode_rule || "").trim(),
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
  const constraints = knowledge.constraints.length
    ? `\n【本题材硬约束】\n${knowledge.constraints.map((item) => `- ${item}`).join("\n")}`
    : ""
  const avoid = knowledge.avoid.length
    ? `\n【必须避免】\n${knowledge.avoid.map((item) => `- ${item}`).join("\n")}`
    : ""
  return `请为下面的短剧设计叙事方案。

【标题】${title || "未命名"}
【题材】${genre || "未指定"}
【系统推荐策略】${knowledge.strategy.join("、")}
【系统推荐手法】${knowledge.techniques.join("、")}${matrix}${constraints}${avoid}
【集数】${episodeCount || 1}
【单集时长】${duration || "90-120 秒"}
【额外要求】${requirement || "无"}

【故事梗概（事实基线，不能改）】
${synopsis}

【严格输出格式】
请先判断主题材和子题材，再决定叙事结构、信息释放、情绪推进、冲突、节奏、反转、悬念和每集钩子。
但最终回复**只输出一个合法 JSON 对象**（以 { 开头、以 } 结尾），严禁输出 Markdown 标题（###）、解释、开场白或代码块以外的任何文字。`
}

function cleanMdText(text) {
  return String(text ?? "")
    .replace(/\*\*/g, "")
    .replace(/__/g, "")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/^\s*(?:[-*+•]|\d+[.)、])\s*/, "")
    .trim()
}

function splitInlineItems(text) {
  return cleanMdText(text)
    .split(/[、，,;；]+/)
    .map((item) => item.trim())
    .filter(Boolean)
}

const MD_SECTION_RULES = [
  ["genre", /^(?:主题材|题材类型|核心题材)$/],
  ["sub_genre", /^子题材$/],
  ["narrative_structure", /^(?:叙事结构|整体结构|结构框架)$/],
  ["narrative_strategy", /^(?:叙事策略|核心策略)$/],
  ["narrative_techniques", /^(?:叙事手法|核心手法|叙事技巧)$/],
  ["information_strategy", /^(?:信息策略|信息释放|信息控制|信息差策略)$/],
  ["emotional_strategy", /^(?:情绪策略|情绪推进|情绪节奏)$/],
  ["conflict_strategy", /^(?:冲突策略|戏剧冲突|冲突设计)$/],
  ["pacing_strategy", /^(?:节奏策略|节奏控制|推进节奏)$/],
  ["twist_strategy", /^(?:反转策略|反转设计|核心反转)$/],
  ["suspense_strategy", /^(?:悬念策略|悬念设置|核心悬念)$/],
  ["episode_hooks", /^(?:每集钩子|分集钩子|结尾钩子|钩子设计)$/],
  ["audience_expectation", /^(?:观众期待|爽点兑现|观众预期)$/],
  ["constraints", /^(?:题材硬约束|硬约束|必须做到)$/],
  ["avoid", /^(?:必须避免|避坑|禁忌)$/],
  ["emotional_curve", /^(?:情绪曲线)$/],
  ["relationship_patterns", /^(?:关系模式)$/],
  ["episode_rule", /^(?:单集规则|单集要求)$/],
]

function matchMdKey(label) {
  const normalized = cleanMdText(label).replace(/[：:（）()\s]/g, "")
  for (const [key, pattern] of MD_SECTION_RULES) {
    if (pattern.test(normalized)) return key
  }
  if (/主题材/.test(normalized)) return "genre"
  if (/子题材/.test(normalized)) return "sub_genre"
  if (/叙事结构|整体结构/.test(normalized)) return "narrative_structure"
  if (/叙事策略|叙事定调|叙事基调/.test(normalized)) return "narrative_strategy"
  if (/叙事手法/.test(normalized)) return "narrative_techniques"
  if (/信息释放|信息策略|信息控制/.test(normalized)) return "information_strategy"
  if (/情绪曲线/.test(normalized)) return "emotional_curve"
  if (/情绪/.test(normalized) && /策略|推进|设计/.test(normalized)) return "emotional_strategy"
  if (/冲突/.test(normalized) && /策略|设计|推进/.test(normalized)) return "conflict_strategy"
  if (/节奏/.test(normalized) && /策略|控制|推进/.test(normalized)) return "pacing_strategy"
  if (/反转/.test(normalized) && /策略|设计/.test(normalized)) return "twist_strategy"
  if (/悬念/.test(normalized) && /策略|设置|设计/.test(normalized)) return "suspense_strategy"
  if (/每集钩子|分集钩子|钩子/.test(normalized)) return "episode_hooks"
  if (/观众期待|预期|核心立意/.test(normalized)) return "audience_expectation"
  if (/硬约束/.test(normalized)) return "constraints"
  if (/必须避免/.test(normalized)) return "avoid"
  if (/关系模式/.test(normalized)) return "relationship_patterns"
  if (/单集规则/.test(normalized)) return "episode_rule"
  return null
}

/**
 * Last-resort extractor when a stubborn model refuses JSON even after conversion
 * retry and responds with a structured Markdown narrative proposal. Returns
 * `null` if the text does not actually look like a narrative design plan.
 */
export function parseNarrativeMarkdownFallback(raw, fallback = {}) {
  const text = String(raw ?? "").trim()
  if (text.length < 60) return null
  const markerHits = [
    /主题材|题材判定|题材定位|核心题材/,
    /子题材/,
    /叙事结构|整体结构/,
    /叙事策略|核心策略|叙事定调/,
    /叙事手法/,
    /信息释放|信息策略|信息控制/,
    /情绪策略|情绪推进|情绪曲线/,
    /冲突策略|戏剧冲突/,
    /节奏策略|节奏控制/,
    /反转策略|反转设计/,
    /悬念策略|悬念设置/,
    /每集钩子|分集钩子|第\s*\d+\s*集/,
  ].filter((re) => re.test(text)).length
  if (markerHits < 2) return null

  // If a stubborn reply collapsed onto a single line (or inline bullets after a
  // heading), split before Markdown headings and `* **Label：**` bullets so
  // the line-based parser below handles both multi-line and collapsed prose.
  const preparedText = text
    .replace(/\s+(#{1,4}\s+)/g, "\n$1")
    .replace(/\s+([*-]\s+\*\*[^*\n]{1,24}[：:])/g, "\n$1")

  const draft = {
    genre: "",
    sub_genre: "",
    narrative_structure: "",
    narrative_strategy: [],
    narrative_techniques: [],
    information_strategy: [],
    emotional_strategy: [],
    conflict_strategy: [],
    pacing_strategy: [],
    twist_strategy: [],
    suspense_strategy: [],
    episode_hooks: [],
    audience_expectation: "",
    constraints: [],
    avoid: [],
    emotional_curve: [],
    relationship_patterns: [],
    episode_rule: "",
  }
  const arrayKeys = new Set([
    "narrative_strategy",
    "narrative_techniques",
    "information_strategy",
    "emotional_strategy",
    "conflict_strategy",
    "pacing_strategy",
    "twist_strategy",
    "suspense_strategy",
    "constraints",
    "avoid",
    "emotional_curve",
    "relationship_patterns",
  ])

  let activeKey = null
  for (const rawLine of preparedText.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || /^[-*_]{3,}$/.test(line)) continue
    const headingMatch = line.match(/^#{1,4}\s*(.+)$/) || line.match(/^\*\*([^*]{2,40})\*\*$/)
    if (headingMatch) {
      const matched = matchMdKey(headingMatch[1].replace(/^[一二三四五六七八九十\d]+[、.\s]*/, ""))
      activeKey = matched
      continue
    }
    const labelValue = cleanMdText(line).match(/^([^：:]{1,20})[：:]\s*(.*)$/)
    if (labelValue) {
      const epLabel = labelValue[1].trim().match(/^第\s*(\d+)\s*集$/)
      if (epLabel) {
        activeKey = "episode_hooks"
        const value = cleanMdText(labelValue[2])
        if (value) draft.episode_hooks.push({ episode: Number(epLabel[1]), hook: value })
        continue
      }
      const key = matchMdKey(labelValue[1])
      activeKey = key
      if (key) {
        const value = cleanMdText(labelValue[2])
        if (!value) continue
        if (key === "genre") {
          const core = value.split(/[（(×/]/)[0].trim()
          if (core) draft.genre = core
        } else if (key === "sub_genre") {
          draft.sub_genre = value
        } else if (key === "narrative_structure" || key === "audience_expectation" || key === "episode_rule") {
          draft[key] = draft[key] ? `${draft[key]}；${value}` : value
        } else if (key === "episode_hooks") {
          const ep = value.match(/第\s*(\d+)\s*集[：:\s]*(.+)/)
          draft.episode_hooks.push({ episode: ep ? Number(ep[1]) : draft.episode_hooks.length + 1, hook: (ep ? ep[2] : value).trim() })
        } else if (arrayKeys.has(key)) {
          const items = (key === "narrative_strategy" || key === "narrative_techniques" || key === "emotional_curve" || key === "relationship_patterns")
            ? splitInlineItems(value)
            : [value]
          draft[key].push(...items)
        }
        continue
      }
      continue
    }
    if (!activeKey) continue
    const cleaned = cleanMdText(line)
    if (!cleaned) continue
    if (activeKey === "episode_hooks") {
      const ep = cleaned.match(/第\s*(\d+)\s*集[：:\s]*(.+)/)
      draft.episode_hooks.push({ episode: ep ? Number(ep[1]) : draft.episode_hooks.length + 1, hook: (ep ? ep[2] : cleaned).trim() })
    } else if (activeKey === "narrative_structure" || activeKey === "audience_expectation" || activeKey === "episode_rule") {
      draft[activeKey] = draft[activeKey] ? `${draft[activeKey]}；${cleaned}` : cleaned
    } else if (arrayKeys.has(activeKey)) {
      const items = (activeKey === "narrative_strategy" || activeKey === "narrative_techniques" || activeKey === "emotional_curve" || activeKey === "relationship_patterns")
        ? splitInlineItems(cleaned)
        : [cleaned]
      draft[activeKey].push(...items)
    }
  }

  return normalizeNarrative(draft, fallback)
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
  try {
    const payload = await bridge.completeJson({
      selection,
      system: NARRATIVE_SYSTEM,
      prompt,
      signal: request.signal,
      maxTokens: 12000,
      label: "叙事设计",
      retryOnSyntaxError: true,
    })
    return normalizeNarrative(payload, { genre: resolved.genre })
  } catch (error) {
    if (error?.code === "LLM_BAD_JSON") {
      const candidates = [error?.details?.firstRaw, error?.details?.recoveredRaw, error?.details?.raw].filter(Boolean)
      for (const candidate of candidates) {
        const extracted = parseNarrativeMarkdownFallback(candidate, { genre: resolved.genre })
        if (extracted) return extracted
      }
    }
    throw error
  }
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
    `情绪曲线：${(narrative.emotional_curve || []).join(" → ")}`,
    `关系模式：${(narrative.relationship_patterns || []).join("、")}`,
    `题材硬约束：${(narrative.constraints || []).join("；")}`,
    `必须避免：${(narrative.avoid || []).join("；")}`,
  ]
  const hooks = (narrative.episode_hooks || []).map((item) => `第${item.episode}集：${item.hook}`)
  if (hooks.length) lines.push(`每集钩子：${hooks.join(" / ")}`)
  return lines.filter((line) => !/：$/.test(line)).join("\n")
}
