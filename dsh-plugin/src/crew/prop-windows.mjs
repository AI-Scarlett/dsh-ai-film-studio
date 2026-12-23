import {buildCrewContext} from './roles.mjs'
import {shotId,digest} from './workflow.mjs'
import {isDeepStrictEqual} from 'node:util'
import {LlmBridgeError} from '../llm.mjs'

// Keep one asset catalogue. Only the time-dependent evidence is partitioned.
// Never let batchScope drop a person or an asset that is off camera here.
export function propScope(project,outputs,batch){
  const ids=new Set(batch.map(shotId))
  const beats=new Set(batch.flatMap(s=>[s.beat_id,...(s.event_ids||[]),...(s.beat_ids||[])].filter(Boolean)))
  const select=rows=>rows?.filter(b=>beats.has(b.beat_id||b.event_id||b.id) || b.shot_ids?.some(id=>ids.has(id)))
  const report=project.analysis_reports?.at(-1)
  const selected=report && {...report,beats:select(report.beats),
    ...(report.analysis?{analysis:{...report.analysis,beats:select(report.analysis.beats)}}:{})}
  return {project:{...project,shots:batch,analysis_reports:selected?[selected]:[],beats:select(project.beats)},outputs}
}

export function propWindows(role,project,outputs,force=false){
  // The input context can fit while the bilingual catalogue and motion
  // ledger overflow the output/time budget. Bound both independently.
  const maxShots=12
  if(project.shots.length<2 || !force && project.shots.length<=maxShots && !buildCrewContext(role,project,{outputs}).integrity.truncated.length)return null
  const ids=project.shots.map(shotId)
  if(ids.some(id=>!id) || new Set(ids).size!==ids.length)throw new LlmBridgeError('道具分批需要唯一镜号','CONTEXT_INCOMPLETE')
  // Validate all windows before spending on the first one.
  const result=[]
  function split(rows){
    const mid=Math.ceil(rows.length/2)
    for(const batch of [rows.slice(0,mid),rows.slice(mid)]){
      if(batch.length>maxShots){split(batch);continue}
      const scope=propScope(project,outputs,batch)
      const context=buildCrewContext(role,scope.project,{outputs})
      if(context.status==='complete'){result.push(batch);continue}
      if(batch.length>1 && context.integrity.truncated.length){split(batch);continue}
      const errors=[...context.integrity.missing,...context.integrity.truncated]
      throw new LlmBridgeError('道具分批上下文仍不完整 '+batch.map(shotId).join('、')+' '+errors.slice(0,8).join('、'),'CONTEXT_INCOMPLETE')
    }
  }
  split(project.shots)
  return result
}

// A failed sub-window can leave a shorter prefix than the original split.
// Accept only consecutive shot IDs backed by successful review receipts.
export function validPropCheckpoint(c,ids,fingerprint){
  if(!c || c.fingerprint!==fingerprint || !isDeepStrictEqual(c.input_ids,ids) ||
    !Array.isArray(c.completed_ids) || !c.completed_ids.length || !Array.isArray(c.raw_batches) ||
    !Array.isArray(c.mergedData?.props) || !Array.isArray(c.mergedData.costumes) ||
    c.output_hash!==digest([c.mergedData,c.raw_batches,c.completed_ids]))return false
  const accepted=c.raw_batches.filter(r=>r && !r.error)
  return accepted.every(r=>r.stage_review?.checked && ['passed','warning'].includes(r.stage_review.status) &&
    Array.isArray(r.accepted_ids) && isDeepStrictEqual(r.accepted_ids,r.shot_ids)) &&
    isDeepStrictEqual(accepted.flatMap(r=>r.accepted_ids),c.completed_ids) &&
    isDeepStrictEqual(ids.slice(0,c.completed_ids.length),c.completed_ids)
}

export function propHandoff(data){
  return JSON.stringify({
    props:(data?.props||[]).map(p=>({prop_id:p.prop_id,name:p.name,quantity:p.quantity,visual_details:p.visual_details,last:p.state_timeline?.at(-1)})),
    costumes:data?.costumes||[]
  })
}

const invalid=message=>{throw new LlmBridgeError('道具分批交付异常 '+message,'PROP_WINDOW_INVALID')}
export function joinProps(previous,part,ids){
  if(!Array.isArray(part?.props)||!Array.isArray(part.costumes))invalid('须交 props 和 costumes 数组')
  const next=structuredClone(previous||{status:'DRAFT',props:[],costumes:[],unresolved_issues:[]})
  const order=new Map(ids.map((id,i)=>[id,i]))
  for(const [key,field] of [['props','prop_id'],['costumes','costume_id']]){
    const seen=new Set()
    for(const [index,row] of part[key].entries()){
      const id=row?.[field]
      if(typeof id!=='string'||!id.trim()||id.trim()!==id||seen.has(id))invalid(key+'['+index+'] 缺失或重复 '+field)
      seen.add(id)
      const prior=next[key].find(v=>v[field]===id)
      if(key==='costumes'){
        if(prior && Object.keys(row).some(k=>!isDeepStrictEqual(prior[k],row[k])))invalid(id+' 已有服装条目不可改写，变化另用新 ID')
        if(!prior)next.costumes.push(structuredClone(row))
        continue
      }
      if(prior && Object.keys(row).some(k=>k!=='state_timeline' && !isDeepStrictEqual(prior[k],row[k])))invalid(id+' 已有道具基础档案不可改写，仅补 state_timeline')
      const states=row.state_timeline??[]
      if(!Array.isArray(states)||states.some(v=>!order.has(v?.shot_id))||new Set(states.map(shotId)).size!==states.length)invalid(id+' 时间线含非本批镜头或重复镜号')
      const sorted=[...states].sort((a,b)=>order.get(shotId(a))-order.get(shotId(b)))
      if(prior?.state_timeline.some(v=>order.has(v.shot_id)))invalid(id+' 已交时间线不可重复提交')
      if(prior)prior.state_timeline.push(...sorted)
      else next.props.push({...structuredClone(row),state_timeline:sorted})
    }
  }
  if(part.status==='REVISION_REQUIRED')next.status=part.status
  if(Array.isArray(part.unresolved_issues))next.unresolved_issues.push(...part.unresolved_issues)
  return next
}
