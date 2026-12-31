import {bioPatch} from '../story-biographies.mjs'
import {ACT_KEYS,GATE0_RULES} from './story-acts.mjs'

// The editor may return multiple fields under one rule. Keep all reported
// evidence, but do not tell a prose author to apply yesterday's event IDs.
const fieldOf=issue=>String(issue.field||'').replace(/\[(\d+)\]/gu,'.$1')
const sourceIssue=issue=>/^(five_act_narrative|character_bios)(\.|$)/u.test(fieldOf(issue))
const extractionIssue=issue=>/^(visual_events|world_and_assets|project_setup|era_env_lock)(\.|$)/u.test(fieldOf(issue))

// source_quote is a read-only projection of the approved story events.
// A targeted revision is valid only when *all* editor findings point at
// existing excerpts. Never infer an index from the repair prose.
export function quoteTargets(issues,events){
  if(!issues?.length || !Array.isArray(events))return
  const indices=new Set()
  for(const issue of issues){
    if(issue?.status!=='FAIL' || !GATE0_RULES.includes(issue.rule_id) ||
       typeof issue.field!=='string' || typeof issue.fix_instruction!=='string' || !issue.fix_instruction.trim())return
    const match=/^visual_events(?:\[(0|[1-9]\d*)\]|\.(0|[1-9]\d*))\.source_quote$/u.exec(issue.field)
    if(!match)return
    const index=Number(match[1]??match[2])
    if(typeof events[index]!=='string' || !events[index].trim())return
    indices.add(index)
  }
  return [...indices].sort((a,b)=>a-b)
}

// Inspect all findings before routing mixed extraction issues away. Only
// known roster paths can narrow a prose revision to the cast alone.
export function onlyBiographies(issues,cast){
  return issues.length>0 && issues.every(e=>{
    if(e.code==='CHARACTER_BIOS')return e.field==='character_bios'
    if(e.status!=='FAIL' || !GATE0_RULES.includes(e.rule_id) || typeof e.field!=='string')return false
    if(e.field==='character_bios')return true
    const match=/^character_bios(?:\[(0|[1-9]\d*)\]|\.(0|[1-9]\d*))(?:\.([a-z_]+))?$/u.exec(e.field)
    if(!match)return false
    const index=Number(match[1]??match[2])
    return index<cast.length && (!match[3] || bioPatch(['character_bios',index,match[3]],''))
  })
}

// Only a verified event cast list is independent of the bio edit.
// Excerpt, dialogue, unknown and general narrative issues still need an author.
export function separateCastReturn({issues,author,extraction},story){
  if(!extraction.length || issues.length!==author.length+extraction.length ||
     !onlyBiographies(author,story.character_bios))return false
  return extraction.every(e=>{
    const m=/^visual_events(?:\[(0|[1-9]\d*)\]|\.(0|[1-9]\d*))\.required_characters$/u.exec(e.field)
    const text=story.events?.[Number(m?.[1]??m?.[2])]
    return !!m && e.rule_id==='AI_MATERIAL_LOGIC_ERR' && e.status==='FAIL' &&
      typeof e.fix_instruction==='string' && !!e.fix_instruction.trim() &&
      typeof e.evidence==='string' && e.evidence.trim().length>=2 &&
      typeof text==='string' && text.includes(e.evidence) && typeof story.body==='string' && story.body.includes(text)
  })
}

const paragraphs=body=>body.split(/\n/u).map(p=>p.trim()).filter(Boolean)
// Keep paragraph boundaries, spoken vs written quotations, and internal
// numbers intact. Ignore spacing and ordinary sentence punctuation.
const comparable=p=>p.replace(/[\s，。；、！？…!?;]|(?<!\d)[,.]|[,.](?!\d)/gu,'')
export function returnedActs(issues,body,prior){
  const current=paragraphs(body),before=prior?paragraphs(prior.story.body):[]
  const targets=[],repeated=[]
  for(const [i,key] of ACT_KEYS.entries()){
    const rows=issues.filter(e=>e.field==='five_act_narrative.'+key && e.status==='FAIL' && GATE0_RULES.includes(e.rule_id))
    if(!rows.length)continue
    targets.push(i+1)
    if(before[i] && current[i] && comparable(before[i])===comparable(current[i]) &&
      rows.some(row=>prior.issues?.some(old=>row.rule_id===old.rule_id && row.field===old.field)))repeated.push(i+1)
  }
  if(!targets.length)return
  // A different act may need a setup change. Use a reminder, never a
  // field lock or a pass verdict. Do not carry older instructions forward.
  const retain=[]
  if(prior?.reason==='STORY_REVISION' && before.length===ACT_KEYS.length && current.length===before.length){
    for(const [i,key] of ACT_KEYS.entries()){
      const field='five_act_narrative.'+key
      if(issues.some(e=>e.field===field) || comparable(before[i])===comparable(current[i]))continue
      if(prior.issues?.some(e=>e.field===field && e.status==='FAIL' && GATE0_RULES.includes(e.rule_id)))retain.push(i+1)
    }
  }
  return {targets,repeated,...(retain.length?{retain}:{})}
}
// A transition-only return points at two exact excerpts in the approved
// draft. Never derive a repair scope from free text or a stale event index.
export function linkRevisionScope(feedback){
  const {previous,events,issues}=feedback||{}
  if(typeof previous!=='string' || !Array.isArray(events) || !Array.isArray(issues) || !issues.length)return
  const rows=paragraphs(previous)
  if(rows.length!==ACT_KEYS.length)return
  const locate=i=>{
    const quote=events[i]
    if(typeof quote!=='string' || !quote.trim())return
    const start=previous.indexOf(quote)
    if(start===-1 || start!==previous.lastIndexOf(quote))return
    const row=rows.findIndex(t=>t.includes(quote))
    if(row!==-1)return {row,start,end:start+quote.length}
  }
  let first=rows.length,last=-1
  for(const issue of issues){
    const {from,to}=issue?.transition||{}
    if(issue?.code!=='STORY_LINK' || !Number.isSafeInteger(from) || !Number.isSafeInteger(to) ||
      from<0 || from>=to || to>=events.length)return
    const a=locate(from),b=locate(to)
    if(!a || !b || a.end>b.start)return
    first=Math.min(first,a.row)
    last=Math.max(last,b.row)
  }
  if(first===0 && last===rows.length-1)return
  return {range:[first+1,last+1],prefix:rows.slice(0,first).join(''),suffix:rows.slice(last+1).join('')}
}

export function linkRevisionDiff(scope,body){
  if(!scope || typeof body!=='string')return
  const now=paragraphs(body).join('')
  const before=comparable(scope.prefix),after=comparable(scope.suffix)
  const current=comparable(now)
  const sides=[]
  if(!current.startsWith(before))sides.push('前文')
  if(!current.endsWith(after))sides.push('后文')
  if(sides.length)return {range:scope.range,changed:sides}
}

export function actRevisionErrors(previous,body){
  const before=paragraphs(previous),after=paragraphs(body)
  return before.length===ACT_KEYS.length && after.length===before.length &&
    before.every((p,i)=>comparable(p)===comparable(after[i]))?
    [{code:'ACT_REVISION_UNCHANGED',message:'责编已退回五幕正文，五段内容均未修订。请核实原文依据，修正叙事或铺垫，同步摘录。不得凭空加戏或只改标点，原文不支持时说明冲突并阻断。'}]:[]
}

export function reviewAssignments(development){
  const rows=development.failed_items||development.structure_check?.errors||[]
  const issues=rows.flatMap(({related,...first})=>[first,...(Array.isArray(related)?related:[]).map(item=>({
    rule_id:first.rule_id,status:first.status,field:item.field,evidence:item.evidence,fix_instruction:item.fix_instruction
  }))])
  // Only the host can mark an omitted or ungrounded verdict. Retain it in
  // the revision history and the failure summary. The next full review owns
  // the missing citation, never the author of a different, actionable fix.
  const separate=development.reason==='STORY_REVISION' && issues.some(sourceIssue)
  const reviewGaps=separate?issues.filter(i=>i.review_gap===true && i.status==='FAIL' &&
    GATE0_RULES.includes(i.rule_id) && !i.field && !i.evidence):[]
  const mixed=separate && issues.some(extractionIssue)
  const author=issues.filter(i=>!reviewGaps.includes(i) && !(mixed && extractionIssue(i)))
  const extraction=mixed?issues.filter(extractionIssue):[]
  const summary=mixed?[...author,...extraction,...reviewGaps]:issues
  const descriptions=summary.slice(0,4).map(e=>{
    const note=e.message||e.fix_instruction||e.code||e.rule_id||''
    return (summary.length>1 && e.field?e.field+' ':'')+note
  })
  if(summary.length>4)descriptions.push('另有 '+(summary.length-4)+' 项，详见审查明细')
  return {issues,author,extraction,reason:descriptions.join('，')}
}

// A local cycle confined to generated action/prop tables has no field
// the prose author can edit. A second cycle must stop, not rewrite the story.
export function tableCycle(issues,story){
  if(issues[0]?.code!=='REPAIR_CYCLE' || issues.length<2 || !Array.isArray(story?.events))return false
  return issues.slice(1).every(row=>{
    const path=/^visual_events\.(0|[1-9]\d*)\.(required_actions|required_props)$/u.exec(fieldOf(row))
    if(!path || row.rule_id!=='EVENT_STATE' || row.status!=='FAIL' ||
       typeof row.fix_instruction!=='string' || !row.fix_instruction.trim())return false
    const quote=story.events[Number(path[1])]
    return typeof quote==='string' && !!quote.trim() && typeof story.body==='string' && story.body.includes(quote)
  })
}

// Carry the category, never the old reviewer's instructions, character IDs
// or spoilers. Both the next extraction and review must use the new version.
export function extractionReminders(issues){
  if(!issues?.length)return ''
  const fields=issues.map(fieldOf)
  const tips=['重新按本版正文提取，旧版事件下标与人物编号不可直接沿用。']
  if(fields.some(f=>/^visual_events\.\d+\.(?:description|required_actions|required_visual_evidence)(?:\.\d+)?$/u.test(f)))
    tips.push('逐项对齐 description、required_actions 和 required_visual_evidence。只写本刻有据的行动与可见结果，区分意图、尝试和实际完成，不把相邻事件的动作提前或重演。')
  if(fields.some(f=>/^(?:visual_events\.\d+\.scene_id|world_and_assets\.core_scenes(?:\.\d+(?:\.(?:name|scene_id))?)?)$/u.test(f)))
    tips.push('按本版地点表核实 scene_id 与换场依据。区分动作发生地和仅被提及、回忆或将要到达的地点。')
  if(fields.some(f=>f.includes('.required_characters')))
    tips.push('逐事件核对 required_characters。被提及、异地受赠或事后获知均不足以证明在场，须有该时该地的行动、发言或在场证据。')
  if(fields.some(f=>/^visual_events\.\d+\.required_props(?:\.|$)/u.test(f)))
    tips.push('按本版原句复查 required_props。核对实际使用的实物及其登记、动作前后状态，不把环境、回忆或引语中的物件直接列为实物，不补来源和器具。')
  if(fields.some(f=>f.includes('.speech')))
    tips.push('逐条核对 speech 的归属、发生场次和原词，禁止为解决场次或人物问题改台词。')
  if(fields.some(f=>/^visual_events\.\d+\.(?:preconditions|end_state)(?:\.|$)/u.test(f)))
    tips.push('逐键复查动作前的 preconditions 和完成后的 end_state，核实上次出现到本次起点之间的事实。分别核对实物控制与人物知情，保留有据的时序差异。')
  return tips.join('')
}

// If the author retained the same facts, the extractor otherwise gets
// the same input again. Only event ordinals survive a new extraction;
// prop IDs, free-form findings and the two old states do not.
export function returnedLinkGuide(revision,current){
  const prior=revision?.story
  if(revision?.reason!=='STORY_REVISION' || !Array.isArray(revision.issues) || !revision.issues.length ||
     typeof prior?.body!=='string' || prior.body!==current?.body || !Array.isArray(prior.events) ||
     !Array.isArray(current.events) || prior.events.length!==current.events.length ||
     !Array.isArray(prior.character_bios) || !Array.isArray(current.character_bios) ||
     prior.character_bios.length!==current.character_bios.length ||
     prior.character_bios.some((r,i)=>!r?.name || r.name!==current.character_bios[i]?.name ||
       r.tier!==current.character_bios[i]?.tier))return ''
  let cursor=0
  for(const [i,q] of prior.events.entries()){
    if(typeof q!=='string' || !q.trim() || current.events[i]!==q)return ''
    const at=prior.body.indexOf(q,cursor)
    if(at<0)return ''
    cursor=at+q.length
  }
  const pairs=new Set()
  for(const issue of revision.issues){
    const {key,from,to}=issue?.transition||{},proof=issue?.evidence
    if(issue?.code!=='STORY_LINK' || !proof?.asset || !key || key!==proof.key ||
       !Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from<0 || to<=from || to>=prior.events.length ||
       proof.previous?.index!==from || proof.current?.index!==to || typeof proof.quote!=='string' ||
       proof.quote.trim().length<2 || !prior.body.includes(proof.quote))return ''
    pairs.add('第'+(from+1)+'条与第'+(to+1)+'条')
  }
  return '正文、摘录和人物名单未变。上轮物件衔接存疑，按 events 原序复查'+[...pairs].slice(0,8).join('、')+
    '。依据本轮原文重新提取前次动作完成时与本次动作前的状态，核对中间原句、叙事时间和观察者。发现时的地点不倒推至发现前，称呼不同不单独证明转移。保留有据差异，不补造交接，不为消除分歧抹去事实。'
}
