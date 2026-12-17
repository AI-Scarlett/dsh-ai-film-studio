import {resolveWorldLock, worldIssues} from '../world-lock.mjs'

// Never read character identity from a country or encode it in an empty plate.
const labels = {
  exact_era:['年代','Period'], country:['国家','Country'],region:['地域','Region'],culture:['地域文化','Culture'],
  technology:['技术条件','Technology'],costume:['服饰','Costume'],architecture:['建筑','Architecture'],
  transport:['交通','Transport'],props:['器物工艺','Prop design'],lighting:['光源','Lighting'],
  ethnicity:['角色族裔','Character background'],cultural_style:['服饰体系','Wardrobe'],tone_style:['视觉基调','Visual style'],
}
// A project inventory is not evidence that an object, costume or light is in
// this shot. Video already gets the visible facts from the shot body and its
// bound visual_specs; only these global anchors must also survive a rewrite.
const videoAnchors = ['exact_era','country','region']
const common = [...videoAnchors,'culture']
const byKind = {
  character:['ethnicity','cultural_style','costume'],
  scene:['architecture','technology','transport','lighting'],
  prop:['technology','props'],
  keyframe:['architecture','lighting','technology'],
}
const han = /\p{Script=Han}/u
const clean = s => typeof s==='string' ? s.trim().replace(/\s+/gu,' ').replace(/[。；;.]+$/u,'') : ''
export function projectWorld(project={}) {
  return resolveWorldLock(project?.world_defaults,project?.storyboard_meta?.world_defaults,project?.meta?.world_defaults,
    project?.era_env_lock, project?.story_development?.bible?.era_env_lock,project?.meta?.era_env_lock)
}
export function worldFields(kind,lock={},item={}) {
  const type = String(kind).replace(/s$/,'')
  const fields=type==='video' ? videoAnchors : [...common,...(byKind[type] || [])]
  if(type==='keyframe') {
    if(item.character_ids?.length || item.subjects?.some?.(s=>['human','character','person'].includes(s?.kind))) fields.push('costume')
    if(item.prop_ids?.length || item.prop_counts?.length) fields.push('props')
    if(/汽车|公交|单车|马车|列车|轿车|交通|车站|街道|\b(bus|car|street|train)\b/iu.test([item.image_description,item.action,item.scene_name,item.scene].join(' '))) fields.push('transport')
  } else if(type!=='video') fields.push('tone_style')
  return fields.flatMap(key=>{
    const individual = type==='character' && ['ethnicity','cultural_style'].includes(key) ? clean(item[key]) : ''
    const value=individual || clean(lock?.[key])
    return !value || /^(?:未知|未指定|待确认|未提供|不详|unknown)$/iu.test(value) ? [] : [[key,value]]
  })
}
export function visualContext(kind,lock,item={},english=false,existing='') {
  return worldFields(kind,lock,item).flatMap(([key,value])=>{
    let term=value
    if(english && han.test(term)) {
      if(key==='exact_era' && /^\d{4}年$/u.test(value)) term=value.slice(0,-1)
      else if(key==='country' && value==='中国') term='China'
      else if(kind!=='video') return [] // No invented translation in a stand-alone English image prompt.
    }
    if(existing.includes(term)) return []
    return [labels[key][english?1:0]+(english?': ':'：')+term]
  }).join(english?'; ':'；')
}
export function enrichVisual(text,kind,lock,item={},english=false) {
  if(!text) return ''
  const context=visualContext(kind,lock,item,english,text)
  if(!context) return text
  return `${text.replace(/[。.]+$/u,'')}${english?'. ':'。'}${context}`
}
export function visualIssues(lock,...values) {
  if(!lock) return []
  const body=values.filter(x=>typeof x==='string').map(s=>s.split(/(?:负面提示词|禁止出现|负面约束|Avoid|Negative prompt)[：:]|【负面清单】/iu)[0]).join('\n')
  return body ? worldIssues(body,lock) : []
}
export function checkWorldRewrite(text,lock,language) {
  if(!lock) return []
  const errors=visualIssues(lock,text)
  for(const [key,value] of worldFields('video',lock)) {
    const anchor=value.match(/^\d{4}(?=年?$)/u)?.[0] || value
    if(language==='en' && han.test(anchor)) continue // separate semantic translation review
    if(!text.includes(anchor)) errors.push(`改写丢失${labels[key][0]}：${value}`)
  }
  return errors
}
