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

// A window may end mid-action. The next shot is evidence for review,
// never a writable timeline entry. Bound the excerpt without truncating
// a handoff in the middle of a sentence.
export function propWindowBoundary(shots,batch,directors){
  if(!batch?.length || !Array.isArray(shots))return ''
  const last=batch.at(-1),i=shots.findIndex(s=>shotId(s)===shotId(last))
  if(i<0 || i===shots.length-1)return ''
  const next=shots[i+1],id=shotId(next)
  const rows=Array.isArray(directors)?directors.filter(r=>r && shotId(r)===id):[]
  const director=rows.length===1 && rows[0].scene_id===next.scene_id?rows[0]:null
  const fact=v=>typeof v==='string' && v.length<=360?v:undefined
  const edge={shot_id:id,scene_id:next.scene_id,action:fact(next.action),prop_handoff:fact(director?.prop_handoff)}
  return '\n【后批首镜，只读】本批止于 '+shotId(last)+'，不是全片结尾。全场最终状态不能倒推为本批末态。生成和复核只处理本批，禁止提前演出、登记下镜，禁止仅因后续动作尚未发生而退回导演。确有冲突须指出本批与后镜的原句。后镜资料：'+JSON.stringify(edge)
}

// References include offscreen guides. Use explicit director mentions
// as a checklist, never as proof of visibility or a change of ownership.
export function propChecklist(batch,directors,assets){
  if(!Array.isArray(directors)||!Array.isArray(assets))return ''
  const rows=[]
  for(const shot of batch){
    const sid=shotId(shot),matches=directors.filter(r=>r && shotId(r)===sid && r.scene_id===shot.scene_id)
    if(matches.length!==1)continue
    const text=String(matches[0].prop_handoff||'')
    const tokens=new Set(text.match(/[A-Za-z0-9_-]+/gu))
    const slots=matches[0].spatial_lock?.layout?.slots
    const ids=assets.flatMap(a=>{
      const id=a?.prop_id||a?.id,name=a?.name
      if(!id || typeof id!=='string' || id.length>64)return []
      const named=typeof name==='string' && name.length>=2 && text.includes(name) &&
        !assets.some(b=>b!==a && b?.name?.includes?.(name) && text.includes(b.name))
      const fixed=name && Array.isArray(slots) && slots.some(s=>s?.item===name && s.place) &&
        !assets.some(b=>b!==a && b?.name===name)
      return tokens.has(id) || named || fixed?[id]:[]
    })
    if(ids.length)rows.push([sid,[...new Set(ids)]])
  }
  return rows.length?'\n【逐镜道具核对】按导演交接和固定格逐项核对以下镜号和道具编号，前后均在原位的固定物在两镜之间也逐镜登记，也检查未点名的延续持物。仅作线索，否定、尚未发生、画外与实际入画须按原句区分，不能据此添加挂图或持有人。'+JSON.stringify(rows):''
}

// Only flag an internal gap bracketed by stationary states and a unique
// fixed slot in every shot. Do not construct state or visibility from layout.
export function propWindowIssues(batch,directors,props){
  const problems=[]
  if(!Array.isArray(props))return problems
  const rows=batch.map(s=>{
    const d=Array.isArray(directors)?directors.filter(r=>r && shotId(r)===shotId(s) && r.scene_id===s.scene_id):[]
    return d.length===1?d[0]:null
  })
  for(const p of props){
    if(!p?.prop_id || !Array.isArray(p.state_timeline))continue
    const states=new Map(p.state_timeline.map(t=>[t?.shot_id,t]))
    if(!p.name || props.some(q=>q!==p && q?.name===p.name))continue
    let start=-1,anchor=''
    for(const [i,d] of rows.entries()){
      const slots=d?.spatial_lock?.layout?.slots
      const matches=Array.isArray(slots)?slots.filter(s=>s?.item===p.name):[]
      const place=matches.length===1 && matches[0].place
      const key=JSON.stringify([d?.scene_id,place])
      if(!place || !d.scene_id || key!==anchor)start=-1
      anchor=key
      if(!place || !d.scene_id)continue
      const t=states.get(shotId(d))
      if(!t)continue
      if(t.holder!=null || !/原位|固定/u.test(t.position)){start=-1;continue}
      if(start>=0 && i>start+1){
        const gap=batch.slice(start+1,i).map(shotId)
        problems.push(p.prop_id+' '+p.name+' 在同场固定格 '+place+' 前后均在原位，state_timeline 缺 '+gap.join('、')+'，逐镜核实实际位置与可见性。画外用 offscreen=true，不新增挂图。')
      }
      start=i
    }
  }
  return problems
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
