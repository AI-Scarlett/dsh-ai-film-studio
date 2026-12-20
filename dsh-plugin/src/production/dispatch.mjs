import {ROLES} from '../crew/roles.mjs'
import {addRepair} from '../crew/first-pass.mjs'
import {resolveCitations} from '../crew/doctor-citations.mjs'

const list=x=>Array.isArray(x)?x:[]
const text=x=>typeof x==='string'?x.trim():''
const affectedBy=id=>{
  const affected=new Set([id])
  for(const role of ROLES)if(role.upstream.some(dep=>affected.has(dep)))affected.add(role.id)
  return affected
}
const descendants=new Map(ROLES.map(r=>[r.id,affectedBy(r.id)]))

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

// Only accept explicit, grounded routes to the role itself or its actual
// ancestors. An unknown ID must not silently widen a scoped ticket to '*'.
export function queueRoutes(tasks,role,tickets,project,outputs){
  const valid=new Set(project.shots.map(s=>s.shot_id))
  const proposed=[]
  if(!Array.isArray(tickets)||!tickets.length||tickets.length>24)return false
  for(const ticket of tickets){
    const owner=ticket?.owner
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
    for(const key of keys)proposed.push([owner,key,text(ticket.message)])
  }
  for(const row of proposed)addRepair(tasks,...row)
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
  for(const p of s.progress)if(affected.has(p.id)){
    p.status='pending';p.detail=repairs.has(p.id)?'等待定向返工':'等待上游返工后重验'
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
  const phase=(method==='completeJson' && !args.label?.startsWith('自动成文') && (id!=='00'||args.label?.includes('复核'))) || ['02','12'].includes(id)?'review':'generation'
  usage.byRole ||= {}
  const role=usage.byRole[id] ||= {generation:metrics(),review:metrics()}
  const delta=metrics()
  const targets=[usage,role[phase],delta]
  for(const dest of targets)dest.requests++
  return {phase,delta,record(m){
    for(const dest of targets){
      dest.inputChars+=Number(m.input_chars)||0;dest.outputChars+=Number(m.output_chars)||0
      dest.observedTokens+=Number(m.observed_tokens ?? (m.token_count_status==='observed'?m.tokens_used:0))||0
      if(m.observed_cost_usd!=null && Number.isFinite(Number(m.observed_cost_usd)))dest.observedCostUsd=(dest.observedCostUsd||0)+Number(m.observed_cost_usd)
    }
  },fail(){for(const dest of targets)dest.failed++}}
}
