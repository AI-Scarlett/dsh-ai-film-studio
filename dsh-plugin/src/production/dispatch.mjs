import {ROLES} from '../crew/roles.mjs'
import {addRepair,canRepair} from '../crew/first-pass.mjs'
import {digest,shotLists} from '../crew/workflow.mjs'
import {resolveCitations} from '../crew/doctor-citations.mjs'

const list=x=>Array.isArray(x)?x:[]
const text=x=>typeof x==='string'?x.trim():''
const affectedBy=id=>{
  const affected=new Set([id])
  for(const role of ROLES)if(role.upstream.some(dep=>affected.has(dep)))affected.add(role.id)
  return affected
}
const descendants=new Map(ROLES.map(r=>[r.id,affectedBy(r.id)]))

// An independent lane can still complete its current batch and keep its
// review. Yield only when a pending upstream change invalidates that lane.
export function repairAffects(routes,id){
  for(const owner of routes.keys()){
    const affected=descendants.get(owner)
    if(!affected || affected.has(id))return true
  }
  return false
}

// Match the doctor's multi-scene citations against this exact screenplay, not
// context or another scene. An invented second quotation invalidates the pair.
export function groundedFixes(data,script){
  return list(data?.issues).filter(i=>{
    if(!['A','B'].includes(i?.severity)||i.status==='RESOLVED'||!text(i.evidence)||!text(i.suggestion))return false
    if(!i.original_content_raw)return !!resolveCitations(i,script)
    const verified=resolveCitations({...i,original_content:i.original_content_raw},script)
    return !!verified && verified.map(r=>r.quote).join('\n')===i.original_content
  })
}

// Derive write access from the cited script itself, never from advice or
// the model's own list of scene IDs. Keep legacy behavior for unscoped work.
export function editorialScenes(fixes,writer){
  const blocks=writer?.data?.scene_blocks
  if(!writer?.stage_reviewed || !Array.isArray(blocks) || !fixes?.length)return
  const ids=blocks.map(b=>b?.scene_block_id)
  if(ids.some(id=>!/^E[0-9]+$/u.test(id)) || new Set(ids).size!==ids.length)return
  const selected=new Set()
  for(const fix of fixes){
    const refs=resolveCitations({...fix,original_content:fix.original_content_raw||fix.original_content},writer.data)
    if(!refs?.length || refs.some(r=>!ids.includes(r.scene)))return
    for(const r of refs)selected.add(r.scene)
  }
  if(selected.size<ids.length)return ids.filter(id=>selected.has(id))
}

// A resumed task may no longer refer to the same draft.
export function activeEditorialScenes(ticket,task,writer){
  if(ticket?.stage==='before_breakdown' && writer?.stage_reviewed &&
     ticket.writerVersion===writer.version && task?.size===1 && task.has('*') &&
     JSON.stringify(ticket.targets?.['01'])===JSON.stringify([...task]))return ticket.scenes
}

// Reassign a final-text defect only if the reviewer quoted an actual
// upstream field, that text survived composition and 11 did not author it.
export function resolveReviewOwner(ticket,project,outputs,polish){
  const {owner,message,shot_ids:ids}=ticket||{}
  if(!['05','08','11'].includes(owner)||!Array.isArray(ids)||ids.length!==1||typeof message!=='string')return ticket
  const id=ids[0],here=row=>row?.shot_id===id
  const final=list(project.final_segments).find(here)?.compiled_prompt
  const video=list(outputs['11']?.data?.shots).find(here)
  if(!final||!video)return ticket
  const quotes=[...message.matchAll(/[“「"]([^”」"\n]{6,200})[”」"]/gu)].map(m=>m[1].replace(/[。，；]+$/u,''))
    .filter(q=>final.includes(q) && !JSON.stringify(video.action_sequence||{}).includes(q))
  if(owner==='08'){
    if(ticket.code!=='camera' || !message.includes('compiled_prompt') || !/阴影/u.test(message) ||
      !/投影|主光/u.test(message) || /场景表|场景图|场景主档|场景光|灯光登记|换光|变体/u.test(message) ||
      outputs['05']?.generation_status!=='completed' || !outputs['05'].stage_reviewed ||
      !canRepair('05',ticket.code,message))return ticket
    const rows=list(outputs['05'].data?.shot_camera_specs).filter(here)
    const c=rows[0],key=text(c?.lighting?.key_light),shadow=text(c?.shadow_detail)
    const cited=[...message.matchAll(/[“「"]([^”」"\n]+)[”」"]/gu)]
    if(rows.length!==1 || quotes.length!==2 || cited.length!==2 || new Set(quotes).size!==2 ||
       !quotes.every(q=>!JSON.stringify(video).includes(q)) ||
       !quotes.some(q=>q.includes('阴影') && shadow.includes(q)) ||
       !quotes.some(q=>/投影|主光/u.test(q) && key.includes(q) && !JSON.stringify(outputs['08']?.data||{}).includes(q)))return ticket
    return {...ticket,owner:'05',original_owner:owner,source_field:'lighting.key_light+shadow_detail',
      message:'核对本镜主光来向与阴影去向，明确投影的主体。只改有误的摄影字段，不得据左右相反直接翻转灯位或阴影。原异议：'+message}
  }
  if(owner==='05'){
    const entry=polish?.[id],camera=list(outputs['05']?.data?.shot_camera_specs).find(here)
    if(ticket.code!=='prompt' || !camera || outputs['11']?.generation_status!=='completed' ||
       entry?.source!=='translation' || !entry.accepted || entry.text!==final ||
       !/compiled_prompt/u.test(message) || !/代词|pronoun/iu.test(message) ||
       /焦距|构图|机位|角度|光圈|运镜|色温|光源|景别|景深|对焦/u.test(message))return ticket
    const quote=quotes.find(q=>/\b(?:her|she|his|he|him|hers|himself|herself)\b/iu.test(q))
    if(!quote || JSON.stringify(camera).includes(quote) || JSON.stringify(video).includes(quote))return ticket
    return {...ticket,owner:'11',original_owner:owner,source_field:'translation',
      message:'核实译文人称与原稿身份，仅修本片提示词，重译后再审。原工单岗位指令无效。依据：'+message}
  }
  const handoff=text(list(outputs['04']?.data?.shots).find(here)?.prop_handoff)
  const delivery=list(outputs['06']?.data?.shot_performances).filter(here)
  const movement=/重复|回跳|二次|再次|两次|重述/u.test(message) && quotes.some(q=>q.length>=10 && handoff.includes(q))
  const voice=/语速|字速|每秒/u.test(message) && quotes.some(q=>/每秒|字\/秒/u.test(q) && delivery.some(p=>text(p.vocal_direction).includes(q)))
  const camera=list(outputs['05']?.data?.shot_camera_specs).find(here)
  const director=list(outputs['04']?.data?.shots).find(here)
  const choices=[]
  if(movement)choices.push(['04','prop_handoff'])
  if(voice)choices.push(['06','vocal_direction'])
  const soundIds=text(director?.sfx).match(/\bCLIP_\d+/gu)||[]
  if(/环境声|环境音|声音|音效|风声|\bsfx\b/iu.test(message) && quotes.some(q=>soundIds.some(token=>q.includes(token))) &&
    !soundIds.some(token=>text(video.camera_intent).includes(token)))choices.push(['04','sfx'])
  if(/机位|构图|摄影|镜头|焦点|运镜|入画|越轴|方向/u.test(message)){
    const fields=[['05','composition',camera?.composition],['05','camera_motion.path',camera?.camera_motion?.path],
      ['05','framing_must_include',list(camera?.framing_must_include).join('、')],['05','focus_target',camera?.focus_target],
      ['04','spatial_lock.camera_anchor',director?.spatial_lock?.camera_anchor],['04','spatial_lock.camera_facing',director?.spatial_lock?.camera_facing]]
    for(const [id,key,value] of fields)if(quotes.some(q=>text(value).includes(q) && !text(video.camera_intent).includes(q)))choices.push([id,key])
  }
  if(choices.length!==1)return ticket
  const [[target,field]]=choices
  if(outputs[target]?.generation_status!=='completed'||!canRepair(target,ticket.code,message))return ticket
  return {...ticket,owner:target,original_owner:owner,source_field:field,
    message:'只修正本岗 '+field+'，保留原镜事实和时序，原工单中的岗位指令无效。审核依据：'+message}
}

// Use material evidence rather than version numbers or the critic's wording.
export function repairIdentity(id,key,code,message,project,outputs,sourceField){
  const shot=project.shots.find(r=>r.shot_id===key)
  const assets=[...new Set(text(message).match(/[CPL]\d{3,}(?!\d)/gu)||[])].sort()
  const data=outputs[id]?.data
  const evidence=shot && id==='01'?list(data?.scene_blocks).filter(b=>b.source_shot_id && b.source_shot_id===shot.source_shot_id ||
    list(b.event_ids).some(k=>list(shot.event_ids).includes(k))):
    shot && shotLists[id]?list(data?.[shotLists[id]]).filter(r=>r.shot_id===key):data
  const field=sourceField || code
  // Only narrow a path that our resolver actually traced to a single
  // delivery row. A generic code or a path supplied as prose is not proof.
  let local
  if(shotLists[id] && Array.isArray(evidence) && evidence.length===1 &&
    ['sfx','composition','camera_motion.path','framing_must_include','focus_target',
      'spatial_lock.camera_anchor','spatial_lock.camera_facing'].includes(sourceField)){
    local=sourceField.split('.').reduce((v,k)=>v && Object.hasOwn(v,k)?v[k]:undefined,evidence[0])
  }
  const hash=digest([id,key,field,assets,shot,local==null?evidence:[code,local]])
  // Retain the exact instruction until dispatch without duplicating it
  // in persisted tickets (targets already contains the actual instruction).
  return Object.defineProperty({id,key,code,field,assets,hash},'message',{value:text(message)})
}
// Only accept explicit, grounded routes to actual ancestors. An unknown ID
// must not silently widen a scoped ticket to '*'.
export function queueRoutes(tasks,role,tickets,project,outputs,identities=[]){
  const valid=new Set(project.shots.map(s=>s.shot_id))
  const proposed=[]
  if(!Array.isArray(tickets)||!tickets.length||tickets.length>24)return false
  for(const ticket of tickets){
    const owner=ticket?.owner
    if(!canRepair(owner,ticket?.code,ticket?.message))return false
    if(owner===role || !descendants.get(owner)?.has(role)||!text(ticket.message)||!['error',undefined].includes(ticket.severity))return false
    if(outputs[owner]?.generation_status!=='completed')return false
    if(ticket.shot_ids!=null&&!Array.isArray(ticket.shot_ids))return false
    const ids=[...list(ticket.shot_ids)]
    if(ticket.scene_block_id)ids.push(ticket.scene_block_id)
    const keys=new Set()
    for(const id of ids){
      if(valid.has(id)){keys.add(id);continue}
      const block=list(outputs['01']?.data?.scene_blocks).find(b=>b.scene_block_id===id)
      const mapped=project.shots.filter(s=>block && (block.source_shot_id===s.source_shot_id&&s.source_shot_id || list(s.event_ids).some(k=>list(block.event_ids).includes(k))))
      if(!mapped.length)return false
      for(const row of mapped)keys.add(row.shot_id)
    }
    if(!keys.size)keys.add('*')
    for(const key of keys)proposed.push([owner,key,text(ticket.message),ticket.code,ticket.source_field])
  }
  for(const [id,key,message,code,field] of proposed){
    addRepair(tasks,id,key,message)
    if(code)identities.push(repairIdentity(id,key,code,message,project,outputs,field))
  }
  return true
}

export function invalidateForRepair(s,repairs){
  const affected=new Set([...repairs.keys()].flatMap(id=>[...descendants.get(id)]))
  // Retain old versions as immutable merge bases. readiness checks their
  // dependencies again; the runner only carries over identical shot inputs.
  for(const id of affected){
    const row=s.outputs[id]
    if(row?.human_decision || ['APPROVED','LOCKED','REJECTED','ARCHIVED'].includes(row?.status))throw Object.assign(new Error(`岗位 ${id} 已有人工决定或锁定，禁止自动覆盖`),{code:'UPSTREAM_BLOCKED'})
  }
  // A scoped 11 rework may keep exactly the same source prose. Its old
  // machine translation must still be rechecked, never erase a user's edit.
  const clips=repairs.get('11')
  if(clips)for(const cache of [s.polish,s.priorPolish])for(const [id,item] of Object.entries(cache||{})){
    if((clips.has('*') || clips.has(id)) && item?.source==='translation' && !s.edits?.[id]?.prompt)delete cache[id]
  }
  for(const p of s.progress)if(affected.has(p.id)){
    p.status='pending';p.detail=repairs.has(p.id)?'等待定向返工':'等待上游返工后重验'
    const cached=s.checkpoints[p.id]
    if(p.id==='04' && !repairs.has(p.id) && cached?.raw_batches?.some(b=>b.reuse_hash))s.directorPrefix=cached
    if(p.id==='04' && repairs.has(p.id))delete s.directorPrefix
    if(['05','06','12'].includes(p.id)){
      if(repairs.has(p.id)){if(s.crewPrefixes)delete s.crewPrefixes[p.id]}
      else if(cached?.raw_batches?.some(b=>b.reuse_hash))(s.crewPrefixes??={})[p.id]=cached
    }
    delete s.checkpoints[p.id]
  }
  s.passedStops=s.passedStops.filter(id=>!affected.has(id))
  if(s.issues)s.issues=s.issues.filter(i=>!affected.has(i.review_origin))
  if(affected.has('12'))delete s.lastReview
  return [...affected]
}

const metrics=()=>({requests:0,failed:0,inputChars:0,outputChars:0,observedTokens:0,observedCostUsd:null})
export function meterAttempt(usage,args,method){
  const id=args.role_id||'00'
  const phase=(method==='completeJson' && !args.label?.startsWith('自动成文') && !args.label?.startsWith('定向重译') && !args.label?.startsWith('指定字段返修') && (id!=='00'||args.label?.includes('复核')||args.label?.includes('Gate0'))) || ['02','12'].includes(id)?'review':'generation'
  usage.byRole ||= {}
  const role=usage.byRole[id] ||= {generation:metrics(),review:metrics()}
  const delta=metrics()
  const targets=[usage,role[phase],delta]
  for(const dest of targets)dest.requests++
  return {phase,delta,cancelReservation(){for(const dest of targets)dest.requests--},record(m){
    for(const dest of targets){
      dest.inputChars+=Number(m.input_chars)||0;dest.outputChars+=Number(m.output_chars)||0
      const observed=m.observed_tokens??(m.token_count_status==='observed'?m.tokens_used:undefined)
      if(Number.isSafeInteger(observed) && observed>=0)dest.observedTokens+=observed
      else dest.missingTokenReports=(dest.missingTokenReports||0)+1
      for(const [key,value] of [['observedInputTokens',m.observed_input_tokens],['observedOutputTokens',m.observed_output_tokens]]){
        if(Number.isSafeInteger(value)&&value>=0)dest[key]=(dest[key]||0)+value
      }
      const cap=m.max_output_tokens??args.maxTokens
      if(Number.isSafeInteger(cap) && cap>0 && m.observed_output_tokens>cap){
        dest.outputLimitExceeded=(dest.outputLimitExceeded||0)+1
        dest.excessOutputTokens=(dest.excessOutputTokens||0)+m.observed_output_tokens-cap
        delta.maxOutputTokens=cap
      }
      if(m.observed_cost_usd!=null && Number.isFinite(Number(m.observed_cost_usd)))dest.observedCostUsd=(dest.observedCostUsd||0)+Number(m.observed_cost_usd)
    }
  },fail(local=false){
    for(const dest of targets){
      dest.failed++
      if(local)dest.notDispatched=(dest.notDispatched||0)+1
    }
  }}
}

// A routed assignment can start a fresh crew run at attempt one. This is
// accounting only. Never forward the queue or change a transport retry flag.
export function assignedRepair(pending,method,{role_id:id,label,methodFacts}){
  const rows=pending?.[id]
  if(method!=='complete' || !Array.isArray(rows) || !rows.length || !/^0[1-9]$|^1[01]$/u.test(id) ||
     !label?.startsWith('虚拟剧组 '+id+' '))return false
  // Stale dependencies may add unrelated shots alongside the requested ones.
  const batch=shotLists[id]?new Set(list(methodFacts).map(s=>s.id)):null
  return rows.some(row=>Array.isArray(row) && row.length===2 && typeof row[0]==='string' && !!row[0] &&
    (row[0]==='*' || !batch || batch.has(row[0])))
}
