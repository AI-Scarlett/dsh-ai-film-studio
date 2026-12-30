import {lightKeys,lightErrors,lightSource as sourceOf,temperature as temperatureOf} from './lighting.mjs'
import {lightBrief,directing,directionFields} from '../craft.mjs'
import {movementOf,positiveMotionText} from '../storyboard/staging.mjs'
// Camera geometry belongs to photography, not to the downstream prose writer.
const value=x=>Array.isArray(x)?x.filter(Boolean).join('、'):typeof x==='string'||typeof x==='number'?String(x).trim():''
const concrete=x=>typeof x==='string' && !!x.trim() && !/待确认|待核|同上|见备注|未知|待定|待补|未提供|^(?:相对地标的位置|朝向的具体目标|相对高度|具体对焦主体|景深和清晰范围|必须入画的接触点|色温或冷暖|拍摄角度|光源与方向|构图|无|不详|默认|自动|沿用|不变|略|N\/?A|null|undefined|tbd|[-—…]+)[。.]?$/iu.test(x.trim())
const motionFields=['start_framing','speed','path','end_framing']
export const movementBrief='静机必须填 camera_motion.primary 为固定，以构图和入画范围说明全程保持的画面。静机仅省略起幅、速度、路径、落幅四个子字段，空字符串等同未填。移动镜头只选一个主运动，camera_motion 必填 start_framing 起幅、speed 速度节奏、path 何时因何可见变化沿何方向移动、end_framing 停在哪里及落幅构图。运动窗口服从本镜取用时间，主体动不等于摄影机动。'
export const photographyBrief=lightBrief+'分镜即完成摄影设计。逐镜写 shot_size、focal_length（全画幅等效mm，微距也写焦距）、aperture（f/数值）、camera_height、camera_angle、composition、framing_must_include、focus_target（对焦的具体主体）、depth_of_field（近远清晰范围）、lighting.key_light（光源和方向）、color_temperature（色温或明确冷暖）、camera_motion.primary。'+movementBrief
export const boardOpticsFields=[...lightKeys,...directionFields,'camera_anchor','camera_facing','camera_height','framing_must_include','focal_length','aperture','focus_target','focus_point','depth_of_field','color_temperature','white_balance','light_source']
export const boardOpticsBrief=directing+photographyBrief.replace('camera_angle','angle').replace('lighting.key_light','lighting')+' camera_anchor 写相对实物的机位，camera_facing 写朝向。framing_must_include 写必入画主体。字段不得留作提示词阶段再定。'
export const boardOpticsTemplate='"camera_anchor":"相对地标的位置","camera_facing":"朝向的具体目标","camera_height":"相对高度","focal_length":"等效焦距mm","aperture":"f/数值","focus_target":"具体对焦主体","depth_of_field":"景深和清晰范围","framing_must_include":"必须入画的接触点","color_temperature":"色温或冷暖","lighting_contrast":"明暗反差等级","light_quality":"软硬光质","shadow_detail":"阴影与辅光","audience_focus":"","info_change":"","edit_cue":"","sound_design":""'
export function boardOptics(row){
  return Object.fromEntries(boardOpticsFields.filter(k=>row?.[k]!=null && row[k]!=='').map(k=>[k,row[k]]))
}

// Create only the object that holds leaf patches. A missing motion is
// never filled with a default camera decision.
export function motionDraft(rows){
  return Array.isArray(rows)?rows.map(row=>row && typeof row==='object' && !row.camera_motion?{...row,camera_motion:{}}:row):rows
}
// The director supplies the camera position, never a fallback lens or depth.
export function shotOptics(shot={}){
  const lock=shot.spatial_lock || {}
  const spec=shot.shot_camera_specs || shot.camera_spec || lock.optics
  const row=spec?{...shot,...spec}:shot
  return {...row,camera_angle:row.camera_angle || row.angle,shot_size:row.shot_size || row.shot_size_intent,
    camera_anchor:lock.camera_anchor || row.camera_anchor,camera_facing:lock.camera_facing || row.camera_facing}
}

export function motionParts(m={},en=false){
  const labels=en?['Start on ','','','End on ']:['起幅','','','落幅']
  const parts=motionFields.map((key,i)=>{
    const s=value(m?.[key])
    return s && concrete(s) && !(key==='speed' && value(m.primary).includes(s)) ?
      ((labels[i] && !s.startsWith(labels[i])?labels[i]:'')+s):''
  })
  return [parts[0],value(m?.primary),...parts.slice(1)].filter(Boolean)
}

// Validate the image instructions only. Speech, soundtrack and stock names
// cannot serve as evidence for a missing camera decision.
export function visualInstructions(prompt){
  return String(prompt||'').replace(/“[^”]*”|「[^」]*」|"[^"\n]*"/gu,'')
    .replace(/^(?:overall_soundscape|non_diegetic_music|subject_definitions):.*$/gmu,'')
    .replace(/(?:影调风格|Tone & Style)[：:][^\n]*|【风格】[^【]*/giu,'')
    .replace(/\d+\s*mm\s*(?:胶片|film grain)/giu,'')
}
export function photographyOmissions(prompt,o={}, {lang='zh',resolve=value}={}){
  const visual=visualInstructions(prompt)
  const motion=o.camera_motion || {}
  const fields=[o.focal_length,o.aperture,o.camera_height,o.camera_angle,o.shot_size,o.focus_target || o.focus_point,o.depth_of_field,
    motion.primary,...motionFields.map(k=>concrete(motion[k])?motion[k]:null),o.framing_must_include,o.camera_anchor,o.camera_facing,temperatureOf(o),o.light_source,o.composition]
  fields.push(sourceOf(o),o.lighting?.fill_light,o.lighting_contrast,o.light_quality,o.shadow_detail)
  const missing=[]
  for(const field of fields.flat()){
    const term=resolve(field)?.trim().replace(/[。；，]+$/u,'')
    if(!term)continue
    // Text may be translated. A numeric measurement still has to survive.
    if(lang==='en' && /\p{Script=Han}/u.test(term)){
      for(const n of term.match(/\d+(?:\.\d+)?/gu)||[]){
        if(!new RegExp('(?<![\\d.])'+n.replace('.','\\.')+'(?!\\d|\\.\\d)','u').test(visual))missing.push('摄影数值丢失：'+n)
      }
      continue
    }
    const found=field===o.focal_length || field===o.aperture
      ?new RegExp('(?<![0-9.])'+term.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'(?!\\d|\\.\\d)','iu').test(visual)
      :visual.includes(term)
    if(!found)missing.push('摄影参数或空间接点丢失：'+term)
  }
  return [...new Set(missing)]
}
// The director owns the spatial lock. An angle in a downstream camera
// specification cannot change the anchor that every other role inherits.
export function cameraAnchorError(row={}) {
  const anchor=value(row.spatial_lock?.camera_anchor || row.camera_anchor)
  if(!concrete(anchor))return '机位缺具体参照物 camera_anchor'
  if(!anchor || /^(?:(?:摄影机|相机|机位)?(?:位于|在)?(?:画面)?(?:左|右|侧|正|斜|前|后|上|下)+[方侧边]?)(?:[，,。 ]|$)/u.test(anchor)) return '机位缺具体参照物：不能只写左侧、右侧或正前方'
  if(/侧方|侧前方|侧后方|侧上方|侧面|侧拍/u.test(anchor) && !/左|右|东|南|西|北|钟点|点钟/u.test(anchor) &&
    !(['A','B'].includes(row.spatial_lock?.camera_side) && row.spatial_lock.axis_id && anchor.includes(row.spatial_lock.camera_side+'侧'))) return '侧拍需锁定左侧或右侧，注明以谁或哪一地标为准'
}
export function cameraFacingError(row={}){
  if(!concrete(row.spatial_lock?.camera_facing || row.camera_facing))return '缺少摄影机朝向 camera_facing'
}
export function opticsErrors(row={},{checkAnchor=true,shotSize}={}) {
  const errors=[], lens=value(row.focal_length), iris=value(row.aperture), move=value(row.camera_motion?.primary)
  const mm=Number(lens.match(/(\d+(?:\.\d+)?)\s*(?:mm|毫米)/iu)?.[1])
  if(!concrete(row.focal_length) || /mm\s*(?:胶片|film grain)/iu.test(lens) || !(mm>0) || /[-−]\s*\d+\s*(?:mm|毫米)/u.test(lens)) errors.push('焦段 focal_length 需给出正数毫米值，微距也要注明焦距')
  if(/广角|wide.angle/iu.test(lens) && /长焦|telephoto/iu.test(lens)) errors.push('同一焦段不能同时标广角和长焦')
  const equivalent=Number(row.full_frame_equivalent_mm) || (row.sensor_format && !/全画幅|full.frame/i.test(row.sensor_format)?0:mm)
  if(equivalent && ((equivalent<=35 && /长焦|telephoto/iu.test(lens)) || (equivalent>=70 && /广角|wide.angle/iu.test(lens)))) errors.push('全画幅等效焦段与镜头类别矛盾，请核对画幅和标注')
  const aperture=iris.match(/^f\s*\/\s*(\d+(?:\.\d+)?)(?:[。.]|[，,；;]\s*(?!.*(?:f\s*\/|待定|未定|未知))[^0-9]+)?$/iu)
  if(!(Number(aperture?.[1])>0)) errors.push('需提供有效光圈，例如 f/2.8')
  const requireField=(field,name,raw=row[field])=>{
    if(!concrete(raw))errors.push(`缺少${name} ${field}`)
  }
  requireField('shot_size','景别',row.shot_size || shotSize)
  if(shotSize && row.shot_size && shotSize!==row.shot_size)errors.push('景别 shot_size 须继承04的 '+shotSize+'，运镜后的落幅另写 end_framing')
  requireField('camera_height','机位高度')
  requireField('camera_angle','拍摄角度')
  requireField('composition','构图')
  requireField('focus_target','具体对焦主体',row.focus_target || row.focus_point)
  requireField('depth_of_field','景深与清晰范围')
  requireField('lighting.key_light','光源及方向',sourceOf(row))
  requireField('color_temperature','色温或冷暖',temperatureOf(row))
  errors.push(...lightErrors(row))
  const frame=row.framing_must_include
  if(Array.isArray(frame)?!frame.length || !frame.every(concrete):!concrete(frame))errors.push('缺少入画范围 framing_must_include')
  if(!concrete(row.camera_motion?.primary))errors.push('缺少主运镜 camera_motion.primary')
  else if(movementOf(move)!=='static'){
    for(const [i,key] of motionFields.entries())requireField('camera_motion.'+key,['起幅','运镜速度与节奏','运镜路径与触发时机','运镜终点及落幅'][i],row.camera_motion[key])
  }
  if(checkAnchor)errors.push(...[cameraFacingError(row),cameraAnchorError(row)].filter(Boolean))
  const stated=movementOf(row.camera)
  if(stated && movementOf(move) && stated!==movementOf(move)){
    errors.push('camera 与 camera_motion.primary 的运镜决定不一致')
  }
  const motion=[move,row.camera_motion?.secondary,row.camera_motion?.description,row.camera_motion?.path,row.camera]
    .map(v=>positiveMotionText(value(v))).join(' ')
  const movingThenHeld=!/固定|static|locked.off/iu.test(move) &&
    /(?:推进|前推|推近|环绕|拉远|横移|平移|上摇|下摇|跟拍|dolly|orbit|tracking)[^固定]{0,64}(?:停稳|到位|结束|完成后|停止移动)[^。；]{0,36}(?:保持固定|固定不动|固定机位)/iu.test(motion) &&
    !/固定.*(?:推进|前推|推近|环绕|拉远|横移|平移|上摇|下摇|跟拍|dolly|orbit|tracking)/iu.test(motion)
  if(!movingThenHeld && /固定|static|locked.off/iu.test(motion) && /推进|前推|推近|环绕|拉远|横移|平移|上摇|下摇|跟拍|dolly|orbit|tracking/iu.test(motion)) errors.push('固定机位与移动摄影冲突，明确运动方式或拆镜')
  if(/(?:环绕|orbit).{0,12}(?:[4-9]\d\d|\d{4,})\s*(?:度|°)/iu.test(motion) && !row.camera_motion?.path) errors.push('多圈环绕须交代路径、速度、越轴过渡和终点')
  return errors
}
export function opticsSlate(row,lock) {
  return [['景别',row?.shot_size],['焦段',row?.focal_length],['光圈',row?.aperture],
    ['机位',[lock?.camera_anchor,lock?.camera_facing,row?.camera_height,row?.camera_angle]],['构图',row?.composition],['入画',row?.framing_must_include],
    ['对焦',row?.focus_target || row?.focus_point],['景深',row?.depth_of_field],['光源',[sourceOf(row||{}),row?.lighting?.fill_light]],['色温',temperatureOf(row||{})],
    ['反差',row?.lighting_contrast],['光质',row?.light_quality],['阴影与辅光',row?.shadow_detail],
    ['运镜',[...motionParts(row?.camera_motion),row?.camera_motion?.secondary]]].map(([k,v])=>`${k}：${value(v)||'待摄影确认'}`).join('\n')
}

// The clipboard payload must stand on its own. Never use film stock or an
// arbitrary lens default to fill an absent DP measurement.
export function cameraInstructions(o={},lock={},lang='zh') {
  const en=lang==='en', parts=[], add=(key,v)=>{
    const s=value(v);if(!s || /待确认|待核|同上|见备注|未知|待定/u.test(s))return
    const text=key+(en?': ':'：')+s
    if(!parts.includes(text))parts.push(text)
  }
  add(en?'Lens':'镜头焦距',o.focal_length);add(en?'Aperture':'光圈',o.aperture)
  add(en?'Shot size':'景别',o.shot_size);add(en?'Height':'机高',o.camera_height);add(en?'Angle':'角度',o.camera_angle)
  add(en?'Camera position':'机位',lock.camera_anchor || o.camera_anchor);add(en?'Facing':'朝向',lock.camera_facing || o.camera_facing)
  add(en?'Focus':'对焦',o.focus_target || o.focus_point);add(en?'Depth of field':'景深',o.depth_of_field)
  add(en?'Composition':'构图',o.composition)
  add(en?'Light source':'光源',sourceOf(o))
  add(en?'Color temperature':'色温',temperatureOf(o))
  add(en?'Contrast':'反差',o.lighting_contrast);add(en?'Light quality':'光质',o.light_quality);add(en?'Shadows':'阴影与辅光',o.shadow_detail)
  add(en?'Keep in frame':'入画',o.framing_must_include);add(en?'Camera movement':'运镜',motionParts(o.camera_motion,en).join(en?', ':'，'))
  return parts.join(en?'; ':'；')
}

// Keep the handoff slate for internal use. In the copied text express the
// same evidence in shooting order, not a second table of labeled fields.
export function cameraProse(o={},lang='zh'){
  if(lang==='en')return cameraInstructions(o,{},lang)
  const fragments=[]
  function add(prefix,raw){
    const s=value(raw).trim().replace(/[。；，]+$/u,'')
    if(!s || /待确认|待核|见备注|待定|同上|未知/u.test(s) || (!prefix && fragments.some(x=>x.includes(s))))return
    const selfDescribing=prefix==='机位在'?/^(?:摄影机|机位|相机|位于|在|从)/u.test(s):
      prefix==='朝向'?/朝向|面向|对准|拍向|朝|正对/u.test(s):prefix==='对焦'?/对焦|焦点|聚焦|跟焦/u.test(s):
      prefix==='机高'?/^(?:机高|机位|离|距离|距|贴|垂直|起幅|与|从|低于|略高|高于)/u.test(s):false
    fragments.push(selfDescribing?s:prefix+s)
  }
  add('镜头焦距：',o.focal_length);add('光圈：',o.aperture);add('',o.shot_size)
  add('机位在',o.camera_anchor);add('朝向',o.camera_facing);add('机高',o.camera_height);add('',o.camera_angle)
  add('对焦',o.focus_target || o.focus_point);add('',o.depth_of_field)
  add('光源为',o.light_source);add('色温',temperatureOf(o))
  add('',o.lighting_contrast);add('',o.light_quality);add('',o.shadow_detail)
  const frame=Array.isArray(o.framing_must_include)?o.framing_must_include.filter(s=>!value(o.composition).includes(s)):o.framing_must_include
  add('画内保留',frame)
  for(const part of motionParts(o.camera_motion))add('',part)
  return fragments.join('，')
}

// Compare a fixed crop only when the director names the optical axis to
// reuse. A shared action axis or matching screen direction is insufficient.
export function cropContinuityErrors(shot,row,prior){
  const lock=shot?.spatial_lock
  const link=value(lock?.camera_anchor).match(/(?:^|[，,。；;\s])(?:沿用?|保持|复用)\s*(CLIP_\d+)(?:原|的)?(?:单反|镜头|相机|摄影机)?光轴/u)
  if(!link || lock.cut_type==='reestablish' || !prior || prior.shot_id!==link[1] || row?.shot_id===link[1])return []
  if(![row,prior].every(c=>/^(?:固定|静止|static|locked)/iu.test(value(c?.camera_motion?.primary))))return []
  const single=(s,re)=>{
    const tokens=[...s.matchAll(re)]
    return tokens.length===1?tokens[0]:null
  }
  const height=c=>single(value(c.camera_height),/距([^，。；\d约]{1,12}?)约?\s*(\d+(?:\.\d+)?)\s*(厘米|米|cm|m)/giu)
  const tilt=c=>single(value(c.camera_angle),/(?:向下|向上|俯角|仰角)?约?\s*(\d+(?:\.\d+)?)\s*(?:°|度)(?:俯角|仰角)?/gu)
  const errors=[],prefix=row.shot_id+' 沿用 '+prior.shot_id+' 固定光轴，'
  const [a,b]=[prior,row].map(height)
  const meters=m=>Number(m[2])*(/厘米|cm/iu.test(m[3])?0.01:1)
  if(a && b && a[1]===b[1] && Math.abs(meters(a)-meters(b))>1e-6 &&
    /保持.{0,32}高度|同一?机位|中心裁切|光心.{0,24}一致/u.test(value(row.camera_height)+value(row.camera_motion?.path)+value(row.composition))){
    errors.push(prefix+'camera_height 与前镜同一参照物的高度不一致（'+a[0]+' / '+b[0]+'）')
  }
  const [p,q]=[prior,row].map(tilt)
  const direction=m=>/俯角|向下/u.test(m[0])?-1:/仰角|向上/u.test(m[0])?1:0
  if(p && q && direction(p) && direction(q) && direction(p)*Number(p[1])!==direction(q)*Number(q[1])){
    errors.push(prefix+'camera_angle 俯仰角不一致（'+p[0]+' / '+q[0]+'）')
  }
  return errors
}

// Cross-check a stated source of the key light against the scene map,
// only on the mapped side. Reflections and subject-relative directions
// are not evidence of a reversed landmark.
export function lightSourceConflict(director,camera,topology){
  const lock=director?.spatial_lock,landmark=value(topology?.landmark),light=value(camera?.lighting?.key_light)
  if(!landmark || !light || lock?.camera_side!=='A' || !/对侧|对面|正对/u.test([lock.camera_anchor,camera.camera_angle].join(' ')) ||
    /反打|背向|反向|越轴|镜像/u.test([lock.camera_anchor,camera.camera_angle].join(' ')))return
  const map=new Map()
  for(const m of landmark.matchAll(/([东西南北])(?:侧)?(?:为|对应)画([左右])/gu)){
    if(map.has(m[1]) && map.get(m[1])!==m[2])return
    map.set(m[1],m[2])
  }
  for(const clause of light.split(/[，,；。;]/u)){
    if(/反[射光]|折射|镜面|不|未|非|散射后|可能|假设/u.test(clause))continue
    const direct=clause.match(/(巷口|路口|窗口|门口|入口|出口|天窗|店门|街口)(?:方向)?的?(?:自然)?(?:散射|柔|日|阳|侧)?[主柔]?光(?:线)?(?:由|从)画([左右])/u)
    const reverse=clause.match(/画([左右])(?:前|后)?(?:上|下)?方?的?(巷口|路口|窗口|门口|入口|出口|天窗|店门|街口)(?:方向)?的?(?:自然)?(?:散射|柔|日|阳|侧)?[主柔]?光/u)
    if(!direct && !reverse)continue
    const name=direct?.[1]??reverse[2],side=direct?.[2]??reverse[1]
    const positions=new Set()
    for(const section of landmark.split(/[，,；。;]/u)){
      if(!section.startsWith(name) || /不|未|无|非|可能|反打|(?:位于|在).*(?:位于|在)/u.test(section))continue
      const match=section.slice(name.length).match(/^(?:(?:及|与|和)[\p{Script=Han}]{1,8})?(?:位于|在)(?:画([左右])|([东西南北])侧)$/u)
      const edge=match && (match[1]||map.get(match[2]))
      if(edge)positions.add(edge)
    }
    if(positions.size===1 && !positions.has(side))return '场景地标登记'+name+'在画'+[...positions][0]+'，摄影主光写为“'+clause+'”。按场景主档复核 lighting.key_light 的光源方位，保留原照明效果、机位和动作，不改场景地标。'
  }
}
