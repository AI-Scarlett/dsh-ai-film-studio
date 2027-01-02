import {emptyHolder,holdingError,checkActionText} from '../production/action-consistency.mjs'
import {purposeCue,purposeFor} from './prompt-facts.mjs'
import {mapPromptQuotes,promptQuotes,visualQuote} from './prompt-quotes.mjs'
import {spaceText,screenText,viewAt} from '../production/scene-space.mjs'
import { POSTURES,MOVES } from "./intent-rules.mjs"
import { dialogueText, voiceOverPrefix } from './audio-policy.mjs'
import { PHYSICAL_FIELDS } from "../rules-config.mjs"
import {movementOf} from './staging.mjs'
import {shotOptics,cameraInstructions} from '../production/optics.mjs'
import {describeLock,safeLock} from '../production/spatial-fields.mjs'
import {
  resolveDialogueMode,
  localizeSpeakingRate,
  translateSkeletonField,
  isFaceCloseFraming,
  isDetailCloseFraming,
  isBelowWaistText,
  stripStaticTermsForDynamicShot,
  resolveToneStyle,
  resolveFrameContinuity,
} from "./prompt-linter.mjs"

const internalCaseInsensitive = /@R\d+|@?(?:CH|CHAR|BG|PROP|SCENE|SC|SHOT|ACT|ASSET|CHARACTER|OBJ|BEAT|VOICE)_[a-z\d_-]+|@(?:char|prop|scene)\d+/iu
const internalUppercaseId = /\b[A-Z]\d+\b/u
const isInternalId = (value) => internalCaseInsensitive.test(value) || internalUppercaseId.test(value)
const cleanId = id => String(id || "").replace(/^@/,"")
const flat = (value, zh = false) => {
  if (value == null) return ""
  if (Array.isArray(value)) return value.map(v => flat(v, zh)).filter(Boolean).join("，")
  if (typeof value === "object") {
    return Object.entries(value).map(([k, v]) => {
      if (zh && (k === "posture" || k === "start_posture" || k === "end_posture") && typeof v === "string" && Object.hasOwn(POSTURES, v)) {
        return POSTURES[v]
      }
      return flat(v, zh)
    }).filter(Boolean).join("，")
  }
  return String(value).trim()
}
const lexicon = {
  pick_up:"拿起", put_down:"放下", turn_around:"转身", right_hand:"右手", left_hand:"左手",
  walk_to:"走到", run_to:"跑向", step_back:"后退一步", step_forward:"向前一步", hand_over:"递给",
  receive:"接住", take_from:"从……接过", release:"松开", grip:"握紧", hold:"扶住", support:"支撑",
  reach_for:"伸手去拿", touch:"触碰", point_at:"指向", push:"推", pull:"拉", open:"打开", close:"合上",
  sit_down:"坐下", stand_up:"站起", kneel_down:"跪下", crouch_down:"蹲下", lie_down:"躺下",
  look_at:"看向", look_away:"移开视线", glance_at:"瞥向", nod:"点头", shake_head:"摇头",
  turn_head:"转头", raise_hand:"抬手", lower_hand:"放下手", lift:"抬起", lower:"放低", carry:"抱着移动",
  put_on:"穿上", take_off:"脱下", enter:"进入", exit:"离开", approach:"靠近", retreat:"退开",
  lean_forward:"向前倾", lean_back:"向后仰", fall_down:"摔倒", get_up:"起身", catch:"接住",
  stumble:"踉跄", collide:"碰撞", embrace:"拥抱", resist:"挣扎抵抗", follow:"跟随", lead:"带领",
  right_to_left:"从右向左", left_to_right:"从左向右", clockwise:"顺时针", counterclockwise:"逆时针",
  slow_motion:"慢动作", fast_motion:"快速动作", stillness:"静止状态", environment_motion:"环境动态",
}
// Use the same localized motion for assembly, export and rewrite checks.
export function deliveryOptics(shot,lang){
  const o=shotOptics(shot), m=o.camera_motion || {}
  const local=k=>lang==='zh'?MOVES[k] || k:k
  const descriptive=shot.camera && shot.camera!==m.primary && movementOf(shot.camera) && movementOf(shot.camera)===movementOf(m.primary)
  const primary=descriptive?shot.camera:local(m.primary)
  return {...o,camera_motion:{...m,primary,secondary:local(m.secondary),speed:translateSkeletonField('speed',m.speed,lang)}}
}

export function resolver(shot,assets,lang) {
  const labels = new Map()
  for (const row of [...(assets.characters || []),...(assets.scenes || []),...(assets.props || []),...(shot.cast || []),...(shot.subjects || []),...(shot.reference_images || []),...(shot.prop_states || [])]) {
    const label=String(row.name || row.display_name || "").trim()
    if (!label || isInternalId(label)) continue
    for (const key of [row.asset_id,row.character_id,row.scene_id,row.prop_id,row.id].filter(Boolean)) labels.set(cleanId(key),label)
  }
  const ordered = [...labels].sort(([a],[b])=>b.length-a.length)
  return value => {
    let result=flat(value, lang==="zh")
    for (const [key,label] of ordered) {
      if (key===label || !key) continue
      const safe=key.replace(/[.*+?^$()|[\]\\]/g,"\\$&")
      result=result.replace(new RegExp("(?<![a-zA-Z0-9_])@?"+safe+"(?![a-zA-Z0-9_])","gu"),()=>label)
    }
    if (lang==="zh") {
      result=result.replace(/\b([a-z]+(?:_[a-z]+)+)\b/gu,token=>{
        const normalized=token.toLowerCase()
        if (Object.hasOwn(lexicon,normalized)) return lexicon[normalized]
        return token.replaceAll("_"," ")
      })
    }
    return result.replace(/\b([a-z]+(?:_[a-z]+)+)\b/g,token=>token.replaceAll("_"," "))
  }
}

// Strip only a demonstrable speaker prefix. A colon inside the line belongs to the writer.
export function dialogueContent(shot = {}) {
  const speaker = cleanId(shot.dialogue_speaker || shot.speaker || shot.dialogue?.speaker).trim()
  const raw = dialogueText(shot).trim()
  const names = new Set([speaker, voiceOverPrefix(raw)])
  for (const row of shot.subjects || []) {
    const aliases = [row?.asset_id, row?.id, row?.name].map(cleanId).filter(Boolean)
    if (aliases.includes(speaker)) aliases.forEach(name => names.add(name))
  }
  const pair = raw.match(/^([^：:\n]+)[：:]\s*(.+)$/su)
  const value = pair && names.has(cleanId(pair[1].trim())) ? pair[2] : raw
  const {spans,errors}=promptQuotes(value)
  // Legacy shot input may carry one stray outer delimiter. Never strip
  // a correctly paired phrase at the beginning or end of a longer line.
  if(errors.length)return value.replace(/^[“”"「『]|[“”"」』]$/gu, "").trim()
  const outer=spans[0]
  return outer?.start===0 && outer.end===value.length ? outer.body.trim() : value
}

export function voiceTone(shot) {
  const tone = shot.voice_profile?.tone || shot.dialogue?.tone || shot.tone
  // Legacy shots use tone to identify the channel, not a vocal direction.
  return /^(?:内心独白|独白|画外音|旁白|voice[_ -]?over|on_screen)$/iu.test(tone) ? '' : tone
}

const placeholder = /^(?:具体)?(?:既定位置|叙事方向|本镜既定状态|动作落点位置|画面位置及朝向|位置和朝向|待补充|待填写)[。.]?$/u
const propId = prop => prop?.asset_id || prop?.prop_id || prop?.id || prop?.name || prop
const propList = row => Array.isArray(row?.held_props) ? row.held_props.map(propId) : []

// The IR also contains rigging, validation flags and per-entity copies of the root
// state. Only describe visible facts; never flatten the entire state into prose.
function describeState(state, render, zh, previous, close, assets, errors, scene='') {
  if (!state || typeof state !== 'object') return placeholder.test(render(state)) ? '' : render(state)
  const pieces = []
  // Legacy shots can copy the entire blocking paragraph into every entity.
  // Collapse only shared prose, not short per-person facts such as “站立”.
  const seen = new Set(), holdings = new Set(), shared = new Map()
  const keyOf = value => value.trim().replace(/[。.;；]+$/u,'')
  const pair = (owner, prop) => JSON.stringify([cleanId(owner),cleanId(prop)])
  const props = new Set([...(assets.props || []).map(p=>p?.name),...Object.keys(state.props || {}).map(render),...Object.values(state.characters || {}).flatMap(propList).map(render)].filter(p=>typeof p==='string' && p))
  const actors = Object.entries(state.characters || {}).map(([id,row])=>render(row?.name || id).replace(/^\d+岁/u,'')).filter(Boolean)
  const nonActors=new Set([...(assets.props||[]),...(assets.scenes||[])].map(a=>a.name))
  const actorNames=new Set([...actors.filter(a=>!nonActors.has(a)),...(assets.characters||[]).map(c=>c.name).filter(Boolean)])
  const validProp=(value,label)=>{
    if(!label || emptyHolder(label) || placeholder.test(label))return false
    const error=holdingError(label,actorNames)
    if(error || /^@?(?:CHAR|BG|SCENE|SC)_/u.test(String(value))){
      errors.push(error || 'held_props 仅可登记可持道具，请核对 '+label)
      return false
    }
    return true
  }
  const rootFacts = new Set()
  for (const [id,person] of Object.entries(state.characters || {})) {
    for (const prop of propList(person)) holdings.add(pair(id,prop))
  }
  const describe = (row, old, name, group, id) => {
    if (!row || typeof row !== 'object') return
    const parts = []
    const add = (key, prefix = '') => {
      const value = render(row[key])
      if (!value || placeholder.test(value) || value === render(old?.[key]) || (close && isBelowWaistText(value))) return
      if ((key==='held_props' || key==='手持道具') && !validProp(row[key],value))return
      const fact = keyOf(value)
      if (!group) rootFacts.add(fact)
      // Never drop an unnamed pose shared by different actors or two props.
      if (!prefix && (rootFacts.has(fact) || (fact.length >= 12 && /[，,。；;]/u.test(fact) && actors.some(actor=>fact.includes(actor))))) {
        if (seen.has(fact)) return
        seen.add(fact)
      }
      parts.push(prefix && !value.startsWith(prefix) ? prefix + value : value)
    }
    for (const key of ['position_facing','position','location','action_in','action_out','state','condition','environment','weather','costume','人物站位','服装状态','手持道具','环境状态']) add(key)
    add('left_hand',zh ? '左手' : 'left hand ')
    add('right_hand',zh ? '右手' : 'right hand ')
    if (!Array.isArray(row.held_props)) add('held_props',zh ? '手持' : 'holding ')
    for (const prop of propList(row)) {
      if (propList(old).some(p=>cleanId(p)===cleanId(prop))) continue
      if (!group && Object.values(state.characters || {}).some(person=>propList(person).some(p=>cleanId(p)===cleanId(prop)))) continue
      const label=render(prop)
      if (!validProp(prop,label)) continue
      if (zh && actors.length===1 && scene.includes(actors[0]) && ['手持','握住','拿着','拎着','托着','抱着','手拎'].some(verb=>scene.includes(verb+label))) continue
      // Prefer the explicit hand over a second generic holding clause. Only
      // expand a shortened noun when it identifies a unique registered prop.
      const mentioned = [...parts,...pieces.filter(part=>actors.length===1 || (name && part.includes(name.replace(/^\d+岁/u,''))))].some((part,i)=>{
        if (!zh) return /hold|carr/iu.test(part) && part.includes(label)
        const match=part.match(/(?:手持|手握|拎|拿|托|抱|提|握住)(?:着|住)?([^，。；、]{2,})(?=[，。；、]|$)/u)
        if (!match) return false
        const noun=match[1]
        if (noun===label) return true
        if (!label.endsWith(noun) || [...props].filter(p=>p.endsWith(noun)).length!==1) return false
        const at=match.index+match[0].length
        const expanded=part.slice(0,at-noun.length)+label+part.slice(at)
        if (i<parts.length) parts[i]=expanded
        else pieces[pieces.indexOf(part)]=expanded
        return true
      })
      if (!mentioned) parts.push((zh?'手持':'holding ')+label)
    }
    if (row.holder && row.holder!==old?.holder && !holdings.has(pair(row.holder,id))) {
      const holder = render(row.holder)
      if(holder && !emptyHolder(holder) && !placeholder.test(holder)){
        if(/^(?:向[内外])?(?:敞开|关闭|开启|打开|紧闭|半开|虚掩|闭合)(?:状态)?$/u.test(holder))
          errors.push('holder 请将开合状态写入 condition')
        else if(group!=='props' || validProp(id,name))parts.push(zh ? `由${holder}持有` : `held by ${holder}`)
      }
    }
    if (parts.length) {
      const visible = [...new Set(parts)].join(zh ? '，' : ', ')
      const lead = name && row.position && parts[0] === render(row.position)
        ? (zh ? `${name}${old ? '停在' : '位于'}` : `${name} ${old ? 'settles at' : 'is at'} `) : ''
      const selfNamed = name && (visible.startsWith(name) || (zh && visible.startsWith(name.replace(/^\d+岁/u,''))))
      if (group==='characters' && name && !selfNamed && !lead) {
        if (!shared.has(visible)) shared.set(visible,new Set())
        shared.get(visible).add(name)
      } else pieces.push(selfNamed ? visible : lead ? lead + visible : [name,visible].filter(Boolean).join(zh ? '，' : ', '))
    }
  }
  describe(state,previous,'')
  for (const group of ['characters','props']) {
    for (const [id,row] of Object.entries(state[group] || {})) {
      const name = render(row?.name || id)
      describe(row,previous?.[group]?.[id],isInternalId(name) ? '' : name,group,id)
    }
    if (group==='characters') for (const [fact,names] of shared) pieces.push([...names].join(zh?'与':' and ')+(zh?'，':', ')+fact)
  }
  if (!pieces.length && !previous && Object.values(state).some(v=>typeof v==='string' && placeholder.test(v))) errors.push('起幅位置为占位词，请补充具体站位与朝向')
  return [...new Set(pieces)].join(zh ? '；' : '; ')
}

export function assembleBody(shot,capability,assets,references,silent,errors,options={}) {
  const zh=capability.lang==="zh"
  const render=resolver(shot,assets,capability.lang)
  const separator=zh ? "。" : ". "
  const join = values=>[...new Set(values.map(render).map(v=>v.replace(/[。.\s]+$/u,"")).filter(Boolean))].join(separator)
  const closeFraming = isFaceCloseFraming(shot)
  const detailFraming = isDetailCloseFraming(shot)
  const dialogueMode = resolveDialogueMode(shot)
  const line = dialogueContent(shot)
  const phrase = values => [...new Set(values.map(render).map(s=>s.replace(/[，,。.;；\s]+$/u, '')).filter(Boolean))].join(zh ? '，' : ', ')
  const named = new Set()
  const defs=[],locks=[],negativeLocks=[]
  const humanSubjects = (shot.subjects || []).filter(s => !["environment","object","prop","vehicle","voice"].includes(s?.kind))
  for (const [i,subject] of (shot.subjects || []).entries()) {
    const id=subject.asset_id || subject.id
    const label=render(subject.name || id)
    if (!label || isInternalId(label) || !subject.name && label===id || named.has(label)) {errors.push("主体缺少唯一可读名称 "+id); continue}
    named.add(label)
    const subjectReferences=references.filter(r=>cleanId(r.character_id || r.asset_id)===cleanId(id))
    const refs=subjectReferences.filter(r=>!r.purpose || ['identity','outfit'].includes(r.purpose))
    if (/^@?BG_/i.test(id) && !refs.length) errors.push("背景人物没有已绑定的独立参考图")
    if (subject.kind==="voice") { if (!silent) defs.push((zh?"画外音 ":"Voice-over ")+label); continue }
    const posture=zh ? POSTURES[subject.posture] : subject.posture
    const hasApprovedIdentityReference=subjectReferences.some(reference => (!reference.purpose || reference.purpose==='identity') && /^identity_/.test(String(reference.role || "")) && reference.status === "approved")
    const asset = assets.characters?.find(row=>cleanId(row?.id || row?.asset_id || row?.character_id)===cleanId(id))
    const appearance=hasApprovedIdentityReference || shot.story_date ? "" : shot.visual_dna?.find?.(r=>r && cleanId(r.character_id)===cleanId(id))?.anchors || subject.identity || subject.appearance || (zh ? asset?.anchors : asset?.anchors_en || asset?.anchors)
    const index=capability.prompt_template==="h3_six_section" ? "<Subject "+(i+1)+">" : ""
    const visibleAppearance = (Array.isArray(appearance) ? appearance : [appearance]).filter(value=>!closeFraming || !isBelowWaistText(render(value)))
    const description = phrase([...visibleAppearance,closeFraming || (!subject.relative_position && !appearance) ? '' : posture,subject.relative_position])
    if (refs.length || index || description) {
      const identity = [refs.map(r=>r.label).join(' '),index,label].filter(Boolean).join(' ')+[...new Set(refs.map(r=>purposeCue(r,!zh)))].join('')
      defs.push(description ? `${identity}${zh ? '：' : ': '}${description}` : identity)
    }
    // 正负向词隔离：正向只写构图与主体数量，防分身/镜像移至 negative_prompt
    if (zh) {
      if (humanSubjects.length === 1 && humanSubjects.includes(subject)) locks.push(`单人画面，仅${label}入镜`)
      negativeLocks.push("不出现分身、镜像或重复主体")
    } else {
      locks.push(humanSubjects.length === 1 ? `Single subject framing of ${label}` : `Exactly ${subject.count} instance${subject.count===1?"":"s"} of ${label}`)
      negativeLocks.push("duplicate subject, mirror copy, extra person")
    }
  }
  if (zh && humanSubjects.length > 1) locks.push(`保持${humanSubjects.map(s=>render(s.name || s.asset_id)).join('与')}的相对站位`)
  for (const ref of references) {
    if (!ref.label || /^(start_frame|end_frame|first_frame|last_frame)$/.test(ref.role)) continue
    const name = render(ref.name || ref.asset_id)
    if (name && !defs.some(def => def.includes(ref.label) && def.includes(name))) defs.push(ref.label+' '+name+purposeCue(ref,!zh))
  }
  const mediaUses=[]
  if(!['i2v','t2v','start_end'].includes(options.modality)){
    for(const [key,media,isVoice] of [['reference_videos','Video',false],['reference_audios','Audio',true]]){
      for(const [i,item] of (Array.isArray(shot[key])?shot[key]:[]).entries()){
        if(!item || silent && isVoice)continue
        const purpose=purposeFor(item)||(isVoice?'voice':'action')
        if(isVoice && purpose!=='voice'){
          errors.push('音频参考只能约束声音，不提供可见主体或机位')
          continue
        }
        const slot=capability.prompt_template==='h3_six_section'?'<'+media+' '+(i+1)+'>':
          (zh?(isVoice?'音频参考':'视频参考'):(media+' reference '))+(i+1)
        const cue=slot+purposeCue({purpose},!zh)
        if(isVoice)mediaUses.push(cue)
        else defs.push(cue)
      }
    }
  }
  // An action describes the whole operation. Its destination is not
  // necessarily visible in the first of several authored phases.
  const operations = new Map()
  const actions = (shot.actions || []).map(a=>{
    if (!a || typeof a!=="object") return render(a)
    if (zh && typeof a.verb === "string" && /^[a-z]+(?:_[a-z]+)+$/iu.test(a.verb) && !Object.hasOwn(lexicon,a.verb.toLowerCase())) {
      errors.push(`中文提示词动作词缺少词条翻译：${a.verb}`)
    }
    const [who,limb,verb,target,from,to,before,after]=[a.actor_id,a.body_part,a.verb,a.target_id,a.source_position,a.target_position,a.state_before,a.state_after].map(render)
    const chinese = zh && /\p{Script=Han}/u.test(verb)
    // A self target describes posture, not an object to append to an already complete verb.
    const locationTarget=/^@?(?:SCENE|SC)_/u.test(a.target_id) || assets.scenes?.some(s=>s.name===target)
    const object = (locationTarget && /(?:胸口|肩膀|额头|手腕|掌心|双眼)$/u.test(verb)) || verb.endsWith(target) || target===who || /齐声|同时开口/u.test(verb) ? '' : target
    const held = shot.start_state?.characters?.[cleanId(a.actor_id)]?.held_props || shot.start_state?.held_props
    const carried = Array.isArray(held) && held.length===1 ? render(held[0]?.name || held[0]?.asset_id || held[0]) : ''
    const prop = carried && !emptyHolder(carried) && !holdingError(carried,named) && !verb.includes(carried) && !object.includes(carried) && /^(?:递到|递给|交给|送到|送给)$/u.test(verb) ? `把${carried}` : ''
    const core = chinese ? `${who}${limb && !verb.includes(limb) ? '用'+limb : ''}${prop}${verb}${object}`
      : zh ? [who,limb,verb,object].filter(Boolean).join(' ') : `${who} ${verb} ${object} with ${limb}`
    const validFrom = placeholder.test(from) ? '' : from, validTo = placeholder.test(to) ? '' : to
    if (from!==validFrom || to!==validTo) errors.push('动作路径含占位词，请补充真实起点与落点')
    const path = validFrom && validTo && validFrom!==validTo ? (chinese ? `动作从${validFrom}延伸到${validTo}` : `from ${validFrom} to ${validTo}`) : validFrom || validTo
    const visible = PHYSICAL_FIELDS.filter(k=>!shot.action_phases?.some(p=>p.action_id===a.action_id && p[k])).map(k=>a[k]).filter(v=>typeof v==='string' && !(closeFraming && isBelowWaistText(v)))
    if(a.action_id)operations.set(a.action_id,{who,before,core,path,verb,limb,object})
    return phrase([before,core,path,...visible,shot.action_phases?.length ? '' : after])
  })
  const shown=new Set()
  const phases=(shot.action_phases || []).map((p,phaseIndex)=>{
    const index=shot.actions?.findIndex(a=>a?.action_id===p.action_id)
    const anchor=shown.has(index) ? "" : actions[index]
    shown.add(index)
    const detail = render(p.motion)
    const contacts = (Array.isArray(p.contact_points) ? p.contact_points : []).map(render).filter(c=>c && (detailFraming || !/脚|鞋|地面|shoe|floor|ground|feet|toes?/iu.test(c)) && !detail.includes(c) && !(closeFraming && isBelowWaistText(c)))
    const last = shot.action_phases[phaseIndex+1]?.action_id !== p.action_id
    const landing = last ? render(shot.actions?.[index]?.state_after) : ''
    const motion = anchor?.includes(detail) || landing.startsWith(detail) ? '' : detail
    const view=shot.spatial_lock?.cuts?.length && viewAt(shot.spatial_lock,p.t)
    const placement=view?screenText(shot.spatial_lock,render,view):''
    const operation=operations.get(p.action_id)
    const related=operation && shot.action_phases.filter(v=>v.action_id===p.action_id)
    const staged=related?.length>1 && related.every(v=>v.motion && v.actor && render(v.actor)===operation.who)
    const first=staged && related[0]===p, finish=staged && related.at(-1)===p
    // Per-phase physics overrides a shot-wide default. Never promote
    // the final object state into an earlier beat.
    const physical=key=>{
      const value=p[key] ?? (staged && (key==='object_state_before'?first:finish) &&
        !related.some(row=>row[key]) ? shot.actions[index]?.[key] : '')
      const fact=typeof value==='string'?render(value):''
      return fact && !detail.includes(fact) && !(closeFraming && isBelowWaistText(fact))?fact:''
    }
    const preceding=physical('object_state_before'), following=physical('object_state_after')
    const dynamics=PHYSICAL_FIELDS.filter(k=>!k.startsWith('object_state_')).map(physical)
    const extra=[...contacts,p.contact_relation,p.interaction_order,...dynamics]
    if(staged){
      const {who,before,core,path,verb,object,limb}=operation
      const lead=detail.startsWith(who)?detail:who+(zh && /\p{Script=Han}/u.test(detail)?'':' ')+detail
      const complete=[verb,object,limb].every(v=>!v || detail.includes(v))
      // A hold or settle describes the result. Keep the path on this
      // final beat, but don't repeat the lift after the hand has stopped.
      const settle=finish && /停住|停在|静止|保持不动|\b(?:stops?|holds? still|comes? to rest|settles?)\b/iu.test(detail)
      const move=finish?[!complete?core:'',path]:[]
      return p.t+' '+phrase([placement,first?before:'',preceding,...(settle?move:[]),lead,...extra,
        ...(settle?[]:move),following,finish && !detail.includes(landing)?landing:''])
    }
    return p.t+" "+phrase([placement,preceding,anchor,motion,...extra,following,motion.includes(landing) ? '' : landing])
  })
  const optics=deliveryOptics(shot,capability.lang),motion=optics.camera_motion
  const camera=phrase([cameraInstructions(optics,{},capability.lang),
    safeLock(shot.spatial_lock)?describeLock(shot.spatial_lock,render,{omitCamera:true}):spaceText(shot.spatial_lock,render,{includeMap:!shot.spatial_lock?.cuts?.length}),
    motion.secondary && (motion.relation==="sequential" ? (zh?"随后":"then ") : (zh?"同时":"while "))+motion.secondary,motion.stabilizer])

  // 规范 r2v / MiniMax H3 口型绑定与语速本地化
  let speech = ""
  if (!silent && String(line || "").trim()) {
    const quotedLine = zh ? `“${line}”` : `"${line}"`
    const speaker = render(shot.dialogue_speaker || shot.dialogue?.speaker || shot.speaker || "")
    const speakerName = !zh && /^(旁白|画外音)$/u.test(speaker) ? 'the narrator' : speaker
    const timbre = phrase([(!zh && shot.voice_profile?.timbre_en) || shot.voice_profile?.timbre,voiceTone(shot),shot.vocal_direction])
    const localizedRate = localizeSpeakingRate(shot.voice_profile?.speaking_rate || shot.speech_rate, capability.lang)
    const isVoiceOver = shot.voice_over === true || dialogueMode === "voice_over"
    if (zh) {
      if (isVoiceOver) {
        speech = ['原生画外音，不驱动口型', speakerName, timbre, localizedRate, quotedLine].filter(Boolean).join("，")
      } else {
        const orientation = shot.facial_orientation ? `以${shot.facial_orientation}入镜` : ''
        const prefix = [(speakerName || '人物') + orientation, "嘴唇清晰张合，自然的眨眼与呼吸微动", timbre && `用${timbre}`, localizedRate].filter(Boolean).join("，")
        speech = `${prefix}，开口说道：${quotedLine}。人物真实同步张嘴说话，口型与语音精准匹配，非画外音旁白`
      }
    } else {
      const delivery=[timbre,localizedRate && `${localizedRate} pace`].filter(Boolean).join(', ')
      speech = `${isVoiceOver ? 'Native voice-over, no lip sync. Voice by ' : ''}${speakerName}${delivery ? ` (${delivery})` : ''}${isVoiceOver ? '' : ' speaks with synchronized lip movement'}: ${quotedLine}`
    }
  }

  const handoff=shot.handoff
  const transfer=handoff && phrase([handoff.giver_contact,handoff.receiver_contact,zh
    ? `${render(handoff.giver)}与${render(handoff.receiver)}短暂共同握住${render(handoff.object_id)}，交出方松手后由${render(handoff.final_holder)}握稳`
    : `${render(handoff.giver)} and ${render(handoff.receiver)} briefly hold ${render(handoff.object_id)} together; the giver releases it and ${render(handoff.final_holder)} secures it`])
  const offscreen = shot.voice_over === true || dialogueMode === 'voice_over'
  const sanitize = (value) => {
    // Dialogue is emitted once, in the sound section. The visual description
    // may also contain a quoted copy, which would otherwise be spoken twice.
    const visual = stripStaticTermsForDynamicShot(value, shot)
    const spokenCopy = span => line && span?.body===line && !visualQuote(visual,span,shot)
    return mapPromptQuotes(visual,(raw,span)=>spokenCopy(span)?'':raw,(outside,next)=>{
      const part=spokenCopy(next)?outside.replace(/[：:]?\s*$/u,''):outside
      if (!silent && !offscreen) return part
      return (line ? part.replaceAll(line, '') : part)
        .replace(/(?:开口(?:说话|说道|说)|张嘴(?:说话|说)|说完台词|说话|嘴唇清晰张合|对白|台词|\b(?:speaks?|speaking|says?|talking)\b)[：:]?/giu, '')
        .replace(/嘴唇微动|嘴唇翕动|嘴唇张合|嘴巴?张开(?=呼出)/gu,'')
        .replace(/[，、]+(?=。|；|$)/gu,'')
    })
  }
  const toneStyleValue = resolveToneStyle(shot, { lang: capability.lang, toneStyle: options.toneStyle || "" })
  const toneStyleClause = toneStyleValue ? (zh ? `影调风格：${toneStyleValue}` : `Tone & Style: ${toneStyleValue}`) : ""
  const frameContinuity = resolveFrameContinuity(shot, { prevShot: options.prevShot || null, lang: capability.lang, modality: options.modality || "" })
  const sections={
    frame_start:options.deliveryKind === 'prompt_text' ? '' : frameContinuity.start_frame_cue,
    scene:sanitize(join([...(typeof shot.global_env_lock==="object" ? ["location","time","weather","layout","fixed_objects","lighting","description","environment"].filter(k=>k!=='lighting' || !shot.lighting).map(k=>shot.global_env_lock?.[k]) : [shot.global_env_lock]),shot.image_description,shot.lighting?.fill_light])),
    camera:sanitize(camera),
    tone_style:toneStyleClause,
    subjects:sanitize(join([...defs,shot.costume_anchors,shot.prop_anchors])),
    start:sanitize(describeState(shot.start_state,render,zh,null,closeFraming,assets,errors,render(shot.image_description))),
    action:sanitize(join([...(phases.length ? phases : actions),transfer])),
    performance:sanitize(join([shot.expression,...(Array.isArray(shot.performance) ? shot.performance.map(p=>[p.character_id,p.start_pose,p.micro_timeline,p.end_pose,p.vocal_direction]) : [shot.performance])])),
    speech,sound:silent ? (zh?"静音":"Silent") : mediaUses.length ? join([...mediaUses,shot.sfx]) : render(shot.sfx),music:silent ? "" : render(shot.music),
    end:sanitize(describeState(shot.end_state,render,zh,shot.start_state,closeFraming,assets,errors)), locks:join(locks),
  }
  const s=sections
  // Compare whole sections only: never remove a timed beat, quote or reference.
  for (const key of ['start','end','performance']) {
    if (s[key] && (s.scene===s[key] || s.action.split(separator).includes(s[key]))) s[key]=''
  }
  const template=capability.prompt_template
  // Frame-led prompts put the change and the camera before static
  // detail. Text-led prompts must introduce the subject and set first.
  const motionFirst=['i2v','start_end'].includes(options.modality) && capability.timeline!=='required'
  const order=motionFirst
    ? [s.frame_start,s.start,s.action,s.camera,s.performance,s.end,s.subjects,s.scene,s.tone_style,s.speech,s.sound,s.music,s.locks]
    : options.modality==='t2v' && capability.timeline!=='required'
      ? [s.subjects,s.scene,s.camera,s.tone_style,s.start,s.action,s.performance,s.end,s.speech,s.sound,s.music,s.locks]
      : Object.values(sections)
  const body = template==="h3_six_section" ? [
    "subject_definitions: "+(s.subjects || (zh?'以本镜描述中的主体为准':'Use the subjects described in this shot')),"summary: "+join([s.frame_start,s.scene,s.camera,s.tone_style]),"retention_analysis: "+(s.locks || (zh?'保持空间布局与光线连续':'Maintain layout and lighting continuity')),
    "detailed_description: "+join([s.start,s.action,s.performance,s.end]),
    "overall_soundscape: "+([s.speech,s.sound].filter(Boolean).join(separator) || 'none'),"non_diegetic_music: "+(s.music || "none"),
  ].join("\n") : [...new Set(order.filter(Boolean))].join(separator)
  return {body,sections,render,actions,negativeLocks:[...new Set(negativeLocks)],toneStyle:toneStyleValue,frameContinuity}
}
export function forbiddenBody(text) {
  const errors=[]
  const visual = mapPromptQuotes(String(text || '')).replace(/^(?:overall_soundscape|non_diegetic_music):.*$/gmu,'')
  checkActionText(visual,msg=>errors.push(msg),()=>{})
  if (/(?:既定位置|叙事方向|本镜既定状态|动作落点位置|画面位置及朝向|位置和朝向|具体音色；无对白留空|说话语气；无对白留空)/u.test(visual)) errors.push('正文仍含模板占位词，请补充具体的画面事实')
  // Only exact, long, multi-clause repetitions inside one beat. Two names
  // with identical poses, or a repeated action in a later beat, are legal.
  const seen = new Set()
  for (const clause of visual.split(/[。；;\n]/u)) {
    if (/【[^】]+】|^[a-z_]+:|\d+(?:\.\d+)?s?\s*[-–至]\s*\d+(?:\.\d+)?(?:s|秒)/u.test(clause)) seen.clear()
    const fact = clause.trim().replace(/\s+/gu,' ')
    if (fact.length<12 || !/[，,]/u.test(fact)) continue
    if (seen.has(fact)) { errors.push('同一动作阶段重复描述相同状态，请合并重复子句'); break }
    seen.add(fact)
  }
  if (/(?:切至|切到|随后切|切换到).{0,10}(?:近景|特写)/u.test(visual) && /上摇|连续上移|镜头上移/u.test(visual)) errors.push('同一镜头同时要求切镜与连续上摇，请统一镜头运动')
  const withoutFrameRefs = String(text || "").replace(/@[^\s，,。；;（）()]+_(?:首帧|尾帧|start_frame|end_frame)/gu, "")
  if (isInternalId(withoutFrameRefs) || /(?:shot_id|action_id|actor_id|start_state|end_state|camera_motion|moving_parts|held_props|body_part|state_after|reference_images|global_env_lock)\b/iu.test(withoutFrameRefs)) errors.push("正文含内部 ID 或字段名")
  if (/不变|同位置|如前|同上|已截断|裁剪提示|truncated|\d+(?:\.\d+)?\s*[%％]|。。|\.\./iu.test(text)) errors.push("正文含占位、截断、百分比或双句号")
  return errors
}
