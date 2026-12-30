// Project the sentence around the approved excerpt, which may end just
// before the reveal. Never guess an identity from a recurring prop number.
const list=x=>Array.isArray(x)?x:[]
const only=xs=>xs.length===1?xs[0]:undefined
function sentence(body,quote){
  if(typeof quote!=='string' || quote.trim().length<2 || quote.length>200)return
  const start=body.indexOf(quote)
  if(start<0 || start!==body.lastIndexOf(quote))return
  const end=start+quote.length
  const before=body.slice(0,start).split(/[。！？\n]/u).at(-1)
  const after=/[。！？\n]$/u.test(quote)?'':body.slice(end).match(/^[^。！？\n]*[。！？]?/u)[0]
  const text=(before+quote+after).trim()
  if(text.length<=200 && !/[\n\r]/u.test(text))return text
}

export function assemblyProps({story_handoff:h,writer_source:src,auto_draft},blocks){
  if(!auto_draft || src?.oii || typeof h?.story!=='string')return []
  const props=list(src.props),core=list(h.world?.core_props),result=[]
  const hits=new Map()
  for(const b of blocks)for(const id of new Set(list(b.prop_ids))){
    if(!id || !only(list(b.prop_states).filter(s=>s?.prop_id===id)))continue
    if(!hits.has(id))hits.set(id,[])
    hits.get(id).push(b)
  }
  for(const [id,scenes] of hits){
    if(scenes.length<2 || scenes.length>8)continue
    const name=only(props.filter(p=>p.id===id))?.name
    if(!name || !only(props.filter(p=>p.name===name)))continue
    const key=only(core.filter(p=>p.name===name))?.prop_id
    if(!key || !only(core.filter(p=>p.prop_id===key)))continue
    const citations=[]
    for(const b of scenes){
      const links=list(h.links).filter(l=>list(l.source_ids).some(e=>list(b.event_ids).includes(e)))
      const found=[]
      for(const link of links){
        const v=only(list(h.events).filter(v=>v.event_id===link.event_id))
        if(!v?.event_id || !list(v.required_props).includes(key))continue
        if(!link.source_ids.every(e=>{
          const row=only(list(src.events).filter(r=>r.id===e))
          return row && link.from<=row.line && row.line<=link.to &&
            only(blocks.filter(block=>list(block.event_ids).includes(e)))===b
        }))continue
        const text=sentence(h.story,v.source_quote)
        if(text)found.push([b.scene_block_id,v.event_id,text])
      }
      if(found.length!==1)break
      citations.push(found[0])
    }
    if(citations.length!==scenes.length || new Set(citations.map(c=>c[1])).size!==scenes.length)continue
    result.push({id,name,citations})
    if(result.length>=8)break
  }
  return result
}

// A short action line may omit who ordered it. Include only uniquely
// anchored source clauses, with their original block and event IDs.
export function assemblyDirections({story_handoff:h,writer_source:src,auto_draft},blocks){
  if(!auto_draft || src?.oii || typeof h?.story!=='string')return []
  const result=[],links=list(h.links)
  for(const link of links){
    const v=only(list(h.events).filter(e=>e.event_id===link.event_id))
    if(!v?.event_id || !list(link.source_ids).length || link.source_ids.length>24 ||
      !only(links.filter(l=>l.event_id===link.event_id)) || !Number.isInteger(link.from) ||
      link.to-link.from+1!==link.source_ids.length)continue
    // A quotation may directly follow the preceding speaker's closing
    // punctuation. Do not attach any part of the neighboring sentence.
    const text=v.source_quote
    if(typeof text!=='string' || !text.trim() || text.length>200 || /[\r\n]/u.test(text) ||
      h.story.indexOf(text)<0 || h.story.indexOf(text)!==h.story.lastIndexOf(text))continue
    if(!text || !/(?:使|令|命|让|派|遣|嘱咐|吩咐)(?:他们|她们|众人|人|其|他|她|使者|侍从|仆人|宾客|众宾)\p{Script=Han}/u.test(text))continue
    const b=only(blocks.filter(t=>list(t.event_ids).includes(link.source_ids[0])))
    if(!b?.scene_block_id || !link.source_ids.every((id,i)=>{
      const e=only(list(src.events).filter(r=>r.id===id))
      return e?.line===link.from+i && only(links.filter(l=>list(l.source_ids).includes(id)))===link &&
        only(blocks.filter(t=>list(t.event_ids).includes(id)))===b
    }))continue
    result.push([b.scene_block_id,v.event_id,text])
    if(result.length===12)break
  }
  return result
}
