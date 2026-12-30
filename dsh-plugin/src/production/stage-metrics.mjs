// Overlapping model calls contribute only once to activeMs. Token sums
// remain lower bounds when even one provider response has no usage.
export function stageMetrics(state){
  const groups=new Map()
  const flow=state.storyFlow
  for(const event of state.trace){
    if(event.kind!=='request')continue
    const stage=event.stage || event.role_id || 'unassigned'
    if(!groups.has(stage))groups.set(stage,[])
    groups.get(stage).push(event)
  }
  const developed=flow?.development?.status==='COMPLETED'
  const receipts=flow?{
    intake:flow.reading?.result?.ok,
    chronology:flow.sourceTimeChecked,
    scope:flow.adaptedSpeech?.checked,
    reference:!!flow.method,
    story:flow.story?.stage_review?.status==='passed',
    development:developed,
    ...Object.fromEntries(['TRANSITIONS','EXTRACT_EVENTS','DRAFTING_BIBLE','GATE0_REVIEW','STRUCTURING','REVISION'].map(stage=>[stage,developed])),
    screenplay:!!flow.script
  }:{}
  const rows=[...groups].map(([stage,events])=>{
    const spans=events.map(r=>[Date.parse(r.at)-r.elapsed_ms,Date.parse(r.at)])
      .filter(([a,b])=>Number.isFinite(a) && b>=a).sort(([a],[b])=>a-b)
    let activeMs=0,end=-Infinity
    for(const [a,b] of spans){activeMs+=Math.max(0,b-Math.max(a,end));end=Math.max(end,b)}
    const sum=key=>events.reduce((n,r)=>n+(r.usage?.[key]??0),0)
    const failed=events.filter(r=>r.status==='failed').length
    const returned=events.filter(r=>r.status==='returned').length
    const role=state.progress.find(p=>p.id===stage)
    const result=role?.status ?? (receipts[stage]?'passed':flow?.stage===stage?state.status:'unconfirmed')
    const local=events.filter(r=>r.status==='failed' && r.usage?.notDispatched===1).length
    const sent=events.length-local
    return {stage,result,requests:events.length,returned,failed,...(local?{notDispatched:local}:{}),
      transportSuccess:sent?returned/sent:null,
      activeMs,observedTokens:sum('observedTokens'),missingReports:sum('missingTokenReports'),
      inputTokens:sum('observedInputTokens'),outputTokens:sum('observedOutputTokens'),
      retries:events.filter(r=>r.attempt>1).length,
      repairRequests:events.filter(r=>r.repair).length}
  })
  const total=state.usage?.requests
  if(Number.isSafeInteger(total)){
    const missing=total-rows.reduce((n,r)=>n+r.requests,0)
    if(missing>0){
      // A durable reservation may still be in flight or may have been
      // interrupted before dispatch. It proves neither a charge nor a failure.
      const byRole=unconfirmedRoles(state.usage,state.trace)
      rows.push({stage:'unreceipted',result:'unconfirmed',requests:missing,returned:0,failed:0,
        transportSuccess:null,activeMs:null,observedTokens:null,missingReports:missing,
        inputTokens:null,outputTokens:null,retries:null,repairRequests:null,...(byRole?{byRole}:{})})
    }
  }
  return rows
}

// Use the meter's own dimensions only when the full ledger reconciles.
// A role may span several story stages, so never infer a specific stage.
function unconfirmedRoles({requests,byRole},trace){
  const counts=new Map()
  let remaining=requests
  for(const [role_id,role] of Object.entries(byRole??{})){
    if(!/^(?:0[0-9]|1[0-2])$/u.test(role_id)||Object.keys(role??{}).length!==2)return
    for(const phase of ['generation','review']){
      const n=role[phase]?.requests
      if(!Number.isSafeInteger(n)||n<0||n>remaining)return
      remaining-=n
      counts.set(role_id+'/'+phase,{role_id,phase,requests:n})
    }
  }
  if(remaining!==0)return
  for(const event of trace){
    if(event.kind!=='request')continue
    if(typeof event.role_id!=='string'||typeof event.phase!=='string')return
    const count=counts.get(event.role_id+'/'+event.phase)
    if(!count||!count.requests)return
    count.requests--
  }
  return [...counts.values()].filter(r=>r.requests>0)
}
