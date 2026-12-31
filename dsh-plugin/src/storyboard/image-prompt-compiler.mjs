import {bilingualImageErrors,imageRequestFields} from './prompt-facts.mjs'
import {spaceText,views,spaceErrors,cameraConflicts} from '../production/scene-space.mjs'
import {shotOptics} from '../production/optics.mjs'
import { assetSheet } from './asset-sheet.mjs'
import {countText,lockShots} from '../prop-counts.mjs'
import {resolveWorldLock} from '../world-lock.mjs'
import {visualContext,visualIssues} from './visual-world.mjs'
import {shotTerms} from '../visual-lock.mjs'
const text = value => typeof value === 'string' ? value.trim() : ''
const strings = value => (Array.isArray(value) ? value : [value]).map(text).filter(Boolean)
const unique = values => [...new Set(values.filter(Boolean))]
const han = /\p{Script=Han}/u
const internal = /(?<![a-z\d_])@?(?:(?:CHAR(?:ACTER)?|CH|PROP|SCENE|SC|BG|OBJ|ASSET|SHOT|VOICE)_[a-z\d_-]+|[cspr]\d+)(?![a-z\d_])/iu
const clean = value => text(value).replace(/\s+/gu, ' ').replace(/[。；，,;]+$/u, '')
const usable = value => {
  const s = clean(value)
  return !s || internal.test(s) || /[{}]|\[object Object\]|```|^(?:待补全?|不变|同上|如前|未提供|未知|无|none|null|undefined)$/iu.test(s) ? '' : s
}
const idOf = value => String(value ?? '').trim().replace(/^@/u, '')
const label = (zh, en, english) => english ? en : zh

/** Final strings are never assembled by serializing state objects. Only visual
 * fields are allowed through; IDs remain in source_asset_ids for the operator. */
export function frameResolver(shot = {}, assets = {}) {
  const names = new Map()
  for (const group of [assets.characters, assets.scenes, assets.props, shot.subjects, shot.cast, shot.prop_states, shot.reference_images]) {
    if (!Array.isArray(group)) continue
    for (const row of group) {
      const name = usable(row?.name || row?.display_name)
      if (!name) continue
      for (const key of [row.asset_id, row.character_id, row.scene_id, row.prop_id, row.id].map(idOf)) {
        if (key && !names.has(key)) names.set(key, name)
      }
    }
  }
  const keys = [...names.keys()].filter(key => /^[a-z0-9_-]+$/iu.test(key)).sort((a,b) => b.length-a.length)
  const tokens = keys.length ? new RegExp('(?<![a-zA-Z0-9_])@?(' + keys.join('|') + ')(?![a-zA-Z0-9_])', 'gu') : null
  return value => {
    const raw = clean(value)
    return names.get(idOf(raw)) || usable(tokens ? raw.replace(tokens, (_, key) => names.get(key)) : raw)
  }
}

const poses = {standing:'站立', sitting:'坐姿', seated_on_chair:'坐在椅上', crouching:'蹲下', lying:'躺卧', walking:'迈步', running:'奔跑', kneeling:'跪姿'}
const stateKeys = ['position_facing','position_and_orientation','position','location','facing','orientation','pose','expression','action_endpoint','action_in','action_out','visible_state','description','outfit','costume','costume_state','weather','environment','人物站位','服装状态','环境状态','朝向','表情','动作落点','姿态']
function describeState(state, resolve, english) {
  if (typeof state === 'string') return resolve(state)
  if (!state || typeof state !== 'object') return ''
  const words = (zh, en) => label(zh, en, english)
  const join = pieces => unique(pieces).join(words('，', ', '))
  const values = (row, keys) => keys.flatMap(key => strings(row?.[key]).map(resolve).filter(Boolean))
  function pose(row) {
    if (typeof row === 'string') return resolve(row)
    const held = values(row, ['held_props','手持道具','手持物'])
    const posture = resolve(row?.posture)
    return join([...values(row,stateKeys), !english && Object.hasOwn(poses,posture) ? poses[posture] : posture.replaceAll('_',' '),
      ...[['left_hand','左手','left hand '],['right_hand','右手','right hand ']].flatMap(([k,zh,en])=>values(row,[k,zh]).map(v=>words(zh,en)+v)),
      held.length ? words('手持','holding ')+held.join(words('、',', ')) : ''])
  }
  const rows = (table, describe) => Object.entries(table || {}).map(([key,row]) => {
    const detail = describe(row)
    const name = resolve(row?.name || row?.asset_id || row?.character_id || row?.prop_id || (Array.isArray(table) ? '' : key))
    return detail && [name, detail].filter(Boolean).join(words('：',': '))
  }).filter(Boolean)
  const people = rows(state.characters, pose)
  const props = rows(state.props, row => {
    if (typeof row === 'string') return resolve(row)
    const holder = resolve(row?.holder)
    return join([...values(row,['position','location','condition','object_state','state','state_delta']), holder && words(`由${holder}持有`,`held by ${holder}`)])
  })
  return unique([people.length ? join(values(state,['weather','environment','环境状态','action_endpoint','action_in','action_out'])) : pose(state), ...people, ...props, ...values(state,['prop_state','state','道具状态'])]).join(words('；','; '))
}

export function compileBoundaryFrame(shot = {}, boundary = 'start', options = {}) {
  const state = boundary === 'end' ? shot.end_state ?? shot.endState : boundary === 'start' ? shot.start_state ?? shot.startState : options.state
  const resolve = frameResolver(shot, options.assets || {})
  const zhState = describeState(state, resolve, false)
  const enState = describeState(state, resolve, true)
  const english = !han.test(enState) && /[a-z]{2}/iu.test(enState)
  const scene = resolve(shot.scene_name || shot.scene || shot.scene_title || shot.global_env_lock?.location || shot.scene_id)
  const people = unique([...(Array.isArray(shot.subjects) ? shot.subjects.map(row => resolve(row?.name || row?.asset_id)) : []), ...strings(shot.character_ids).map(resolve)])
  const context = people.filter(name => !zhState.includes(name)).join(english ? ', ' : '、')
  if(!shot.prop_counts?.length) shot=lockShots([shot],options.assets?.props)[0]
  const detail = english ? enState : zhState
  const optics=shotOptics(shot)
  const frame=boundary==='start'?optics.camera_motion?.start_framing:optics.camera_motion?.end_framing
  const view=boundary==='end'?views(shot.spatial_lock).at(-1):shot.spatial_lock?.view
  const placement=spaceText(shot.spatial_lock,resolve,{view})
  const composition=[placement,frame || optics.shot_size,optics.camera_angle,view?.anchor||optics.camera_anchor,view?.facing||optics.camera_facing,optics.camera_height,
    optics.focal_length,optics.aperture,optics.focus_target || optics.focus_point,optics.depth_of_field,
    optics.lighting_contrast,optics.light_quality,optics.shadow_detail,optics.lighting?.fill_light,
    optics.color_temperature || optics.white_balance || optics.lighting?.color_temperature,
    view?.anchor?'':optics.composition,optics.framing_must_include].flat().map(resolve).filter(Boolean).join(english?', ':'，')
  const refs = unique([shot.scene_id, ...strings(shot.character_ids), ...strings(shot.prop_ids), ...strings(shot.refs), ...(Array.isArray(shot.subjects) ? shot.subjects.map(row => row?.asset_id) : [])].map(idOf))
  const task = compileImagePrompt({
    prompt_id: `${shot.shot_id || shot.id || 'shot'}_${boundary}_frame`, subject: context, scene,
    visual_specs:shot.visual_specs,world_defaults:shot.world_defaults, character_ids:shot.character_ids, prop_ids:shot.prop_ids, prop_counts:shot.prop_counts,
    action: detail, description:countText(shot,english?'en':'zh',boundary), composition,
    lighting: resolve(optics.light_source || optics.lighting?.key_light || optics.lighting || shot.global_env_lock?.lighting || shot.global_env_lock?.key_light_direction || shot.global_env_lock),
    style: resolve(shot.tone_style || options.toneStyle || shot.visual_style),
    reference_asset_ids: refs, locked_fields: shot.locked_fields, negative_constraints: shot.negative_constraints,
  }, { ...options, aspect: options.aspect || shot.aspect_ratio || '16:9', mode: 'keyframe' })
  if (!detail) task.missing.push(`${boundary}_state`)
  const problems=spaceErrors(shot,options.assets?.scenes?.find?.(s=>idOf(s.id)===idOf(shot.scene_id)),resolve)
  problems.push(...cameraConflicts([detail,composition].join('。'),shot.spatial_lock,resolve,view))
  if(problems.length)return {...task,boundary,status:'blocked',missing:problems,prompt:'',prompt_zh:'',prompt_en:''}
  if(shot.quantity_errors?.length) return {...task,boundary,status:'blocked',missing:shot.quantity_errors,prompt:'',prompt_zh:'',prompt_en:''}
  return { ...task, boundary, shot_id: idOf(shot.shot_id || shot.id) }
}

// These are authoring strategies, not API support or compliance claims.
function renderImage(parts, model, kind, aspect, english, hasRefs, input) {
  const say = (zh, en) => label(zh, en, english)
  const family = model.toLowerCase().replace(/[-_\s]/g,'')
  const content = kind === 'keyframe'
    ? unique([say('单幅电影静帧，画面仅表现这一瞬间','Single cinematic still showing one instant'), ...parts.map(clean)])
    : [assetSheet(kind,input).apply(unique(parts.map(clean)).join(say('。','. ')), english)]
  const ratio = say(`${aspect} 画幅`,`${aspect} aspect ratio`)
  if (family.includes('midjourney')) return `${content.join(', ')} --ar ${aspect}`
  if (family.includes('sdxl') || family.includes('stablediffusion')) return [...content,ratio].join(', ')
  if (family.includes('flux')) return [...content,say('轮廓、光照与表面纹理自然衔接','Coherent contours, illumination and surface textures'), ratio].join(say('。','. '))
  const instruction = family.includes('nanobanana')
    ? (hasRefs ? say('保留参考图中主体的身份和比例，只更改下文明确指定的内容','Preserve identity and proportions from the references; change only the specified details') : say('建立可供后续编辑的清晰主体轮廓','Establish clear subject boundaries for later edits'))
    : family.includes('seedream') ? say('主体与背景分层明确，细节服从统一光源','Separate subject and background with consistent lighting')
    : family.includes('gptimage') ? say('请按以下构图生成一幅图，保持所述位置关系，不添加画外元素','Create one image with the specified spatial relationships and only the described elements') : ''
  const ordered = kind==='keyframe' ? [instruction,...content,ratio] : [...content,instruction,ratio]
  return ordered.filter(Boolean).join(say('。','. '))+say('。','.')
}

export function compileImagePrompt(input = {}, options = {}) {
  const mode = options.mode || 'asset'
  if (!['asset','keyframe'].includes(mode)) throw Object.assign(new Error(`unknown image prompt mode: ${mode}`), {code:'BAD_REQUEST'})
  const language = options.language || 'both'
  const model = clean(options.imageModel || options.image_model || input.image_model || input.target_model) || '通用'
  const aspect = text(options.aspect || input.aspect_ratio) || '16:9'
  const kind = mode === 'keyframe' ? mode : input.kind || input.asset_kind || 'asset'
  const lock=resolveWorldLock(options.world_defaults,input.world_defaults,input.era_env_lock)
  const refs = unique(strings(input.reference_asset_ids || input.refs).map(idOf))
  const anchors = strings(input.visual_anchors || input.anchors).map(usable).filter(Boolean)
  const action = usable(input.action || input.action_process)
  const source = unique([usable(input.subject || input.name || input.character_name), ...anchors, usable(input.description), usable(input.scene || input.scene_description), action,
    usable(input.composition || input.camera_plan), usable(input.lighting || input.light), usable(input.style || input.visual_style || input.tone_style)])
  const missing = [], warnings = []
  const base = usable(input.prompt_zh || input.prompt)
  const en = usable(input.prompt_en || input.english_prompt)
  const zhBody = han.test(base) ? base : ''
  const enBody = en && !han.test(en) ? en : base && !han.test(base) && /[a-z]/iu.test(base) ? base : ''
  const hasChinese = source.some(part => han.test(part))
  const hasDetails = anchors.length || usable(input.description) || zhBody || enBody
  if (mode === 'asset' && !hasDetails) missing.push('visual_anchors')
  if (mode === 'keyframe' && !action) missing.push('action')
  if (!/^\d{1,4}:\d{1,4}$/u.test(aspect) || aspect.split(':').some(v => !Number(v))) missing.push('aspect_ratio')
  if (input.status === 'rejected' || input.missing_anchors || input.prompt_quality?.valid === false) missing.push('asset_quality')
  const zhDetails = mode === 'keyframe' || anchors.length || usable(input.description)
  const zhParts = zhBody ? [zhBody, ...anchors.filter(a=>!zhBody.includes(a)), usable(input.style)] : hasChinese && zhDetails ? source : []
  const enParts = enBody ? [enBody, ...anchors.filter(a=>!han.test(a)&&!enBody.includes(a)), !han.test(input.style) && usable(input.style)] : !hasChinese ? source : []
  missing.push(...visualIssues(lock,...source,base,en),...bilingualImageErrors({prompt_zh:zhBody,prompt_en:en}))
  for(const [parts,isEnglish] of [[zhParts,false],[enParts,true]]) {
    if(!parts.length) continue
    for(const term of shotTerms(input,isEnglish)) if(!parts.join(' ').includes(term)) parts.push(term)
    const context=visualContext(kind,lock,input,isEnglish,parts.join(' '))
    if(context) parts.push(context)
  }
  const zh = !missing.length && zhParts.length ? renderImage(zhParts,model,kind,aspect,false,refs.length,input) : ''
  const english = !missing.length && enParts.length ? renderImage(enParts,model,kind,aspect,true,refs.length,input) : ''
  if (!missing.length && (!zh || !english)) warnings.push(zh ? '缺少独立英文稿，未伪造翻译' : '缺少独立中文稿，未伪造翻译')
  const prompt = language === 'en' ? english : language === 'zh' ? zh : zh || english
  const directions=mode === 'asset' ? assetSheet(kind,{...input,world_defaults:lock}).fields : {negative_prompt: unique(['text, subtitles, watermark, logo, split screen, collage',lock.forbidden_items, ...strings(input.negative_constraints || input.negative_prompt).map(usable)]).join(', ')}
  if (!prompt && !missing.length) missing.push(`prompt_${language}`)
  return {
    prompt_id: String(input.prompt_id || input.asset_id || input.shot_id || ''), mode, kind, target_model:model,
    status: missing.length ? 'blocked' : 'draft', source_asset_ids: refs, inherited_locks: strings(input.locked_fields || input.visual_locks),
    aspect_ratio: aspect, prompt, prompt_zh:zh, prompt_en:english,
    ...directions,
    request_fields:imageRequestFields(prompt,prompt===english?directions.negative_prompt_en||directions.negative_prompt:directions.negative_prompt,options.imageCapability?.negative_field),
    missing, warnings,
  }
}
