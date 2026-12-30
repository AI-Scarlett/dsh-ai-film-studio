// A failed extraction is not permission to rewrite an approved story.
// Only a cited, silent row with no action, prop or state is eligible.
// The writer and an independent reviewer must BOTH verify the omission.
const empty=value=>Array.isArray(value) && !value.length
const blank=value=>value && typeof value==='object' && !Array.isArray(value) && !Object.keys(value).length

export function eventScopeTargets(flow,development,limit){
  const story=flow?.story,rows=development?.bible?.visual_events
  if(!flow?.eventScopeReview || flow.mode!=='faithful' || flow.inputKind!=='prose' ||
     flow.scope || flow.locked?.length || !(limit>0) || (flow.revisions?.length??0)>=Math.min(limit,2) ||
     flow.revisions?.some(r=>r.eventScope) || story?.stage_review?.status!=='passed' ||
     !story.bio_version || typeof story.body!=='string' || !Array.isArray(story.events) ||
     development?.reason!=='PRE_CHECK' || development.status!=='ABORTED' ||
     !Array.isArray(rows) || rows.length!==story.events.length ||
     !Array.isArray(development.failed_items) || !development.failed_items.length)return
  const targets=new Set(),visual=new Set()
  for(const issue of development.failed_items){
    const match=/^visual_events(?:\[(0|[1-9]\d*)\]|\.(0|[1-9]\d*))\.(required_actions|required_visual_evidence)$/u.exec(issue?.field)
    if(!match || issue.related?.length || issue.transition || issue.status!=='FAIL')return
    const i=Number(match[1]??match[2]),e=rows[i],text=story.events[i]
    if(!e || typeof text!=='string' || text.length<2 || e.source_quote!==text ||
       !story.body.includes(text) || story.body.indexOf(text)!==story.body.lastIndexOf(text) ||
       /[「」『』“”〈〉《》"\n]/u.test(text) || !empty(e.speech) || !empty(e.required_props) ||
       !empty(e.required_actions) || !blank(e.preconditions) || !blank(e.end_state))return
    if(match[3]==='required_actions' && issue.rule_id==='EVENT_STATE')targets.add(i)
    else if(match[3]==='required_visual_evidence' && issue.rule_id==='SCHEMA')visual.add(i)
    else return
  }
  if(!targets.size || targets.size>3 || targets.size===rows.length || [...visual].some(i=>!targets.has(i)))return
  return [...targets].sort((a,b)=>a-b)
}

export function eventScopeCandidate(previous,targets,reply){
  if(!Array.isArray(previous?.events) || !Array.isArray(targets) || targets.length>3 ||
     targets.some((n,i)=>!Number.isSafeInteger(n) || n<0 || n>=previous.events.length ||
       (i>0 && n<=targets[i-1]) || typeof previous.events[n]!=='string') ||
     !Array.isArray(reply?.rows) || reply.rows.length!==targets.length ||
     Object.keys(reply).length!==1 || !targets.length || targets.length>=previous.events.length)return
  for(const [i,row] of reply.rows.entries()){
    if(!row || Object.keys(row).length!==3 || row.index!==targets[i] ||
       row.quote!==previous.events[row.index] || !['background','commentary'].includes(row.kind))return
  }
  return {title:previous.title,body:previous.body,ending:previous.ending,
    character_bios:structuredClone(previous.character_bios),
    events:previous.events.filter((_,i)=>!targets.includes(i))}
}

// The scene registry cannot split a locked event. Return only the exact
// excerpts named by the editor, never a broad permission to rewrite.
export function sceneSplitTargets(flow,development,limit){
  const story=flow?.story,rows=development?.bible?.visual_events
  if(!flow?.eventScopeReview || flow.mode!=='faithful' || flow.inputKind!=='prose' ||
     flow.scope || flow.locked?.length || !(limit>0) || (flow.revisions?.length??0)>=Math.min(limit,2) ||
     flow.revisions?.some(r=>r.eventScope) || story?.stage_review?.status!=='passed' ||
     !story.bio_version || typeof story.body!=='string' || !Array.isArray(story.events) ||
     development?.reason!=='GATE0' || development.status!=='ABORTED' ||
     !Array.isArray(rows) || rows.length!==story.events.length ||
     !Array.isArray(development.failed_items) || !development.failed_items.length)return
  const ids=new Set()
  for(const issue of development.failed_items){
    if(issue?.status!=='FAIL' || issue.rule_id!=='AI_MATERIAL_LOGIC_ERR' ||
       issue.review_gap || !Array.isArray(issue.related??[]))return
    for(const part of [issue,...(issue.related??[])]){
      const m=/^visual_events(?:\[(0|[1-9]\d*)\]|\.(0|[1-9]\d*))\.scene_id$/u.exec(part?.field)
      if(!m || part!==issue && (part.related || part.rule_id || part.status) ||
         !/拆分|分拆|拆成/u.test(part.fix_instruction) || /不(?:得|要|应|需)?拆|无需拆|禁止拆/u.test(part.fix_instruction))return
      const i=Number(m[1]??m[2]),text=story.events[i]
      if(ids.has(i) || !empty(rows[i]?.speech) || typeof text!=='string' ||
         rows[i].source_quote!==text || part.evidence!==text || !story.body.includes(text) ||
         story.body.indexOf(text)!==story.body.lastIndexOf(text) ||
         /[「」『』“”〈〉《》"\r\n]/u.test(text) || !/[，；。]/u.test(text.slice(0,-1)))return
      ids.add(i)
    }
  }
  if(ids.size && ids.size<=3)return [...ids].sort((a,b)=>a-b)
}

export function sceneSplitCandidate(previous,targets,reply){
  if(!Array.isArray(previous?.events) || !Array.isArray(targets) || !targets.length || targets.length>3 ||
     !Array.isArray(reply?.rows) || reply.rows.length!==targets.length || Object.keys(reply).length!==1)return
  const events=[...previous.events]
  for(let k=targets.length-1;k>=0;k--){
    const index=targets[k],row=reply.rows[k],parts=row?.parts
    if(!Number.isSafeInteger(index) || index<0 || index>=previous.events.length || (k && index<=targets[k-1]) ||
       row?.index!==index || Object.keys(row).length!==2 || !Array.isArray(parts) ||
       parts.length<2 || parts.length>3 || parts.some((s,i)=>typeof s!=='string' || s.trim()!==s ||
         !/[\p{L}\p{N}].*[\p{L}\p{N}]/u.test(s) || (i<parts.length-1 && !/[，；。]$/u.test(s))) ||
       parts.join('')!==previous.events[index])return
    events.splice(index,1,...parts)
  }
  return {title:previous.title,body:previous.body,ending:previous.ending,
    character_bios:structuredClone(previous.character_bios),events}
}

// Give a later author the reviewed boundaries, not the superseded merged
// excerpts. The evidence is guidance only, never an automatic story edit.
export function splitReminder(revisions){
  const index=revisions?.findIndex(r=>r.sceneSplit)
  if(!(index>=0))return ''
  const prior=revisions[index],next=revisions[index+1]?.story
  if(next?.stage_review?.status!=='passed' || prior.story?.body!==next.body ||
    !Array.isArray(next.events) || !Array.isArray(prior.eventScope))return ''
  const groups=[]
  let offset=0
  for(const [i,q] of prior.story.events.entries()){
    if(!prior.eventScope.includes(i)){
      if(next.events[offset++]!==q)return ''
      continue
    }
    const count=[2,3].find(n=>next.events.slice(offset,offset+n).join('')===q)
    if(!count)return ''
    groups.push(next.events.slice(offset,offset+count))
    offset+=count
  }
  if(!groups.length || offset!==next.events.length)return ''
  return '保留已审跨场分界。下列各组原句已拆为独立事件，修订时仍分别摘录，不能因缩短文字又合为同场。按原文核实，不增补地点或行动。'+JSON.stringify(groups)
}
