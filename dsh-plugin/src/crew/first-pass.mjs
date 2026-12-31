import {matchesReview} from './review-evidence.mjs'
// Cheap editorial checks run before the first model call. Hints never replace facts.
const list=v=>Array.isArray(v)?v:[]
const clipKeys=['04','05','06','10','11','12']
const validOwner=id=>typeof id==='string' && /^(?:0[1-9]|10|11)$/u.test(id)
// 02 can revise a critique but never the cast, references or the source
// allocation. A missing pre-plan binding is owned by the local asset planner.
export function canRepair(owner,code,message){
  const binding=/character_ids|prop_ids|visual_specs|visual_state|\brefs\b|出镜清单|资产清单|绑定缺|挂图清单/iu.test(message)
  if(owner==='02' && (binding || !['format','source_conflict'].includes(code)))return false
  return !(['01','03'].includes(owner) && (binding || ['asset','missing_asset'].includes(code)))
}
export function continuityHints(source){
  const hints=[]
  let held=null
  for(const event of list(source.events)){
    const text=String(event.text||'')
    if(held && /放下|放回|放到|递给|交给|搁下|松手|交还|接走|收起|放在/.test(text))held=null
    if(held && /双手|两只手|左右牵|分别牵|一左一右|两手|拍手|鼓掌/.test(text)){
      hints.push({from:held.id,to:event.id,before:held.text.slice(0,110),after:text.slice(0,110),check:'核对是否同一人物、是否需要空手；若仍持有，写明交接或安置后再动作。'})
      held=null
    }
    if(/(?:双手|两只手|两手).{0,12}(?:捧|托|抱|拎|持|端|抓|接|提|握)/u.test(text))held={id:event.id,text}
  }
  return hints.slice(0,16)
}
export function literaryFixes(data,_body,script){
  // Never use raw source, commentary or a different scene as proof against 01.
  const blocks=list(script?.scene_blocks)
  return list(data?.issues).filter(i=>{
    if(!['A','B'].includes(i?.severity) || i.status==='RESOLVED' || !i.evidence || !i.suggestion)return false
    const location=String(i.location || '').match(/\bS\d+\b/iu)?.[0]
    const id=i.scene_block_id || location
    const selected=id?blocks.filter(b=>b.scene_block_id===id):blocks
    const sources=selected.flatMap(b=>list(b.action_and_dialogue).map(v=>v.content || v.line || ''))
    if(!id && !blocks.length && script?.screenplay_text)sources.push(script.screenplay_text)
    const cited=String(i.original_content || i.evidence).trim().replace(/^[“「"](.+)[”」"]$/u,'$1')
    const parts=cited.split(/…+|\.{3}/u).map(v=>v.trim()).filter(Boolean)
    return parts.some(p=>p.length>=4) && sources.some(source=>{
      let at=0
      return parts.every(part=>{const next=String(source).indexOf(part,at);at=next+part.length;return next>=0})
    })
  })
}
export function sceneNotes(data,shots){
  const byShot={},mapped=new Map(),explicit=new Set()
  for(const block of list(data?.scene_blocks)){
    const actions=list(block.action_and_dialogue).filter(a=>a.type==='action').map(a=>a.content).filter(Boolean)
    if(!actions.length)continue
    const turns=list(block.action_and_dialogue).filter(a=>a.type==='dialogue' && a.line)
    const indexed=block.source_shot_id || list(block.event_ids).length
    const matches=indexed?list(shots).filter(s=>block.source_shot_id?s.source_shot_id===block.source_shot_id:list(s.event_ids).some(id=>block.event_ids.includes(id))):turns.flatMap(turn=>{
      const found=list(shots).filter(s=>s.dialogue && turn.line.includes(s.dialogue) && (!turn.speaker || !s.dialogue_speaker || turn.speaker.includes(s.dialogue_speaker)))
      return found.length===1?found:[]
    })
    const props=list(block.prop_states).map(p=>typeof p==='string'?p:p?.prop_id && p.from!=null && p.to!=null?`${p.prop_id}：${p.from}→${p.to}`:'')
    const text=[actions.join('；').slice(0,1200),block.beat_result && `本拍落点：${block.beat_result}`,...props].filter(Boolean).join('；')
    for(const {shot_id:id} of matches){
      if(indexed){explicit.add(id);byShot[id]=byShot[id]?[byShot[id],text].join('；'):text}
      else mapped.set(id,mapped.has(id)?null:text)
    }
  }
  for(const [id,text] of mapped)if(text && !explicit.has(id))byShot[id]=text
  return byShot
}
export function addRepair(tasks,id,key,reason){
  if(!tasks.has(id))tasks.set(id,new Map())
  const m=tasks.get(id),old=m.get(key),message=String(reason).trim()
  if(!old || !old.includes(message))m.set(key,[old,message].filter(Boolean).join('；').slice(0,600))
}
// A repeated ticket must not suppress unrelated newly revealed failures.
export function freshRepairs(tasks,tickets,identities=[]){
  const fresh=new Map(),skipped=[],dispatched=[]
  const priorKeys=new Set(tickets.flatMap(t=>list(t.identities).map(r=>r.hash)))
  const signature=([key,msg])=>JSON.stringify([key,String(msg).replace(/\s+/gu,'').replace(/\b(\d\d)-v\d+：/gu,'$1：')])
  for(const [id,items] of tasks){
    const prior=tickets.map(t=>t.targets?.[id]).filter(Array.isArray)
    const seen=new Set(prior.flat().map(signature))
    const legacy=new Set(tickets.filter(t=>!t.identities?.length).flatMap(t=>list(t.targets?.[id]).map(signature)))
    for(const pair of items){
      const keys=identities.filter(r=>r.id===id && r.key===pair[0])
      const repeated=keys.length?keys.some(r=>priorKeys.has(r.hash)) || legacy.has(signature(pair)):seen.has(signature(pair))
      // A new, validated shot ticket does not consume another shot's allowance.
      // Legacy tickets without a verifiable identity keep the per-role cap.
      const count=keys.length?prior.filter(rows=>rows.some(([key])=>key===pair[0] || key==='*')).length:prior.length
      const pending=keys.filter(r=>!priorKeys.has(r.hash))
      if(count<2 && repeated && pending.length && pending.length<keys.length &&
        pair[0]!=='*' && !legacy.has(signature(pair)) && keys.every(r=>r.message && r.hash)){
        // Only split losslessly. A truncated, legacy or partly unidentified
        // instruction stays blocked. Never cut on punctuation in user text.
        const joined=keys.map(r=>r.message).join('；')
        if(joined===pair[1] && joined.length<=600){
          for(const item of pending)addRepair(fresh,id,item.key,item.message)
          dispatched.push(...pending)
          skipped.push({id,key:pair[0],limit:false,partial:true})
          continue
        }
      }
      if(count>=2 || repeated)skipped.push({id,key:pair[0],limit:count>=2})
      else {
        addRepair(fresh,id,...pair)
        dispatched.push(...keys)
      }
    }
  }
  return {fresh,skipped,dispatched}
}
export function repairTargets(review,preview,identify,resolve=t=>t){
  const tasks=new Map(), rejected=[]
  const clips=new Map(list(preview.clips).map(c=>[c.id,c]))
  const previous=new Map(list(preview.clips).map((c,i,all)=>[c.id,all[i-1]?.id]))
  for(const row of list(review?.reviews)){
    const c=clips.get(row.shot_id)
    if(!c)continue
    const linked=c.sourceKind!=='plan_fallback' && matchesReview(row,c.prompt,c.fingerprint)
    const ids=list(row.context_compared).map(x=>x?.shot_id || x?.id || x)
    const scope=(!c.reviewState && !row.context_compared) || ids.includes(c.id) && (!previous.get(c.id) || ids.includes(previous.get(c.id)))
    if(!linked || !scope || c.reviewState==='unverified'){
      rejected.push({shot_id:c.id,reason:'无对应正文或相邻镜头证据'})
      addRepair(tasks,'12',c.id,'逐字引用本镜正文或完整复制指纹，并核对前一镜头。');continue
    }
    if(row.verdict!=='REVISION_REQUIRED' && c.reviewState!=='rework')continue
    for(const t of [...list(row.rework_tasks),...list(row.issues)]){
      if(t.status==='RESOLVED' || ['C','D','warning','info'].includes(t.severity))continue
      const reason=t.revision_instruction || t.suggestion || t.problem || t.description
      if(!validOwner(t.responsible_agent) || !reason){rejected.push({shot_id:c.id,reason:'责任岗无效或缺少修复要求'});continue}
      if(!canRepair(t.responsible_agent,t.code,reason)){rejected.push({shot_id:c.id,reason:'该岗位无权修改目标字段',owner:t.responsible_agent});continue}
      if(/(?:全片|音轨|startSec|endSec)/u.test(JSON.stringify(t)) && /超出|超时|超过/u.test(JSON.stringify(t)) && Math.abs(c.endSec-c.startSec-(c.editSec ?? c.durationSec))<0.001 && !/语速|朗读|字数/u.test(JSON.stringify(t))){rejected.push({shot_id:c.id,reason:'先核对全片与局部坐标，不凭绝对时码判超时'});continue}
      const ticket=resolve({owner:t.responsible_agent,shot_ids:[c.id],code:t.code||t.field||'review',message:reason})
      addRepair(tasks,ticket.owner,c.id,ticket.message)
      identify?.(ticket.owner,c.id,ticket.code,ticket.message,ticket.source_field)
    }
  }
  for(const i of list(preview.issues)){
    if(i.severity!=='error'||!clips.has(i.clipId)||!validOwner(i.responsible_agent)||['rework','role_incomplete'].includes(i.code))continue
    if(canRepair(i.responsible_agent,i.code,i.message)){
      addRepair(tasks,i.responsible_agent,i.clipId,i.message)
      identify?.(i.responsible_agent,i.clipId,i.code,i.message)
    }
  }
  return {tasks,rejected}
}
// Report which gate stopped the run, without converting a technical
// interruption into a literary verdict or counting every failed key as a job.
export function intakeBlocker(state){
  const flow=state.storyFlow
  const issues=list(state.retainedPrevious && state.candidate?.interrupted?state.candidate.issues:state.issues)
    .filter(i=>i?.severity==='error')
  const codes=[...new Set(issues.map(i=>i.code).filter(k=>typeof k==='string' && /^[a-z0-9_]{1,64}$/iu.test(k)))]
  const phase=flow?.stage??'direct'
  const matches=re=>codes.some(c=>re.test(c))
  let reason='other'
  if(matches(/BUDGET|QUOTA|CAPACITY|COST_LIMIT|TOKEN_USAGE/iu))reason='resource'
  else if(matches(/^LLM_CONTENT_BLOCKED$/u))reason='content_block'
  else if(matches(/^LLM_BAD_JSON$|^SCHEMA_UNSUPPORTED$|^LLM_OUTPUT_LIMIT$/u))reason='response_format'
  else if(matches(/^LLM_|^UNSETTLED_REQUEST$|^CIRCUIT_OPEN$/u))reason='model_call'
  else if(matches(/^source_timecode$/u))reason='time_window'
  else if(matches(/^STAGE_NEEDS_CONFIRMATION$/u))reason='clarification'
  else if(matches(/^STAGE_REVIEW_BLOCKED$/u))reason='stage_review'
  else if(matches(/^UPSTREAM_BLOCKED$/u))reason='upstream'
  const result={phase,reason,codes}
  const development=flow?.development
  if(reason==='upstream' && development?.status==='ABORTED' &&
     ['development','EXTRACT_EVENTS','DRAFTING_BIBLE','GATE0_REVIEW','TRANSITIONS','REVISION','STRUCTURING'].includes(phase)){
    const findings=list(development.failed_items)
    const tags=findings.map(i=>i?.code||i?.rule_id).filter(k=>typeof k==='string' && /^[A-Z0-9_]{1,64}$/u.test(k))
    result.rules=[...new Set(tags)]
    result.findings=findings.length
    result.event_indices=[...new Set(findings.flatMap(i=>{
      const m=/^visual_events(?:\.(\d+)|\[(\d+)\])(?:\.|$)/u.exec(String(i?.field||''))
      const n=m?Number(m[1]??m[2]):-1
      return n>=0 && n<list(development.bible?.visual_events).length?[n]:[]
    }))]
    if(['PRE_CHECK','GATE0','STORY_REVISION'].includes(development.reason))result.gate=development.reason
  }
  if(reason==='stage_review' && flow?.reviewError){
    const review=flow.reviewError
    result.review=review.stage
    result.attempts=review.attempts
    result.last_rejection=list(review.repairRejections).findLast(r=>r.round===review.attempts)?.reason
  }
  return result
}

export function firstPassMetrics(state){
  const rows=state.progress.filter(p=>p.id!=='00').map(({id,name})=>{
    const versions=state.history.filter(r=>r.role_id===id),first=versions[0],batches=list(first?.raw_batches).filter(b=>b.attempt===1)
    const submitted=new Set(batches.flatMap(b=>list(b.shot_ids))),accepted=new Set(batches.flatMap(b=>list(b.accepted_ids)))
    const events=state.trace.filter(e=>e.kind==='request'&&e.role_id===id),errors=list(first?.batch_errors)
    const internal=state.trace.filter(e=>e.role_id===id)
    const resubmitted=new Set()
    let postRepairAudits=0
    for(const e of internal){
      const batch=JSON.stringify([e.run_id,e.batch])
      if(e.kind==='batch_repair')resubmitted.add(batch)
      if(e.kind==='audit' && resubmitted.has(batch))postRepairAudits++
    }
    return {id,name,internal_resubmissions:internal.filter(e=>e.kind==='batch_repair').length,
      audit_calls:internal.filter(e=>e.kind==='audit').length,post_repair_audits:postRepairAudits,
      unchanged_returns:internal.filter(e=>e.kind==='unchanged_return').length,versions:versions.length,requests:events.length,failed:events.filter(e=>e.status==='failed').length,elapsed_ms:events.reduce((a,e)=>a+(e.elapsed_ms||0),0),
      first_returned_shots:clipKeys.includes(id)&&first?submitted.size:null,first_structurally_accepted:clipKeys.includes(id)&&first?accepted.size:null,first_batch_flags:[...new Set(errors.filter(e=>e.attempt===1).map(e=>e.shot_id))],supplemental_requests:events.filter(e=>e.label?.includes('仅补')).length}
  })
  return {rows,review_exclusions:state.reviewExclusions||[],note:'结构首收仅统计实际返回的批次。内部重交按 batch_repair 记录，复核按岗位 audit 调用记录，包含失败。调用与请求可能重叠，不能相加。结构首收不等于创作通过。'}
}
