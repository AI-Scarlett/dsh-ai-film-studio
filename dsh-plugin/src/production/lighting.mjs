import {specific} from '../craft.mjs'

export const lightKeys=['lighting_contrast','light_quality','shadow_detail','lighting_change']
export const lightSource=o=>o.light_source || o.lighting?.key_light || (typeof o.lighting==='string'?o.lighting:'')
export const temperature=o=>o.color_temperature || o.white_balance || o.lighting?.color_temperature
const contrast=s=>/高反差|高对比|high[- ]contrast/iu.test(s)?'high':/中(?:等)?(?:反差|对比)|(?:medium|moderate)[- ]contrast/iu.test(s)?'medium':/低反差|低对比|low[- ]contrast/iu.test(s)?'low':''
const quality=s=>/混合光|软硬结合|mixed (?:light|soft)/iu.test(s)?'mixed':/柔光|软光|漫射光|soft (?:light|key)|diffused light/iu.test(s)?'soft':/硬光|直射硬|hard (?:light|key)/iu.test(s)?'hard':''
const warmth=t=>/暖|warm/iu.test(t)?'warm':/冷|cool|cold/iu.test(t)?'cool':/中性|日光平衡|neutral|daylight[- ]balanced/iu.test(t)?'neutral':''
const kelvins=t=>[...String(t).matchAll(/(?<![\d.])(\d{3,5})\s*(?:k(?:elvin)?|开尔文)(?![a-z])/giu)].map(m=>Number(m[1]))
const kelvin=t=>kelvins(t)[0]
// A second source can be specified in the key or fill description rather
// than the white balance. Only use the current plate's structured lighting
// evidence; another shot's values or the translation cannot authorize it.
function extraKelvins(text,...plans){
  const extra=new Set(kelvins(text))
  if(!extra.size)return []
  const fields=['color_temperature','white_balance','light_source','key_light','fill_light','back_light','rim_light','ambient_light','light_quality','shadow_detail']
  for(const plan of plans){
    if(!plan)continue
    const evidence=[typeof plan.lighting==='string'?plan.lighting:'',...fields.flatMap(k=>[plan[k],plan.lighting?.[k]])]
    for(const k of kelvins(evidence.join(' ')))extra.delete(k)
  }
  return [...extra].map(k=>k+'K')
}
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
  if(!o || typeof o!=='object')return ['缺少灯光方案']
  const errors=[]
  if(!warmth(temperature(o)) && !kelvin(temperature(o)))errors.push('color_temperature 需明确冷暖或开尔文数值')
  if(o.lighting_change!=null && typeof o.lighting_change!=='string')errors.push('lighting_change 须为文字，未变请留空')
  if(typeof o.lighting_change==='string' && o.lighting_change.trim() && !unchanged(o.lighting_change) &&
    (!actual(o.lighting_change) || o.lighting_change.trim().length<6))errors.push('lighting_change 须写明触发，未变请留空')
  if(!actual(o.lighting_contrast) || !contrast(o.lighting_contrast))errors.push('缺少高、中或低反差 lighting_contrast')
  if(!actual(o.light_quality) || !quality(o.light_quality))errors.push('缺少软硬光质 light_quality')
  if(!actual(o.shadow_detail))errors.push('缺少阴影落点与补光处理 shadow_detail')
  return errors
}
// A change of view or a line of dialogue can move the lit subject without
// moving the source. Match complete statements so a second light decision
// in the same note still requires a plate. Keep the stated beam for comparison.
const reframed=text=>typeof text==='string' && /^同场连续[，,]\s*(?:主光仍(由[东南西北]{1,2}向[东南西北]{1,2})[，,]不因(?:靠近|推近|拉远|拉宽)而改向|(?:只改取景到[东南西北]{1,2}[，,]|(?:拉宽|推近|拉远|靠近)后)主光方向与冷暖不变|主光不因(?:出句|说话|开口|靠近|推近|拉远|拉宽)而改变)[。.]?$/u.exec(text.trim())
function fixedLightDifferences(a,b,note){
  const changes=[]
  const key=o=>String(lightSource(o)||'').trim()
  const beam=s=>/^([^。；;]*?)(由[东南西北]{1,2}向[东南西北]{1,2})(?:同时)?照[向见][^。；;，,]+(?:，不来自[^。；;，,]+)?[。.]?$/u.exec(s)
  const before=beam(key(a)),after=beam(key(b))
  const extraDecision=/开灯|关灯|点亮|熄灭|调亮|调暗|转为|改为|新增|增设|补光|换光|光源|灯光|[0-9]{3,5}\s*k/iu
  const changedSource=[key(a),key(b)].some(s=>extraDecision.test(s.split(/照[向见]/u).slice(1).join('')))
  if((key(a)!==key(b) && !(before && after && before[1]===after[1] && before[2]===after[2] && !changedSource)) ||
     (note[1] && note[1]!==after?.[2]))changes.push('light_source')
  for(const name of ['fill_light','back_light','rim_light','ambient_light']){
    if(a[name]!==b[name] || a.lighting?.[name]!==b.lighting?.[name])changes.push(name)
  }
  return changes
}
function cameraDifferences(a,b){
  const frame=reframed(b.lighting_change),diff=lightDifferences(a,b)
  return frame?[...new Set([...diff,...fixedLightDifferences(a,b,frame)])]:diff
}
export function lightDifferences(a,b){
  const out=[]
  for(const [key,read] of [['lighting_contrast',contrast],['light_quality',quality],['color_temperature',warmth],['color_temperature',kelvin]]){
    const v=o=>read(key==='color_temperature'?temperature(o):o[key])
    if(v(a) && v(b) && v(a)!==v(b))out.push(key)
  }
  // A fixed key does not establish a fixed fill. Compare secondary values
  // only when both plans specify them, ignoring order and repeated values.
  const left=kelvins(temperature(a)),right=kelvins(temperature(b))
  if(left.length>1 && right.length>1 &&
    (left.some(k=>!right.includes(k)) || right.some(k=>!left.includes(k))))out.push('color_temperature')
  // Only compare world directions. Screen left can reverse on a reverse angle.
  const bearing=o=>String(lightSource(o)).match(/([东南西北])(?:面|侧|方|边)?(?:的)?(?:窗|墙|门|天光|路灯)/u)?.[1]
  if(bearing(a) && bearing(b) && bearing(a)!==bearing(b))out.push('light_source')
  return [...new Set(out)]
}
// Continuity notes describe a retained light, not permission to relight.
// A real change in the measured fields still needs evidence and a variant.
function unchanged(text){
  if(typeof text!=='string' || !text.trim() || /待定|待补|待确认|未知|同上/u.test(text))return false
  // A provenance label qualifies the decision, not the lighting change.
  const decision=text.trim().replace(/^(?:creative|创作设定|摄影设定|摄影提案|布光提案)\s*[:：]\s*/iu,'')
  if(/^(?:无|不变|无变化|无调光|无改变|沿用)$/u.test(decision))return true
  const note=decision.replace(/^(?:无|无变化|不变)\s*[；;，,。:：]\s*/u,'')
  if(reframed(text))return true
  const same=/^(?:与|和)?(?:同场)?(?:前镜|上镜|上一镜|首镜)?的?(?:沿用|延续|延用|保持|维持|承接|继续使用)/u
  // A framing preface may precede the light decision. Require an explicit
  // lighting subject and previous-shot link, in either grammatical order.
  const clause=note.replace(/^同场(?:同机位|同侧|同轴|连续|反打|镜头)*[，,；;]\s*/u,'')
  // Only a complete stability statement can stand alone. A steady ambient
  // source does not preclude switching on a lamp in the same shot.
  if(/^同场(?:清晨|早晨|上午|中午|午后|下午|傍晚|夜间)?环境光(?:保持|连续|持续)?稳定[。.]?$/u.test(note))return true
  const continued=/^(?:与|和)(?:前镜|上镜|上一镜|首镜)同场连续[，,；;](?:维持|沿用|延续|保持)同一(?:主光|光线|色温|光源)/u.test(note)
  const inherited=/(?:光线|主光|光源|灯位|光质|色温|反差|冷暖)/u.test(clause) &&
    /^(?:(?:承接|维持|保持|沿用|延续)(?:前镜|上镜|上一镜|首镜)[^，,。；;]+|[^，,。；;]+(?:承接|延续|沿用)(?:前镜|上镜|上一镜|首镜))[。.]?$/u.test(clause)
  // A body movement or a reverse shot can change the local shadow
  // without moving the source. Restrict this to explicit continuity notes.
  const linked=/^同场连续镜(?:头)?(?:保持|沿用|延续)(?:前镜|上镜|上一镜)(?:光向|主光方向|光源方向)(?:、冷暖与质感)?(?:[，,]不随[^。；;]{1,18}改变光源方向)?[。.]?$/u.test(note)
  const stays=/不(?:改变|更改|变更)[^，。；;]{0,10}(?:主光|光源|光线|灯位|光质|色温)(?:方向)?(?:或|与|和|及)?(?:冷暖|暖色调|色调|色温)?[。.]?$/u.test(note)
  if(!linked && !stays && !continued && !inherited && !same.test(note) && !/(?:光质|光线|灯位|主光|光源|用光)(?:保持)?(?:一致|延续|不变|未变|连续|无变化)|(?:无|未)换光/u.test(note))return false
  // A reverse angle may darken the frame without changing the physical light.
  // Ignore only explicit framing observations, not changes to the source.
  const physical=note.replace(/(?:但|然而)?(?:因|由于)?(?:反打|构图|取景|换机位|机位变化|景别变化)(?:后|使|导致)?画面(?:略|稍|更|较|变|显得)?[明暗亮](?=[。，,；;]|$)/gu,'')
  return !/但|然而|转为|改为|切换|入夜|破晓|天亮|点亮|按亮|亮起|熄灭|调暗|调亮|变暗|变亮|渐暗|渐亮|新增(?:了|一)|开灯|关灯|增设|减弱|增强|从.{1,8}变为|(?:升|降)至/u.test(physical)
}
function relight(text){
  return actual(text) && !unchanged(text)
}
// A named continuity claim needs a real earlier camera in this scene.
// Resolve against the shot order, never the number or camera array order.
function namedLights(shots,cameras){
  const id=row=>row?.shot_id||row?.id
  const links=new Map(),order=new Map(),plans=new Map()
  for(const c of cameras){
    const text=c?.lighting_change
    const ref=typeof text==='string' && /^(?:(?:无|无变化|不变)\s*[；;，,。:：]\s*)?(?:与|和)\s*(CLIP_\d+)\s*(?:保持|维持)同场(?:主光方向|光源方向|光向)、冷暖(?:及|与|和)(?:质感|光质)[。.]?$/u.exec(text.trim())?.[1]
    if(ref)links.set(c,{ref})
  }
  if(!links.size)return links
  for(const [i,s] of shots.entries())order.set(id(s),order.has(id(s))?null:{i,scene:s?.scene_id})
  for(const c of cameras)if(c)plans.set(id(c),plans.has(id(c))?null:c)
  for(const [c,link] of links){
    const here=order.get(id(c)),prior=order.get(link.ref)
    if(here?.scene && prior?.scene===here.scene && prior.i<here.i && plans.get(id(c))===c)
      link.camera=plans.get(link.ref)
  }
  return links
}
// Compare explicit light decisions, never infer a lamp or shadow from genre.
// A change in framing alone is not a change of time or motivated relighting.
export function lightContinuity(shots,cameras,{previousCamera}={}){
  const found=[],map=new Map(cameras.filter(Boolean).map(c=>[c.shot_id||c.id,c]))
  const named=namedLights(shots,cameras)
  let last
  for(const s of shots){
    const id=s?.shot_id||s?.id,c=map.get(id),link=named.get(c)
    // The prefixed read-only camera can refer outside this review window.
    if(link && !(s===shots[0] && c===previousCamera)){
      if(!link.camera)found.push({id,message:'lighting_change 引用 '+link.ref+' 无效，须唯一对应同场已登记摄影方案的前镜'})
      else if(last?.camera!==link.camera){
        const keys=cameraDifferences(link.camera,c)
        if(keys.length)found.push({id,message:keys.join('、')+' 与 lighting_change 所引同场前镜 '+link.ref+' 不一致，请核实用光或写明换光依据'})
      }
    }
    if(c && last?.scene && s.scene_id===last.scene && (link || !(relight(c.lighting_change) && c.lighting_change.trim().length>=6))){
      const keys=cameraDifferences(last.camera,c)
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
    const extra=extraKelvins(en,scene,camera)
    if(extra.length)errors.push('场景图英文提示词新增未登记的色温 '+extra.join('、')+'。按已登记灯光翻译，原文只有冷暖描述时保留原有精度。')
  }
  if(camera){
    const changes=new Set(lightDifferences(scene,camera))
    if(!retainsTemperature(temperature(camera),temperature(scene)))changes.add('color_temperature')
    for(const key of changes)errors.push('场景灯光与05首镜冲突 '+key)
  }
  for(const c of camera?.variants||[]){
    const v=(Array.isArray(scene.lighting_variants)?scene.lighting_variants:[]).filter(x=>x?.shot_id===c.shot_id)
    if(v.length!==1){
      errors.push('lighting_variants 缺 '+c.shot_id+' 唯一对应的中英文空镜')
      continue
    }
    const absent=missingLight(v[0]?.prompt,c,false)
    if(absent.length)errors.push('lighting_variants 缺 '+c.shot_id+' 中文 prompt 的05原文，请逐字保留 '+JSON.stringify(absent))
    if(!retainsSceneLight(v[0]?.prompt_en,c))errors.push('lighting_variants 缺 '+c.shot_id+' 英文 prompt_en 对应的色温、反差或光质')
    const extra=extraKelvins(v[0]?.prompt_en,c)
    if(extra.length)errors.push('lighting_variants '+c.shot_id+' 英文提示词新增本镜未登记的色温 '+extra.join('、')+'。按该镜摄影方案保留原有精度。')
  }
  for(const v of Array.isArray(scene.lighting_variants)?scene.lighting_variants:[]){
    if(camera?.continuations?.includes(v?.shot_id))errors.push('lighting_variants '+v.shot_id+' 对应同场延续镜。核实05换光依据，若确无换光请重交场景并仅移除此变体，保留必要布景信息与其他变体。')
  }
  return errors
}
function missingLight(prompt,c,shadow){
  if(!c)return []
  return [temperature(c),c.lighting_contrast,c.light_quality,...(shadow?[c.shadow_detail]:[])]
    .filter(v=>actual(v) && !String(prompt||'').includes(v))
}
export function frameLightErrors(prompt,c,shadow=true){
  return missingLight(prompt,c,shadow).map(v=>'剧情帧漏掉05的 '+v)
}
export function translatedLightErrors(text,o){
  const errors=[]
  // One temperature field can describe two different sources. Stop at the
  // next label, never borrowing values from contrast, shadows or a new sentence.
  const source=temperature(o)
  const parts=String(source||'').split(/[;；]/u)
  const value=String(text).replace(/\bapprox\.(?=\s*\d{3,5}\s*k(?:elvin)?\b)/giu,'approximately')
    .match(/Color temperature:[ \t]*([^.。\n]+)/iu)?.[1]
  const field=value?.split(/[;；]\s*(?=[a-z][a-z /&-]{0,32}[:：])/iu)[0]
  const color=parts.length>1?field:field?.split(/[;；]/u)[0]
  const tones=new Set(parts.map(warmth))
  const mixed=tones.has('cool') && tones.has('warm')
  const descriptions=String(color||'').replace(/\b(?:warm[-–/]cool|cool[-–/]warm)\b/giu,'')
  if(!retainsTemperature(source,color) || mixed && (!/\bwarm/iu.test(descriptions) || !/\b(?:cool|cold)/iu.test(descriptions)))
    errors.push('摄影指令丢失或变更：Color temperature')
  const extra=extraKelvins(field,o)
  if(extra.length)errors.push('摄影指令 Color temperature 新增未登记的色温 '+extra.join('、'))
  for(const [key,label,read] of [['lighting_contrast','Contrast',contrast],['light_quality','Light quality',quality]]){
    const term=String(text).match(new RegExp(label+':\\s*([^;；.。\\n]+)','iu'))?.[1]
    if(read(o[key]) && read(o[key])!==read(term))errors.push('摄影指令丢失或变更：'+label)
  }
  return errors
}
export function firstCameras(shots=[],cameras=[]){
  const byId=new Map(cameras.filter(Boolean).map(c=>[c.shot_id,c])),first=new Map()
  const last=new Map(),named=namedLights(shots,cameras)
  for(const s of shots){
    const c=byId.get(s?.shot_id),id=s?.scene_id
    if(!id || !c)continue
    const link=named.get(c)
    if(!first.has(id))first.set(id,{...c,variants:[],continuations:[]})
    else if(cameraDifferences(last.get(id),c).length ||
      (link?!link.camera || cameraDifferences(link.camera,c).length:relight(c.lighting_change)))first.get(id).variants.push(c)
    else if(c.shot_id && (link?actual(lightSource(link.camera)) && !lightErrors(link.camera).length:unchanged(c.lighting_change)) &&
      !lightErrors(c).length && !lightErrors(last.get(id)).length &&
      actual(lightSource(c)) && actual(lightSource(last.get(id))))first.get(id).continuations.push(c.shot_id)
    last.set(id,c)
  }
  return first
}

// Recover only a single full technical sentence shared by 05 and 08. The
// omitted qualifier must already be registered in 08's empty-plate design.
// A paraphrase, truncated fragment or conflicting light remains a review task.
const punctuation=s=>s.replace(/[，,；;]/gu,'，')
function restoreShadow(s,camera){
  const spec=s.image_prompts,detail=s.shadow_detail
  if(!actual(camera?.shadow_detail) || !actual(detail) || !spec || spec.prompt_zh && spec.prompt ||
     (s.background_mode||spec.background_mode)==='white' || sceneLightErrors(s,camera).some(m=>m!=='场景图中文提示词遗漏 shadow_detail'))return s
  const key=spec.prompt_zh?'prompt_zh':'prompt',zh=spec[key],en=spec.prompt_en
  if(typeof zh!=='string' || typeof en!=='string' || zh.includes(detail) || !/\bshadows?\b/iu.test(en))return s
  const [technical,...rest]=detail.split('。')
  if(technical.length<8 || punctuation(technical)!==punctuation(camera.shadow_detail.replace(/。$/u,'')))return s
  const tail=rest.join('。')
  if(tail && (!/^(?:无人)?空镜(?:中|内)?不(?:出现|画|呈现)人物(?:或|、|和)活动道具(?:的|或其|及其)投影(?:；该阴影表现作为后续人物入画条件)?。?$/u.test(tail) ||
    !/\bno (?:people|humans)[^.!?]{0,60}\bshadows?\b/iu.test(en) || !/不(?:画|出现|呈现)人物/u.test(zh)))return s
  const lit=punctuation(zh),needle=punctuation(technical),i=lit.indexOf(needle)
  if(i<0 || i!==lit.lastIndexOf(needle) || i>0 && !/[。；;]/u.test(zh[i-1]) || zh[i+needle.length]!=='。')return s
  const suffix=zh.slice(i+needle.length+1)
  if(tail && zh.includes(tail))return s
  return {...s,image_prompts:{...spec,[key]:zh.slice(0,i)+detail+(detail.endsWith('。')?'':'。')+suffix}}
}

// The host binds IDs only. All descriptions still come from the art department.
export function sceneDraft(scenes,cameras,recover=false){
  return scenes.map(s=>{
    if(!s || typeof s!=='object')return s
    const camera=cameras?.get(s.scene_id)
    const writable=recover && !s.human_decision && !s.field_decisions && !s.locked && !s.approved && (!s.status || s.status==='REVIEW' || s.status==='DRAFT')
    const variants=Array.isArray(s.lighting_variants)?s.lighting_variants.filter(v=>{
      if(!writable || !camera?.continuations?.includes(v?.shot_id) || camera.variants?.some(c=>c.shot_id===v.shot_id))return true
      // Keep every unrecognised field and any unique wording in either language.
      if(Object.keys(v).some(k=>!['shot_id','prompt','prompt_en'].includes(k)))return true
      if([v.prompt,v.prompt_en].every(t=>t==null || t===''))return false
      const spec=s.image_prompts
      return !(specific(v.prompt) && specific(v.prompt_en) &&
        v.prompt===(spec?.prompt_zh||spec?.prompt) && v.prompt_en===spec?.prompt_en)
    }):[]
    for(const c of camera?.variants||[]){
      if(!variants.some(v=>v?.shot_id===c.shot_id))variants.push({shot_id:c.shot_id})
    }
    const result={...s,...(!s.image_prompts?{image_prompts:{}}:{}),...(variants.length || Array.isArray(s.lighting_variants)?{lighting_variants:variants}:{})}
    return writable?restoreShadow(result,camera):result
  })
}
export function missingScenes(scenes,cameras){
  const rows=Array.isArray(scenes)?scenes:[]
  return [...cameras.keys()].filter(id=>rows.filter(r=>r?.scene_id===id).length!==1)
}
