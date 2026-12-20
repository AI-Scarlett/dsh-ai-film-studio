// Resolve only against 01's actual output. Never manufacture a quote from the
// problem description, the raw input, another episode, or a model-supplied map.
const list=v=>Array.isArray(v)?v:[]
const label=/\bS\d+\b|第\s*\d+\s*场/giu
const tag=/(\bS\d+\b|第\s*\d+\s*场)\s*[:：]\s*/giu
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
export function resolveCitations(issue,script){
  const raw=String(issue.original_content||issue.evidence||'').trim()
  if(!raw||raw.length>24000)return null
  const blocks=list(script?.scene_blocks).map(b=>({id:b.scene_block_id,fields:list(b.action_and_dialogue).flatMap(a=>[a.content,a.line]).filter(v=>typeof v==='string')}))
  if(!blocks.length&&typeof script?.screenplay_text==='string')blocks.push({id:'body',fields:[script.screenplay_text]})
  const locations=new Set((String(issue.location||'').match(label)||[]).map(key))
  const candidates=blocks.filter(b=>(!locations.size||locations.has(key(b.id)))&&(!issue.scene_block_id||key(b.id)===key(issue.scene_block_id)))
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
