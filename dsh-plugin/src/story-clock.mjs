import {limitedRole} from './story-profiles.mjs'
const fields = {
  characters: new Set(['costume', 'hair', 'weight', 'height', 'build', 'proportions', 'age_look', 'nationality', 'job', 'marks', 'wetness', 'position', 'accessories', 'voice', 'condition']),
  props: new Set(['wetness', 'damage', 'position', 'condition']),
  scenes: new Set(['weather', 'lighting', 'wetness', 'damage', 'condition']),
}

export const clockRule = `时间与连续性：characters 每人写 birth_date（公历 YYYY-MM-DD，非人或不详写“待确认”，不猜生日）；scenes 每处写 hemisphere（north/south/tropical）。
timeline 按叙事顺序列出每一时点 {id,date,scene,characters,props,season,changes}，id 为唯一字符串，date 为实际公历 YYYY-MM-DD，scene 精确引用场景名，characters、props 为在场名称数组，无则 []。同日默认按数组先后；若同日也有倒叙，为当日各项写 order 非负整数，数字越小越早。
周岁由生日自动计算，age_look 仅表示外观年龄。北半球3–5月春季、6–8月夏季、9–11月秋季、12–2月冬季，南半球相反，热带必须明确 season（如雨季或旱季）。
状态按实际时间继承，闪回不得带入未来变化。changes 无变化写 []，有变化按发生顺序列 {kind,name,field,value,en,reason}；仅限当场实体，value 为新的具体状态，en 为英文译文，reason 写明剧情依据，不得擅自重置或改动身份骨相。允许的字段：${Object.entries(fields).map(([kind, keys]) => `${kind}: ${[...keys].join(', ')}`).join('；')}。`

const text = value => typeof value === 'string' ? value.trim() : ''
const concrete = value => value && !/^(?:待确认|待定|不详|未知|未提供|待补充|TBD|unknown|N\/A|[-…]+)$/iu.test(value)
const validDate = value => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false
  const date = new Date(`${value}T00:00:00Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value)
}

function seasonOf(hemisphere, date, stated, fail) {
  if (hemisphere === 'tropical') {
    if (!concrete(stated) || stated === '无') { fail('热带场景需明确填写 season 季节'); return '' }
    return stated
  }
  if (!['north', 'south'].includes(hemisphere)) return ''
  const quarter = Math.floor(Number(date.slice(5, 7)) / 3)
  const season = ['冬季', '春季', '夏季', '秋季'][(quarter + (hemisphere === 'south' ? 2 : 0)) % 4]
  if (stated && stated !== season && stated !== season[0] && stated !== `${season[0]}天`) fail(`季节冲突：${date} 应为${season}，不是${stated}`)
  return season
}

// Only the change ledger is mutable. Its snapshots never alias one another or the input.
function snapshot(entry) {
  return Object.fromEntries([...entry.state].map(([key, change]) => [key, { ...change }]))
}

export function resolveClock(bible) {
  const errors = [], frames = []
  const catalog = { characters: new Map(), props: new Map(), scenes: new Map() }
  function list(value, path) {
    if (Array.isArray(value)) return value
    errors.push(`${path} 必须是数组`)
    return []
  }
  for (const [kind, entries] of Object.entries(catalog)) {
    for (const item of list(bible?.[kind], kind)) {
      const name = text(item?.name)
      if (!name || entries.has(name)) { errors.push(`${kind} 名称缺失或重复：${name}`); continue }
      const entry = { name, state: new Map() }
      if (kind === 'characters' && !limitedRole(item)) {
        const birth = text(item.birth_date)
        if (validDate(birth)) entry.birth = birth
        else if (birth !== '待确认') errors.push(`${name} 的 birth_date 出生日期无效，请用 YYYY-MM-DD 或待确认`)
      } else if (kind === 'scenes') {
        entry.hemisphere = text(item.hemisphere)
        if (!['north', 'south', 'tropical'].includes(entry.hemisphere)) errors.push(`${name} 缺少有效的 hemisphere 半球设定`)
      }
      entries.set(name, entry)
    }
  }

  const timeline = list(bible?.timeline, 'timeline')
  if (!timeline.length) errors.push('timeline 缺少故事时间点')
  const ids = new Set(), events = []
  timeline.forEach((event, index) => {
    const id = text(event?.id), date = text(event?.date)
    if (!id || ids.has(id)) { errors.push(`timeline[${index}] 的 id 缺失或重复：${id}`); return }
    ids.add(id)
    if (!validDate(date)) { errors.push(`${id} 日期无效，应为真实的 YYYY-MM-DD`); return }
    const order = event.order ?? index
    if (!Number.isSafeInteger(order) || order < 0) { errors.push(`${id} 的同日 order 必须为非负整数`); return }
    events.push({ index, id, date, order, event })
  })
  events.sort((a, b) => a.date === b.date ? a.order - b.order || a.index - b.index : a.date < b.date ? -1 : 1)
  for (const { index, id, date, event } of events) {
    const fail = message => errors.push(`${id}：${message}`)
    const scene = text(event.scene), location = catalog.scenes.get(scene)
    if (!location) { fail(`场景未登记：${scene}`); continue }
    const season = seasonOf(location.hemisphere, date, text(event.season), fail)
    const present = { scenes: new Set([scene]), characters: new Set(), props: new Set() }
    for (const kind of ['characters', 'props']) {
      for (const ref of list(event[kind], `${id}.${kind}`)) {
        const name = text(ref), entry = catalog[kind].get(name)
        if (!entry || present[kind].has(name)) { fail(`${kind} 引用未登记或重复：${name}`); continue }
        if (entry.birth && date < entry.birth) { fail(`${name} 尚未出生，早于出生日期 ${entry.birth}`); continue }
        present[kind].add(name)
      }
    }
    for (const change of list(event.changes ?? [], `${id}.changes`)) {
      const kind = text(change?.kind), name = text(change?.name), field = text(change?.field)
      if (!Object.hasOwn(fields, kind) || !fields[kind].has(field)) { fail(`不允许变更 ${kind}.${field}：${name}`); continue }
      if (!present[kind].has(name)) { fail(`变更对象未登记或不在场：${name}`); continue }
      const value = text(change.value), en = text(change.en), reason = text(change.reason)
      if(['weight','height'].includes(field) && (!/^\d+(?:\.\d+)?(?:cm|kg)$/.test(value) || !value.endsWith(field==='height'?'cm':'kg') || !(parseFloat(value)>0) || en!==value)) {fail(`${name}.${field} 需使用一致的正数和单位`);continue}
      if (!concrete(reason) || /^(?:无|无依据|无原因|无理由|剧情需要|none)$/iu.test(reason)) { fail(`${name}.${field} 缺少剧情依据 reason`); continue }
      if (!concrete(value) || !concrete(en) || !/[a-z]/iu.test(en) || /\p{Script=Han}/u.test(en)) { fail(`${name}.${field} 缺少具体状态 value 或英文译文 en`); continue }
      catalog[kind].get(name).state.set(field, { value, en, reason })
    }
    const characters = [...present.characters].map(name => {
      const entry = catalog.characters.get(name), birth = entry.birth
      // A Feb 29 birthday reaches its anniversary on March 1 in non-leap years.
      const age = birth ? Number(date.slice(0, 4)) - Number(birth.slice(0, 4)) - Number(date.slice(5) < birth.slice(5)) : null
      return { name, age, state: snapshot(entry) }
    })
    const props = [...present.props].map(name => ({ name, state: snapshot(catalog.props.get(name)) }))
    frames[index] = { id, date, season, scene, characters, props, scene_state: snapshot(location) }
  }
  return { errors, frames: frames.filter(Boolean) }
}
