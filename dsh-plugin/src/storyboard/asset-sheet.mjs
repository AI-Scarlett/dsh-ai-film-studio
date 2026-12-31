import {enrichVisual} from './visual-world.mjs'
const sheets = {
  character: {
    views: ['front','side','back'],
    zh: '人物三视图白底，纯白背景（#FFFFFF），全身展示，同一人从左到右正面、正侧面、背面，头脚完整、等高对齐、服饰发型一致，白衣以轮廓光分离',
    en: 'Full-body three-view turnaround on a pure white background (#FFFFFF), same person front, profile and back from left to right, head to toe at equal scale, matching hair and costume, edge lighting for white clothing',
    neg: '其他人物, 多余肢体, 畸形手, 脸型漂移, 裁切脚部, 换装',
    negEn: 'other people, extra limbs, deformed hands, identity drift, cropped feet, costume changes',
  },
  scene: {
    views: ['front','left','right'],
    zh: '纯白底（#FFFFFF）场景三视图，同图水平三格，白色留边，从左到右为正面、左侧、右侧，同一空间均为无人空镜，保持布局、陈设、天气与光源方位一致',
    en: 'Three-view location sheet on a pure white background (#FFFFFF), three panels in one row with white gutters, front, left and right views from left to right of the same unoccupied space, consistent layout, furnishings, weather and light sources',
    neg: '人物, 路人, 人群, 人形剪影, 人物倒影, 人像海报, 空间错位, 陈设漂移',
    negEn: 'people, pedestrians, crowds, human silhouettes, human reflections, portraits, inconsistent layout, displaced furniture',
  },
  prop: {
    views: ['front','side','back'],
    zh: '纯白底（#FFFFFF）单件道具三视图，同图水平三格，从左到右为正面、侧面、背面，每格仅同一物件，完整等比例，结构、材质、磨损位置一致，无人物、无手持',
    en: 'Three-view product sheet on a pure white background (#FFFFFF), three panels in one row, front, side and back views from left to right, one identical isolated object per panel at equal scale, matching structure, material and wear, no people or hands',
    neg: '人物, 人脸, 手指, 手臂, 人体模型, 人物倒影, 展示支架, 额外物件, 结构变形',
    negEn: 'people, faces, hands, arms, mannequins, human reflections, display stands, extra objects, distorted structure',
  },
}

const fiveViews={
  ...sheets.character,
  views:['front','left three-quarter','left profile','right profile','back'],
  zh:'人物五视图白底，纯白背景（#FFFFFF），全身展示，同一人从左到右正面、左前四十五度、左侧面、右侧面、背面，头脚完整、等高对齐、服饰发型一致，白衣以轮廓光分离',
  en:'Full-body five-view turnaround on a pure white background (#FFFFFF), same person front, left three-quarter, left profile, right profile and back from left to right, head to toe at equal scale, matching hair and costume, edge lighting for white clothing',
}

// Strip previous sheet instructions before re-compiling saved prompts. A bare
// 2×2 can also be an actual dimension, so only remove layout expressions.
function stripLegacyLayout(value) {
  return value
    .replace(/纯白底（#FFFFFF）(?:场景|单件道具)四视图，2×2 [^。]*?(?:光源方位一致|无人物、无手持)/gu, '')
    .replace(/Four-view (?:location|product) sheet on a pure white background \(#FFFFFF\), 2x2 [^.]*?(?:weather and light sources|no people or hands)/gi, '')
    .replace(/(?:纯白底)?(?:场景|单件道具)?[四4]视图|\b(?:four|4)[- ]views?\b/gi, '')
    .replace(/2\s*[×x]\s*2\s*(?:排列|布局|白色留边|宫格|grid|layout)|(?:依次为)?正面、(?:左侧、右侧|侧面、背面)、俯视图?/gi, '')
    .replace(/front, (?:left, right|side, back),? and (?:top|overhead) views?\b/gi, '')
}

export function assetSheet(kind, input = {}) {
  const baseSheet = sheets[String(kind).replace(/s$/, '')] || sheets.character
  const character=baseSheet===sheets.character
  const count=input.view_count??input.views?.length
  const five=count!=null?Number(count)===5:/(?:五|5)视图|\bfive[- ]view\b/iu.test([input.prompt,input.prompt_en,input.description].join(' '))
  const rule=character && five?fiveViews:baseSheet
  const custom = [input.negative_constraints || input.negative_prompt, input.negative_prompt_en, input.world_defaults?.forbidden_items].flat().filter(Boolean)
  function negative(english) {
    const base = english ? `${rule.negEn}, text, watermark, logo` : `${rule.neg}, 文字, 水印, 台标`
    const extras = custom.flatMap(s => String(s).split(/[,，、;；]/)).map(s => s.trim()).filter(s => s &&
      /\p{Script=Han}/u.test(s) !== english && !/拼图|分屏|视图|白底|split screen|collage|white background|views?/i.test(s) &&
      (character || !/畸形手|多指|脸崩|磨皮|网红滤镜|分身|deformed hands|extra fingers|distorted face|beauty filter/i.test(s)))
    return [...new Set([...base.split(', '), ...extras])].join(', ')
  }
  function apply(value, english = false) {
    if (!value) return ''
    const spec = english ? rule.en : rule.zh
    let clean = stripLegacyLayout(String(value).replace(spec, ''))
    if(character){
      const other=rule===fiveViews?sheets.character:fiveViews
      clean=clean.replace(english?other.en:other.zh,'')
    }
    const normalized = !character ? clean : clean.replace(/人物[三五35]视图白底|人物白底[三五35]视图|纯白底(?:（#FFFFFF）)?(?:人物)?(?:全身)?[三五35]视图|(?:人物)?[三五35]视图|\b(?:three|five|3|5)[- ]views?\b/giu,'')
    const body = normalized.replace(/单一?角度|单视图|单幅参考图|半身|胸上|(?:中性)?(?:白灰色?|浅灰色?|灰色|棋盘格|中性)(?:无缝)?(?:背景|底)|single[- ]view|one view only|chest-up|(?:on a )?(?:(?:light )?gr[ae]y|neutral|checkerboard)(?: seamless)? background/gi, '').replace(/^[，,。 .；;]+/, '')
    return enrichVisual(spec + (english ? '. ' : '。') + body,kind,input.world_defaults,input,english)
  }
  const fields = { background_mode:'white', views:[...rule.views], negative_prompt:negative(false), negative_prompt_en:negative(true) }
  return {apply, fields, prompts:{...fields, prompt:apply(input.prompt), prompt_en:apply(input.prompt_en,true)}}
}
