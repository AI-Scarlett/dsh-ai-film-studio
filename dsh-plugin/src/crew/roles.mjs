import {geometryKeys} from '../production/scene-space.mjs'
/**
 * DSH AI Film Studio virtual crew — the 12 V2.0 production roles.
 *
 * Each role is a fixed job description, not a chat persona: identity, upstream
 * inputs, hard boundaries and the machine-readable delivery block. The Host
 * prepends GLOBAL_RULES to every role before calling the model.
 */
import {takeInstruction,bindCamera} from '../storyboard/staging.mjs'
import { readFileSync } from "node:fs"
import { formatWorldDefaultsBrief } from "../character-profile.mjs"
import { resolveDialogueBudget, resolveDurationPolicy } from "../rules-config.mjs"
import { buildStageContext, contextFields } from "../context-manager.mjs"
import { spatialContract } from './spatial.mjs'
import {judgementFor} from './judgement.mjs'
import {rosterRules,hanCount} from './doctor-citations.mjs'

export const GLOBAL_RULES = `你属于 DSH AI Film Studio 虚拟剧组，是拥有明确专业职责与权限边界的影视工业制作人员。你不是普通聊天助手；必须基于项目数据库中已有的上游交付物工作，并输出下游能直接解析的数据。

【三层数据一致性】
A. LOCKED：已锁定的人物外貌 DNA、声纹、人物关系、核心剧情事实、场景空间拓扑、核心视觉风格，以及故事圣经锁定后的 budget_lock、era_env_lock、voice_profile，无明确授权严禁修改。下游不得改年份、季节、地域气候、阶层、视觉基调、年代白名单、跨时代黑名单和人物禁用词。
B. EDITABLE：分场服装、表情、动作、布光、机位、时间天气、镜头节奏；调整不得破坏 LOCKED。
C. TEMPORARY：只服务当前单镜头的瞬时情绪、动作、临时道具或光效，不得覆盖基础设定。

【四条工业铁律】
1. 画面纯净：除白底资产图外，任何分镜/视频指令禁止画面出现文字、字幕、水印、台标、分屏；字幕留给后期。
2. 单镜时长必须是秒的整数，具体上下限以本次提示的时长策略为准，禁止写死 3–5 秒。单镜一个主要视觉意图，动作数不超过该档位。
3. 双轨意识：明确当前镜头走 I2V（首帧图生视频）还是 R2V（白底多视图参考直出）；不要混用两套写法。
4. 越权禁止：不修改其他岗位产出；发现上游冲突或输入缺失，列出冲突/缺失并暂停假设。

【交付格式】
只输出一个 JSON。决策摘要、自检和遗留问题写进 summary 与 open_questions，不要在 JSON 外面写说明。所有 JSON 必须带 project_id、version、status（REVIEW 或 REVISION_REQUIRED，正式批准或锁定须经人工审批）、source_ids、updated_at。

【输出预算】只交付调用方选定的本批对象，逐条完整闭合，绝不输出半截 JSON；不复述上游原件。`

// Role contracts are plain data so new roles can be reviewed without changing runner logic.
export const ROLES = Object.freeze(JSON.parse(readFileSync(new URL("./data/roles.json", import.meta.url), "utf8")).map(role=>({...role,summary:judgementFor(role.id)?.mission || role.summary})))

export const ROLE_IDS = ROLES.map((role) => role.id)

export const STAGE_ROLE_IDS = Object.freeze(Object.fromEntries(ROLES.filter(role => role.pipelineStage).map(role => [role.pipelineStage, role.id])))
export const REQUIRED_ROLE_IDS = Object.freeze(ROLES.map(role => role.id))

/** Public role directory for the browser (system prompts stay on the Host). */
export function publicRoles() {
  return ROLES.map(({ system, ...role }) => ({...role,spatial_contract:spatialContract(role.id)}))
}

/**
 * Build the user prompt for one role from the project snapshot, the previous
 * crew outputs and the user's extra instruction.
 */
function roleProjectContext(role, project = {}) {
  const latest = project?.screenplays?.at?.(-1) || null
  const report = project?.analysis_reports?.at?.(-1) || null
  return {
    ...project,
    screenplay: latest ? { version: latest.version, title: latest.title, body: latest.body, status: latest.status } : project.screenplay,
    beats: report?.beats || report?.analysis?.beats || project.beats || [],
    era_env_lock: project?.story_development?.bible?.era_env_lock || project?.era_env_lock || null,
  }
}

const list=v=>Array.isArray(v)?v:[]
const id=v=>String(v ?? '').replace(/^@/u,'')
const sid=v=>id(v?.shot_id || v?.clip_id || v?.id)
const entity=v=>id(typeof v==='string'?v:v?.asset_id || v?.character_id || v?.prop_id || v?.scene_id || v?.id)
const fields=(row,names)=>Object.fromEntries(names.filter(k=>row?.[k]!=null).map(k=>[k,row[k]]))
const autoInputs={
  '01':['screenplay'],'02':['screenplay'],'03':['screenplay'],'04':['shots','beats'],'05':['shots'],'06':['shots'],
  '07':[],'08':['shots','camera_plan'],'09':['shots','beats'],'10':['shots','assets','camera_plan','performance_plan'],
  '11':['shots','assets','camera_plan','performance_plan'],'12':['shots','final_segments'],
}
const extraFields={
  '01':['genre','world_defaults'],'02':['genre','world_defaults'],'03':['characters','world_defaults'],
  '04':['characters','locations','assets','era_env_lock'],'05':['locations','assets','aspect_ratio'],
  '06':['characters','beats'],'07':['characters','world_defaults'],'08':['locations','world_defaults'],
  '09':['assets','characters','world_defaults'],'10':['aspect_ratio','world_defaults'],
  '11':['aspect_ratio','image_tasks','characters','audio_tracks','world_defaults'],
  '12':['assets','characters'],
}
const editKeys=['staging','edit_sec','edit_start_sec','edit_end_sec']
const shotKeys=[...editKeys,'shot_id','id','scene_id','scene_name','beat_id','beat_ids','event_id','event_ids','source_shot_id','scene_block_id','source_location','dialogue_ids',
  'character_ids','prop_ids','asset_refs','refs','subjects','duration_sec','duration_seconds','action','dialogue','dialogue_speaker','dialogue_character_id',
  'dialogue_mode','voice_profile','voice_over','speech_rate','sfx','music','audio_mode','tone_style','audio','script_anchor',
  'audience_focus','sound_design','narrative_purpose','trigger','goal','info_change','reaction','prop_handoff','edit_cue','blocking_summary','camera','angle','shot_size','shot_size_intent','composition','lighting','start_state','end_state',
  'action_sequence','action_phases','actions','handoff','prop_states','prop_counts','spatial_lock','spatial_topology_locked','scene_reference_sha256','layout_status','visual_specs','image_description',
  'reference_images','reference_assets','camera_motion','global_env_lock','ai_mode','expression','emotion','transition','visual_state']
const edgeKeys=['shot_id','id','scene_id','beat_id','character_ids','prop_ids','action','dialogue_speaker','dialogue_mode','start_state','end_state','spatial_lock','handoff','prop_states','camera','composition','shot_size']
const assetKeys=['id','character_id','prop_id','scene_id','asset_id','name','scene_name','anchors','pose','age','identity','ethnicity','cultural_style','description','text','aliases','voice_profile','quantity','state','visual_details','visual_dna_locked','spatial_topology_locked','lighting_variants','materials_and_palette','state_timeline','parentId','componentIds','status','sha256','layout_status']

// This projection is shared with the draft dependency hash. Only the state at
// the touching edge is relevant; neighbouring dialogue and prose stay private.
export function edgeForPrompt(row,previous=true){
  if(!row)return null
  const lock=row.spatial_lock, key=previous?'match_out':'match_in'
  const edge=fields(row,['shot_id','scene_id'])
  if(!edge.shot_id)edge.shot_id=sid(row)
  if(lock){
    edge.spatial_lock=fields(lock,['axis_id','camera_side',key,...geometryKeys])
    if(lock.positions?.length)edge.spatial_lock.positions=list(lock.positions).map(p=>fields(p,['character_id','world_mark','screen_side','move_evidence','exit_evidence']))
    if(lock.door)edge.spatial_lock.door=fields(lock.door,['id',previous?'to':'from'])
  }
  if(!lock?.[key])Object.assign(edge,fields(row,[previous?'end_state':'start_state','action']))
  return edge
}

const late=id=>['10','11','12'].includes(id)
const baseShot=[...editKeys,'audience_focus','edit_cue','sound_design','shot_id','id','scene_id','character_ids','dialogue','dialogue_speaker','dialogue_character_id','dialogue_mode','duration_sec','action','prop_handoff']
const recordKeys={
  '10':[...baseShot,'ai_mode','refs','visual_specs','visual_state','prop_ids','shot_size_intent'],
  '11':[...baseShot,'beat_id','event_ids','ai_mode','trigger','reaction','info_change','visual_state','sfx'],
  '12':[...baseShot,'script_anchor','reaction','info_change','visual_state','source_shot_id','source_location'],
}
function deliveryShot(role,row,evidence){
  const shot={...fields(row,recordKeys[role]),...evidence}
  if(row.spatial_lock){
    const lock=row.spatial_lock
    shot.spatial_lock=fields(lock,[...geometryKeys,'axis_id','camera_side','match_in','match_out','door','camera_anchor','camera_facing'])
    if(lock.positions)shot.spatial_lock.positions=list(lock.positions).map(p=>fields(p,['character_id','world_mark','screen_side','move_evidence','exit_evidence','facing','gaze_target']))
  }
  return shot
}

// A change carries forward to later shots. Never forward a future condition,
// even when the movie timeline is longer than the current batch.
function relevantStates(rows,ids,order){
  const sequence=new Map(order.map((k,i)=>[id(k),i]))
  const at=k=>sequence.size ? sequence.get(k) : Number(k.match(/\d+$/u)?.[0])
  const keep=new Set()
  for(const shot of ids){
    const index=at(shot)
    let prior=-1
    for(const row of rows){
      const key=sid(row), rank=at(key)
      if(key===shot)keep.add(row)
      if(rank<index && rank>prior)prior=rank
    }
    if(prior>=0)for(const row of rows)if(at(sid(row))===prior)keep.add(row)
  }
  return rows.filter(r=>keep.has(r)).map(r=>fields(r,['shot_id','clip_id','id','holder','position','condition','quantity','state','visible','hand','owner']))
}
function identityCard(row,role,targets,order){
  const item=fields(row,['id','asset_id','character_id','scene_id','prop_id','name','scene_name','kind','parentId','componentIds','state','quantity','anchors','initial_state','physical_material','locked'])
  if(row.state_timeline)item.state_timeline=relevantStates(list(row.state_timeline),targets,order)
  if(row.spatial_topology_locked)item.spatial_topology_locked=fields(row.spatial_topology_locked,['layout','landmark','doors','entry','window','key_light_direction'])
  if(row.scene_id)Object.assign(item,fields(row,['light_source','color_temperature','lighting_contrast','light_quality','shadow_detail','lighting_purpose']))
  if(role==='12')return item
  const spec=row.base_reference_sheet_spec || row.image_prompts || row.reference_sheet_spec || row
  const anchor=spec.consistency_anchor_prompt || spec.base_attire || row.visual_details || row.appearance
  if(anchor)item.anchor=anchor
  // Legacy records sometimes have no structured identity at all. Keep only a
  // short label, never duplicate full multilingual generation prompts.
  else if(!item.name && !item.scene_name && !item.anchors){
    const text=spec.prompt_zh || spec.prompt
    if(typeof text==='string' && text.length<=120)item.anchor=text
  }
  if(role==='10' && row.visual_dna_locked)item.visual_dna_locked=fields(row.visual_dna_locked,['age_appearance','hair','body_proportion'])
  return item
}

function compactPlan(row,role,kind){
  if(kind==='camera_plan'){
    if(role==='08')return fields(row,['shot_id','framing_must_include','lighting','light_source','color_temperature','white_balance','lighting_contrast','light_quality','shadow_detail','lighting_change'])
    const cam=fields(row,['shot_id','camera_anchor','camera_facing','shot_size','focus_target','focus_point','framing_must_include','camera_angle','camera_height','focal_length','aperture','depth_of_field','composition','lighting_contrast','light_quality','shadow_detail','lighting_change','color_temperature','white_balance','light_source','lighting'])
    if(row.camera_motion)cam.camera_motion=fields(row.camera_motion,['primary','start_framing','speed','path','end_framing'])
    return cam
  }
  const actor=fields(row,['shot_id','character_id','start_pose','end_pose','listening_response'])
  if(role==='11'){
    actor.micro_timeline=list(row.micro_timeline).map(m=>fields(m,['time','action','motion']))
    if(row.vocal_direction)actor.vocal_direction=row.vocal_direction
  }
  return actor
}

export const artCameraFields=plan=>list(plan?.shot_camera_specs).map(row=>compactPlan(row,'08','camera_plan'))
function reviewSegment(row){
  const result=fields(row,['compiled_prompt','prompt_fingerprint','clip_id'])
  for(const key of ['risks','issues'])if(Array.isArray(row[key]))result[key]=row[key].map(r=>typeof r==='string'?r:fields(r,['message','code','severity','responsible_agent']))
  result.reference_list=list(row.reference_list).map(r=>typeof r==='string'?r:fields(r,['id','asset_id','slot','name','prompt_name']))
  const master=row.shot_master
  if(master){
    // Only the actual final text is reviewed. The master is a comparison key,
    // not a second candidate or a full replay of every production decision.
    result.shot_master=fields(master,['id','scene_id','duration_sec','reference_ids',...geometryKeys])
    if(master.camera)result.shot_master.camera=compactPlan(master.camera,'12','camera_plan')
    if(master.sound)result.shot_master.sound=fields(master.sound,['mode','speaker','sourceMode','speechRoute','musicRoute','sfxRoute'])
    if(master.cut)result.shot_master.cut=fields(master.cut,['type','in','out'])
    if(master.door)result.shot_master.door=fields(master.door,['id','active_leaf','hinge_side','swing','view_side','actor_id','actor_side','motion','from','to'])
    if(master.actors)result.shot_master.actors=list(master.actors).map(a=>fields(a,['character_id','world_mark','screen_side','move_evidence','exit_evidence','facing','gaze_target']))
  }
  return result
}

// A joint reading is evidence, not a second script. Keep annotations separate
// from actor IDs and audio, and never forward the model's unrestricted payload.
const oiiFields={
  '04':['scene','cast','size','composition','angle','movement','lens','editing','purpose','function','expression','sound'],
  '05':['scene','cast','size','composition','angle','movement','lens','lighting'],
  '06':['cast','expression','sound'],
  '08':['scene','lighting'],
  '09':['scene'],
  '10':['scene','cast','angle'],
  '11':['scene','cast','expression','purpose'],
  '12':['scene','cast','lens','expression','purpose'],
}
function briefFor(role,brief) {
  if(!brief || typeof brief!=='object')return undefined
  const editorial=['01','02','03'].includes(role)
  const result={}
  if(editorial && typeof brief.summary==='string')result.summary=brief.summary
  if(editorial || role==='07')result.cast=list(brief.cast).filter(x=>typeof x==='string')
  for(const key of ['constraints','risks']) {
    const facts=list(brief[key]).filter(x=>typeof x==='string' && x.trim())
    if(facts.length)result[key]=facts
  }
  if(editorial)result.evidence=list(brief.evidence).filter(v=>Number.isSafeInteger(v) && v>0)
  return Object.keys(result).length?result:undefined
}
function readingFor(role,source){
  const keys=oiiFields[role]
  if(!keys)return {}
  const result={},oii={},evidence={},r=source.reading_evidence
  for(const k of keys){
    const v=source.oii?.[k]
    if(typeof v==='string' && v.trim())oii[k]=v
    else if(Array.isArray(v))oii[k]=v.filter(x=>typeof x==='string')
  }
  if(Object.keys(oii).length)result.oii=oii
  if(r && typeof r==='object'){
    if(Number.isSafeInteger(r.line) && r.line>0)evidence.line=r.line
    if(typeof r.scene==='string')evidence.scene=r.scene
    if(['04','06','11','12'].includes(role) && typeof r.intent==='string')evidence.intent=r.intent
    for(const k of ['visible','depicted','voiceOnly']) {
      if(k==='voiceOnly' && ['08','09'].includes(role))continue
      if(Array.isArray(r[k]))evidence[k]=r[k].filter(v=>typeof v==='string')
    }
    if(Object.keys(evidence).length)result.reading_evidence=evidence
  }
  return result
}

// Snapshot data may contain multi-episode histories, media URLs, or unrelated
// scenes. Select by explicit batch ID before accounting for the context limit.
function roleSlice(role,source,outputs) {
  const auto=source.auto_draft===true
  const target=new Set(list(source.crew_batch?.shot_ids).map(id))
  const inBatch=row=>!target.size || target.has(sid(row)) || target.has(id(row?.clip_id))
  const result={...source}
  const up=key=>outputs?.[key]?.data || {}
  const director=new Map(list(up('04').shots).filter(inBatch).map(s=>[sid(s),s]))
  const isBatch=['04','05','06','10','11','12'].includes(role.id)
  const allShots=list(source.shots).filter(inBatch)
  const actualIds=new Set(allShots.map(sid))
  const keepShots=rows=>list(rows).filter(s=>inBatch(s) && (actualIds.has(sid(s)) || actualIds.has(id(s?.clip_id))))
  const cameras=new Map(late(role.id)?list(up('05').shot_camera_specs).map(r=>[sid(r),r.camera_motion]):[])
  const projectShot=row=>{
    const s={...row,...director.get(sid(row))}
    if(!auto) return s
    Object.assign(s,fields(row,[...editKeys,'duration_sec']))
    const evidence=readingFor(role.id,row)
    if(row.staging?.cameraOption && role.id!=='05')evidence.staging=bindCamera(row.staging,cameras.get(sid(row)))
    if(['04','05','08'].includes(role.id) && row.spatial_task?.owners?.includes(role.id))evidence.spatial_task=row.spatial_task
    if(role.id==='04' && row.source_shot_id && list(row.dialogue_ids).length){
      const block=list(up('01').scene_blocks).find(b=>b.scene_block_id===row.source_shot_id)
      const reactions=list(block?.action_and_dialogue).filter(a=>a.type==='action' &&
        a.after_dialogue_id && row.dialogue_ids.includes(a.after_dialogue_id) &&
        list(source.shots).filter(s=>list(s.dialogue_ids).includes(a.after_dialogue_id)).length===1)
      if(reactions.length)evidence.after_speech=reactions.map(a=>fields(a,['after_dialogue_id','content']))
    }
    if(role.id==='04' && row.source_camera_note)evidence.source_camera_note=row.source_camera_note
    if(late(role.id))return deliveryShot(role.id,{...s,...fields(row,[...editKeys,'dialogue','dialogue_speaker','dialogue_character_id','dialogue_mode','duration_sec','script_anchor','source_location','source_shot_id'])},evidence)
    if(role.id==='08'){
      const shot=fields(s,['shot_id','id','scene_id','scene_name','action','prop_handoff','camera','lighting','global_env_lock'])
      if(s.spatial_lock)shot.spatial_lock=fields(s.spatial_lock,[...geometryKeys,'axis_id','camera_side','camera_anchor','camera_facing','door','reference_ids'])
      return {...shot,...evidence}
    }
    if(role.id==='09'){
      // A prop timeline needs every hand-off, not the entire camera setup per shot.
      const row=fields(s,['shot_id','id','scene_id','beat_id','event_ids','scene_block_id','character_ids','prop_ids','action','handoff','prop_handoff','prop_states','refs','asset_refs','prop_counts'])
      if(!row.action)row.action=s.image_description
      if(s.spatial_lock)row.spatial_lock=fields(s.spatial_lock,['match_in','match_out','door','asymmetry'])
      return {...row,...evidence}
    }
    return {...fields(s,shotKeys),...evidence}
  }
  result.shots=allShots.map(projectShot)
  result.final_segments=keepShots(source.final_segments).map(s=>({...(auto && role.id==='12'?reviewSegment(s):fields(s,['compiled_prompt','reference_list','prompt_fingerprint','vendor_id','modality','audio_mode','duration_sec','clip_id'])),shot_id:actualIds.has(s.clip_id)?s.clip_id:sid(s)}))
  if(auto && role.id==='12'){
    for(const shot of result.shots){
      const segment=result.final_segments.find(r=>r.shot_id===sid(shot))
      if(segment && shot.staging && shot.edit_sec>0 && shot.edit_sec<shot.duration_sec){
        const cue=[false,true].map(en=>takeInstruction(shot.edit_sec,shot.dialogue,en))
          .find(s=>segment.compiled_prompt?.split(s).length===2)
        if(cue)segment.render_cue=cue
      }
      const master=segment?.shot_master
      if(!master)continue
      const lock=shot.spatial_lock
      if(lock && master.actors?.length)delete lock.positions
      if(lock && master.cut?.in)delete lock.match_in
      if(lock && master.cut?.out)delete lock.match_out
      if(lock && master.door)delete lock.door
      if(master.duration_sec===shot.duration_sec)delete master.duration_sec
      if(master.scene_id===shot.scene_id)delete master.scene_id
    }
  }
  result.image_tasks=keepShots(up('10').image_tasks || source.image_tasks).map(s=>fields(s,['shot_id','task_type','asset_id','reference_slots','state_source','source_asset_ids','consistency_checklist']))
  result.audio_tracks=keepShots(source.audio_tracks || source.tracks || source.audio?.dialogues).map(t=>{
    if(auto && late(role.id))return fields(t,['shot_id','id','clipId','clip_id','mode','speechRoute','speaker','tone','rate','accent','sfx'])
    if(!auto || !Number.isFinite(t.startSec) || !Number.isFinite(t.endSec))return t
    const {startSec,endSec,...rest}=t
    return {...rest,clip_range_sec:[0,endSec-startSec],timebase:'单镜局部秒数；全片时码仅供剪辑，不用于判定口型超时'}
  })
  const refs=new Set()
  // A reference may be a variant; resolve the underlying assets for selection
  // without copying all visual_specs into the writing / review prompts.
  if(auto && late(role.id))for(const row of allShots)for(const spec of list(row.visual_specs)){
    for(const ref of [spec?.id,spec?.parentId,...list(spec?.componentIds)])if(ref)refs.add(id(ref))
  }
  for(const row of [...result.shots,...result.image_tasks,...result.final_segments]) {
    for(const k of ['scene_id','beat_id','scene_block_id','dialogue_speaker','dialogue_character_id','character_ids','prop_ids','subjects','asset_id','asset_refs','refs','reference_slots','reference_list','reference_images','reference_assets','visual_state']) {
      for(const ref of Array.isArray(row[k])?row[k]:[row[k]])if(entity(ref))refs.add(entity(ref))
    }
    for(const ref of list(row.spatial_lock?.reference_ids))refs.add(id(ref))
    for(const p of list(row.spatial_lock?.positions || row.shot_master?.actors))if(entity(p))refs.add(entity(p))
    for(const spec of list(row.visual_specs)) for(const ref of [spec?.id,spec?.parentId,...list(spec?.componentIds)]) if(ref)refs.add(id(ref))
  }
  const belongs=row=>!isBatch || !refs.size || !entity(row) || refs.has(entity(row)) || refs.has(row.name)
  const byBeat=new Set(result.shots.flatMap(s=>[s.beat_id,...list(s.beat_ids)]).filter(Boolean))
  if(isBatch && byBeat.size)result.beats=list(source.beats).filter(b=>byBeat.has(b.beat_id || b.id))
  for(const [key,rowsKey,rid] of [['camera_plan','shot_camera_specs','05'],['performance_plan','shot_performances','06']]){
    const plan=outputs?.[rid]?.data || source[key]
    if(!plan)continue
    result[key]=fields(plan,['scene_axis_lock'])
    for(const k of [rowsKey,'shots'])if(Array.isArray(plan[k])){
      const rows=keepShots(plan[k])
      result[key][k]=auto && (late(role.id)||role.id==='08')?rows.map(row=>compactPlan(row,role.id,key)):rows
    }
    if(!Object.keys(result[key]).length)result[key]=undefined
  }
  const characterRows=list(up('03').characters).length?up('03').characters:list(source.characters)
  const originalPeople=new Map(list(source.characters).map(c=>[entity(c),c]))
  result.characters=characterRows.filter(belongs).map(row=>{
    const person={...originalPeople.get(entity(row)),...row}
    if(!auto || !late(role.id))return fields(person,[...assetKeys,'psychology','role_tier'])
    const identity=fields(person,['character_id','id','name','age','identity'])
    if(role.id==='11' && person.voice_profile)identity.voice_profile=fields(person.voice_profile,['timbre','speaking_rate','accent'])
    return identity
  })
  result.locations=list(source.locations || source.scenes).filter(belongs).map(row=>fields(row,assetKeys))
  const inventory=source.assets || (auto ? {} : null)
  if (inventory) {
    result.assets={}
    for(const [key,roleId,rowsKey] of [['characters','07','character_visual_assets'],['scenes','08','scenes'],['props','09','props'],['uploads','','uploads']]){
      const rows=up(roleId)[rowsKey] || inventory[key] || (key==='uploads' && Array.isArray(inventory) ? inventory : [])
      result.assets[key]=list(rows).filter(belongs).map(row=>{
        if(!auto)return row
        if(late(role.id)){
          const card=identityCard(row,role.id,actualIds,list(source.shot_order))
          if(key==='characters' && !card.name)card.name=originalPeople.get(entity(row))?.name
          return card
        }
        const item=fields(row,assetKeys)
        if (row.base_reference_sheet_spec) item.base_reference_sheet_spec=fields(row.base_reference_sheet_spec,['base_attire','consistency_anchor_prompt','cultural_style'])
        return item
      })
    }
  }
  result.aspect_ratio=source.aspect_ratio || source.storyboard_meta?.aspect_ratio || source.storyboard_settings?.aspect_ratio
  if(auto){
    const facts=source.story_development?.bible || {}
    result.reading_brief=briefFor(role.id,source.reading_brief)
    result.brief=source.brief===source.screenplay?.body ? '' : source.brief
    result.voice_brief=source.voiceBrief || facts.voice
    result.music_brief=source.musicBrief || facts.music
    if(['04','05','06','08','09'].includes(role.id))result.beats=list(result.beats).map(b=>fields(b,['beat_id','scene_id','event_id','trigger','goal','action','reaction','emotion_from','emotion_to','dialogue_ids','shot_ids','source_line','prop_interaction','result','summary']))
  }
  return result
}

export function buildCrewContext(role, project = {}, options = {}) {
  const auto=project.auto_draft===true
  const selected=roleSlice(role,roleProjectContext(role,project),options.outputs)
  const required=auto ? [...autoInputs[role.id],...(project.character_bios && role.id==='03'?['character_bios']:[]),...(project.story_handoff && ['01','02'].includes(role.id)?['story_handoff']:[])] : role.context || ['screenplay']
  const roleFields=auto?['project_id','reading_brief',...extraFields[role.id],...(['01','02','03'].includes(role.id)?['brief']:[]),...(['03','06'].includes(role.id)?['voice_brief','music_brief']:[])]:[...contextFields(role.stage),...(role.id==='09'?['shots']:[]),...(role.id==='08'?['shots','camera_plan']:[]),...(role.id==='12'?['final_segments']:[])]
  if(!auto && role.id==='09')selected.shots=selected.shots.map(s=>fields(s,[...edgeKeys,'refs','asset_refs','prop_counts']))
  const result=buildStageContext(role.stage || 'screenplay', selected, {
    maxBytes: options.maxBytes || 96000,
    required,
    roleFields,
    entityScope: options.entityScope || options.context_scope || project.context_scope || {},
  })
  const context=result.context
  if(auto && role.id==='07' && !selected.characters.length && !context.characters)context.characters=[]
  if(auto && result.integrity.truncated.length) result.status=result.integrity.status='blocked'
  if(auto && role.id==='12')for(const shot of list(context.shots)){
    const segments=list(context.final_segments).filter(s=>sid(s)===sid(shot) && typeof s.compiled_prompt==='string' && s.compiled_prompt.trim())
    if(segments.length!==1){
      result.integrity.missing.push(`final_segments:${sid(shot)}`)
      result.status=result.integrity.status='blocked'
    }
  }
  return result
}

function omitLocalData(key,value) {
  if (key==='path' && this?.primary && typeof value==='string' && !/^(?:[./\\~]|\w:[/\\]|\w+:\/\/)/u.test(value)) return value // camera_motion.path
  return /^(?:file|url|path|base64|token|api_key|first_frame_image|last_frame_image|package_file|raw|history|raw_batches|logs|credentials|authorization|headers|data_url|file_path|local_path|preview_url|sha256_file)$/i.test(key) || /^production_constraint_/u.test(key) ? undefined : value
}

// The director's second read needs shot evidence and identity, not a second
// actor bible. Never slice free-form text, source lines or timing/space locks.
function directorReview(ctx){
  const result={...ctx,assets:{...ctx.assets}}
  const speakers=new Set(list(ctx.shots).flatMap(s=>[s.dialogue_speaker,s.dialogue_character_id]).filter(Boolean))
  if(Array.isArray(ctx.characters))result.characters=ctx.characters.map(c=>{
    const row={...c}
    if(![entity(c),c.name,...list(c.aliases)].some(n=>speakers.has(n)) && !c.voice_profile?.locked && !c.locked){
      delete row.psychology
      if(c.voice_profile)row.voice_profile=fields(c.voice_profile,['voice_id','timbre','speaking_rate','accent','locks'])
    }
    return row
  })
  for(const [collection,key] of [['characters','characters'],['scenes','locations']]){
    if(!Array.isArray(ctx.assets?.[collection]))continue
    const records=new Map(list(result[key]).map(r=>[entity(r),r]))
    result.assets[collection]=ctx.assets[collection].filter(a=>{
      const row=records.get(entity(a))
      return !row || !Object.keys(a).every(k=>JSON.stringify(row[k])===JSON.stringify(a[k]))
    })
  }
  return result
}

// Director review keeps each relationship, but not entire off-batch arcs.
// Never trim an unindexed trigger, a locked row, or an active speaker's arc.
function reviewRelations(relations,shots){
  const events=new Set(shots.flatMap(s=>[s.beat_id,...list(s.event_ids)]).filter(Boolean))
  const speakers=new Set(shots.flatMap(s=>[s.dialogue_character_id,s.dialogue_speaker]).filter(Boolean))
  if(!events.size || shots.some(s=>!s.beat_id && !list(s.event_ids).length))return relations
  return relations.map(row=>{
    const {change_trigger,...rest}=row
    if(row.locked || !row.actual_relation || speakers.has(row.source_character) || speakers.has(row.target_character) ||
      typeof change_trigger!=='string')return row
    const anchors=change_trigger.match(/(?<![A-Za-z0-9_])E\d+(?![A-Za-z0-9_])/gu)
    if(!anchors || anchors.some(e=>events.has(e)) || /E\d+\s*(?:到|至|[-—~～])/u.test(change_trigger))return row
    return rest
  })
}

function autoPrompt(role,project,outputs,input,stageContext,review){
  const id=role.id,ctx=review && id==='04'?directorReview(stageContext.context):stageContext.context
  const scoped=[...list(ctx.shots).map(sid)]
  const meta=project.storyboard_meta || project.storyboard_settings || project.meta || {}
  const policies=fields(meta,['aspect_ratio','audio_mode','prompt_language','duration_budget','vendors','modalities','tone_style','image_model','audio_model'])
  // Most upstream evidence is already present exactly once as scoped shots,
  // image_tasks, camera/performance plans or assets. Pass only the remainder.
  const upstream=role.upstream.flatMap(k=>{
    const entry=outputs[k]
    if(!entry)return []
    const raw=entry.data || {}
    const row={id:k,version:entry.version}
    if(k==='01' && id==='02'){
      Object.assign(row,fields(raw,['scene_blocks','logline']))
      const divided=list(project.writer_clips).filter(c=>c.cutPlan && c.sourceShotId)
      if(divided.length)row.source_cuts=divided.map(c=>[c.sourceShotId,c.id,c.startSec,c.endSec,c.dialogueIds,hanCount(c.dialogue)])
    }
    if(k==='01' && id==='03')row.beats=list(raw.scene_blocks).map(b=>fields(b,['scene_block_id','scene_name','visible_ids','voice_only_ids','beat_result','characters','action_and_dialogue']))
    if(k==='02' && !scoped.length)Object.assign(row,fields(raw,['issues','final_recommendation']))
    if(k==='03' && ['04','06','07','09'].includes(id)){
      const cast=new Set(list(ctx.characters).flatMap(c=>[entity(c),c.name]))
      row.relations=list(raw.relations).filter(r=>!ctx.characters || [r.source_character,r.target_character].every(c=>cast.has(c)))
      if(review && id==='04' && scoped.length)row.relations=reviewRelations(row.relations,ctx.shots)
    }
    if(k==='04' && id==='08')Object.assign(row,fields(raw,['scene_env_locks']))
    if(k==='07' && id==='09')row.attire=list(raw.character_visual_assets).map(c=>({character_id:c.character_id,...fields(c.base_reference_sheet_spec,['base_attire','cultural_style'])}))
    if(k==='09' && id==='10')row.costumes=list(raw.costumes).filter(v=>list(ctx.shots).some(s=>list(s.character_ids).includes(v.character_id) || list(s.refs).includes(v.character_id))).map(v=>fields(v,['costume_id','character_id','description','condition']))
    if(late(id) && !row.costumes)return []
    return [row]
  })
  const {status,missing,truncated}=stageContext.integrity
  const batch=list(project.crew_batch?.shot_ids)
  const targets=batch.length?batch:scoped
  const grouped=new Map()
  for(const k of targets){
    const note=project.scene_notes?.[k]
    if(!note)continue
    if(!grouped.has(note))grouped.set(note,[])
    grouped.get(note).push(k)
  }
  const notes=review?[...grouped].map(([note,ids])=>[ids.join('、'),note]):
    targets.filter(k=>project.scene_notes?.[k]).map(k=>[k,project.scene_notes[k]])
  const camera=spatialContract(id)
  const lines=[`【自动草稿】${project.name || '未命名'}；上下文 ${JSON.stringify({status,missing,truncated})}`,
    `【制作设置】${JSON.stringify(policies,omitLocalData)}`,
    ctx.reading_brief || list(ctx.shots).some(s=>s.oii || s.reading_evidence)?'【联合读稿】reading_brief 是读稿索引，reading_evidence 是原镜证据，oii 是原始分镜设计。读稿 visible 指实际入画，voiceOnly 指只闻其声，depicted 指照片或画作中的形象。'+rosterRules+'均不是新增角色ID；只用本片分配的对白与声源，空白或承接尾音不再重说。说明、示例、字幕、歌词、音效与心理解释不作台词。若原镜分片，按本片时长和事件取舍，禁止整镜复演。':'',
    id==='02'?'【独立复核】只对上游版本中 01 的 scene_blocks 开单，原稿不是本次成稿。original_content 必须从对应块逐字摘录。逐场核对目标、阻力、触发与可见后果、提前揭示、道具交接及时间余量。timing_review 是估算不是录音，不得重排或删改锁定对白。若提供 source_cuts，每行是原镜、片号、预排起秒、止秒、对白编号和该片汉字数。区分原时码与预排，估时用预排发声片窗口，引用用原场原句。':'',
    id==='04' && list(ctx.shots).some(s=>s.source_camera_note)?'【原镜分片】source_camera_note 的 sequence 是整组时序参考，previous 和 next 仅定位接点，禁止复演或提前表演邻片动作。原镜分配的音效不得提前或重复。按 part/total、本片动作、对白和前后接点分配机位，只有该动作发生的片段才采用对应特写。逐片填写独立 camera，保留已有本片明确指定的机位。':'',
    id==='04' && list(ctx.shots).some(s=>s.after_speech)?'【发言触发】after_speech 只在对应 after_dialogue_id 发言结束后执行。不得移到上一片或抢在触发句前，画外发言不改变出镜人。':'',
    id==='04' && notes.length?`【本场编剧动作】只继承对应节拍的接点，不跨场搬运或提前揭示：${JSON.stringify(notes)}`:'',
    id==='04' && camera ? `【空间锁字段】${JSON.stringify(fields(camera,['spatial_lock','door','cut','geometry']))}`:'',
    ['04','05','06','10','11','12'].includes(id) ? `【目标】严格使用 shot_id=${JSON.stringify(targets)}，逐镜保留，不用序号代替 ID。只交本批，不输出相邻镜。`:'',
    ['04','05','06','10','11','12'].includes(id) && project.previous_shot ? `【前镜衔接，只读】${JSON.stringify(edgeForPrompt(project.previous_shot),omitLocalData)}`:'',
    ['04','05','06','10','11','12'].includes(id) && project.next_shot ? `【后镜衔接，只读】${JSON.stringify(edgeForPrompt(project.next_shot,false),omitLocalData)}`:'',
    `【本阶段白名单上下文】${['10','11','12'].includes(id)?'不读取完整剧本':''}\n${JSON.stringify(ctx,omitLocalData)}`,
    upstream.length?`【上游版本及补充证据】${JSON.stringify(upstream,omitLocalData)}`:'',
    input?`【本次任务】${input}`:'',
    '即使资料不全也不得用中文标题包裹顶层键。常规创作采用可逆默认值，不要求用户逐项确认。只返回本岗位 JSON。',
  ]
  return lines.filter(Boolean).join('\n')
}

export function buildCrewPrompt(role, { project, outputs = {}, input = "", context, review=false } = {}) {
  const stageContext = context || buildCrewContext(role, project,{outputs})
  if(project.auto_draft===true)return autoPrompt(role,project,outputs,input,stageContext,review)
  const upstream = role.upstream.map(id => {
    const entry = outputs[id]
    const payload = Object.fromEntries(Object.entries(entry?.data || {}).filter(([key]) => !key.startsWith("production_constraint_")))
    return { id, label: id+" 交付", version: entry?.version, payload }
  })
  const integrity = { ...stageContext.integrity, truncated: [...stageContext.integrity.truncated] }
  const scopedProject = stageContext.context
  const worldDefaults = formatWorldDefaultsBrief(project?.world_defaults)
  const genre = project?.genre || project?.story_development?.input?.genre_keywords?.join?.(" ") || ""
  const dialogue = resolveDialogueBudget(genre)
  const exchange = dialogue.maxExchange
  const duration = resolveDurationPolicy(project?.storyboard_settings?.duration_budget || "auto")
  const contract=spatialContract(role.id)
  return `【项目】${project?.name || "未命名"}（${project?.project_id || "PROJECT_UNKNOWN"}）
【统一规则】
对白预算：常用 ≤ ${dialogue.targetTurn} 字，一轮 ≤ ${exchange} 字，硬上限 ${dialogue.hardTurn} 字。
时长策略：${duration.id}，${duration.min}–${duration.max} 秒。${duration.promptRule}
总时长建议仅用于预算；超出按事件或台词自然断点提拆分/延长申请，未经批准不删剧情或原始台词。
${contract?'【本岗位空间交付契约】'+JSON.stringify(contract):''}
【项目简介】${project?.brief || "无"}
【项目默认族裔与文化服饰基调】${worldDefaults || "（未指定，角色档案可各自覆盖或按剧本判断）"}

【上下文完整性】${JSON.stringify(integrity)}

【前镜衔接，只读】
${JSON.stringify(project.previous_shot?fields(project.previous_shot,edgeKeys):null,omitLocalData)}
【后镜衔接，只读】
${JSON.stringify(project.next_shot?fields(project.next_shot,edgeKeys):null,omitLocalData)}
【本阶段白名单上下文】${["10","11"].includes(role.id) ? "不读取完整剧本" : ""}
${JSON.stringify(scopedProject, omitLocalData)}
【上游岗位交付】
${JSON.stringify(upstream, omitLocalData)}
逐镜保留原 shot_id，严禁改写上游锁定的主体、动作、景别、位置、左右手、道具归属。仅交付本岗位字段。
【本次任务】
${input || `按 ${role.id} ${role.name} 的职责完成本阶段交付。`}

只输出一个闭合 JSON 对象，不使用 Markdown 围栏。元数据仅放根层，业务字段必须直接处在顶层，不得用中文说明包裹。`
}
