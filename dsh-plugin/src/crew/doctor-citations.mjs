// Resolve only against 01's actual output. Never manufacture a quote from the
// problem description, the raw input, another episode, or a model-supplied map.
export const rosterRules='编剧块 visible_ids 登记画面人物，voice_only_ids 登记画外音声源。背影入画并配画外音时可同时登记，保留声画各自依据。'
export const hanCount=line=>String(line||'').match(/\p{Script=Han}/gu)?.length||0
const list=v=>Array.isArray(v)?v:[]
const label=/\b[SE]\d+\b|第\s*\d+\s*场/giu
const tag=/(\b[SE]\d+\b|第\s*\d+\s*场)\s*[:：]\s*/giu
const key=s=>String(s).replace(/\s/g,'').toUpperCase()
const pairs={'“':'”','「':'」','『':'』','"':'"'}
function matchQuote(raw,fields){
  const value=raw.trim()
  const variants=[value]
  if(pairs[value[0]]===value.at(-1))variants.push(value.slice(1,-1).trim())
  for(const quote of variants){
    const parts=quote.split(/…+|\.{3}/u).map(x=>x.trim()).filter(Boolean)
    if(!parts.some(x=>x.length>=4))continue
    for(const field of fields){
      let offset=0
      if(parts.every(part=>{const i=field.indexOf(part,offset);offset=i+part.length;return i>=0}))return quote
    }
  }
}
// A field citation must name one real scene and exactly reproduce its
// registered arrays. Never search arbitrary serialized script metadata.
function fieldCitation(raw,blocks){
  if(blocks.length!==1)return null
  const body=raw.startsWith('{') && raw.endsWith('}')?raw.slice(1,-1).trim():raw
  const fields=body.split(/\s*,\s*(?="[^"]+"\s*:)/u)
  const seen=new Set()
  for(const text of fields){
    const pair=text.match(/^"(visible_ids|voice_only_ids|prop_ids|prop_states|dialogue_ids|timing_review|start_sec|end_sec)"\s*:\s*(\[[^\[\]]*\]|\d+(?:\.\d+)?)$/u)
    if(!pair || seen.has(pair[1]))return null
    const expected=blocks[0].row?.[pair[1]]
    if(pair[1].endsWith('_sec')){
      if(!Number.isFinite(expected) || expected<0)return null
    }else if(pair[1]==='timing_review'){
      if(!Array.isArray(expected) || expected.length)return null
    }else if(!Array.isArray(expected) || !expected.every(id=>typeof id==='string'))return null
    try{if(JSON.stringify(JSON.parse(pair[2]))!==JSON.stringify(expected))return null}catch{return null}
    seen.add(pair[1])
  }
  // Free-text state notes are evidence of what the writer recorded,
  // never identity evidence for a registered physical prop.
  if(seen.has('prop_states') && (!seen.has('prop_ids') || blocks[0].row.prop_ids.length ||
     !blocks[0].row.prop_states.length || blocks[0].row.prop_states.some(s=>!s.trim())))return null
  return [{scene:blocks[0].id,quote:raw}]
}
export function resolveCitations(issue,script){
  const raw=String(issue.original_content||issue.evidence||'').trim()
  if(!raw||raw.length>24000)return null
  const blocks=list(script?.scene_blocks).map(b=>({id:b.scene_block_id,row:b,fields:list(b.action_and_dialogue).flatMap(a=>[a.content,a.line,a.emotion_cue]).filter(v=>typeof v==='string')}))
  if(!blocks.length&&typeof script?.screenplay_text==='string')blocks.push({id:'body',fields:[script.screenplay_text]})
  const locations=new Set((String(issue.location||'').match(label)||[]).map(key))
  const candidates=blocks.filter(b=>(!locations.size||locations.has(key(b.id)))&&(!issue.scene_block_id||key(b.id)===key(issue.scene_block_id)))
  if(/^\{?\s*"(?:visible_ids|voice_only_ids|prop_ids|prop_states|dialogue_ids|timing_review|start_sec|end_sec)"\s*:/u.test(raw)){
    if(locations.size>1 || (!locations.size && !issue.scene_block_id))return null
    return fieldCitation(raw,candidates)
  }
  // Prop continuity is authored in a separate register. Restrict quotes
  // to one identified prop in one scene, even if prose elsewhere matches.
  if(/prop_states/u.test(issue.location||'') || issue.prop_id){
    const ids=new Set((String(issue.location||'').match(/\bP\d+\b/giu)||[]).map(key))
    if(issue.prop_id)ids.add(key(issue.prop_id))
    if(ids.size!==1 || candidates.length!==1 || (!locations.size && !issue.scene_block_id))return null
    const [block]=candidates
    const props=list(block.row?.prop_states).filter(p=>ids.has(key(p?.prop_id??p?.id)))
    if(props.length!==1)return null
    const fields=['action','state','change','note','from','to'].map(k=>props[0][k]).filter(v=>typeof v==='string')
    const quote=matchQuote(raw,fields)
    return quote?[{scene:block.id,prop_id:[...ids][0],quote}]:null
  }
  const tags=[...raw.matchAll(tag)]
  if(tags.length&&raw.slice(0,tags[0].index).trim())return null
  const rows=tags.length?tags.map((t,i)=>({id:t[1],text:raw.slice(t.index+t[0].length,tags[i+1]?.index).trim().replace(/[；;、，,]$/u,'')})):raw.split(/\r?\n/).filter(v=>v.trim()).map(text=>({text}))
  const links=[]
  for(const row of rows){
    const matches=[]
    for(const b of candidates){
      if(row.id&&key(row.id)!==key(b.id))continue
      const quote=matchQuote(row.text,b.fields)
      if(quote)matches.push({scene:b.id,quote})
    }
    if(matches.length!==1)return null
    links.push(matches[0])
  }
  return links.length?links:null
}

// Presentation-only markup is never a writable target for semantic review.
// Keep the original evidence intact in the delivery and recheck it at dispatch.
export function doctorProjection(draft,script){
  if(!Array.isArray(draft?.issues)||!script)return null
  const cleaned=draft.issues.map(row=>{
    if(!row||typeof row!=='object')return row
    const {citations,citation_sources,original_content_raw,...rest}=row
    return rest
  })
  const refs=cleaned.map(i=>i&&resolveCitations(i,script))
  const issues=cleaned.map((row,i)=>{
    if(!refs[i])return row
    const {original_content,...rest}=row
    return {...rest,citations:refs[i]}
  })
  return {draft:{...draft,issues},restore:result=>({...result,issues:result.issues.map((row,i)=>{
    if(!refs[i])return row
    const {citations,...rest}=row
    return {...rest,original_content:refs[i].map(r=>r.quote).join('\n'),citation_sources:refs[i],original_content_raw:draft.issues[i].original_content||draft.issues[i].evidence}
  })})}
}

// Re-author a disputed editorial interpretation, never its source quote,
// severity or verdict. Every cited scene must exist in the actual script.
// Only a complete, validated candidate goes back for independent review.
export function localFinding(draft,answer,script){
  const t=answer.tickets?.[0],message=answer.issues?.[0]
  if(answer.decision!=='route' || answer.tickets?.length!==1 || answer.issues?.length!==1 ||
     !Array.isArray(answer.patches) || answer.patches.length || t?.owner!=='02' || t.code!=='source_conflict' ||
     typeof message!=='string' || t.message!==message || message.length>600 || !Array.isArray(t.shot_ids))return
  const id=message.match(/^\s*([A-Za-z][A-Za-z0-9_-]{0,31}|\d{1,8}[-_]\d{1,8}|\d{1,8}[-_][A-Za-z]\d{1,8}[-_]\d{1,8})(?![A-Za-z0-9_-])/u)?.[1]
  const rows=list(draft.issues).filter(r=>r?.issue_id===id)
  if(!id || rows.length!==1)return
  const row=rows[0],citations=list(row.citations)
  if(!citations.length || !t.shot_ids.every(s=>citations.some(c=>c.scene===s)))return
  const fields=['problem','suggestion','revised_content']
  const evidence=citations.map(c=>c.scene+' '+c.quote).join('\n')
  if(!row.evidence || evidence.length>6000)return
  const input={issue_id:id,location:row.location,criticism:message,citations,problem:row.problem,suggestion:row.suggestion,revised_content:row.revised_content}
  if(citations.some(c=>/"(?:visible_ids|voice_only_ids|prop_ids|prop_states|dialogue_ids|timing_review|start_sec|end_sec)"\s*:/u.test(c.quote))){
    input.field_definitions=rosterRules+' start_sec、end_sec 是原文时码。按完整台词逐字核实，han_count 仅为不含标点的汉字数，不能替代试读。'
    if(citations.some(c=>/"prop_states"\s*:/u.test(c.quote)))
      input.field_definitions+=' 未登记编号的场景物件可以在 prop_states 中如实写出可见状态。prop_ids 只登记已有编号。不能要求编剧创造编号，也不能仅凭空数组认定剧情物件漏演。逐字核对实物与动作关系，有真实缺失仍须指出。'
    const cited=list(script?.scene_blocks).filter(b=>citations.some(c=>c.scene===b.scene_block_id))
    const context=cited.map(b=>({scene:b.scene_block_id,turns:list(b.action_and_dialogue).map(a=>
      a.type==='dialogue'?{speaker:a.speaker,mode:a.mode,line:a.line,han_count:hanCount(a.line)}:{action:a.content})}))
    if(context.length && JSON.stringify(context).length<=5000)input.scene_context=context
  }
  if(typeof script?.title==='string' && /标题|片名/u.test(message)){
    input.script_title=script.title
    input.field_definitions=(input.field_definitions||'')+'剧本标题是文稿信息，单凭标题不证明观众能看到或听到该内容。核查是否有明确的画面文字、动作或声音依据，区分观众获得的信息与已登记的原文事实。'
  }
  return {id,message,input,
    apply(reply){
      if(!reply || reply.issue_id!==id || Object.keys(reply).some(k=>k!=='issue_id'&&!fields.includes(k)) ||
         !fields.every(k=>typeof reply[k]==='string' && reply[k].trim() && reply[k].length<=3000))return
      const next=structuredClone(draft),current=next.issues[draft.issues.indexOf(row)]
      for(const k of fields)current[k]=reply[k]
      // Keep the disputed wording for audit in the original batch receipt.
      // Only the host can populate the evidence from verified 01 excerpts.
      current.evidence=evidence
      return next
    }}
}
