// A location unknown to the source is not an invitation to borrow the
// adjacent location. Propose one action-only label to the extractor.
// Only an explicit single-field selection registers it, subject to Gate0.
const verb=/征召|召见|问讯|审问|接见|会见|授职|赐金|拜访|辞行|送行|会谈|交接|交付|签收|送别|宣读|面试|潜藏|递上奏状|递交奏状|递交文书|递交申请|呈递文书/gu
export function sceneCandidate(bible,prose,checks,limits){
  if(Array.isArray(checks) && checks.length>1){
    // Evaluate every gap against the same source and budget, reserving
    // IDs locally. A refusal, duplicate field or unsupported event
    // invalidates the whole proposal. Nothing is written at this point.
    if(checks.length>8 || !Array.isArray(bible.world_and_assets?.core_scenes))return
    const rows=[...bible.world_and_assets.core_scenes],plan=[]
    const trial={...bible,world_and_assets:{...bible.world_and_assets,core_scenes:rows}}
    for(const check of checks){
      const item=sceneCandidate(trial,prose,[check],limits)
      if(!item || plan.some(p=>p.index===item.index))return
      plan.push(item)
      rows.push(item.row)
    }
    return plan
  }
  if(!Array.isArray(checks)||checks.length!==1||checks[0]?.rule_id!=='SCHEMA'||checks[0].status!=='FAIL')return
  const field=checks[0].field
  const match=/^visual_events\[(\d+)\]\.scene_id$/u.exec(field)
  if(!match)return
  const i=Number(match[1]),e=bible.visual_events?.[i],rows=bible.world_and_assets?.core_scenes
  if(!e||e.scene_id!==''||!Array.isArray(rows)||!rows.length||rows.some(r=>typeof r?.name!=='string'||!r.name||!(r.scene_id||r.id)))return
  if(limits?.max_core_scenes!=null && !(Number(limits.max_core_scenes)>rows.length))return
  const excerpt=prose.events?.[i]
  if(!excerpt||excerpt!==e.source_quote||!prose.body?.includes(excerpt)||typeof e.description!=='string'||
     !/(?:具体)?地点(?:原文)?未(?:载|明|交代)|未明确说明[^，。；！？]{0,24}(?:或|及)地点(?:[。；]|$)/u.test(e.description)||
     !Array.isArray(e.required_actions)||e.required_actions.length!==1||typeof e.required_actions[0]!=='string')return
  const action=e.required_actions[0]
  const verbs=excerpt.match(verb)||[]
  if(verbs.length!==1)return
  const v=verbs[0]
  // A verbatim citation in the extractor's description is not a speech
  // cue when the approved source and the action both use ordinary prose.
  const description=e.description.replace(/(?:原文(?:交代|称)|并称)「([^「」]{2,32})」/gu,
    (whole,quote)=>excerpt.includes(quote) && quote.includes(v)?quote:whole)
  for(const t of [excerpt,description,action]){
    if(/[「」“”『』？?]|传闻|听说|据说|想象|计划|回忆|假如|如果|或许|未曾|并未|尚未|拒绝|没有/u.test(t))return
    if(/(?:未|不|拟|欲|将要|取消|不能|尚待|准备|想要|试图|否认|并非|不曾|未能|不得|禁止)(?:再|能)?$/u.test(t.slice(0,t.indexOf(v))))return
  }
  if(!action.includes(v)||!e.description.includes(v)||rows.some(r=>r.name.includes(v)))return
  const reserved=new Set([...rows.map(r=>r.scene_id||r.id),...bible.visual_events.map(a=>a?.scene_id)])
  let n=rows.length+1
  while(reserved.has('L'+n))n++
  return {index:i,field:'visual_events.'+i+'.scene_id',row:{scene_id:'L'+n,name:v+'现场（具体地点未载）'}}
}
export function selectScene(candidate,bible,reply){
  if(Array.isArray(candidate)){
    if(!candidate.length || !Array.isArray(reply?.patches) || Object.keys(reply).length!==1 ||
       reply.patches.length!==candidate.length)return
    const rows=bible.world_and_assets.core_scenes,ids=new Set(rows.map(r=>r.scene_id||r.id))
    for(const {index,field,row} of candidate){
      if(ids.has(row.scene_id) || bible.visual_events?.[index]?.scene_id!=='' ||
         !reply.patches.some(p=>typeof p?.field==='string' && Object.keys(p).length===2 &&
           p.field.replace(/\[(\d+)\]/gu,'.$1')===field && p.value===row.scene_id))return
      ids.add(row.scene_id)
    }
    rows.push(...candidate.map(({row})=>({...row})))
    return
  }
  if(!candidate || !Array.isArray(reply?.patches) || reply.patches.length!==1 || Object.keys(reply).length!==1)return
  const patch=reply.patches[0]
  if(typeof patch?.field!=='string'||Object.keys(patch).length!==2||patch.value!==candidate.row.scene_id ||
    patch.field.replace(/\[(\d+)\]/gu,'.$1')!==candidate.field)return
  bible.world_and_assets.core_scenes.push({...candidate.row})
}

// A single editor finding sometimes asks the extractor to create a place
// while granting only the event foreign key. Offer a host-owned append
// operation, never an editable registry. No inference for ambiguous spans.
export function sceneRegistration(bible,prose,checks,limits){
  const failed=checks?.filter(x=>x.status==='FAIL')
  if(failed?.length!==1)return
  const [issue]=failed
  if(issue.rule_id!=='AI_MATERIAL_LOGIC_ERR' || issue.related?.length ||
     !/(?:增补|补登|新增|漏登|缺少|缺失|补充).{0,15}(?:地点|现场|场景)/u.test(issue.fix_instruction))return
  const match=/^visual_events(?:\[(\d+)\]|\.(\d+))\.scene_id$/u.exec(issue.field)
  if(!match)return
  const index=Number(match[1]??match[2]),event=bible.visual_events?.[index],rows=bible.world_and_assets?.core_scenes
  const source=prose.events?.[index],evidence=issue.evidence,body=prose.body
  if(!source || source!==event?.source_quote || !Array.isArray(rows) || !rows.some(r=>(r.scene_id||r.id)===event.scene_id) ||
    (limits?.max_core_scenes!=null && !(Number(limits.max_core_scenes)>rows.length)) ||
    typeof evidence!=='string' || evidence.length<3 || evidence.length>100 || !body?.includes(evidence) ||
    body.indexOf(evidence)!==body.lastIndexOf(evidence) || !body.includes(source) || body.indexOf(source)!==body.lastIndexOf(source))return
  const at=body.indexOf(source),from=body.indexOf(evidence)
  if(from>at+source.length || from+evidence.length<at || /[「」“”『』〈〉]/u.test(evidence))return
  const used=new Set([...rows.map(r=>r.scene_id||r.id),...bible.visual_events.map(e=>e.scene_id)])
  let n=rows.length+1
  while(used.has('L'+n))n++
  return {index,field:'visual_events.'+index+'.scene_id',id:'L'+n,source,evidence}
}
export function registerScene(plan,reply){
  if(!plan || reply?.patches?.length!==1 || Object.keys(reply).length!==1)return
  const p=reply.patches[0],v=p?.value
  if(!v || typeof v!=='object' || typeof p.field!=='string' || Object.keys(p).length!==2 ||
     p.field.replace(/\[(\d+)\]/gu,'.$1')!==plan.field || Object.keys(v).length!==2 || v.scene_id!==plan.id ||
     typeof v.name!=='string' || !/^[\p{L}\p{N}]{2,24}$/u.test(v.name) ||
     !(plan.evidence.includes(v.name)||plan.source.includes(v.name)))return
  return {index:plan.index,field:plan.field,row:{scene_id:plan.id,name:v.name}}
}
