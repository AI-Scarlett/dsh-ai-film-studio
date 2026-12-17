import { POSTURES,MOVES } from "./intent-rules.mjs"
import { dialogueText, voiceOverPrefix } from './audio-policy.mjs'
import { PHYSICAL_FIELDS } from "../rules-config.mjs"
import {
  resolveDialogueMode,
  localizeSpeakingRate,
  translateSkeletonField,
  isCloseFraming,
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
  return value.replace(/^[“”"「『]|[“”"」』]$/gu, "").trim()
}

// The IR also contains rigging, validation flags and per-entity copies of the root
// state. Only describe visible facts; never flatten the entire state into prose.
function describeState(state, render, zh, previous, close) {
  if (!state || typeof state !== 'object') return render(state)
  const pieces = []
  const describe = (row, old, name) => {
    if (!row || typeof row !== 'object') return
    const parts = []
    const add = (key, prefix = '') => {
      const value = render(row[key])
      if (value && value !== render(old?.[key]) && !(close && isBelowWaistText(value))) parts.push(prefix + value)
    }
    for (const key of ['position_facing','position','location','action_in','action_out','state','condition','environment','weather','costume','人物站位','服装状态','手持道具','环境状态']) add(key)
    add('left_hand',zh ? '左手' : 'left hand ')
    add('right_hand',zh ? '右手' : 'right hand ')
    add('held_props', zh ? '手持' : 'holding ')
    if (row.holder && row.holder!==old?.holder) {
      const holder = render(row.holder)
      parts.push(zh ? `由${holder}持有` : `held by ${holder}`)
    }
    if (parts.length) {
      const visible = [...new Set(parts)].join(zh ? '，' : ', ')
      const lead = name && row.position && parts[0] === render(row.position)
        ? (zh ? `${name}${old ? '停在' : '位于'}` : `${name} ${old ? 'settles at' : 'is at'} `) : ''
      pieces.push(lead ? lead + visible : [name,visible].filter(Boolean).join(zh ? '，' : ', '))
    }
  }
  if (!Object.keys(state.characters || {}).length) describe(state,previous,'')
  else describe({ environment:state.environment, weather:state.weather, action_in:state.action_in, action_out:state.action_out },previous,'')
  for (const group of ['characters','props']) for (const [id,row] of Object.entries(state[group] || {})) {
    const name = render(row?.name || id)
    describe(row,previous?.[group]?.[id],isInternalId(name) ? '' : name)
  }
  return [...new Set(pieces)].join(zh ? '；' : '; ')
}

export function assembleBody(shot,capability,assets,references,silent,errors,options={}) {
  const zh=capability.lang==="zh"
  const render=resolver(shot,assets,capability.lang)
  const separator=zh ? "。" : ". "
  const join = values=>[...new Set(values.map(render).map(v=>v.replace(/[。.\s]+$/u,"")).filter(Boolean))].join(separator)
  const closeFraming = isCloseFraming(shot.shot_size)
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
    const refs=subjectReferences.map(r=>r.label)
    if (/^@?BG_/i.test(id) && !refs.length) errors.push("背景人物没有已绑定的独立参考图")
    if (subject.kind==="voice") { if (!silent) defs.push((zh?"画外音 ":"Voice-over ")+label); continue }
    const posture=zh ? POSTURES[subject.posture] : subject.posture
    const hasApprovedIdentityReference=subjectReferences.some(reference => /^identity_/.test(String(reference.role || "")) && reference.status === "approved")
    const asset = assets.characters?.find(row=>cleanId(row?.id || row?.asset_id || row?.character_id)===cleanId(id))
    const appearance=hasApprovedIdentityReference || shot.story_date ? "" : shot.visual_dna?.find?.(r=>r && cleanId(r.character_id)===cleanId(id))?.anchors || subject.identity || subject.appearance || (zh ? asset?.anchors : asset?.anchors_en || asset?.anchors)
    const index=capability.prompt_template==="h3_six_section" ? "<Subject "+(i+1)+">" : ""
    const visibleAppearance = (Array.isArray(appearance) ? appearance : [appearance]).filter(value=>!closeFraming || !isBelowWaistText(render(value)))
    const description = phrase([...visibleAppearance,closeFraming || (!subject.relative_position && !appearance) ? '' : posture,subject.relative_position])
    if (refs.length || index || description) {
      const identity = [refs.join(' '),index,label].filter(Boolean).join(' ')
      defs.push(description ? `${identity}${zh ? '：' : ': '}${description}` : identity)
    }
    // 正负向词隔离：正向只写构图与主体数量，防分身/镜像移至 negative_prompt
    if (zh) {
      if (humanSubjects.length === 1 && humanSubjects.includes(subject)) locks.push(`单人画面，焦点落在${label}身上`)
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
    if (name && !defs.some(def => def.includes(ref.label) && def.includes(name))) defs.push(`${ref.label} ${name}`)
  }
  const actions = (shot.actions || []).map(a=>{
    if (!a || typeof a!=="object") return render(a)
    if (zh && typeof a.verb === "string" && /^[a-z]+(?:_[a-z]+)+$/iu.test(a.verb) && !Object.hasOwn(lexicon,a.verb.toLowerCase())) {
      errors.push(`中文提示词动作词缺少词条翻译：${a.verb}`)
    }
    const [who,limb,verb,target,from,to,before,after]=[a.actor_id,a.body_part,a.verb,a.target_id,a.source_position,a.target_position,a.state_before,a.state_after].map(render)
    const chinese = zh && /\p{Script=Han}/u.test(verb)
    const object = verb.endsWith(target) ? '' : target
    const held = shot.start_state?.characters?.[cleanId(a.actor_id)]?.held_props || shot.start_state?.held_props
    const carried = Array.isArray(held) && held.length===1 ? render(held[0]?.name || held[0]?.asset_id || held[0]) : ''
    const prop = carried && !verb.includes(carried) && !object.includes(carried) && /^(?:递到|递给|交给|送到|送给)$/u.test(verb) ? `把${carried}` : ''
    const core = chinese ? `${who}${limb && !verb.includes(limb) ? '用'+limb : ''}${prop}${verb}${object}`
      : zh ? [who,limb,verb,object].filter(Boolean).join(' ') : `${who} ${verb} ${object} with ${limb}`
    const path = from && to && from!==to ? (chinese ? `动作从${from}延伸到${to}` : `from ${from} to ${to}`) : from || to
    const visible = PHYSICAL_FIELDS.map(k=>a[k]).filter(v=>typeof v==='string' && !(closeFraming && isBelowWaistText(v)))
    return phrase([before,core,path,...visible,shot.action_phases?.length ? '' : after])
  })
  const shown=new Set()
  const phases=(shot.action_phases || []).map((p,phaseIndex)=>{
    const index=shot.actions?.findIndex(a=>a.action_id===p.action_id)
    const anchor=shown.has(index) ? "" : actions[index]
    shown.add(index)
    const detail = render(p.motion)
    const contacts = (Array.isArray(p.contact_points) ? p.contact_points : []).map(render).filter(c=>c && !/脚|鞋|地面|shoe|floor|ground|feet/iu.test(c) && !detail.includes(c) && !(closeFraming && isBelowWaistText(c)))
    const last = shot.action_phases[phaseIndex+1]?.action_id !== p.action_id
    const landing = last ? render(shot.actions?.[index]?.state_after) : ''
    return p.t+" "+phrase([anchor,anchor?.includes(detail) ? '' : detail,...contacts,p.contact_relation,p.interaction_order,detail.includes(landing) ? '' : landing])
  })
  const motion=shot.camera_motion || {}
  const move=key=>zh ? MOVES[key] : key
  const camera=phrase([shot.shot_size,shot.angle || shot.camera_angle,shot.composition,shot.focal_length,shot.depth_of_field,
    shot.camera || move(motion.primary),motion.secondary && (motion.relation==="sequential" ? (zh?"随后":"then ") : (zh?"同时":"while "))+move(motion.secondary),motion.stabilizer,translateSkeletonField("speed", motion.speed, capability.lang)])

  // 规范 r2v / MiniMax H3 口型绑定与语速本地化
  let speech = ""
  if (!silent && String(line || "").trim()) {
    const quotedLine = zh ? `“${line}”` : `"${line}"`
    const speaker = render(shot.dialogue_speaker || shot.dialogue?.speaker || shot.speaker || "")
    const speakerName = !zh && /^(旁白|画外音)$/u.test(speaker) ? 'the narrator' : speaker
    const timbre = render((!zh && shot.voice_profile?.timbre_en) || shot.voice_profile?.timbre || "")
    const localizedRate = localizeSpeakingRate(shot.voice_profile?.speaking_rate, capability.lang)
    const isVoiceOver = shot.voice_over === true || dialogueMode === "voice_over"
    if (zh) {
      if (isVoiceOver) {
        speech = ['原生画外音，画面人物闭口，不驱动口型', speakerName, timbre, localizedRate, quotedLine].filter(Boolean).join("，")
      } else {
        const orientation = shot.facial_orientation ? `以${shot.facial_orientation}入镜` : ''
        const prefix = [(speakerName || '人物') + orientation, "嘴唇清晰张合，自然的眨眼与呼吸微动", timbre && `用${timbre}`, localizedRate].filter(Boolean).join("，")
        speech = `${prefix}，开口说道：${quotedLine}。人物真实同步张嘴说话，口型与语音精准匹配，非画外音旁白`
      }
    } else {
      const delivery=[timbre,localizedRate && `${localizedRate} pace`].filter(Boolean).join(', ')
      speech = `${isVoiceOver ? 'Native voice-over, mouths remain closed, no lip sync. Voice by ' : ''}${speakerName}${delivery ? ` (${delivery})` : ''}${isVoiceOver ? '' : ' speaks with synchronized lip movement'}: ${quotedLine}`
    }
  }

  const handoff=shot.handoff
  const transfer=handoff && phrase([handoff.giver_contact,handoff.receiver_contact,zh
    ? `${render(handoff.giver)}与${render(handoff.receiver)}短暂共同握住${render(handoff.object_id)}，交出方松手后由${render(handoff.final_holder)}握稳`
    : `${render(handoff.giver)} and ${render(handoff.receiver)} briefly hold ${render(handoff.object_id)} together; the giver releases it and ${render(handoff.final_holder)} secures it`])
  const sanitize = (value) => {
    // Dialogue is emitted once, in the sound section. The visual description
    // may also contain a quoted copy, which would otherwise be spoken twice.
    const visual = stripStaticTermsForDynamicShot(value, shot).replace(/[：:]?\s*(?:“([^”]+)”|"([^"]+)"|「([^」]+)」)/gu,(match,a,b,c)=>line && (a||b||c)===line ? '' : match)
    if (!silent && dialogueMode !== 'voice_over') return visual
    return (line ? visual.replaceAll(line, '') : visual)
      .replace(/(?:开口(?:说话|说道|说)?|张嘴(?:说话|说)?|说完台词|说话|嘴唇清晰张合|对白|台词|\b(?:speaks?|speaking|says?|talking)\b)[：:]?/giu, '')
      .replace(/“”|""/gu, '')
  }
  const toneStyleValue = resolveToneStyle(shot, { lang: capability.lang, toneStyle: options.toneStyle || "" })
  const toneStyleClause = toneStyleValue ? (zh ? `影调风格：${toneStyleValue}` : `Tone & Style: ${toneStyleValue}`) : ""
  const frameContinuity = resolveFrameContinuity(shot, { prevShot: options.prevShot || null, lang: capability.lang, modality: options.modality || "" })
  const sections={
    frame_start:options.deliveryKind === 'prompt_text' ? '' : frameContinuity.start_frame_cue,
    scene:sanitize(join([typeof shot.global_env_lock==="object" ? ["location","time","weather","layout","fixed_objects","lighting","description","environment"].map(k=>shot.global_env_lock?.[k]) : shot.global_env_lock,shot.image_description,shot.lighting])),
    tone_style:toneStyleClause,
    subjects:sanitize(join([...defs,shot.costume_anchors,shot.prop_anchors])),
    start:sanitize(describeState(shot.start_state,render,zh,null,closeFraming)),
    action:sanitize(join([...(phases.length ? phases : actions),transfer])),
    camera:sanitize(camera),
    performance:sanitize(join([shot.expression,...(Array.isArray(shot.performance) ? shot.performance.map(p=>[p.character_id,p.start_pose,p.micro_timeline,p.end_pose,p.vocal_direction]) : [shot.performance])])),
    speech,sound:silent ? (zh?"人物闭口，静音":"Mouths closed. Silent") : render(shot.sfx),music:silent ? "" : render(shot.music),
    end:sanitize(describeState(shot.end_state,render,zh,shot.start_state,closeFraming)), locks:join(locks),
  }
  const s=sections
  const template=capability.prompt_template
  const body = template==="h3_six_section" ? [
    "subject_definitions: "+(s.subjects || s.scene),"summary: "+join([s.frame_start,s.scene,s.tone_style]),"retention_analysis: "+(s.locks || s.start || s.scene),
    "detailed_description: "+join([s.start,s.action,s.camera,s.performance,s.end]),
    "overall_soundscape: "+([s.speech,s.sound].filter(Boolean).join(separator) || 'none'),"non_diegetic_music: "+(s.music || "none"),
  ].join("\n") : [...new Set(Object.values(sections).filter(Boolean))].join(separator)
  return {body,sections,render,actions,negativeLocks:[...new Set(negativeLocks)],toneStyle:toneStyleValue,frameContinuity}
}
export function forbiddenBody(text) {
  const errors=[]
  const withoutFrameRefs = String(text || "").replace(/@[^\s，,。；;（）()]+_(?:首帧|尾帧|start_frame|end_frame)/gu, "")
  if (isInternalId(withoutFrameRefs) || /(?:shot_id|action_id|actor_id|start_state|end_state|camera_motion|moving_parts|held_props|body_part|state_after|reference_images|global_env_lock)\b/iu.test(withoutFrameRefs)) errors.push("正文含内部 ID 或字段名")
  if (/不变|同位置|如前|同上|已截断|裁剪提示|truncated|\d+(?:\.\d+)?\s*[%％]|。。|\.\./iu.test(text)) errors.push("正文含占位、截断、百分比或双句号")
  return errors
}
