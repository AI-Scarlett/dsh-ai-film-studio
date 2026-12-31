import {directorOnset} from './location-sound.mjs'
import {lightSideConflict} from '../crew/facing-light.mjs'
import {bilingualImageErrors,purposeFor} from '../storyboard/prompt-facts.mjs'
import {artBases,artIssues} from '../crew/art-evidence.mjs'
import {castLanguageErrors} from './cast-language.mjs'
import {validView,mapShot,mappedLock,cameraConflicts,sceneSpaceErrors,spatialBodyErrors} from './scene-space.mjs'
import {craftErrors} from '../craft.mjs'
import {sceneLightErrors,frameLightErrors,lightContinuity,firstCameras,translatedLightErrors} from './lighting.mjs'
import {bindCamera} from '../storyboard/staging.mjs'
import {voiceValue,voiceCues,hasShotMarker} from './voice-cues.mjs'
import {readStyle} from '../storyboard/style-lock.mjs'
// Read-only recovery from archived crew outputs. Never promotes or saves a role.
import {ROLES} from '../crew/roles.mjs'
import {unwrapDelivery} from '../crew/judgement.mjs'
import {renderClip,nonSpeech,displayConstraint} from './render.mjs'
import {hiddenProp,cameraReferencePlan,heldLedgerGaps,unplannedFocusProps,missingPropReferences,shotVisualState,foreignSlots} from '../crew/reference-coverage.mjs'
import {actionFromCrew,soundForShot,masterBlocking,roomTone} from './shot-master.mjs'
import {copyPayload} from '../exporters/copy-prompt.mjs'
import {compileReport,contextTrack} from './report.mjs'
import {auditDelivery,parsePack} from './audit.mjs'
import {contentHash} from '../production-spec.mjs'
import {describeLock,safeLock} from './spatial-fields.mjs'
import {MOVES} from '../storyboard/intent-rules.mjs'
import {opticsSlate,opticsErrors,cameraAnchorError,cameraFacingError,lightSourceConflict,photographyOmissions,cameraInstructions,visualInstructions} from './optics.mjs'
import {spatialFindings} from '../crew/spatial.mjs'
import {capabilityFor} from '../storyboard/vendor-capabilities.mjs'
import {checkPromptLimit,promptLimitIssues} from '../storyboard/prompt-dialect.mjs'
import {matchesReview} from '../crew/review-evidence.mjs'
import {lintPromptPackSegment} from '../exporters/final-prompt.mjs'
import {isDeepStrictEqual} from 'node:util'

const list=v=>Array.isArray(v)?v:[]
const clean=v=>typeof v==='string'?v.trim().replace(/^@/u,''):''
function repeatedActor(seen,stamp,id){
  const key=JSON.stringify([stamp,id])
  if(seen.has(key))return stamp+' 的人物编号 '+id+' 重复登记，请在 03 岗核实同一版的人物表，每个编号仅保留一条。预览只显示首条，未批准'
  seen.add(key)
}
const flatten=v=>typeof v==='string'?v:Array.isArray(v)?v.map(flatten).join('、'):v && typeof v==='object'?Object.values(v).map(flatten).filter(Boolean).join('，'):''
const usable=v=>typeof v==='string' && !/待确认|待审|未提供|未知/u.test(v) ? v : ''
export function previewCrewArchive(request={}) {
  if(request.mode==='auto') return autoPreview(request)
  const {records,source,order,options={},notes=[]}=request
  if(!Array.isArray(records)||!Array.isArray(order)||!order.length||new Set(order).size!==order.length)throw new Error('须提供岗位快照和唯一的原始镜号顺序')
  const issues=[{severity:'error',code:'archive_preview',message:'从岗位草稿补导，未经全片审批；不能作为正式成片指令。'},...notes]
  const flag=(clipId,message,code='missing_delivery')=>issues.push({severity:'error',code,clipId,message})
  const index=new Map(),versions=[]
  for(const record of records){
    const role=ROLES.find(r=>r.id===record.role_id)
    if(!role || !record.data)continue
    const data=unwrapDelivery(role,record.data)
    const row={data,stamp:`${role.id}-v${record.version}`,record}
    versions.push(row)
    if(!index.has(role.id))index.set(role.id,[])
    index.get(role.id).push(row)
  }
  function rows(id,key,sid){
    const items=new Map(),seen=new Set()
    for(const {data,stamp} of index.get(id)||[])for(const row of list(data[key])) {
      const k=clean(row[sid]);if(!k)continue
      const duplicate=id==='03' && key==='characters' && repeatedActor(seen,stamp,k)
      if(duplicate){flag(null,duplicate,'duplicate_character_id');continue}
      if(items.has(k) && contentHash(items.get(k).value)!==contentHash(row)) {
        const keep=items.get(k).stamp, useNew=options.versionById?.[id]?.[k]===stamp
        flag(sid==='shot_id'?k:null,`${id} ${k} 版本差异：${keep} 与 ${stamp}；仅预览 ${useNew?stamp:keep}，未批准`,'version_conflict')
        if(!useNew)continue
      }
      items.set(k,{value:row,stamp})
    }
    return items
  }
  const director=rows('04','shots','shot_id'),camera=rows('05','shot_camera_specs','shot_id'),acting=rows('06','shot_performances','shot_id'),images=rows('10','image_tasks','shot_id'),video=rows('11','shots','shot_id'),reviews=rows('12','reviews','shot_id')
  const characters=rows('03','characters','character_id'),assets=[]
  for(const [id,key,field,kind,spec] of [['07','character_visual_assets','character_id','character','base_reference_sheet_spec'],['08','scenes','scene_id','scene','image_prompts'],['09','props','prop_id','prop','reference_sheet_spec']]) {
    for(const [assetId,{value:v}] of rows(id,key,field)) {
      const specRow=v[spec] || {},name=characters.get(assetId)?.value?.name || v.scene_name || v.name || assetId
      assets.push({id:assetId,kind,name,usage:'master',prompt:specRow.prompt_zh || specRow.prompt || '',prompt_en:specRow.prompt_en || '',anchors:[specRow.consistency_anchor_prompt].filter(Boolean),negative_prompt:flatten(v.negative_prompt)})
      if(!specRow.prompt_en || !(specRow.prompt_zh || specRow.prompt))flag(null,`${assetId} 缺双语视觉资产`)
    }
  }
  const opts={vendor:'seedance25@vercel-gateway',modality:'ref_video',aspect_ratio:'16:9',referenceStyle:'manual',...options}
  const clips=[],tracks=[],master=[],profileByName=new Map([...characters.values()].map(({value:v})=>[v.name,v.voice_profile]))
  const used=new Set();let totalSec=0
  for(const id of order){
    const get=(map,key)=>{if(!map.has(id))flag(id,`缺少${key}交付`);return map.get(id)?.value || {}}
    const dir=get(director,'04'),cam=get(camera,'05'),act=get(acting,'06'),img=get(images,'10'),v=get(video,'11'),review=get(reviews,'12终审')
    if(review.verdict && review.verdict!=='APPROVED')flag(id,`12退回：${list(review.rework_tasks).map(t=>t.rework_id+' '+t.revision_instruction).join('；')}`,'rework')
    const durationSec=Number(v.duration_sec || dir.duration_sec || 0),dialogue=clean(v.dialogue?.line ?? v.dialogue)
    if(!durationSec || durationSec!==Number(dir.duration_sec))flag(id,'镜头时长缺失或与导演不一致')
    const match=dialogue && source.dialogues.find(d=>!used.has(d.id)&&d.text===dialogue)
    if(match)used.add(match.id)
    if(dialogue && !match)flag(id,'对白未匹配原文，不推断归属')
    const speaker=match?.speaker || '',voice=profileByName.get(speaker),mode=match?.mode || 'none'
    const ids=list(v.asset_refs).map(clean).filter(Boolean),slots=list(img.reference_slots).map(x=>clean(x.asset_id)).filter(Boolean)
    if(!ids.length || !slots.length || ids.join('|')!==slots.join('|'))flag(id,'10/11挂图为空或不一致；未擅自增补','reference_gap')
    const bindings=ids.map(k=>assets.find(a=>a.id===k)).filter(Boolean)
    if(bindings.length!==ids.length)flag(id,'引用未登记视觉资产')
    const seq=v.action_sequence || {},action=[seq['起势'],seq['物理过程'],seq['变化'],seq['落点']].map(flatten).filter(Boolean).map(s=>s.replace(/。$/u,'')).join('，').replace(/\b[CLP]\d{3}\b/gu,k=>assets.find(a=>a.id===k)?.name || k)
    if(!action || /待确认|待审/u.test(action))flag(id,'动作状态未确定')
    const move=motion(cam.camera_motion?.primary)
    const cameraText=cameraInstructions({...cam,shot_size:cam.shot_size || dir.shot_size_intent,
      camera_motion:{...cam.camera_motion,primary:move}},dir.spatial_lock || cam.spatial_lock)
    const audio={clipId:id,dialogue,speaker,mode,sourceMode:mode,speechRoute:dialogue?'native':'none',tone:dialogue?usable(voiceValue(act.vocal_direction)):'',timbre:usable(voiceValue(voice?.timbre)),rate:usable(voiceValue(voice?.speaking_rate)),musicRoute:'post',sfxRoute:'none'}
    const origin=[director,camera,acting,images,video,reviews].map(m=>m.get(id)?.stamp).filter(Boolean).join(' / ')
    const clip={id,masterId:id,title:dir.action || id,action,dialogue,speaker,mode,dialogueIds:match?[match.id]:[],eventIds:[],durationSec,startSec:totalSec,endSec:totalSec+durationSec,bindings,audio,modality:opts.modality,spatial:{camera:cameraText,action,review:`${origin}；12号意见：${review.verdict || '未审'}，非人工审批`,continuity:flatten(v.camera_intent)}}
    totalSec+=durationSec
    const {issues:extra,...compiled}=renderClip(source,clip,opts)
    issues.push(...extra.filter(e=>e.severity==='error'))
    Object.assign(clip,compiled,{fingerprint:contentHash(compiled.prompt)})
    tracks.push(audio);master.push({id,action,eventIds:[]});clips.push(clip)
  }
  const audit=auditDelivery({...source,events:[]},clips,opts);issues.push(...audit.issues)
  audit.coverage.events={total:source.events.length,covered:null,verified:false,missing:[]}
  const execution=versions.map(({record:r,stamp})=>({id:stamp,name:r.role_name,status:r.status,detail:`${r.model} · ${r.project_id || r.source_ids?.project_id} · 审计 ${r.audit_status}`}))
  const result={source,master,clips,assets,issues,options:opts,execution,changes:[],musicTimeline:[],totalSec,tracks,voices:[...characters.values()].map(({value:v})=>({id:v.character_id,name:v.name,timbre:usable(voiceValue(v.voice_profile?.timbre))})),coverage:audit.coverage,revision:contentHash(versions),status:'blocked',approved:false}
  result.markdown=compileReport(result)
  const back=parsePack(result.markdown)
  if(back.length!==clips.length || back.some((c,i)=>c.prompt!==clips[i].prompt))throw new Error('导出回读不一致，拒绝交付')
  return result
}

// The archive path above intentionally retains its legacy source matching. In
// auto mode the planning ledger, not a search for similar text, owns ordering,
// split dialogue IDs, routing and event coverage. A failed clip keeps its slot.
const object=v=>v && typeof v==='object' && !Array.isArray(v)
const unique=xs=>[...new Set(xs.filter(Boolean))]
const names=xs=>list(xs).map(x=>clean(x?.asset_id || x?.id || x))
const line=v=>typeof v==='string'?v:typeof v?.line==='string'?v.line:typeof v?.text==='string'?v.text:''
const safeText=v=>flatten(v).replace(/`{3,}/gu,'′′′').replace(/[\r\n]+/gu,' ').trim()
const motion=v=>MOVES[v] || (v==='pull_back'?'拉远':clean(v))
const bodyText=t=>t.replace(/“[^”]*”|「[^」]*」|"[^"\n]*"/gu,'')
const slotKey=(id,k)=>`${id}:${k}`

function indexAuto(records,add,options) {
  const roleData=new Map(),execution=[],cache=new Map(),evidence=[]
  for(const record of list(records)) {
    const role=ROLES.find(r=>r.id===record?.role_id)
    if(!role)continue
    const {id}=role, stamp=`${id}-v${record.version ?? '?'}`
    const summary={id:stamp,name:role.name,status:record.status || record.generation_status || '未确认',detail:[record.model,record.run_id,record.audit_status,record.generation_status].filter(Boolean).join(' · ') || '未提供调用凭据'}
    execution.push(summary)
    const recordData=object(record.data)?record.data:null
    if(!recordData){add('',`${stamp} 无有效数据，未计作已完成`,'role_unavailable','warning',id);continue}
    let data
    try{data=unwrapDelivery(role,recordData)}catch(error){add('',error.message,'contract_conflict','error',id);continue}
    if(!roleData.has(id))roleData.set(id,[])
    const incomplete=['REVISION_REQUIRED','REJECTED','FAILED','PARSE_ERROR'].includes(record.status) || ['failed','partial'].includes(record.generation_status)
    roleData.get(id).push({data,stamp,incomplete})
    const problems=[...list(data.unresolved_issues),...list(data.issues),...list(data.rework_tasks),...list(record.coverage_issues),...list(data.production_constraint_findings)]
    evidence.push({role:id,stamp,status:summary.status,summary:safeText(data.summary || data.logline || data.final_recommendation || record.summary).slice(0,600),sourceIds:list(data.source_ids),runId:record.run_id || '',hash:contentHash(data),problems,
      ...(id==='01'?{sceneBlocks:list(data.scene_blocks)}:id==='02'?{overallScore:data.overall_score}:id==='03'?{relations:list(data.relations)}:id==='09'?{costumes:list(data.costumes)}:{})})
    if(incomplete)add('',`${stamp} ${summary.status}，保留可恢复镜头，待岗位复核`,'role_incomplete','warning',id)
    for(const p of problems) {
      const msg=safeText(p?.problem || p?.description || p?.issue || p?.message || p?.claim || p)
      if(!msg)continue
      const blocking=['A','B','blocker','error'].includes(p?.severity) || p?.status==='PENDING'
      add(clean(p?.shot_id||p?.clipId),`${stamp}：${msg.slice(0,500)}`, 'role_issue',blocking?'error':'warning',p?.responsible_agent || id)
    }
  }
  for(const {id,name} of ROLES)if(!roleData.has(id)) {
    if(!execution.some(v=>v.id.startsWith(`${id}-`)))execution.push({id,name,status:'not_run',detail:'无可用交付，未推断是否调用模型'})
    if(id!=='12')add('',`${id} ${name} 缺岗位交付`,'role_missing','warning',id)
  }
  function group(role,key,idKey='shot_id') {
    const keyId=slotKey(role,key)
    if(cache.has(keyId))return cache.get(keyId)
    const byId=new Map(),seen=new Set()
    for(const {data,stamp,incomplete} of roleData.get(role)||[])for(const row of list(data[key])) {
      const id=clean(row?.[idKey] || row?.id)
      if(!id){add('',`${stamp} ${key} 缺少 ${idKey}`,'invalid_row','warning',role);continue}
      const duplicate=role==='03' && key==='characters' && repeatedActor(seen,stamp,id)
      if(duplicate){
        add('',duplicate,'duplicate_character_id','error',role)
        for(const prior of byId.get(id)||[])prior.singleSubmission=false
        continue
      }
      if(!byId.has(id))byId.set(id,[])
      const rows=byId.get(id),sub=role==='06'?clean(row.character_id):role==='10'?clean(row.asset_id || row.task_id):''
      const at=rows.findIndex(v=>v.sub===sub)
      if(at>=0){
        const prior=rows[at]
        prior.singleSubmission=false
        if(isDeepStrictEqual(prior.value,row))continue
        const chosen=options.versionById?.[role]?.[id]
        if(chosen===stamp && stamp!==prior.stamp)rows[at]={value:row,stamp,sub,singleSubmission:false}
        add(idKey==='shot_id'?id:'',`${stamp} 与 ${prior.stamp} 的 ${id} 不一致，已保留 ${rows[at].stamp} 供复核`,'version_conflict','error',role)
      }else rows.push({value:row,stamp,sub,singleSubmission:!incomplete})
    }
    cache.set(keyId,byId);return byId
  }
  return {group,roleData,execution,evidence}
}

// An inscription is a photographed detail, not bilingual prose. Only a
// literal in the Chinese asset AND the source action can survive in English.
function sceneInstructions(en,zh,source){
  const quoted=(text,mark)=>[['“','”'],['「','」'],['〈','〉'],['《','》'],['"','"']].some(([l,r])=>text.includes(l+mark+r))
  return en.replace(/[“"]([^”"\n]{1,48})[”"]/gu,(all,mark,offset)=>{
    if(!/(?:text|characters|lettering|inscription|sign reads|notice reads|words)\s*[:：]?\s*$/iu.test(en.slice(0,offset)) ||
      !quoted(zh,mark))return all
    return list(source.events).some(e=>typeof e.text==='string' && /写着|字样|黑字|告示|标牌|招牌|牌匾|广告|文字|白纸/u.test(e.text) &&
      quoted(e.text,mark))?'':all
  })
}
function autoAssets(index,source,add) {
  const assets=new Map(),actors=index.group('03','characters','character_id'),layoutMasters=new Map()
  for(const [role,key,field,kind,spec,collection] of [['07','character_visual_assets','character_id','character','base_reference_sheet_spec','characters'],['08','scenes','scene_id','scene','image_prompts','scenes'],['09','props','prop_id','prop','reference_sheet_spec','props']]) {
    for(const [id,[{value:v,stamp,singleSubmission}]] of index.group(role,key,field)) {
      const pair=v[spec] || {},owner=actors.get(id)?.[0]?.value,original=list(source[collection]).find(x=>x.id===id)
      const name=clean(owner?.name || v.scene_name || v.name || original?.name || id)
      const zh=safeText(pair.prompt_zh || pair.prompt || v.prompt_zh || v.prompt || (typeof pair==='string'?pair:'')),en=safeText(pair.prompt_en || pair.english_prompt || v.prompt_en)
      const instructions=kind==='prop'?en.replace(/[“"]([^”"\n]{1,32})[”"]/gu,(all,mark,offset)=>{
        if(!zh.includes(mark))return all
        // A quoted face value can be part of the photographed object.
        // Require the identical, delimited amount in the Chinese description.
        if(/\bdenomination(?: of)?\s*$/iu.test(en.slice(0,offset))){
          return /^\d+(?:\.\d+)?[元角分]$/u.test(mark) &&
            [...zh.matchAll(/[“"]([^”"\n]{1,32})[”"]/gu)].some(m=>m[1]===mark)?'':all
        }
        return /lettering|print|label|inscription|characters/iu.test(en)?'':all
      }):kind==='scene'?sceneInstructions(en,zh,source):en
      const bilingual=!!zh && !!en && /[a-z]/iu.test(instructions) && !/\p{Script=Han}/u.test(instructions)
      if(bilingual)for(const message of bilingualImageErrors({prompt_zh:zh,prompt_en:en}))
        add('',stamp+' '+id+' '+message,'asset_bilingual','error',role)
      if(!bilingual)add('',`${stamp} ${id} 双语资产不完整`,'asset_bilingual','error',role)
      if(assets.has(id)){layoutMasters.delete(id);add('',`${id} 跨资产重复登记`,'asset_duplicate','error',role);continue}
      if(bilingual && singleSubmission && !v.parentId && !list(v.componentIds).length && /^[A-Za-z][\w.-]*$/u.test(id) &&
         usable(name) && name!==id && !/待补|待核|未命名/u.test(name+zh) && /\p{Script=Han}/u.test(usable(zh)) && /[a-z]{2}/iu.test(instructions) &&
         !/^(?:tbd|none|null|unknown|n\/a|pending)$/iu.test(en) && actors.get(id)?.[0]?.singleSubmission!==false)
        layoutMasters.set(id,{id,name,en})
      const anchors=unique([safeText(pair.consistency_anchor_prompt),...list(v.anchors).map(safeText),safeText(v.visual_dna_locked?.hair),safeText(pair.base_attire)])
      assets.set(id,{id,kind,name,art_bases:artBases(kind,v,original),usage:'master',prompt:zh,prompt_zh:zh,prompt_en:en,anchors,negative_prompt:safeText(v.negative_prompt),negative_prompt_en:safeText(v.negative_prompt_en),evidence:stamp,
        ...(kind==='prop'?{quantity:v.quantity??null,state_timeline:list(v.state_timeline)}:{}),...(kind==='scene'?{sceneLight:{light_source:v.light_source,color_temperature:v.color_temperature,
          lighting_contrast:v.lighting_contrast,light_quality:v.light_quality,shadow_detail:v.shadow_detail,lighting_purpose:v.lighting_purpose},
          spatial_topology_locked:v.spatial_topology_locked,lighting_variants:list(v.lighting_variants),lighting_purpose:v.lighting_purpose}:{}),...(kind==='character'?{visual_dna_locked:v.visual_dna_locked}:{})})
    }
  }
  return {assets,actors,layoutMasters}
}

// A single layout is an assembly job. The opening frame controls composition.
// The English sheets are visual references, never a translation of the shot.
function layoutDirections(clip,variant,images,masters,modality){
  const {id,componentIds:ids}=variant,slot=clip.bindings?.[0],image=images?.[0]?.value
  if(!['multi_ref','ref_video'].includes(modality) || variant.parentId || variant.clipId && variant.clipId!==clip.id ||
     list(variant.clipIds).some(k=>k!==clip.id) || !usable(variant.name).trim() || variant.name===id ||
     list(clip.bindings).length!==1 || slot?.kind!=='layout' || slot.id!==id || slot.parentId ||
     !isDeepStrictEqual(slot.componentIds,ids) || list(ids).length<2 || new Set(ids).size!==ids.length ||
     ids.includes(id) || !ids.every(k=>masters.has(k)))return
  if(images?.length!==1 || !images[0].singleSubmission || image.shot_id!==clip.id || image.task_type!=='I2V_KEYFRAME' ||
     image.asset_id && clean(image.asset_id)!==id || list(image.reference_slots).length!==1 ||
     image.source_asset_ids!=null && !isDeepStrictEqual(names(image.source_asset_ids),ids) ||
     clean(image.reference_slots[0]?.asset_id)!==id || !usable(image.prompt).trim())return
  const opening=safeText(image.prompt)
  if(image.prompt_en)return {prompt:opening,prompt_en:safeText(image.prompt_en),evidence:'10'}
  if(!/\p{Script=Han}/u.test(opening) || /待补|待核/u.test(opening))return
  const parts=ids.map(k=>masters.get(k))
  const labels=parts.map(p=>p.name+'（'+p.id+'）').join('、')
  const sheets=parts.map(p=>p.id+' ['+p.en+']').join(' ')
  return {
    prompt:`为 ${clip.id} 制作一张站位合成参考图。按母档核对${labels}。沿用10岗起幅构图：${opening}。保持身份、站位与物件状态，只画单幅，不拼图，不标注编号。`,
    prompt_en:`Create one composite reference image for ${clip.id}. Follow the opening composition in the role 10 I2V_KEYFRAME instruction for this shot. Preserve identities, blocking and prop states. Use these master descriptions for appearance only, ignoring turnaround grids and studio backdrops: ${sheets} Render one continuous frame without panels or ID labels.`,
    evidence:'10+masters'
  }
}

// Resolve an explicit, adjacent fixed-camera reference only in the
// compiled projection. Keep both signed director rows and hashes intact.
export function cameraProjection(dir,cam,prev){
  const prior=prev?.shotIR?.director,a=prior?.spatial_lock,b=dir?.spatial_lock
  if(!dir?.scene_id || dir.scene_id!==prior?.scene_id || !/^CLIP_\d+$/u.test(prev?.id) ||
    prev.id!==prior.shot_id || prev.id===dir.shot_id || b?.cut_type!=='match' ||
    !validView(a?.view) || !isDeepStrictEqual(a.view,b.view) || !a.layout || !isDeepStrictEqual(a.layout,b.layout) ||
    a.axis_id!==b.axis_id || a.camera_side!==b.camera_side || a.cuts?.length || b.cuts?.length ||
    [cam,prev.shotIR.camera].some(c=>c?.camera_motion?.primary!=='固定'))return b
  const projected={...b}
  for(const k of ['camera_anchor','camera_facing']){
    const original=a[k],match=typeof b[k]==='string' && /^沿用\s*(CLIP_\d+)\s*(.*)$/u.exec(b[k])
    if(!match || match[1]!==prev.id || typeof original!=='string' || !original.trim() || hasShotMarker(original))continue
    const suffix=match[2].replace(/^的/u,'')
    const named=k==='camera_anchor' && suffix.match(/^(.{2,48})的机位锚点$/u)?.[1]
    if(!suffix || suffix===original || named && original.split(/[，,。；;]/u)[0]===named)projected[k]=original
  }
  return projected
}

function makeSpatial(dir,cam,v,performances,img,plan,resolve,issue,checkDirector,checkCamera,prev){
  let lock=dir.spatial_lock || cam.spatial_lock || plan.spatial?.lock
  const optics={...cam,shot_size:cam.shot_size || dir.shot_size_intent}
  const movement=motion(optics.camera_motion?.primary || cam.camera_motion || cam.camera)
  const camera=unique([optics.focal_length,optics.aperture,optics.camera_anchor,optics.camera_height,optics.camera_angle,optics.shot_size,movement,cam.composition,cam.lighting,cam.color_temperature,cam.lighting_contrast,cam.light_quality,cam.shadow_detail].map(safeText)).join('，')
  // Partial previews can omit a stale delivery after a targeted repair.
  // Missing rows already have missing_delivery. Validate actual rows even
  // when a different department is still waiting.
  const defects=checkCamera?opticsErrors(optics,{checkAnchor:false,shotSize:dir.shot_size_intent}):[]
  const spatial={sceneId:clean(dir.scene_id || v.scene_id || plan.spatial?.sceneId),camera,transition:safeText(dir.editing_transition || lock?.transition_reason),continuity:safeText(v.camera_intent)}
  if(!safeLock(lock) || cameraFacingError({spatial_lock:lock})) {
    if(checkDirector)issue('缺少有效空间锁，不能沿用计划稿的通过状态','spatial_missing','04')
    for(const msg of defects)issue(msg,'optics','05')
    return spatial
  }
  for(const [role,row] of [['05',cam],['11',v],...img.map(x=>['10',x]),...performances.map(x=>['06',x])]) {
    if(row.spatial_lock && !isDeepStrictEqual(lock,mappedLock(row.spatial_lock)))issue(`${role} 与导演空间锁冲突`,'spatial_conflict',role)
  }
  for(const msg of cameraConflicts([cam.composition,cam.camera_motion?.start_framing].join('。'),lock,resolve))issue(msg,'scene_geometry','05')
  const anchor=cameraAnchorError({spatial_lock:lock})
  if(anchor)issue('spatial_lock.camera_anchor：'+anchor,'camera_anchor',dir.spatial_lock?'04':cam.spatial_lock?'05':'04')
  for(const msg of defects)issue(msg,'optics','05')
  if(dir.spatial_lock)lock=cameraProjection(dir,cam,prev)
  const lens={...optics,camera_motion:{...optics.camera_motion,primary:movement}}
  delete lens.spatial_lock
  const continuity=describeLock(lock,resolve)
  if(/undefined|\[object Object\]/u.test(continuity)){issue('机位或门扇参数无效','spatial_invalid','04');return spatial}
  const frame=unique([continuity,safeText(cam.composition),safeText(cam.lighting)].map(s=>nonSpeech(s,plan.dialogue))).join('；')
  return {...spatial,lock:{...lock,optics:lens},slate:opticsSlate(lens,lock),continuity:frame,layout:safeText(dir.blocking_summary)}
}

function translatedStyle(c,text){
  return c.dialect?.lang==='en' && /\p{Script=Han}/u.test(c.toneStyle) ? readStyle(text) : c.toneStyle
}

// Diagnose only the first changed lock. Do not echo quoted dialogue or
// substitute an inferred age. The final comparison remains exact.
export function translationLockError(before,text){
  const fixed=/"[^"\n]*"|@（[^）]+）|Reference \d+|Off-screen voice of|On-screen dialogue with synchronized lips by|\d+(?:\.\d+)? characters per second|\d+(?:\.\d+)?mm|f\/\d+(?:\.\d+)?|\d+(?:\.\d+)?/gu
  const expected=before.match(fixed)||[],received=text.match(fixed)||[]
  let i=0
  while(i<expected.length && expected[i]===received[i])i++
  if(i===expected.length && i===received.length)return ''
  const describe=value=>value==null?'无':value.startsWith('"')?'原声引文':/^@/u.test(value)?'引用':value
  const age=/[零〇一二两三四五六七八九十百]+岁/u.test(before) &&
    /^\d+$/u.test(received[i]) && /\b\d+(?:[- ]years?[- ]old|[- ]years? of age)\b/iu.test(text)
  return '原声、参考顺序、摄影参数或时间数值被改动。第'+(i+1)+'个锁定项原文为'+describe(expected[i])+'，译文为'+describe(received[i])+
    (age?'。原文用中文数词写的年龄须按原精度译成英文数词，不增加阿拉伯数字，不将确切年龄泛化为年龄段。其余摄影与时间数值保持原样，单位说明译为英文。':'')
}

export function validateFinal(c,text,source,options) {
  if(typeof text!=='string' || !text.trim() || text.length>24000 || /```|\0/u.test(text))return ['成文为空、超长或含嵌套代码块']
  const profile=capabilityFor(options.vendor)
  if(!profile || !c.dialect)return ['目标模型不可用']
  const check=lintPromptPackSegment({mode:c.modality,duration_sec:c.durationSec,compiled_prompt:text,reference_list:c.referenceList,prompt_dialect:c.dialect,prompt_measure:checkPromptLimit(text,profile,c.modality),tone_style:c.toneStyle},c.audio)
  const errors=[...check.errors],visual=bodyText(text)
  const display=displayConstraint(source,c.dialect.lang==='en')
  if(display){
    const body=text.replace(/“[^”]*”|「[^」]*」|『[^』]*』|"[^"]*"/gu,'')
    const sub=/(?:\bno (?:on-screen text or )?(?:subtitles|captions)\b|\bwithout (?:any )?(?:subtitles|captions)\b|无字幕|不加字幕|禁止字幕)/iu.test(body)
    const clear=/\bno on-screen text\b|无画面文字|无字幕、水印和新增画面文字/u.test(body.toLowerCase())
    if(!sub || /on-screen text|画面文字/u.test(display)&&!clear)errors.push('缺少原稿文字限制：'+display)
  }
  errors.push(...spatialBodyErrors(text,c.spatial?.lock,id=>c.bindings?.find(b=>b.id===id)?.name||c.shotMaster?.actors?.find(a=>a.character_id===id)?.name||id,c.dialect.lang))
  if(c.audio.speechRoute==='native' && !text.includes(c.dialogue))errors.push('原声对白缺失或变更')
  if(c.dialect.lang==='en'){
    errors.push(...castLanguageErrors(c,text,source))
    const before=c.originalPrompt||c.prompt
    if(c.shotMaster?.camera?.focal_length) {
      const image=visualInstructions(text)
      errors.push(...translatedLightErrors(image,c.shotMaster.camera))
      for(const label of ['Lens','Aperture','Shot size','Height','Angle','Camera position','Facing','Focus','Depth of field','Light source','Color temperature','Contrast','Light quality','Shadows','Keep in frame','Composition','Camera movement']){
        if(before.includes(label+': ') && !new RegExp('(?:^|[;；.。]\\s*)'+label+':\\s*[^\\s;；.。]','iu').test(image))errors.push('摄影指令缺失：'+label)
      }
    }
    const mismatch=translationLockError(before,text)
    if(mismatch)errors.push(mismatch)
    const window=before.match(/Complete the beat.*?then hold the final pose/u)?.[0]
    if(window && !text.includes(window))errors.push('取用窗口或收势指令丢失')
  }
  if(c.dialect.lang==='zh'){
    const o=c.shotMaster?.camera || c.spatial?.lock?.optics || {}
    errors.push(...photographyOmissions(text,o,{resolve:v=>nonSpeech(v,c.dialogue)}))
    if(c.shotMaster)for(const phrase of masterBlocking(c.shotMaster,c).split('；'))if(phrase && !visual.includes(nonSpeech(phrase,c.dialogue)))errors.push('人物朝向或物理接点丢失：'+phrase)
    if(c.audio.speechRoute==='native')for(const s of [c.speaker,c.audio.timbre,c.audio.accent,c.audio.tone])if(s && !visual.includes(nonSpeech(s,c.dialogue)))errors.push(`发声设定丢失：${s}`)
  }
  let offset=0
  for(const r of c.referenceList || []){
    const at=visual.indexOf(r.slot,offset)
    if(at<0){errors.push('素材顺序不一致');break}
    offset=at+r.slot.length
    if(r.prompt_name && !visual.slice(offset).trimStart().replace(/^<Subject \d+>\s*/u,'').startsWith(r.prompt_name))errors.push(`素材身份与引用不符：${r.name}`)
  }
  const scoped={...source,events:[],targetSec:null,dialogues:c.dialogueIds.map(id=>({id,text:c.dialogue,speaker:c.speaker}))}
  const review=auditDelivery(scoped,[{...c,prompt:text,toneStyle:translatedStyle(c,text),eventIds:[],startSec:0,endSec:c.editSec ?? c.durationSec}],{vendor:options.vendor})
  return unique([...errors,...review.issues.filter(i=>i.severity==='error').map(i=>i.message)])
}

function checkReview(c,review,previous,allowUnreviewed,add){
  const id=c.id
  if(!review){
    add(id,'缺少12终审交付，待审，不代表人工批准','review_pending',allowUnreviewed?'warning':'error','12')
    return 'pending'
  }
  const screenings=craftErrors('12',review,c.prompt)
  for(const message of screenings)add(id,message,'review_evidence','error','12')
  const linked=c.sourceKind==='crew' && matchesReview(review,c.prompt,c.fingerprint)
  const compared=list(review.context_compared).map(s=>clean(s?.shot_id || s?.id || s))
  const failed=review.verdict!=='APPROVED' || list(review.issues).some(i=>['A','B','blocker','error'].includes(i?.severity)) || list(review.rework_tasks).some(t=>t?.status!=='RESOLVED')
  if(!linked)add(id,'12号核对依据不是本次最终正文或缺少正文指纹/原句','review_evidence','error','12')
  if(!compared.includes(id) || previous && !compared.includes(previous.id))add(id,'12号缺本镜或前镜比较证据','review_scope','error','12')
  if(failed)add(id,`12退回：${[...list(review.rework_tasks),...list(review.issues)].map(t=>[t?.rework_id,t?.problem,t?.revision_instruction || t?.suggestion].filter(Boolean).join(' ')).join('；') || '未返回通过结论'}`,'rework','error','12')
  if(screenings.length || !linked || !compared.includes(id) || previous && !compared.includes(previous.id))return 'unverified'
  return failed?'rework':'model_reviewed'
}

// Carry only literal, corroborated opening facts. Do not pass a raw brief
// into a video prompt, invent a speaker or infer extras from a cast list.
export function openingFacts(adaptation,source,clip,logline,options={}){
  const {original,story}=adaptation||{}
  const cast=list(source.characters),places=list(source.scenes)
  if(typeof original!=='string' || typeof story!=='string' || clip?.startSec!==0 ||
      places.length!==1 || places[0].id!==clip.shotIR?.director?.scene_id)return {}
  const name=places[0].name,visible=list(clip.spatial?.lock?.positions).filter(p=>p.screen_side!=='offscreen')
  const actors=cast.filter(a=>visible.some(p=>p.character_id===a.id) && /^[\p{Script=Han}]{2,5}$/u.test(a.name))
  if(!name || !actors.length || actors.length!==visible.length)return {}
  const [first,second]=original.trim().split('。')
  const facts={}
  const pair=second?.match(/^([\p{Script=Han}]{2,10})(前|里|内|旁|上)只有([\p{Script=Han}]{2,5})和([\p{Script=Han}]{2,16})$/u)
  if(pair && name.endsWith(pair[1]) && actors.length===2 && actors.some(a=>a.name===pair[3]) &&
    actors.some(a=>a.name!==pair[3] && pair[4].endsWith(a.name) &&
      /^(?:来[\p{Script=Han}]{1,4}的)?[男女]?(?:顾客|客人|店主|摊主|同事|朋友|乘客|邻居)?$/u.test(pair[4].slice(0,-a.name.length))) &&
    !/[也另或和及与共、]|其他|别人|路人|旁人/u.test(pair[4]))facts.scope=second+'，此处不增添其他人'
  // The motivation must already occur in both the literary adaptation
  // and the writer's approved synopsis. Keep it on the edit track only.
  const line=first.split('，').slice(-2).join('，')
  const goal=line.match(/^[\p{Script=Han}]{2,12}在[\p{Script=Han}]{2,10}，(?:给|为)([\p{Script=Han}]{2,9}筹(?:集)?[\p{Script=Han}]{1,5}费)$/u)?.[1]
  const actor=actors.find(a=>line.startsWith(a.name+'在'))
  if(goal && actor && first.endsWith(line) && original.includes(line+'。') &&
    story.includes(goal) && typeof logline==='string' && logline.includes(goal) && logline.includes(actor.name) &&
    !/未能|没能|放弃|拒绝|不愿|谎称|假装|假借|并非|不是|从未|不再|本想|原本|据说|传言|误以为/u.test(first+logline) &&
    !clip.dialogue && !list(source.postTasks).length && !list(source.dialogues).some(t=>t.text?.includes(goal)) &&
    !/字幕|字卡|叠字|文字|无字|禁字|纯画面|屏显|画面字|假如|如果|并非|不是|没有|不在|不得|无需|“|「|『/u.test(first) &&
    !/字幕|字卡|叠字|文字|无字|禁字|纯画面|屏显|画面字/u.test([original,source.toneStyle,options.universal_negative_prompt,options.toneStyle].join(' ')) &&
    Number.isFinite(clip.endSec) && [...line].length<=clip.endSec*6 && clip.endSec<=6)
    facts.caption='仅后期叠字，禁止朗读，避开人物与动作区域。开场字幕：'+line+'。'
  return facts
}

export function openingSetting(original,story,blocks,clip){
  const m=typeof original==='string' && original.trim().match(/^((\d{4}年(?:0?[1-9]|1[0-2])月)的([\p{Script=Han}]{2,8})，([春夏秋冬]?(?:夜|清晨|白天|傍晚|夜晚|凌晨|黄昏|午后)))，/u)
  if(!m || typeof story!=='string' || !story.includes(m[1]) || clip.startSec!==0)return ''
  const matches=list(blocks).filter(b=>b.scene_id===clip.shotIR?.director?.scene_id &&
    clip.eventIds.some(id=>list(b.event_ids).includes(id)))
  const b=matches[0]
  return matches.length===1 && b.scene_name?.startsWith(m[3]) && b.time_weather===m[2]+'，'+m[4]?m[1]:''
}

// A storage record is not a request for an additional picture slot.
// Each prompt can be run in isolation. Carry an explicit two-person
// limit only within its own script scene, with both subjects on screen.
export function scenePairLimit(adaptation,source,clip){
  const scene=clip?.shotIR?.director?.scene_id,cast=list(source?.characters)
  if(!scene || !adaptation?.original || !adaptation.story || cast.length!==2 ||
    cast.some(a=>!a?.id || !/^[\p{Script=Han}]{1,10}$/u.test(a.name)) ||
    cast[0].id===cast[1].id || cast[0].name===cast[1].name)return ''
  const people=list(clip.spatial?.lock?.positions)
  if(people.length!==2 || !cast.every(a=>people.some(p=>p?.character_id===a.id &&
    ['left','right','center'].includes(p.screen_side))))return ''
  const events=list(source.events),here=events.filter(e=>list(clip.eventIds).includes(e.id))
  const line=here[0]?.sceneLine
  if(!line || here.length!==list(clip.eventIds).length || here.some(e=>e.sceneLine!==line || e.locationId!==scene))return ''
  const rows=events.filter(e=>e.sceneLine===line && e.locationId===scene)
  const clauses=rows.flatMap(e=>list(e.dialogueIds).length?[]:String(e.text||'').split(/[。；;！!\n]/u)
    .map(t=>t.trim()).filter(t=>/^(?:台上|舞台上|屋里|室内|房间里|车内|车里|店里|场内|现场|画面中)只有[\p{Script=Han}]{1,10}和[\p{Script=Han}]{1,10}$/u.test(t) &&
      cast.some((a,i)=>t.endsWith('只有'+a.name+'和'+cast[1-i].name))).map(t=>({e,t})))
  if(clauses.length!==1)return ''
  const {e,t}=clauses[0]
  // A scene heading and its first action can share one shot. Never
  // project a later restriction backwards over a real earlier action.
  const first=here.find(r=>!/^(?:场景|地点)\s*[:：]\s*[^。；\n]+$/u.test(r.text))
  if(!first || rows.indexOf(e)>rows.indexOf(first) || ![adaptation.original,adaptation.story].every(v=>typeof v==='string' &&
    v.split(/[。；;！!\n]/u).some(x=>x.trim()===t)) ||
    rows.slice(rows.indexOf(e),rows.indexOf(here.at(-1))+1).some(r=>/第三人|又有人|另一人|有人上台|离场|退场|独自|只剩/u.test(r.text)))return ''
  return t
}

export function stowedItems(records,clip,cast){
  return list(records).flatMap(p=>{
    const rows=list(p.state_timeline).filter(r=>r.shot_id===clip.id)
    const row=rows[0]
    if(rows.length!==1 || !hiddenProp(row) || !/^[\p{Script=Han}]{2,10}$/u.test(p.name) ||
      clip.bindings.some(b=>b.id===p.prop_id || list(b.componentIds).includes(p.prop_id)) ||
      clip.action.includes(p.name) || row.visible===true || row.visibleQuantity>0 ||
      row.offscreen===false || typeof row.position!=='string')return []
    const owners=list(cast).filter(a=>a.id===row.holder)
    const actor=owners[0]
    if(owners.length!==1 || !/^[\p{Script=Han}]{1,10}$/u.test(actor.name) ||
      cast.filter(a=>a.name===actor.name).length!==1)return []
    const legacy=/^收纳状态，外观未展示。?$/u.test(row.condition) &&
      /；(?:尚未取出|本镜明确尚未出现或离开衣袋)。?$/u.test(row.position)
    const explicit=row.visible===false && /^隐藏[；;]无取出或交接依据。?$/u.test(row.condition) &&
      /[，,；;]未露出。?$/u.test(row.position)
    if(!legacy && !explicit)return []
    const where=legacy?row.position.replace(/；(?:尚未取出|本镜明确尚未出现或离开衣袋)。?$/u,''):
      row.position.replace(/[，,；;]未露出。?$/u,'')
    if(!['衣袋内','口袋内','背包内','包内'].some(k=>where===actor.name+k || where===actor.name+'自己的'+k))return []
    return [p.name+'仍藏在'+where+'，全程不可见']
  }).join('；')
}

function autoPreview({adaptation,records=[],source={},order,options={},notes=[],plannedClips=[],plannedAssets=[],musicTimeline=[],finalPrompts={},deferMissing=false}) {
  const opts={vendor:'seedance25@vercel-gateway',modality:'ref_video',aspect_ratio:'16:9',referenceStyle:'manual',...options}
  const issues=list(notes).map(x=>object(x)?x:{severity:'warning',message:String(x)})
  const add=(clipId,message,code='missing_delivery',severity='error',responsible_agent='')=>issues.push({severity,code,clipId,message,responsible_agent})
  const index=indexAuto(records,add,opts), {assets,actors,layoutMasters}=autoAssets(index,source,add)
  const scripts=index.evidence.filter(x=>x.role==='01')
  const artSource={events:source.events,blocks:scripts.length===1?scripts[0].sceneBlocks:undefined}
  for(const role of ['07','08','09'])for(const {data} of index.roleData.get(role)||[]){
    for(const issue of artIssues(role,data,artSource))add('',issue,'art_evidence','error',role)
  }
  const visualPlan=new Map(list(plannedAssets).filter(a=>a?.id).map(a=>[a.id,a]))
  const propRecords=[...index.group('09','props','prop_id').values()].flatMap(entries=>entries.map(e=>e.value))
  const owners=new Map()
  for(const [collection,role] of [['characters','07'],['scenes','08'],['props','09']]){
    for(const asset of list(source[collection]))if(asset?.id)owners.set(asset.id,role)
  }
  for(const actor of actors.keys())owners.set(actor,'07')
  for(const [id,asset] of visualPlan){
    const role=({character:'07',scene:'08',prop:'09'})[asset.kind]
    if(role && !asset.parentId && !owners.has(id))owners.set(id,role)
  }
  const planned=new Map(list(plannedClips).filter(c=>c?.id).map(c=>[c.id,c]))
  const fields={'04':'shots','05':'shot_camera_specs','06':'shot_performances','10':'image_tasks','11':'shots','12':'reviews'}
  const grouped=Object.fromEntries(Object.entries(fields).map(([id,key])=>[id,index.group(id,key)]))
  const keys=unique([...list(order),...planned.keys()])
  if(!keys.length)keys.push(...unique([...grouped['04'].keys(),...grouped['11'].keys()]))
  if(list(order).length!==new Set(list(order)).size || planned.size!==list(plannedClips).length)add('','镜号缺失或重复，按唯一编号合并，需复核','duplicate_order')
  const known=new Set(keys)
  for(const [role,map] of Object.entries(grouped))for(const id of map.keys())if(!known.has(id))add(id,`${role} 返回计划外镜号，未进入本次编译`,'extra_shot','error',role)
  for(const id of Object.keys(finalPrompts || {}))if(!known.has(id))add(id,'计划外成文未采用','extra_final')
  const resolve=id=>assets.get(clean(id))?.name || actors.get(clean(id))?.[0]?.value?.name || clean(id)
  const lines=new Map(list(source.dialogues).map(d=>[d.id,d]))
  const clips=[],masters=new Map(),tracks=[]
  let totalSec=0
  const rowsFor=(role,id)=>(grouped[role].get(id)||[]).map(x=>x.value)
  const writers=list(records).filter(r=>r?.role_id==='11')
  const reviewedInputs=Object.fromEntries(['04','05','09'].map(id=>{
    const matches=records.filter(r=>r?.role_id===id)
    return [id,matches.length===1?matches[0]:null]
  }))
  const reviewedVideo=writers.length===1 && writers[0].auto_draft===true &&
    writers[0].generation_status==='completed' && writers[0].stage_reviewed===true
  const directors=keys.map(id=>mapShot(rowsFor('04',id)[0] || {shot_id:id}))
  const cameras=keys.map(id=>rowsFor('05',id)[0]).filter(Boolean)
  for(const f of lightContinuity(directors,cameras))add(f.id,f.message,'optics','error','05')
  const first=firstCameras(directors,cameras)
  const layouts=new Map(directors.filter(s=>s.spatial_lock?.layout).map(s=>[s.scene_id,s.spatial_lock.layout]))
  for(const [sceneId,[{value:scene}]] of index.group('08','scenes','scene_id')){
    for(const msg of sceneSpaceErrors(scene,layouts.get(sceneId)))add(first.get(sceneId)?.shot_id||'',sceneId+' '+msg,'scene_geometry','error','08')
    for(const msg of sceneLightErrors(scene,first.get(sceneId)))add(first.get(sceneId)?.shot_id||'',sceneId+' '+msg,'scene_light','error','08')
  }
  try {
    for(const f of spatialFindings('04',{shots:directors},directors,{},source.characters))add(f.shot_id,f.message,f.code,'error','04')
  }catch {add('','空间交付异常，未能验证所有接点','spatial_incomplete','error','04')}
  for(const id of keys) {
    const plannedClip=planned.get(id) || {}
    const err=(message,code,role)=>add(id,message,code,'error',role)
    const evidence={}
    for(const [role,map] of Object.entries(grouped)) {
      const rows=map.get(id)||[]
      evidence[role]=rows.map(r=>({version:r.stamp,hash:contentHash(r.value)}))
      if(!rows.length && role!=='12')err(`缺少${role}交付，仅保留可恢复部分`,'missing_delivery',role)
    }
    const dir=mapShot(rowsFor('04',id)[0]||{}),cam=rowsFor('05',id)[0]||{},performances=rowsFor('06',id),images=rowsFor('10',id),v=rowsFor('11',id)[0]||{},review=rowsFor('12',id)[0]
    for(const image of images)if(image.task_type==='I2V_KEYFRAME'){
      for(const msg of frameLightErrors(image.prompt,cam))err(msg,'frame_light','10')
    }
    if(evidence['04'].length)for(const msg of craftErrors('04',dir))err(msg,'direction','04')
    const lighting=lightSideConflict(dir,cam)||lightSourceConflict(dir,cam,assets.get(dir.scene_id)?.spatial_topology_locked)
    if(lighting)err(lighting,'optics','05')
    const dur=Number(plannedClip.durationSec ?? dir.duration_sec ?? v.duration_sec)
    const durationSec=Number.isSafeInteger(dur)&&dur>0?dur:0
    const compareDirector=!deferMissing || evidence['04'].length
    const compareVideo=!deferMissing || evidence['11'].length
    if(!durationSec || compareDirector && Number(dir.duration_sec)!==durationSec || compareVideo && Number(v.duration_sec)!==durationSec)err('计划、04及11的时长缺失或不一致','duration_mismatch','04')
    const dialogueIds=list(plannedClip.dialogueIds),eventIds=list(plannedClip.eventIds),original=lines.get(dialogueIds[0])
    const dialogue=plannedClip.dialogue ?? line(v.dialogue), speaker=plannedClip.speaker || original?.speaker || resolve(v.dialogue_speaker || v.dialogue?.speaker)
    const mode=plannedClip.mode || original?.mode || (dialogue?'on_screen':'none')
    if(compareVideo && dialogue!==line(v.dialogue) || compareDirector && dialogue!==line(dir.dialogue))err('04或11号台词与本片分配不一致，预览使用计划片段，须重审','dialogue_changed',compareVideo && dialogue!==line(v.dialogue)?'11':'04')
    for(const [role,row] of [['04',dir],['11',v]]) {
      const actor=clean(row.dialogue_speaker || row.dialogue?.speaker)
      if(actor && actor!==original?.characterId && resolve(actor)!==speaker)err(`${role}说话人与原文不符`,'speaker_changed',role)
      if(row.dialogue_mode && row.dialogue_mode!==mode)err(`${role}声音模式与原文不符`,'voice_mode',role)
    }
    const slots=images.flatMap(t=>names(t.reference_slots)),proposedRefs=names(v.asset_refs)
    const slotPurposes=new Map()
    for(const task of images){
      for(const problem of bilingualImageErrors(task))err(problem,'asset_bilingual','10')
      for(const slot of list(task.reference_slots)){
        const purpose=purposeFor(slot)
        if(!purpose)continue
        if(purpose==='voice')err('声音参考不能占用 10 号图像槽位','reference_gap','10')
        else slotPurposes.set(clean(slot.asset_id),purpose)
      }
    }
    const modality=options.modality || plannedClip.modality || opts.modality
    if(modality!=='t2v' && (!slots.length || slots.includes('')))err('10号挂图为空或有空槽位','reference_gap','10')
    if(modality!=='t2v' && slots.length && !isDeepStrictEqual(slots,proposedRefs))err('11号引用与10号槽位不一致，预览保留10号顺序','reference_gap','11')
    const refIds=modality==='t2v'?[]:unique(slots)
    if(plannedClip.family && modality!=='t2v' && evidence['10'].length &&
      !refIds.some(r=>r===plannedClip.family.id || list(visualPlan.get(r)?.componentIds).includes(plannedClip.family.id))){
      err('现场亲属互动缺少出镜资产 '+plannedClip.family.id,'reference_gap','10')
    }
    if(modality!=='t2v' && refIds.length!==slots.filter(Boolean).length)err('10号挂图槽位重复，预览仅保留首次引用，须核对槽位序号','reference_duplicate','10')
    const plannedView=cameraReferencePlan({shot_id:id,scene_id:dir.scene_id,ai_mode:modality,refs:plannedClip.bindings,
      visual_specs:plannedClip.bindings,visual_state:plannedClip.visualState,spatial:plannedClip.spatial,
      source_shot_id:plannedClip.sourceShotId,oii:source.oii},reviewedInputs,source.props,source.characters)
    for(const k of list(plannedView.framing_refs))if(!refIds.includes(k))err('10号槽位缺少构图补充参考 '+k,'reference_gap','10')
    const prev=clips.at(-1)
    const sameCut=prev?.cutPlan && prev.masterId===plannedClip.masterId && prev.cutPlan.part+1===plannedClip.cutPlan?.part
    const foreign=foreignSlots(plannedView,dir,refIds)
    if(foreign.length)err('10号槽位包含本镜未指定的素材 '+foreign.join('、'),'reference_gap','10')
    const visualState=shotVisualState(plannedView,dir,propRecords,sameCut?prev.id:undefined)
    const omitted=missingPropReferences({...plannedView,visual_state:visualState},propRecords,refIds)
    if(omitted.length)err('10号槽位漏掉预排可见且有本镜道具记录的 '+omitted.join('、'),'reference_gap','10')
    const missing=new Set()
    const missingRef=assetId=>{
      if(missing.has(assetId))return
      missing.add(assetId)
      const role=owners.get(assetId) || '10'
      err(`未找到视觉资产 ${assetId}，请${role}号核对${role==='10'?'槽位及衍生图':'主资产交付'}`,'reference_missing',role)
    }
    const bindings=[]
    for(const assetId of refIds){
      const registered=assets.get(assetId)
      const variant=visualPlan.get(assetId) || list(plannedClip.bindings).find(x=>x.id===assetId)
      if(!registered && variant && slots.includes(assetId) && (variant.parentId || ['variant','layout','detail','keyframe'].includes(variant.kind))) {
        const task=images.find(t=>clean(t.asset_id)===assetId)
        const assembly=variant.kind==='layout' && !task?.prompt_en && !variant.prompt_en
          ?layoutDirections(plannedClip,variant,grouped['10'].get(id),layoutMasters,modality):null
        const nativePlan=variant.kind==='layout' && !task?.prompt_en && variant.prompt_en && (variant.prompt_zh || variant.prompt)
        const prompt=assembly?.prompt || safeText(nativePlan || task?.prompt || variant.prompt_zh || variant.prompt)
        const prompt_en=assembly?.prompt_en || safeText(task?.prompt_en || variant.prompt_en)
        if(!prompt)err(`所需变体 ${assetId} 缺少制作说明`,'variant_incomplete','10')
        if(!prompt_en)add(id,`变体 ${assetId} 无英文版本，未臆译`,'variant_incomplete','warning','10')
        assets.set(assetId,{id:assetId,kind:variant.kind,boundary:variant.boundary,name:clean(variant.name) || assetId,parentId:variant.parentId,componentIds:list(variant.componentIds),usage:'required',prompt,prompt_en,clipIds:[id],evidence:assembly?.evidence || (task?.prompt?'10':'plan')})
      }
      const asset=assets.get(assetId)
      if(!asset){missingRef(assetId);continue}
      // A layout or variant cannot supply an absent master by mentioning its ID.
      const dependencies=new Set(unique([asset.parentId,...list(asset.componentIds)]))
      for(const dep of dependencies){
        const item=assets.get(dep) || visualPlan.get(dep)
        if(!assets.has(dep) && (owners.has(dep) || !item))missingRef(dep)
        if(item?.parentId)dependencies.add(item.parentId)
        for(const component of list(item?.componentIds))dependencies.add(component)
      }
      bindings.push({id:assetId,...(slotPurposes.has(assetId)?{purpose:slotPurposes.get(assetId)}:{}),kind:asset.kind,boundary:asset.boundary||variant?.boundary,name:asset.name,parentId:asset.parentId,componentIds:asset.componentIds})
    }
    if(evidence['10'].length){
      for(const prop of unplannedFocusProps(plannedView,cam,propRecords,bindings)){
        if(!omitted.includes(prop))add(id,'05 指定入画或对焦、09 登记跨镜道具 '+prop+'，10 挂图未覆盖。核对可见性、预排与参考图后再使用。','focus_prop_reference','warning','10')
      }
    }
    const act=performances.find(p=>p.character_id===original?.characterId || (speaker && resolve(p.character_id)===speaker)) || (!original?.characterId && mode!=='voice_over' && performances.length===1?performances[0]:null)
    const voice=actors.get(original?.characterId)?.[0]?.value?.voice_profile || {}
    const track=plannedClip.audio || {}
    const audio={...track,clipId:id,dialogue,speaker,mode:track.mode||mode,sourceMode:mode,speechRoute:track.speechRoute || (!dialogue?'none':['post','silent_for_dubbing'].includes(opts.audioMode)?'post':'native'),tone:usable(voiceValue(act?.vocal_direction)) || track.tone || '',timbre:usable(voiceValue(voice.timbre)) || voiceValue(track.timbre) || '',rate:voiceValue(track.rate) || usable(voiceValue(voice.speaking_rate)),musicRoute:track.musicRoute||'post',sfxRoute:track.sfxRoute||'none',startSec:totalSec,endSec:totalSec+durationSec}
    if(!audio.sfx && opts.audioMode==='native_sync' && usable(dir.sfx)){audio.sfx=dir.sfx;audio.sfxRoute='native'}
    const assigned=list(source.events).filter(e=>eventIds.includes(e.id))
    const sourceActions=assigned.filter(e=>!list(e.dialogueIds).length).map(e=>e.text)
    const places=list(source.scenes).filter(s=>s.id===dir.scene_id)
    const ambience=roomTone(dir.sound_design,audio,opts,[...list(source.continuityNotes),source.toneStyle,dir.action,plannedClip.action,...assigned.map(e=>e.text)],
      clean(dir.scene_id) && dir.scene_id===prev?.shotIR?.director?.scene_id?prev.audio:undefined,sourceActions,
      {scene:clean(dir.scene_id),sceneName:places.length===1?places[0].name:undefined,first:!prev,setting:source.toneStyle,notes:list(source.continuityNotes),events:assigned.map(e=>e.text),
        action:plannedClip.action,actors:new Set(list(plannedClip.refs).filter(k=>/^C[0-9]+$/u.test(k))).size})
    if(ambience){audio.sfx=[audio.sfx,ambience].filter(Boolean).join('；');audio.sfxRoute='native'}
    Object.assign(audio,soundForShot(audio,{previous:clips.at(-1)?.id,next:keys[clips.length+1]}))
    if(audio.sfx)audio.sfx=directorOnset(audio,track,dir,plannedClip.editSec??durationSec,opts.audioMode)
    Object.assign(audio,voiceCues(audio,source.events,eventIds))
    if(audio.speechRoute==='native' && dialogue){
      if(hasShotMarker(audio.timbre) && usable(voiceValue(voice.timbre)))err('角色 voice_profile.timbre 含原镜编号，仅保留跨镜稳定音色，逐镜情绪由表演岗处理','sound_reference','03')
      if(hasShotMarker(audio.tone) && usable(voiceValue(act?.vocal_direction)))err('表演 vocal_direction 含镜号，保留本镜语调与气口，去除编号','sound_reference','06')
    }
    if(!track.sfx && audio.sfxRoute==='native' && /\bCLIP_\d+/u.test(audio.sfx)){
      err('导演 sfx 含无法绑定的跨镜编号，请按实际声源改为自然语言，保留环境声与对白衔接','sound_reference','04')
    }
    const seq=v.action_sequence || {},{beats,action}=actionFromCrew(dir,v,performances,plannedClip,resolve,source.characters,{previous:prev?.id,next:keys[clips.length+1],reviewedVideo,images})
    if(!beats.length)err('11号缺动作过程，备稿只引用导演或计划资料','action_missing','11')
    if(v.duration_sec && [seq['起势'] || seq.start,seq['物理过程'] || seq.process,seq['落点'] || seq.end].some(t=>!safeText(t)))err('11号缺起势、过程或落点','action_incomplete','11')
    if(!action || /待确认|待核|待审/u.test(action))err('动作缺失或仍需确认','action_unresolved','11')
    const masterId=plannedClip.masterId || id
    const clip={id,masterId,sourceShotId:plannedClip.sourceShotId || '',eventIds,dialogueIds,dialogue,speaker,mode,action,audio,bindings,durationSec,startSec:totalSec,endSec:totalSec+durationSec,
      ...(plannedClip.staging?{staging:bindCamera(plannedClip.staging,cam.camera_motion)}:{}),
      ...(plannedClip.cutPlan?{cutPlan:plannedClip.cutPlan,camera:plannedClip.camera}:{}),
      ...(plannedClip.family?{family:plannedClip.family}:{}),
      title:plannedClip.title || safeText(dir.narrative_purpose || dir.action) || id,minSec:plannedClip.minSec,visualState,modality,vendor:opts.vendor,evidence,
      review:review || null,performances,images,sourceKind:beats.length?'crew':'plan_fallback',startState:dir.start_state || null,endState:dir.end_state || null}
    if(plannedClip.editSec!=null){
      const {editSec,startSec,endSec,clocks}=plannedClip
      Object.assign(clip,{editSec,startSec,endSec,clocks:plannedClip.staging?.cameraOption && clip.staging.camera.primary!=='static'?
        {...clocks,cameraSec:clip.staging.camera.endSec}:clocks})
      Object.assign(audio,{startSec,endSec})
    }
    totalSec=clip.endSec
    if(!masters.has(masterId))masters.set(masterId,{id:masterId,eventIds:[],action:''})
    const master=masters.get(masterId);master.eventIds=unique([...master.eventIds,...eventIds]);master.action=unique([master.action,safeText(dir.action || action)]).join('；')
    try {
      clip.spatial=makeSpatial(dir,cam,v,performances,images,plannedClip,resolve,err,compareDirector,!deferMissing || evidence['05'].length,prev)
      if(['ref_video','multi_ref'].includes(modality)) {
        const bound=new Set(bindings.flatMap(b=>[b.id,b.parentId,...list(b.componentIds)]))
        for(const ref of unique(names(clip.spatial.lock?.reference_ids))){
          if(bound.has(ref) || missing.has(ref))continue
          const positions=list(clip.spatial.lock.positions).filter(p=>clean(p.character_id)===ref)
          if(positions.length===1 && positions[0].screen_side==='offscreen'){
            err(`导演将 ${ref} 同时标为画外和必挂参考，须核对空间锁与挂图要求`,'reference_scope','04')
          }else err(`缺导演指定参考 ${ref}`,'reference_missing','10')
        }
      }
      clip.shotIR={director:dir,camera:cam,video:v}
      if(!prev && reviewedVideo && scripts.length===1){
        const facts=openingFacts(adaptation,source,clip,index.roleData.get('01')?.[0]?.data?.logline,opts)
        const setting=openingSetting(adaptation?.original,adaptation?.story,scripts[0].sceneBlocks,clip)
        if(setting)clip.openingSetting=setting
        clip.action=[setting,facts.scope,clip.action].filter(Boolean).join('。')
        if(facts.caption && !opts.contextCards?.length)clip.openingCaption=facts.caption
      }
      if(reviewedVideo && reviewedInputs['09']?.stage_reviewed && adaptation){
        const limit=scenePairLimit(adaptation,source,clip)
        if(limit && !clip.action.includes(limit))clip.action+='。'+limit
        const stowed=stowedItems(propRecords,clip,source.characters)
        if(stowed)clip.action+='。'+stowed
      }
      const {issues:extra,...compiled}=renderClip(source,clip,{...opts,modality})
      Object.assign(clip,compiled)
      if(clip.prompt.includes('```'))throw new Error('正文含代码围栏，禁止伪造额外镜头')
      if(clip.sourceKind==='crew' && finalPrompts && Object.hasOwn(finalPrompts,id)) {
        const candidate=finalPrompts[id]
        const problems=validateFinal(clip,candidate,source,opts)
        if(problems.length)err(`成文未采用，保留本地草稿：${problems.join('；')}`,'final_rejected','11')
        else {clip.originalPrompt=clip.prompt;clip.toneStyle=translatedStyle(clip,candidate);clip.prompt=candidate.trim();clip.finalApplied=true}
      }
      for(const problem of extra)if(!clip.finalApplied || !['format','translation_required'].includes(problem.code))issues.push(problem)
    }catch(error){
      err(`该镜编译失败，未影响其余镜头：${String(error.message).slice(0,250)}`,'compile_failed','11')
      clip.prompt='';clip.referenceList=[]
    }
    for(const reason of heldLedgerGaps(propRecords,prev,clip))err(reason,'missing_asset','09')
    clip.fingerprint=contentHash(clip.prompt)
    clip.reviewState=checkReview(clip,review,clips.at(-1),opts.allowUnreviewed===true,add)
    clip.spatial={...clip.spatial,review:`${Object.values(evidence).flat().map(t=>t.version).join(' / ')}；12号：${clip.reviewState}，非人工审批`}
    tracks.push(audio);clips.push(clip)
  }
  const profile=capabilityFor(opts.vendor)
  if(profile){
    for(let i=issues.length-1;i>=0;i--){
      const item=issues[i]
      if(item.code==='prompt_limit_unverified' || (item.code==='format' && item.severity==='warning' && item.message==='计数器或上限未确认，请在目标模型中核对长度'))issues.splice(i,1)
    }
    issues.push(...promptLimitIssues(clips,profile,opts.referenceStyle==='manual'?c=>{
      const copy=copyPayload({shot_id:c.id,mode:c.modality,compiled_prompt:c.prompt,reference_list:c.referenceList,prompt_dialect:c.dialect})
      return copy.errors.length?undefined:copy.text
    }:undefined))
  }
  const post=contextTrack(opts.contextCards,clips)
  if(!post || post.length && list(source.postTasks).length)add('','原文背景字幕超出剪辑时间或与剧本字卡重叠，须复核','caption_schedule')
  const [openingClip,second]=clips
  if(openingClip?.openingSetting && openingClip.openingCaption && second && !second.dialogue &&
    openingClip.shotIR?.director?.scene_id===second.shotIR?.director?.scene_id &&
    second.startSec===openingClip.endSec && second.endSec-second.startSec>=openingClip.endSec &&
    second.endSec<=9 && [...openingClip.openingSetting].length<=openingClip.endSec*6){
    second.openingCaption=openingClip.openingCaption
    openingClip.openingCaption='仅后期叠字，禁止朗读，避开人物与动作区域。时空字幕：'+openingClip.openingSetting
  }
  const audit=auditDelivery(source,clips,{...opts,planOnly:false});issues.push(...audit.issues)
  for(const c of clips)c.draftState=issues.some(i=>i.clipId===c.id && i.severity==='error')?'blocked':c.reviewState==='model_reviewed'?'draft':'pending'
  const voices=[...actors.values()].map(([{value:v}])=>({id:v.character_id,name:v.name,timbre:usable(voiceValue(v.voice_profile?.timbre)),accent:usable(voiceValue(v.voice_profile?.accent)),rate:usable(voiceValue(v.voice_profile?.speaking_rate))}))
  const result={mode:'auto',contextTrack:post,source,master:[...masters.values()],clips,assets:[...assets.values()],issues,options:opts,execution:index.execution,roleEvidence:index.evidence,propRecords,changes:[],musicTimeline:list(musicTimeline),totalSec:audit.totalSec,generationSec:audit.generationSec,tracks,voices,coverage:audit.coverage,
    revision:contentHash([index.evidence,clips.map(c=>[c.id,c.fingerprint])]),status:issues.some(i=>i.severity==='error')?'blocked':'draft',approved:false}
  result.markdown=compileReport(result)
  const back=parsePack(result.markdown)
  for(const [i,c] of clips.entries())if(back[i]?.id!==c.id || back[i]?.prompt!==c.prompt){add(c.id,'正文与导出回读不一致，草稿保留待复核','roundtrip');c.draftState='blocked'}
  if(issues.some(i=>i.code==='roundtrip')){result.status='blocked';result.markdown=compileReport(result)}
  return result
}

// Narrow projection: model reviewers get only the selected clip and adjacent
// cut points, not the entire archive, original scripts or saved approvals.
export function crewReviewContext(result,clipId) {
  const index=result.clips.findIndex(c=>c.id===clipId)
  if(index<0)throw new Error('未知复审镜号')
  const c=result.clips[index]
  const edge=s=>s?{shot_id:s.id,action:s.action,match_in:s.spatial?.lock?.match_in,match_out:s.spatial?.lock?.match_out}:null
  return {shot_id:c.id,final_prompt:c.prompt,compiled_prompt:c.prompt,prompt_fingerprint:c.fingerprint,duration_sec:c.durationSec,modality:c.modality,vendor:c.vendor,
    previous:edge(result.clips[index-1]),next:edge(result.clips[index+1]),shot_master:c.shotMaster,action:c.action,spatial_lock:c.spatial?.lock,camera:c.spatial?.camera,
    dialogue:c.dialogue,speaker:c.speaker,mode:c.mode,dialogue_ids:c.dialogueIds,event_ids:c.eventIds,reference_list:list(c.referenceList).map(r=>({id:r.id,slot:r.slot,name:r.name})),
    issues:result.issues.filter(i=>i.clipId===c.id && i.code!=='review_pending').map(i=>({code:i.code,message:i.message}))}
}
export const reviewContext=crewReviewContext
