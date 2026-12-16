// Only project facts belong here. Character-specific overrides are resolved separately.
export const WORLD_FIELDS = Object.freeze({
  exact_era: '故事年代', country: '国家', region: '地域与气候', culture: '地域文化', technology: '科技条件',
  costume: '服装体系', architecture: '建筑陈设', transport: '交通', props: '道具工艺', lighting: '实景光源',
  tone_style: '影调风格', forbidden_items: '禁止出现', ethnicity: '默认族裔', cultural_style: '默认文化服饰',
})
const clean = value => typeof value === 'string' ? value.trim() : ''
const terms = value => Array.isArray(value) ? value.map(clean).filter(Boolean).join('、') : clean(value)

/** Merge by field, highest priority first. Do not turn a project's prop inventory into a world rule. */
export function resolveWorldLock(...sources) {
  const lock = { ethnicity:'', cultural_style:'' }
  function add(row) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) return
    const alias = {
      ethnicity: clean(row.default_ethnicity) || clean(row.race),
      cultural_style: clean(row.default_cultural_style) || clean(row.costume_style),
      region: clean(row.region_and_climate), tone_style: clean(row.visual_tone),
      technology: terms(row.era_tech_rules?.allowed_tech),
      forbidden_items: terms(row.forbidden_items) || terms(row.era_tech_rules?.anachronism_blacklist),
      exact_era: Number.isInteger(row.exact_era) ? String(row.exact_era) : '',
    }
    for (const key of Object.keys(WORLD_FIELDS)) {
      const value = clean(row[key]) || alias[key]
      if (!lock[key] && value) lock[key] = value
    }
  }
  for (const src of sources) {
    add(src?.world_defaults)
    add(src)
    add(src?.era_env_lock)
    for (const bible of [src?.bible, src?.story_development?.bible, src?.story_handoff?.bible]) {
      add(bible?.world_defaults)
      add(bible?.era_env_lock)
      add(bible)
    }
    add(src?.meta?.world_defaults)
  }
  return lock
}

// Deliberately conservative cutoffs. Never infer e.g. that all telephones are modern.
const laterItems = [
  [1992, ['智能手机','smartphone']], [1994, ['二维码','QR code']],
  [2000, ['现代智能手机','全面屏智能手机','modern smartphone']],
  [2000, ['扫码支付','手机扫码付款','共享单车扫码']], [2007, ['iPhone']],
  [2010, ['iPad']], [2011, ['微信','WeChat']], [2016, ['抖音']],
]
const negative = /(?:禁止|不得|不能|不许|避免|不要|不含|不带|不见|不允许|不出现|不使用|不用|未见|未出现|没有|并无|不可|排除|杜绝|严禁|禁用|负面|黑名单|消除|去掉|无(?:任何|一部|一个|现代)?(?:[^，。；]{0,15}、)?$|\b(?:no|not|never|without|exclude|avoid|negative prompt)\b)/iu
const excludedKeys = /^(?:negative.*|forbidden.*|world_defaults|era_env_lock|era_tech_rules|constraint.*|.*_errors|.*_audit|.*_findings|.*_blacklist|issues|warnings|review|notices|metadata|meta|source|style_reference)$/iu
function* passages(item, depth=0) {
  if (depth>14 || !item) return
  if (typeof item === 'object') {
    for(const [k,v] of Object.entries(item)) if(!excludedKeys.test(k)) yield* passages(v,depth+1)
  } else if (typeof item==='string') {
    if (/^\s*[\[{]/u.test(item)) {
      try { const parsed=JSON.parse(item); yield* passages(parsed,depth+1); return } catch { /* free-form text */ }
    }
    yield item
  }
}

/** Evidence is always quoted verbatim; negative prompt fields and exclusions are not on-screen facts. */
export function worldConflicts(text, source) {
  const lock=resolveWorldLock(source)
  const banned = new Set((lock.forbidden_items || '').split(/[，,、；;|\n]+/u).map(clean).filter(x=>x && !/^(?:无|无禁忌|未知|待确认|暂无|none)$/iu.test(x)))
  const era=lock.exact_era || ''
  const years=era.match(/(?<!\d)[12]\d{3}(?!\d)/gu) || []
  const exact = years.length===1 && !/架空|穿越|平行|科幻|虚构|未来|待确认|约|年代|alternate|fiction/iu.test(era)
  if (exact) {
    const allowed=(lock.technology || '').toLowerCase()
    for(const [since,items] of laterItems) if (+years[0] < since) {
      for(const item of items) if(!allowed.includes(item.toLowerCase())) banned.add(item)
    }
  }
  if(!banned.size && !exact) return []
  const hits = new Map()
  for(const passage of passages(text)) {
    for (const line of passage.split(/[。！？；;\n]|(?<=\.)\s+/u)) {
      let negativeList=false
      for(const clause of line.split(/[，,]/u)) {
        if (!clause.trim()) continue
        if (negativeList && /但|却|然而|随后|拿出|拿起|出现了|使用|打开|\bbut\b/iu.test(clause)) negativeList=false
        if (negativeList) continue
        const declaration=exact && clause.match(/(?:故事年代|故事发生在|时代背景|年代设定|时代设定|故事时间|故事设定在)\s*[：:为是]?\s*([12]\d{3})年/u)
        if (declaration && declaration[1]!==years[0] && !negative.test(clause.slice(0,declaration.index))) {
          hits.set(declaration[0],{evidence:declaration[0],claim:`年代「${era}」与「${declaration[0]}」冲突`})
        }
        const lower=clause.toLowerCase()
        for (const item of banned) {
          const index=lower.indexOf(item.toLowerCase())
          if(index<0 || hits.has(item)) continue
          const prefix=clause.slice(0,index)
          if (negative.test(prefix.trimEnd()) || /(?:不存在|未出现|尚未发明|还没发明|禁止入镜|不入画|不可见|禁用|还没有|尚未出现)/u.test(clause.slice(index+item.length,index+item.length+15))) continue
          const evidence=clause.slice(index,index+item.length)
          hits.set(item,{evidence,claim:`${era ? `年代「${era}」` : '世界设定'}与「${evidence}」冲突`})
        }
        negativeList=negative.test(clause) || /^\s*无/u.test(clause)
      }
    }
  }
  return [...hits.values()]
}

export function worldIssues(text, lock) {
  return worldConflicts(text,lock).map(row=>row.claim)
}
