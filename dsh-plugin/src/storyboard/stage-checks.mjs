import {spatialSequence,sceneSpaceErrors,geometryBrief,spaceErrors} from '../production/scene-space.mjs'
import {craftErrors,sceneLight} from '../craft.mjs'
import {lightContinuity,lightKeys,sceneLightErrors} from '../production/lighting.mjs'
import {anchorMatches} from '../source-contract.mjs'
import { reviewStage } from '../stage-review.mjs'
import { normalizeAssets } from './engine.mjs'
import {boardOpticsFields,boardOpticsBrief,motionDraft,shotOptics,opticsErrors} from '../production/optics.mjs'

const text = value => typeof value === 'string' && !!value.trim()
const rowField = (path, fields) => path[0] === 'shots' && Number.isInteger(path[1]) && fields.includes(path[2])
const cinemaFields = [...boardOpticsFields,'shot_size','angle','camera','composition','image_description','action','expression','lighting','sfx','transition','emotion','language_reason','narrative_purpose','blocking_summary']
const spacePatch=(path,value)=>rowField(path,['spatial_lock']) &&
  (path.length===3 && value && typeof value==='object' || path.length>3 &&
  ['view','layout','positions','asymmetry','cuts','camera_anchor','camera_facing'].includes(path[3]))
// Seed identifiers from the host only. A leaf repair can add a world
// mark, a view or a layout, but cannot introduce a cast member or ID.
const seedSpatial=rows=>!Array.isArray(rows)?rows:motionDraft(rows).map(s=>{
  if(!s || s.spatial_lock?.positions || !spaceErrors(s).some(m=>/平面图|地标/.test(m)))return s
  const ids=Array.isArray(s.character_ids)?s.character_ids.filter(k=>typeof k==='string'):
    (Array.isArray(s.subjects)?s.subjects:[]).filter(p=>p?.posture && !p.offscreen && !['prop','object','voice','scene'].includes(p.kind)).map(p=>p.asset_id||p.character_id||p.id).filter(Boolean)
  return {...s,spatial_lock:{...s.spatial_lock,positions:ids.map(character_id=>({character_id,screen_side:'auto'}))}}
})
const motionPatch=(path,value)=>path.length===4 && path[2]==='camera_motion' && ['primary','relation','start_framing','end_framing','speed','path'].includes(path[3]) && text(value)

export function collectTickets(reports){
  return reports.flatMap(report=>(report?.tickets || []).map(ticket=>({...ticket,stage:report.stage,chunk:report.chunk})))
}

// Event repair sees full facts on failed rows only, with a compact ordered
// ledger for context. A missing event with no linked shot may be anchored to
// its original scene, or (if unscoped) any existing row; never invent a shot.
export function eventRepairScope(shots,matrix){
  const targets=new Set([...matrix.unmapped_shots,...[...matrix.unknown_event_refs,...matrix.unknown_asset_refs,...matrix.out_of_order_events].map(r=>r.shot_id)])
  for(const row of matrix.coverage.filter(r=>r.required && !r.covered)){
    if(row.shot_ids.length)for(const id of row.shot_ids)targets.add(id)
    else for(const s of shots)if(!row.scene_id||s.scene_id===row.scene_id || s.event_id===row.event_id || s.event_ids?.includes(row.event_id))targets.add(s.shot_id)
  }
  const rows=shots.map(({shot_id,scene_id,event_id,event_ids,beat_id,script_anchor,action,image_description,character_ids,prop_ids,start_state,end_state,narrative_purpose})=>({
    shot_id,scene_id,event_id,event_ids,beat_id,script_anchor,action,
    ...(targets.has(shot_id)?{repair_target:true,image_description,character_ids,prop_ids,start_state,end_state,narrative_purpose}:{repair_target:false}),
  }))
  return {rows,targets}
}

// Keep unambiguous completed siblings. A sparse positional reply with no IDs or
// indexes cannot safely be matched to a source and must be regenerated instead.
export function planCoverage(plan,raw) {
  const ids=plan.map(row=>String(row.shot_id??row.id??''))
  if(new Set(ids.filter(Boolean)).size!==ids.filter(Boolean).length)return null
  const ordered=Array(plan.length).fill(null),seen=new Set()
  if(!Array.isArray(raw)||raw.length>plan.length)return null
  for(const [offset,row] of raw.entries()) {
    if(!row || typeof row!=='object' || Array.isArray(row))continue
    const id=String(row.shot_id??row.id??'')
    if(row.shot_id!=null && row.id!=null && String(row.shot_id)!==String(row.id))return null
    if(row.index!=null && !(Number.isInteger(row.index) || (typeof row.index==='string' && /^[1-9]\d*$/.test(row.index))))return null
    const index=row.index==null?null:Number(row.index)-1
    if(index!==null && (!Number.isInteger(index)||index<0||index>=plan.length))return null
    const pos=id && ids.includes(id)?ids.indexOf(id):index??(raw.length===plan.length?offset:-1)
    if((id && ids.some(Boolean) && ids[pos]!==id) || (index!==null && index!==pos))return null
    if(!Number.isInteger(pos)||pos<0||pos>=plan.length||seen.has(pos))return null
    seen.add(pos);ordered[pos]=row
  }
  return ordered
}

// Restrict nested state changes to physical detail on an existing subject;
// no actor IDs, counts, asset lists or ownership edits.
function physicalDetail(path,current,value){
  if(!text(value)||!['start_state','end_state'].includes(path[2])||![4,6].includes(path.length))return false
  if(path.length===6 && !['characters','props'].includes(path[3]))return false
  const key=path.at(-1)
  return ['position_facing','posture','left_hand','right_hand','support','orientation','position','state'].includes(key) &&
    typeof path.reduce((p,k)=>p?.[k],current)==='string'
}

// Review the same chunk that will be bound and checkpointed. Do not expose the
// upstream screenplay, relay, frame bindings or approved identifiers to patches.
export async function reviewBreakdown({bridge,selection,signal,source,draft,target}) {
  return reviewStage({bridge,selection,signal,source,draft:{...draft,shots:seedSpatial(draft.shots)},stage:'breakdown',
    instructions:geometryBrief+boardOpticsBrief+'只审本段剧本。逐镜检查原文覆盖、对白、节拍、连续性、摄影和时长；保留场次、身份和对白。仅修镜头表现、起止状态、缺失的原文锚点及场景 opening_anchor，不得重排镜头。',
    validate(value) {
      const errors=[]
      if (!Array.isArray(value.shots) || !value.shots.length) return ['缺少本段镜头']
      for (const [i,shot] of value.shots.entries()) {
        for(const problem of craftErrors('04',shot))errors.push('shots['+i+'] '+problem)
        for(const problem of opticsErrors(shotOptics(shot || {})))errors.push(`shots[${i}] ${problem}`)
        for (const key of ['camera','action','shot_size','angle','composition','image_description','expression','lighting','start_state','end_state']) {
          const field=shot?.[key]
          if (!text(field) && !(key.endsWith('_state') && field && typeof field==='object' && Object.keys(field).length)) errors.push(`shots[${i}].${key} 缺失`)
        }
        if (!shot || !anchorMatches(source.chunk,shot)) errors.push(`shots[${i}].script_anchor 须逐字引用本场原文`)
        if (!target.allowed_durations.includes(shot?.duration_sec)) errors.push(`shots[${i}].duration_sec 只能取 ${target.allowed_durations.join('/')}`)
      }
      for(const f of spatialSequence(value.shots))errors.push(f.id+' '+f.message)
      const board=value.shots.map((s,i)=>({...shotOptics(s||{}),shot_id:s?.shot_id||'shots['+i+']'}))
      for(const f of lightContinuity(board,board))errors.push(f.id+' '+f.message)
      for (const [i,scene] of (value.scenes || []).entries()) {
        for (const key of ['time','location','core_state']) if (!text(scene?.opening_anchor?.[key])) errors.push(`scenes[${i}].opening_anchor.${key} 缺失`)
      }
      return errors
    },
    allowPatch(path,current,value) {
      const [kind,index,key,sub]=path
      if (kind==='scenes' && key==='opening_anchor') {
        return path.length===4 && ['time','location','core_state'].includes(sub) && text(value)
      }
      if (kind!=='shots')return false
      if(spacePatch(path,value))return true
      if(motionPatch(path,value))return true
      if (path.length!==3) return physicalDetail(path,current,value)
      if (key==='duration_sec') return target.allowed_durations.includes(value)
      if (key==='script_anchor') return !anchorMatches(source.chunk,current.shots[index]) && text(value) && anchorMatches(source.chunk,{...current.shots[index],script_anchor:value})
      return rowField(path,[...cinemaFields,'start_state','end_state']) && text(value)
    },
  })
}

const kinds=['characters','scenes','props']
export async function reviewAssets({bridge,selection,signal,source,payload,locked,known,worldDefaults}) {
  const draft={}
  for (const kind of kinds) {
    const lockedNames=new Set(locked[kind]?.map(row=>row.name))
    const entries=(Array.isArray(payload?.[kind])?payload[kind]:[]).filter(row=>text(row?.name) && !lockedNames.has(row.name.trim()))
    const seen=new Set(entries.map(row=>row.name.trim()))
    for (const row of known?.[kind] || []) {
      if (!seen.has(row.name) && !lockedNames.has(row.name)) entries.push({name:row.name})
    }
    draft[kind]=entries.map(row=>{
      if (kind!=='characters') return row
      const anchors=Array.isArray(row.anchors)?[...row.anchors]:[]
      while (anchors.length<3) anchors.push('')
      return {...row,anchors}
    })
  }
  return reviewStage({bridge,selection,signal,source,draft,stage:'assets',
    instructions:sceneLight+'只检查当前批静态资产，按剧本与档案核对中英文同义、人物独立锚点、场景空间和空镜、道具单件与材质比例。单人在中文 prompt 写明年龄感，未具名多人背景群演无年龄依据时保留未指定，禁止虚构。仍须核验锚点、服装与英文材质。不改名称、身份、数量、已锁定内容或引用。仅改 prompt、prompt_en、anchors 的单项、background_mode、lighting_tag 和场景光影字段。',
    validate(value) {
      const result=normalizeAssets(value,locked,{known,worldDefaults})
      return kinds.flatMap(kind=>result[kind].flatMap((row,i)=>[...row.prompt_quality.issues,...(kind==='scenes'?[...sceneLightErrors(row),...sceneSpaceErrors(row)]:[])].map(issue=>`${kind}[${i}] ${row.name}: ${issue}`)))
    },
    allowPatch(path,current,value) {
      if (!kinds.includes(path[0]) || !text(value)) return false
      if (path.length===3 && path[0]==='scenes' && [...lightKeys,'light_source','color_temperature','lighting_purpose'].includes(path[2]))return true
      if (path.length===4) return path[0]==='characters' && path[2]==='anchors'
      return path.length===3 && ['prompt','prompt_en','lighting_tag','background_mode'].includes(path[2])
    },
  })
}

// The compiler remains the sole authority for rendered vendor prompts, media
// approval, signatures and IDs. Recompile every proposal, not just the winner.
export async function reviewShots({bridge,selection,signal,source,raw,compile,plan,history=[]}) {
  const cache=new WeakMap()
  function compiled(draft) {
    if (!cache.has(draft)) cache.set(draft,compile(structuredClone(draft.shots)))
    return cache.get(draft)
  }
  const result=await reviewStage({bridge,selection,signal,stage:'video_prompts',draft:{shots:seedSpatial(raw)},
    source:current=>({brief:source,outputs:compiled(current).shots.map(shot=>({
      shot_id:shot.shot_id,prompts:shot.prompts,
      pending_translations:shot.compilation_reports.filter(row=>row.requires_translation).map(({vendor_id,modality,translation_draft})=>({vendor_id,modality,translation_draft})),
    }))}),
    instructions:geometryBrief+boardOpticsBrief+'逐镜比较已编译的厂商正文与剧本/固定清单，检查动作、姿态、接触、光影与前镜连续性。只修 shots 的镜头表现及动作阶段、主体支撑和姿态等叶字段。不得改对白、事件、ID、时长、引用、厂商、模态、固定清单或直接写成稿。待独立翻译的正文按原语言审核。',
    validate(current) {
      const {shots}=compiled(current)
      if (!shots.length) return ['没有可用分镜']
      const spatial=spatialSequence(shots,{history})
      return shots.flatMap((shot,i)=>{
        const errors=[...spatial.filter(f=>f.id===shot.shot_id).map(f=>f.message),...shot.missing_fields,...shot.ir_missing_fields,...craftErrors("04",shot),...opticsErrors(shotOptics(shot))]
        for (const report of shot.compilation_reports) {
          if (report.status!=='success' && !report.requires_translation) errors.push(...(report.errors?.length?report.errors:['厂商编译失败']))
        }
        return [...new Set(errors)].map(issue=>`第${i+1}镜：${issue}`)
      })
    },
    allowPatch(path,current,value) {
      if(spacePatch(path,value) && !plan?.[path[1]]?.spatial_lock)return true
      if (!text(value) || !rowField(path,[...cinemaFields,'start_state','end_state','action_phases','subjects','actions','camera_motion','facial_orientation'])) return false
      const key=path[2]
      if (plan && ['action','camera'].includes(key)) return false
      const fixed=plan?.[path[1]]?.[key]
      if(fixed && ([...boardOpticsFields,'shot_size','angle','lighting','composition'].includes(key) || key==='camera_motion' && fixed[path[3]]))return false
      if(motionPatch(path,value))return true
      if (path.length>3 && ['start_state','end_state'].includes(key))return physicalDetail(path,current,value)
      if (path.length===3) return !['subjects','actions','action_phases','camera_motion'].includes(key)
      const leaf=typeof path.at(-1)==='number'?path.at(-2):path.at(-1)
      return ['posture','support','contact_points','position_facing','start_posture','end_posture','moving_parts','still_parts','motion','amplitude','speed','t','body_part','source_position','target_position','state_before','state_after','primary','relation'].includes(leaf)
    },
  })
  return {normalized:compiled(result.draft),report:result.report}
}
