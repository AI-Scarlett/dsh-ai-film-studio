/**
 * Two-layer character visual identity model:
 *
 * 1. Biological ethnicity / species (`ethnicity`, LOCKED DNA layer):
 *    governs skin tone, facial bone structure (brow ridge, nose bridge,
 *    cheekbones, eye sockets), eye shape/iris, and natural hair color/texture.
 * 2. Cultural / era attire system (`cultural_style`, EDITABLE costume layer):
 *    governs garment cut, fabrics, patterns, headwear/accessories, and posture.
 *
 * Separating these two layers prevents AI image/video models from triggering
 * cultural stereotypes (e.g. dressing every Arab character in desert robes or
 * defaulting English-prompted characters to Caucasian faces).
 */

export const ETHNICITY_PRESETS = [
  {
    id: "east_asian",
    zh: "东亚裔 / 黄种人",
    en: "East Asian",
    anchors: "黄皮肤基调、柔和颧骨与平直眉弓、黑直发或深棕发、深褐瞳色",
  },
  {
    id: "caucasian",
    zh: "欧美高加索 / 白种人",
    en: "Caucasian / White",
    anchors: "浅白或浅麦肤色、高眉弓深眼窝、高挺窄鼻梁、浅色或深棕自然发质",
  },
  {
    id: "middle_eastern",
    zh: "中东 / 阿拉伯裔",
    en: "Middle Eastern / Arab",
    anchors: "小麦色皮肤、深邃眼窝与浓眉、高鼻梁、深褐瞳色、浓密黑发/胡须",
  },
  {
    id: "african",
    zh: "非洲裔 / 黑种人",
    en: "African / Black",
    anchors: "深棕至黑褐肤色、宽鼻翼与饱满唇型、深邃眼眸、紧致自然卷发",
  },
  {
    id: "south_asian",
    zh: "南亚裔",
    en: "South Asian",
    anchors: "暖棕至深麦肤色、深邃大眼配浓密睫毛、高鼻梁、乌黑微卷发",
  },
  {
    id: "latino",
    zh: "拉美混血",
    en: "Latino / Hispanic",
    anchors: "暖橄榄或小麦肤色、立体眉眼轮廓、深褐瞳色、深棕微卷发",
  },
  {
    id: "southeast_asian",
    zh: "东南亚裔",
    en: "Southeast Asian",
    anchors: "暖黄至浅棕肤色、柔和鼻翼、深邃双眼皮、乌黑直发或微卷发",
  },
  {
    id: "human",
    zh: "人类（架空）",
    en: "Human",
    anchors: "常规人类骨骼比例与自然肤质",
  },
  {
    id: "elf",
    zh: "精灵",
    en: "Elf",
    anchors: "修长尖耳、立体清冷骨相、银白或金色长发、透亮肤质",
  },
  {
    id: "dwarf",
    zh: "矮人",
    en: "Dwarf",
    anchors: "矮壮宽厚身形、粗犷眉骨与宽鼻梁、浓密编辫胡须",
  },
  {
    id: "orc",
    zh: "兽人",
    en: "Orc",
    anchors: "高大粗犷肌肉身形、青灰或暗绿肤色、突出下颌犬齿、深眼窝",
  },
  {
    id: "cyborg",
    zh: "仿生人 / 机械改造人",
    en: "Cyborg / Android",
    anchors: "人类面孔基底配精密金属接缝、义体关节或光学虹膜微光",
  },
]

export const CULTURAL_STYLE_PRESETS = [
  {
    id: "modern_urban",
    zh: "现代都市商务",
    en: "Modern urban business",
    attire: "剪裁利落的西装、风衣、衬衫、极简腕表或通勤配饰",
  },
  {
    id: "modern_casual",
    zh: "现代街头休闲",
    en: "Modern casual streetwear",
    attire: "夹克、卫衣、牛仔、运动鞋等当代日常便装",
  },
  {
    id: "chinese_ancient",
    zh: "中式古装（汉服/唐宋/仙侠）",
    en: "Traditional Chinese historical attire",
    attire: "交领或圆领袍、束发玉簪、广袖织锦或粗麻布衣",
  },
  {
    id: "republic_era",
    zh: "民国复古 / 老上海",
    en: "Republic-era vintage",
    attire: "双排扣呢大衣、中山装、旗袍盘扣、礼帽怀表",
  },
  {
    id: "western_victorian",
    zh: "维多利亚 / 欧式古典礼服",
    en: "Victorian / Classical European attire",
    attire: "立领马甲、燕尾服、束腰礼裙、礼帽与复古配饰",
  },
  {
    id: "middle_eastern_trad",
    zh: "中东传统服饰",
    en: "Traditional Middle Eastern attire",
    attire: "亚麻坎杜拉长袍（Thawb）、格纹或素色头巾（Keffiyeh）、刺绣长袍",
  },
  {
    id: "cyberpunk_techwear",
    zh: "赛博朋克 / 未来机能风",
    en: "Cyberpunk techwear",
    attire: "拼接机能外套、战术织带、反光饰条、护目镜",
  },
  {
    id: "wasteland",
    zh: "废土 / 末世生存风",
    en: "Post-apocalyptic wasteland",
    attire: "做旧帆布、防风护目镜、拼接皮革护具、磨损装备",
  },
  {
    id: "fantasy_noble",
    zh: "西幻贵族 / 骑士铠甲",
    en: "Fantasy noble / Knight armor",
    attire: "雕花板甲、斗篷披风、宫廷天鹅绒礼服",
  },
]

function cleanText(value) {
  return String(value ?? "").trim()
}

/** Normalize project-level `{ ethnicity, cultural_style }` defaults. */
export function normalizeWorldDefaults(raw) {
  if (!raw || typeof raw !== "object") return { ethnicity: "", cultural_style: "" }
  const source = raw.world_defaults && typeof raw.world_defaults === "object" ? raw.world_defaults : raw
  return {
    ethnicity: cleanText(source.ethnicity ?? source.default_ethnicity ?? source.race),
    cultural_style: cleanText(source.cultural_style ?? source.default_cultural_style ?? source.costume_style),
  }
}

export function hasWorldDefaults(worldDefaults) {
  const normalized = normalizeWorldDefaults(worldDefaults)
  return Boolean(normalized.ethnicity || normalized.cultural_style)
}

/** Resolve one character's effective biological ethnicity and cultural attire style. */
export function resolveCharacterProfile(character, worldDefaults) {
  const defaults = normalizeWorldDefaults(worldDefaults)
  const rawEth = cleanText(
    character?.ethnicity
      ?? character?.race
      ?? character?.species
      ?? character?.visual_dna_locked?.ethnicity,
  )
  const rawCul = cleanText(
    character?.cultural_style
      ?? character?.culturalStyle
      ?? character?.attire_system
      ?? character?.base_reference_sheet_spec?.cultural_style,
  )
  const ethnicity = rawEth || defaults.ethnicity
  const cultural_style = rawCul || defaults.cultural_style
  return {
    ethnicity,
    cultural_style,
    ethnicity_source: rawEth ? "character" : (defaults.ethnicity ? "project_default" : "unset"),
    cultural_style_source: rawCul ? "character" : (defaults.cultural_style ? "project_default" : "unset"),
  }
}

/** Find matching preset visual anchors for an ethnicity label, if any. */
export function ethnicityVisualHint(ethnicity) {
  const text = cleanText(ethnicity).toLowerCase()
  if (!text) return ""
  const preset = ETHNICITY_PRESETS.find((item) => (
    item.id === text
    || item.zh.toLowerCase() === text
    || item.en.toLowerCase() === text
    || text.includes(item.en.toLowerCase())
    || item.zh.split("/").some((part) => {
      const token = part.trim().replace(/[（(].*?[）)]/g, "").replace(/[裔人]$/u, "").trim().toLowerCase()
      return token.length >= 2 && text.includes(token)
    })
  ))
  return preset ? preset.anchors : ""
}

/** Find matching preset attire guidance for a cultural style label, if any. */
export function culturalStyleAttireHint(culturalStyle) {
  const text = cleanText(culturalStyle).toLowerCase()
  if (!text) return ""
  const preset = CULTURAL_STYLE_PRESETS.find((item) => (
    item.id === text
    || item.zh.toLowerCase() === text
    || item.en.toLowerCase() === text
    || text.includes(item.en.toLowerCase())
    || item.zh.split("/").some((part) => {
      const token = part.trim().replace(/[（(].*?[）)]/g, "").trim().toLowerCase()
      return token.length >= 2 && text.includes(token)
    })
  ))
  return preset ? preset.attire : ""
}

/** Format project-level defaults for LLM prompt injection. */
export function formatWorldDefaultsBrief(worldDefaults) {
  const defaults = normalizeWorldDefaults(worldDefaults)
  if (!defaults.ethnicity && !defaults.cultural_style) return ""
  const parts = []
  if (defaults.ethnicity) {
    const hint = ethnicityVisualHint(defaults.ethnicity)
    parts.push(`默认生物族裔/物种：${defaults.ethnicity}${hint ? `（参考骨相/肤色锚点：${hint}）` : ""}`)
  }
  if (defaults.cultural_style) {
    const attireHint = culturalStyleAttireHint(defaults.cultural_style)
    parts.push(`默认地域文化/时代服饰体系：${defaults.cultural_style}${attireHint ? `（参考服饰体系：${attireHint}）` : ""}`)
  }
  return parts.join("；")
}

/** Format one character's profile summary for asset/shot/crew prompts. */
export function formatCharacterProfileLine(character, worldDefaults) {
  const profile = resolveCharacterProfile(character, worldDefaults)
  const parts = []
  if (profile.ethnicity) parts.push(`族裔=${profile.ethnicity}`)
  if (profile.cultural_style) parts.push(`文化服饰=${profile.cultural_style}`)
  return parts.join("｜")
}
