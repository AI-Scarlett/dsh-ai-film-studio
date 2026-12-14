import { POSTURES,MOVES } from "./intent-rules.mjs"
import { PHYSICAL_FIELDS } from "../rules-config.mjs"

const internalCaseInsensitive = /@R\d+|@?(?:CH|CHAR|BG|PROP|SCENE|SC|SHOT|ACT|ASSET|CHARACTER|OBJ|BEAT|VOICE)_[a-z\d_-]+|@(?:char|prop|scene)\d+/iu
const internalUppercaseId = /\b[A-Z]\d+\b/u
const isInternalId = (value) => internalCaseInsensitive.test(value) || internalUppercaseId.test(value)
const cleanId = id => String(id || "").replace(/^@/,"")
const flat = value => value == null ? "" : typeof value === "object" ? Object.values(value).map(flat).filter(Boolean).join("，") : String(value).trim()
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
    let result=flat(value)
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

export function assembleBody(shot,capability,assets,references,silent,errors) {
  const zh=capability.lang==="zh"
  const render=resolver(shot,assets,capability.lang)
  const separator=zh ? "。" : ". "
  const join = values=>[...new Set(values.map(render).map(v=>v.replace(/[。.\s]+$/u,"")).filter(Boolean))].join(separator)
  const named = new Set()
  const defs=[],locks=[]
  for (const [i,subject] of (shot.subjects || []).entries()) {
    const id=subject.asset_id || subject.id
    const label=render(subject.name || id)
    if (!label || isInternalId(label) || !subject.name && label===id || named.has(label)) {errors.push("主体缺少唯一可读名称 "+id); continue}
    named.add(label)
    const subjectReferences=references.filter(r=>cleanId(r.character_id || r.asset_id)===cleanId(id))
    const refs=subjectReferences.map(r=>r.label)
    if (/^@?BG_/i.test(id) && !refs.length) errors.push("背景人物没有已绑定的独立参考图")
    if (subject.kind==="voice") { defs.push((zh?"画外音 ":"Voice-over ")+label); continue }
    const posture=zh ? POSTURES[subject.posture] : subject.posture
    const hasApprovedIdentityReference=subjectReferences.some(reference => /^identity_/.test(String(reference.role || "")) && reference.status === "approved")
    const appearance=hasApprovedIdentityReference ? "" : shot.visual_dna?.find?.(r=>r && cleanId(r.character_id)===cleanId(id))?.anchors || subject.identity || subject.appearance
    const index=capability.prompt_template==="h3_six_section" ? "<Subject "+(i+1)+">" : ""
    const identityInstruction=hasApprovedIdentityReference
      ? (zh ? "人物外貌、发型、年龄、肤色和服装严格使用人物参考图，不再重复描述；只表现本镜状态。" : "Use the bound identity reference for this character's face, age, hair, skin, and clothing; do not restate appearance. Describe only this shot's state.")
      : ""
    defs.push([refs.join(" "),index,label,render(appearance),identityInstruction,posture,render(subject.relative_position),render(subject.support),render(subject.contact_points)].filter(Boolean).join(" "))
    locks.push(zh ? label+"在画面中只出现"+(subject.count===1?"一次":subject.count+"次")+"，不出现分身、镜像或重复主体" :
      "Exactly "+subject.count+" instance"+(subject.count===1?"":"s")+" of "+label+", no duplicate or mirror copy")
  }
  const referenceDetails = references.map(reference => {
    const label = String(reference.label || "").trim()
    const assetName = String(reference.name || reference.display_name || "").trim()
    const semantic = String(reference.description || reference.visual_description || reference.appearance || "").trim()
    const version = Number.isInteger(Number(reference.version)) && Number(reference.version) > 0 ? `v${reference.version}` : ""
    const status = String(reference.status || "").trim()
    const role = String(reference.role || "").trim()
    return [label,assetName,semantic,role,version,status].filter(Boolean).join(zh ? "：" : ": ")
  }).filter(Boolean)
  if (referenceDetails.length) defs.push((zh ? "参考资产语义 " : "Reference asset semantics ") + referenceDetails.join(zh ? "；" : "; "))
  const actions = (shot.actions || []).map(a=>{
    if (!a || typeof a!=="object") return render(a)
    if (zh && typeof a.verb === "string" && /^[a-z]+(?:_[a-z]+)+$/iu.test(a.verb) && !Object.hasOwn(lexicon,a.verb.toLowerCase())) {
      errors.push(`中文提示词动作词缺少词条翻译：${a.verb}`)
    }
    const core=[a.actor_id,a.body_part,a.verb,a.target_id].map(render).join(zh && /[\u4e00-\u9fff]/u.test(render(a.verb))?"":" ")
    return join([core,(zh?"从":"From ")+render(a.source_position)+(zh?"到":" to ")+render(a.target_position),
      render(a.state_before)+(zh?"变为":" becomes ")+render(a.state_after),...PHYSICAL_FIELDS.map(k=>a[k]),a.contact_points])
  })
  const shown=new Set()
  const phases=(shot.action_phases || []).map(p=>{
    const index=shot.actions?.findIndex(a=>a.action_id===p.action_id)
    const anchor=shown.has(index) ? "" : actions[index]
    shown.add(index)
    return p.t+" "+join([anchor,p.actor,p.moving_parts,p.motion,p.amplitude,p.speed,
      p.still_parts?.length && (zh?"保持静止的部位为":"Keep still ")+render(p.still_parts),p.support,p.contact_points,...PHYSICAL_FIELDS.map(key=>p[key])])
  })
  const motion=shot.camera_motion || {}
  const move=key=>zh ? MOVES[key] : key
  const camera=join([shot.shot_size,shot.angle || shot.camera_angle,shot.composition,shot.focal_length,shot.depth_of_field,
    move(motion.primary) || shot.camera,motion.secondary && (motion.relation==="sequential" ? (zh?"随后":"then ") : (zh?"同时":"while "))+move(motion.secondary),motion.stabilizer,motion.speed])
  const line=shot.dialogue?.line ?? shot.dialogue?.text ?? shot.dialogue
  const speech=!silent && line ? [shot.voice_over && (zh?"画外音":"Voice-over"),shot.dialogue_speaker,shot.voice_profile?.timbre,shot.voice_profile?.speaking_rate,"“"+line+"”"].filter(Boolean).map(render).join(" ") : ""
  const handoff=shot.handoff
  const transfer=handoff && join([handoff.giver,handoff.giver_contact,handoff.receiver,handoff.receiver_contact,
    zh?"双方短暂共同持有，交出方松手，接收方握稳":"Both hold together briefly, giver releases, recipient holds securely",handoff.final_holder,handoff.object_id])
  const sections={
    scene:join([typeof shot.global_env_lock==="object" ? ["location","time","weather","layout","fixed_objects","lighting","description","environment"].map(k=>shot.global_env_lock?.[k]) : shot.global_env_lock,shot.image_description,shot.lighting]),
    subjects:join([...defs,shot.costume_anchors,shot.prop_anchors]), start:render(shot.start_state),
    action:join([...(phases.length ? phases : actions),transfer]), camera,
    performance:join([shot.expression,...(Array.isArray(shot.performance) ? shot.performance.map(p=>[p.character_id,p.start_pose,p.micro_timeline,p.end_pose,p.vocal_direction]) : [shot.performance])]),
    speech,sound:silent ? (zh?"静音，后期配音":"Silent, dub in post") : render(shot.sfx),music:silent ? "" : render(shot.music),
    end:render(shot.end_state), locks:join(locks),
  }
  const s=sections
  const template=capability.prompt_template
  const body = template==="h3_six_section" ? [
    "subject_definitions: "+s.subjects,"summary: "+s.scene,"retention_analysis: "+s.locks,
    "detailed_description: "+join([s.start,s.action,s.camera,s.performance,s.end]),
    "overall_soundscape: "+join([s.speech,s.sound]),"non_diegetic_music: "+(s.music || "none"),
  ].join("\n") : join(Object.values(sections))
  return {body,sections,render,actions}
}
export function forbiddenBody(text) {
  const errors=[]
  if (isInternalId(text) || /(?:shot_id|action_id|actor_id|start_state|end_state|camera_motion|moving_parts|held_props|body_part|state_after|reference_images|global_env_lock)\b/iu.test(text)) errors.push("正文含内部 ID 或字段名")
  if (/不变|同位置|如前|同上|已截断|裁剪提示|truncated|\d+(?:\.\d+)?\s*[%％]|。。|\.\./iu.test(text)) errors.push("正文含占位、截断、百分比或双句号")
  return errors
}
