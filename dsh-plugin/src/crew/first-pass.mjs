// Cheap editorial checks run before the first model call. Hints never replace facts.
const list=v=>Array.isArray(v)?v:[]
const clipKeys=['04','05','06','10','11','12']
const validOwner=id=>typeof id==='string' && /^(?:0[1-9]|10|11)$/u.test(id)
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
export function literaryFixes(data,body,script){
  const sources=[String(body||''), ...list(script?.scene_blocks).flatMap(s=>list(s.action_and_dialogue).map(v=>v.content || v.line || ''))]
  return list(data?.issues).filter(i=>['A','B'].includes(i.severity) && i.evidence && i.suggestion && [i.evidence,i.original_content].some(s=>typeof s==='string' && s.split(/…+|\.{3}/u).some(t=>t.trim().length>=4 && sources.some(v=>v.includes(t.trim())))))
}
export function sceneNotes(data,shots){
  const byShot={}
  for(const block of list(data?.scene_blocks)){
    const actions=list(block.action_and_dialogue).filter(a=>a.type==='action').map(a=>a.content).filter(Boolean)
    const turns=list(block.action_and_dialogue).filter(a=>a.type==='dialogue').map(a=>a.line).filter(Boolean)
    const matches=list(shots).filter(s=>s.dialogue && turns.some(line=>line.includes(s.dialogue)))
    const acts=new Set(matches.map(s=>s.act).filter(Boolean))
    if(!actions.length || !matches.length)continue
    const range=acts.size===1?list(shots).filter(s=>s.act===matches[0].act):matches
    const text=actions.join('；').slice(0,1200)
    for(const row of range)byShot[row.shot_id]=text
  }
  return byShot
}
export function repairTargets(review,preview){
  const tasks=new Map(), rejected=[]
  const clips=new Map(list(preview.clips).map(c=>[c.id,c]))
  const add=(id,key,reason)=>{
    if(!tasks.has(id))tasks.set(id,new Map())
    const m=tasks.get(id),old=m.get(key)
    m.set(key,[...new Set([old,reason].filter(Boolean))].join('；').slice(0,600))
  }
  for(const row of list(review?.reviews)){
    const c=clips.get(row.shot_id)
    if(!c)continue
    const linked=row.prompt_fingerprint?row.prompt_fingerprint===c.fingerprint:typeof row.prompt_quote==='string' && row.prompt_quote.length>=8 && c.prompt.includes(row.prompt_quote)
    if(!linked){rejected.push({shot_id:c.id,reason:'无对应正文证据'});continue}
    if(row.verdict!=='REVISION_REQUIRED')continue
    for(const t of [...list(row.rework_tasks),...list(row.issues)]){
      if(t.status==='RESOLVED' || ['C','D','warning','info'].includes(t.severity))continue
      const reason=t.revision_instruction || t.suggestion || t.problem || t.description
      if(!validOwner(t.responsible_agent) || !reason){rejected.push({shot_id:c.id,reason:'责任岗无效或缺少修复要求'});continue}
      if(/(?:全片|音轨|startSec|endSec)/u.test(JSON.stringify(t)) && /超出|超时|超过/u.test(JSON.stringify(t)) && Math.abs(c.endSec-c.startSec-c.durationSec)<0.001 && !/语速|朗读|字数/u.test(JSON.stringify(t))){rejected.push({shot_id:c.id,reason:'先核对全片与局部坐标，不凭绝对时码判超时'});continue}
      add(t.responsible_agent,c.id,reason)
    }
  }
  for(const i of list(preview.issues)){
    if(i.severity!=='error'||!clips.has(i.clipId)||!validOwner(i.responsible_agent)||['rework','role_issue','role_incomplete'].includes(i.code))continue
    add(i.responsible_agent,i.clipId,i.message)
  }
  return {tasks,rejected}
}
export function firstPassMetrics(state){
  const rows=state.progress.filter(p=>p.id!=='00').map(({id,name})=>{
    const versions=state.history.filter(r=>r.role_id===id),first=versions[0],batches=list(first?.raw_batches).filter(b=>b.attempt===1)
    const submitted=new Set(batches.flatMap(b=>list(b.shot_ids))),accepted=new Set(batches.flatMap(b=>list(b.accepted_ids)))
    const events=state.trace.filter(e=>e.kind==='request'&&e.role_id===id),errors=list(first?.batch_errors)
    return {id,name,versions:versions.length,requests:events.length,failed:events.filter(e=>e.status==='failed').length,elapsed_ms:events.reduce((a,e)=>a+(e.elapsed_ms||0),0),
      first_returned_shots:clipKeys.includes(id)&&first?submitted.size:null,first_structurally_accepted:clipKeys.includes(id)&&first?accepted.size:null,first_batch_flags:[...new Set(errors.filter(e=>e.attempt===1).map(e=>e.shot_id))],supplemental_requests:events.filter(e=>e.label?.includes('仅补')).length}
  })
  return {rows,review_exclusions:state.reviewExclusions||[],note:'仅统计实际返回批次；结构首收不等于创作通过，超时、协议错误与角色漏项分开核对。'}
}
