import { currentRoles, digest, shotId, coverageIssues, scopedProject } from "./workflow.mjs"
import { ROLES } from "./roles.mjs"
import { spatialFindings } from './spatial.mjs'

import { isDeepStrictEqual as equal } from "node:util"
const describe = value => typeof value === "object" ? JSON.stringify(value) : value
const clean = id => String(id || "").replace(/^@/,"")
const directorFields = ["event_id","event_ids","scene_id","beat_id","scene_block_id","audience_focus","sound_design","info_change","edit_cue","narrative_purpose","blocking_summary","duration_sec","character_ids",
  "prop_ids","subjects","action","actions","action_phases","handoff","start_state","end_state","dialogue","audio_mood","editing_transition","spatial_lock"]
const cameraFields = ["camera_anchor","camera_facing","composition","focal_length","aperture","camera_height","camera_angle","framing_must_include","focus_target","focus_point","depth_of_field","lighting_contrast","light_quality","shadow_detail","lighting_change","color_temperature","white_balance","light_source","lighting","camera_motion"]
export function inheritProject(project, records = {}, source = project) {
  const ready = currentRoles(source,records)
  const issues = []
  const conflicts = []
  const conflict = message => { issues.push(message); conflicts.push(message) }
  const valid = Object.fromEntries(Object.entries(records).filter(([id]) => ready.has(id)))
  const data = id => valid[id]?.data || {}
  const assets = scopedProject(project,valid).assets
  const crew_audits = {}
  for (const role of ROLES) {
    if (!ready.has(role.id)) { issues.push("岗位 "+role.id+" 未经人工批准或依赖已过期"); continue }
    crew_audits[role.id] = data(role.id).production_constraint_audit
    for (const item of spatialFindings(role.id,data(role.id),project.shots || [],valid)) conflict(role.id+' '+item.message)
    issues.push(...coverageIssues(role.id,data(role.id),role.id === "06" ? data("04").shots || [] : project.shots || []).map(msg => role.id+" "+msg))
  }
  const shots = []
  const versions = Object.fromEntries(Object.entries(valid).map(([id,out]) => [id,out.version]))
  for (const base of project.shots || []) {
    const id = shotId(base)
    const rows = (role,list) => (data(role)[list] || []).filter(row => shotId(row) === id)
    const director = rows("04","shots")[0] || {}
    const camera = rows("05","shot_camera_specs")[0] || {}
    const performances = rows("06","shot_performances")
    const script = rows("11","shots")[0] || {}
    const shot = { ...base }
    for (const key of ["parameters","compiled_prompts","compilation_reports","prompts","versions","retry_plan","source_version"]) delete shot[key]
    delete shot.field_sources
    const sources = {}
    const assign = (field,value,role,from = field) => {
      if (value == null || (value === "" && field !== "dialogue") || (Array.isArray(value) && !value.length && !["character_ids","prop_ids"].includes(field))) return
      const prev = sources[field]
      if (prev?.lock_level === "locked" && prev.source_role !== role && !equal(value,shot[field])) {
        conflict(id+" "+role+" 不得改写 "+field)
        return
      }
      const record = valid[role]
      const history = prev?.transformation_history || []
      if (prev && !equal(shot[field],value)) history.push({from:prev.source_artifact_id,previous_hash:digest(shot[field]),operation:"inherit",field:from})
      shot[field] = value
      sources[field] = { source_role:role, source_artifact_id:"crew:"+project.project_id+":"+role, source_version:record?.version ?? base.version ?? base.versions?.length ?? 1,
        lock_level:record || base.review_status === "locked" ? "locked" : "editable", transformation_history:history }
    }
    for (const [field,value] of Object.entries(shot)) {
      sources[field] = {source_role:"storyboard",source_artifact_id:"storyboard:"+id,source_version:base.version || digest(value ?? null),
        lock_level:(base.locked_fields || []).includes(field) || base.review_status === "locked" ? "locked":"editable",transformation_history:[]}
    }
    for (const field of directorFields) assign(field,field === "dialogue" && typeof director.dialogue === "object" ? director.dialogue?.line : director[field],"04")
    assign("shot_size",director.shot_size_intent,"04","shot_size_intent")
    if (director.dialogue && typeof director.dialogue === "object") {
      assign("dialogue_speaker",director.dialogue.speaker,"04","dialogue.speaker")
    }
    if(!director.shot_size_intent)assign("shot_size",camera.shot_size,"05")
    if (camera.shot_size && director.shot_size_intent && camera.shot_size !== director.shot_size_intent) conflict(id+" 05 景别与 04 冲突")
    for (const field of cameraFields) assign(field,camera[field],"05")
    assign("camera",camera.camera_motion?.primary,"05","camera_motion.primary")
    assign("angle",camera.camera_angle,"05","camera_angle")
    if (performances.length) {
      assign("performance",performances,"06","shot_performances")
      assign("expression",performances.map(row => [row.character_id,row.start_pose,row.end_pose,row.vocal_direction].filter(Boolean).join(" ")).join("；"),"06")
    }
    const characters = (shot.character_ids || []).map(clean)
    const props = (shot.prop_ids || []).map(clean)
    const relevant = (list,key,ids) => (list || []).filter(item => ids.includes(clean(item[key] || item.id)))
    const cast = relevant(data("03").characters,"character_id",characters)
    const visuals = relevant(data("07").character_visual_assets,"character_id",characters)
    const costumes = relevant(data("09").costumes,"character_id",characters).filter(row => !row.applicable_blocks?.length || row.applicable_blocks.includes(shot.scene_block_id))
    const items = relevant(data("09").props,"prop_id",props)
    for (const item of items) {
      const state = item.state_timeline?.find(s => shotId(s) === id)
      if (!state) issues.push(id+" 09 道具缺少逐镜状态 "+item.prop_id)
      const holder = shot.end_state?.props?.[item.prop_id]?.holder ?? shot.end_state?.holder
      if (state?.holder && holder && clean(state.holder) !== clean(holder)) conflict(id+" 09 道具归属冲突 "+item.prop_id)
    }
    for (const char of characters) {
      const profile = cast.find(c=>clean(c.character_id)===char)
      const visual = visuals.find(c=>clean(c.character_id)===char)?.visual_dna_locked
      if (visual?.ethnicity && profile?.ethnicity && visual.ethnicity !== profile.ethnicity) conflict(id+" 07 人物身份与 03 不一致 "+char)
    }
    const scene = data("08").scenes?.find(row => clean(row.scene_id) === clean(shot.scene_id))
    if (ready.has("08") && !scene) issues.push(id+" 场景未绑定 08")
    for (const char of characters) if (!cast.some(row => clean(row.character_id) === char) || !visuals.some(row => clean(row.character_id) === char)) issues.push(id+" 缺少人物档案或视觉锚点 "+char)
    for (const prop of props) if (!items.some(row => clean(row.prop_id) === prop)) issues.push(id+" 缺少道具 "+prop)
    assign("cast",cast,"03")
    const speaker = cast.find(row => [row.character_id,row.name].includes(shot.dialogue_speaker))
    assign("voice_profile",speaker?.voice_profile,"03")

    assign("visual_dna",visuals.map(row => ({character_id:row.character_id,anchors:row.visual_dna_locked})),"07")
    assign("identity_anchors",visuals.map(row => [row.character_id,describe(row.visual_dna_locked)].join(" ")).join("；"),"07")
    assign("global_env_lock",scene,"08","scenes")
    assign('spatial_topology_locked',scene?.spatial_topology_locked,'08','scenes.spatial_topology_locked')
    assign('image_reference_slots',rows('10','image_tasks').flatMap(row=>row.reference_slots || []),'10','image_tasks.reference_slots')
    assign('asset_refs',script.asset_refs,'11')
    assign("costume_anchors",costumes.map(row => [row.character_id,row.description,row.condition].join(" ")).join("；"),"09")
    const states = items.map(row => ({id:row.prop_id,name:row.name,...row.state_timeline?.find(s => shotId(s) === id)}))
    assign("prop_states",states,"09")
    if (states.length) assign("prop_anchors",states.map(s=>[s.name,s.holder,s.position,s.condition,s.state].filter(Boolean).join(" ")).join("；"),"09","state_timeline")
    for (const field of [...directorFields,...cameraFields,"shot_size","camera","angle","performance","global_env_lock","spatial_topology_locked"]) {
      if (!Object.hasOwn(script,field) || script[field] == null) continue
      const expected = field === "dialogue" ? shot.dialogue : shot[field]
      if (!equal(script[field],expected)) conflict(id+" 11 试图改写 "+field)
    }
    assign("expression_plan",script.action_sequence,"11","action_sequence")
    assign("review",rows("12","reviews")[0],"12","reviews")
    if (director.action && script.duration_sec != null && Number(script.duration_sec) !== Number(director.duration_sec)) conflict(id+" 11 时长冲突")
    const prev = shots.at(-1)
    if (prev && prev.scene_id === shot.scene_id && !shot.discontinuity_reason) {
      for (const field of ["held_props","holder","position_facing","object_state","costume","weather"]) {
        const before = prev.end_state?.[field], after = shot.start_state?.[field]
        if (before != null && after != null && !equal(before,after)) conflict(id+" 与前镜不连续 "+field)
      }
      if (prev.handoff && shot.start_state?.holder && prev.handoff.final_holder !== shot.start_state.holder) conflict(id+" 道具交接归属不连续")
    }
    shot.field_sources = sources
    const stable = { ...shot }
    for (const key of ["first_frame_image","last_frame_image","field_sources","updated_at"]) delete stable[key]
    shot.source_version = digest({id,versions,stable})
    shots.push(shot)
  }
  return { ...project, shots, assets, crew_audits, crew_versions:versions, inheritance_issues:issues, inheritance_conflicts:conflicts,
    director_plan:valid["04"]?.data || project.director_plan, camera_plan:valid["05"]?.data || project.camera_plan,
    performance_plan:valid["06"]?.data || project.performance_plan }
}
