// A story and its screenplay may use unrelated ID sequences. Only an
// unambiguous exact name in both registers can bridge those namespaces.
const fields=['characters','visible_ids','voice_only_ids']
const valid=x=>typeof x==='string' && x.trim()!=='' && x===x.trim()
const only=(rows,key,value)=>{
  const hits=rows.filter(r=>r?.[key]===value)
  return hits.length===1?hits[0]:undefined
}
export function writerCastIds(project){
  const source=project?.writer_source,cast=source?.characters,story=project?.story_handoff?.world?.characters
  if(source?.oii || !Array.isArray(cast) || !Array.isArray(story) || !cast.length || !story.length)return
  const ids=new Map(),links=[]
  for(const row of cast){
    if(!valid(row?.id) || !valid(row.name) || !only(cast,'id',row.id))continue
    const same=story.filter(s=>s?.character_id===row.id)
    if(same.length && (same.length!==1 || same[0].name!==row.name))continue
    ids.set(row.id,row.id)
    const ref=only(story,'name',row.name)
    if(!valid(ref?.character_id) || ref.character_id===row.id || !only(cast,'name',row.name) ||
      !only(story,'character_id',ref.character_id) || cast.some(c=>c?.id===ref.character_id))continue
    ids.set(ref.character_id,row.id)
    links.push([ref.character_id,row.id,row.name])
  }
  const names=new Map()
  for(const row of cast){
    if(!row || ids.get(row.id)!==row.id || !valid(row.id) || !valid(row.name) || !only(cast,'name',row.name))continue
    const ref=only(story,'name',row.name)
    if(ids.get(ref?.character_id)!==row.id || cast.some(c=>c?.id===row.name) ||
       story.some(c=>c?.character_id===row.name))continue
    names.set(row.name,row.id)
  }
  const guide=links.length?'人物对照（故事号、编剧号、登记姓名）'+JSON.stringify(links)+
    '。故事号仅用于追溯，分场名单统一用编剧号。不同人物、错登或漏登仍须退回。':''
  function normalize(data){
    if(!Array.isArray(data?.scene_blocks))return data
    let changed=false
    const blocks=data.scene_blocks.map(b=>{
      let next=b
      for(const key of fields){
        if(!Array.isArray(b?.[key]))continue
        // A literal display name is valid only when both registers and
        // this scene's ID-only visible/voice lists corroborate it.
        const byName=key==='characters' && b[key].some(k=>names.has(k))
        const mapped=b[key].map(k=>ids.get(k)??(byName?names.get(k):undefined))
        if(byName){
          const roles=[b.visible_ids,b.voice_only_ids]
          const listed=new Set(roles.flatMap(v=>Array.isArray(v)?v.map(k=>ids.get(k)):[]))
          if(!roles.every(Array.isArray) || listed.size!==mapped.length || mapped.some(k=>!listed.has(k)))
            throw Object.assign(new Error(b.scene_block_id+' 实名与画内外登记冲突。'+guide),{code:'WRITER_CONTRACT'})
        }
        if(mapped.includes(undefined) || new Set(mapped).size!==mapped.length)
          throw Object.assign(new Error(b.scene_block_id+' '+key+' 人物编号未登记、冲突或重复，须按编剧名单唯一定位。'+guide),{code:'WRITER_CONTRACT'})
        if(mapped.some((k,i)=>k!==b[key][i])){
          changed=true
          next={...next,[key]:mapped}
        }
      }
      return next
    })
    return changed?{...data,scene_blocks:blocks}:data
  }
  function guideFor(text){
    const tokens=new Set(text.split(/[^\p{L}\p{N}_-]+/u))
    return links.some(([id])=>tokens.has(id))?guide:''
  }
  return {normalize,guide,guideFor}
}
