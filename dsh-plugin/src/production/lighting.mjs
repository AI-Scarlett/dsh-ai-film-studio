import {specific} from '../craft.mjs'

export const lightKeys=['lighting_contrast','light_quality','shadow_detail','lighting_change']
export const lightSource=o=>o.light_source || o.lighting?.key_light || (typeof o.lighting==='string'?o.lighting:'')
export const temperature=o=>o.color_temperature || o.white_balance || o.lighting?.color_temperature
const contrast=s=>/高反差|高对比|high[- ]contrast/iu.test(s)?'high':/中(?:等)?(?:反差|对比)|(?:medium|moderate)[- ]contrast/iu.test(s)?'medium':/低反差|低对比|low[- ]contrast/iu.test(s)?'low':''
const quality=s=>/混合光|软硬结合|mixed (?:light|soft)/iu.test(s)?'mixed':/柔光|软光|漫射光|soft (?:light|key)|diffused light/iu.test(s)?'soft':/硬光|直射硬|hard (?:light|key)/iu.test(s)?'hard':''
const warmth=t=>/暖|warm/iu.test(t)?'warm':/冷|cool|cold/iu.test(t)?'cool':/中性|日光平衡|neutral|daylight[- ]balanced/iu.test(t)?'neutral':''
const kelvins=t=>[...String(t).matchAll(/(?<![\d.])(\d{3,5})\s*(?:k(?:elvin)?|开尔文)(?![a-z])/giu)].map(m=>Number(m[1]))
const kelvin=t=>kelvins(t)[0]
// An exterior and a practical lamp can have different temperatures. Preserve
// every specified value without assuming that a Kelvin value implies a mood.
function retainsTemperature(source,text){
  const values=kelvins(source),found=kelvins(text)
  if(!values.every(k=>found.includes(k)))return false
  const tone=warmth(source)
  return !tone || (values.length>0 && !warmth(text)) || warmth(text)===tone
}
function retainsSceneLight(en,plan){
  return typeof en==='string' && !!contrast(en) && contrast(en)===contrast(plan.lighting_contrast) &&
    !!quality(en) && quality(en)===quality(plan.light_quality) && retainsTemperature(temperature(plan),en)
}
const actual=s=>specific(s) && !/待定|待确认|待补|未知|同上|无变化|无改变|无调光|^不变$|^沿用$|^默认$|阴影与辅光|明暗反差等级|软硬光质/u.test(s)
export function lightErrors(o={}){
  const errors=[]
  if(!warmth(temperature(o)) && !kelvin(temperature(o)))errors.push('color_temperature 需明确冷暖或开尔文数值')
  if(typeof o.lighting_change==='string' && o.lighting_change.trim() && !/^(?:无|不变|无变化|沿用)$/u.test(o.lighting_change.trim()) &&
    (!actual(o.lighting_change) || o.lighting_change.trim().length<6))errors.push('lighting_change 须写明触发，未变请留空')
  if(!actual(o.lighting_contrast) || !contrast(o.lighting_contrast))errors.push('缺少高、中或低反差 lighting_contrast')
  if(!actual(o.light_quality) || !quality(o.light_quality))errors.push('缺少软硬光质 light_quality')
  if(!actual(o.shadow_detail))errors.push('缺少阴影落点与补光处理 shadow_detail')
  return errors
}
export function lightDifferences(a,b){
  const out=[]
  for(const [key,read] of [['lighting_contrast',contrast],['light_quality',quality],['color_temperature',warmth],['color_temperature',kelvin]]){
    const v=o=>read(key==='color_temperature'?temperature(o):o[key])
    if(v(a) && v(b) && v(a)!==v(b))out.push(key)
  }
  // Only compare world directions. Screen left can reverse on a reverse angle.
  const bearing=o=>String(lightSource(o)).match(/([东南西北])(?:面|侧|方|边)?(?:的)?(?:窗|墙|门|天光|路灯)/u)?.[1]
  if(bearing(a) && bearing(b) && bearing(a)!==bearing(b))out.push('light_source')
  return [...new Set(out)]
}
// Compare explicit light decisions, never infer a lamp or shadow from genre.
// A change in framing alone is not a change of time or motivated relighting.
export function lightContinuity(shots,cameras){
  const found=[],map=new Map(cameras.filter(Boolean).map(c=>[c.shot_id||c.id,c]))
  let last
  for(const s of shots){
    const id=s?.shot_id||s?.id,c=map.get(id)
    if(c && last?.scene && s.scene_id===last.scene && !(actual(c.lighting_change) && c.lighting_change.trim().length>=6)){
      const keys=lightDifferences(last.camera,c)
      if(keys.length)found.push({id,message:keys.join('、')+' 与同场前镜 '+last.id+' 不一致，请沿用或在 lighting_change 说明换时空或调光依据'})
    }
    last=c && {camera:c,id,scene:s.scene_id}
  }
  return found
}
export function sceneLightErrors(scene={},camera){
  if(!scene || typeof scene!=='object')return ['无有效场景灯光方案']
  const errors=lightErrors(scene)
  for(const k of ['light_source','color_temperature','lighting_purpose'])if(!actual(scene[k]))errors.push('缺少 '+k)
  const spec=scene.image_prompts||scene
  const zh=spec.prompt_zh||spec.prompt||'',en=spec.prompt_en||''
  if((scene.background_mode||spec.background_mode)!=='white'){
    for(const k of ['light_source','color_temperature',...lightKeys.slice(0,3)]){
      if(actual(scene[k]) && !String(zh).includes(scene[k]))errors.push('场景图中文提示词遗漏 '+k)
    }
    if(!retainsSceneLight(en,scene))errors.push('场景图英文提示词须保留色温、反差与光质')
  }
  if(camera){
    const changes=new Set(lightDifferences(scene,camera))
    if(!retainsTemperature(temperature(camera),temperature(scene)))changes.add('color_temperature')
    for(const key of changes)errors.push('场景灯光与05首镜冲突 '+key)
  }
  for(const c of camera?.variants||[]){
    const v=(Array.isArray(scene.lighting_variants)?scene.lighting_variants:[]).filter(x=>x?.shot_id===c.shot_id)
    if(v.length!==1 || frameLightErrors(v[0]?.prompt,c,false).length || !retainsSceneLight(v[0]?.prompt_en,c))
      errors.push('lighting_variants 缺 '+c.shot_id+' 对应色温、反差与光质的中英文空镜')
  }
  return errors
}
export function frameLightErrors(prompt,c,shadow=true){
  if(!c)return []
  return [temperature(c),c.lighting_contrast,c.light_quality,...(shadow?[c.shadow_detail]:[])]
    .filter(v=>actual(v) && !String(prompt||'').includes(v)).map(v=>'剧情帧漏掉05的 '+v)
}
export function translatedLightErrors(text,o){
  const errors=[]
  const color=String(text).match(/Color temperature:\s*([^;；.。\n]+)/iu)?.[1]
  if(!retainsTemperature(temperature(o),color))errors.push('摄影指令丢失或变更：Color temperature')
  for(const [key,label,read] of [['lighting_contrast','Contrast',contrast],['light_quality','Light quality',quality]]){
    const term=String(text).match(new RegExp(label+':\\s*([^;；.。\\n]+)','iu'))?.[1]
    if(read(o[key]) && read(o[key])!==read(term))errors.push('摄影指令丢失或变更：'+label)
  }
  return errors
}
export function firstCameras(shots=[],cameras=[]){
  const byId=new Map(cameras.filter(Boolean).map(c=>[c.shot_id,c])),first=new Map()
  const last=new Map()
  for(const s of shots){
    const c=byId.get(s?.shot_id),id=s?.scene_id
    if(!id || !c)continue
    if(!first.has(id))first.set(id,{...c,variants:[]})
    else if(lightDifferences(last.get(id),c).length || actual(c.lighting_change))first.get(id).variants.push(c)
    last.set(id,c)
  }
  return first
}

// The host binds IDs only. All descriptions still come from the art department.
export function sceneDraft(scenes,cameras){
  return scenes.map(s=>{
    if(!s || typeof s!=='object')return s
    const variants=Array.isArray(s.lighting_variants)?s.lighting_variants.slice():[]
    for(const c of cameras?.get(s.scene_id)?.variants||[]){
      if(!variants.some(v=>v?.shot_id===c.shot_id))variants.push({shot_id:c.shot_id})
    }
    return {...s,...(!s.image_prompts?{image_prompts:{}}:{}),...(variants.length?{lighting_variants:variants}:{})}
  })
}
export function missingScenes(scenes,cameras){
  const rows=Array.isArray(scenes)?scenes:[]
  return [...cameras.keys()].filter(id=>rows.filter(r=>r?.scene_id===id).length!==1)
}
