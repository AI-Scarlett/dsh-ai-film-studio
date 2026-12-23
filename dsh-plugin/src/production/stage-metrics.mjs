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
  return [...groups].map(([stage,events])=>{
    const spans=events.map(r=>[Date.parse(r.at)-r.elapsed_ms,Date.parse(r.at)])
      .filter(([a,b])=>Number.isFinite(a) && b>=a).sort(([a],[b])=>a-b)
    let activeMs=0,end=-Infinity
    for(const [a,b] of spans){activeMs+=Math.max(0,b-Math.max(a,end));end=Math.max(end,b)}
    const sum=key=>events.reduce((n,r)=>n+(r.usage?.[key]??0),0)
    const failed=events.filter(r=>r.status==='failed').length
    const returned=events.filter(r=>r.status==='returned').length
    const role=state.progress.find(p=>p.id===stage)
    const result=role?.status ?? (receipts[stage]?'passed':flow?.stage===stage?state.status:'unconfirmed')
    return {stage,result,requests:events.length,returned,failed,transportSuccess:returned/events.length,
      activeMs,observedTokens:sum('observedTokens'),missingReports:sum('missingTokenReports'),
      inputTokens:sum('observedInputTokens'),outputTokens:sum('observedOutputTokens'),
      retries:events.filter(r=>r.attempt>1).length,
      repairRequests:events.filter(r=>r.repair).length}
  })
}
