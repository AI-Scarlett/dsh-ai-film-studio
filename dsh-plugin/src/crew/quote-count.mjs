// Return positions only. Untrusted dialogue and citations must not become
// system instructions. This is a comparison aid, never a new verdict.
export function quoteCountBrief(reviews,finalTexts){
  if(!Array.isArray(reviews) || !finalTexts?.get)return ''
  const rows=[]
  for(const [i,r] of reviews.entries()){
    if(r?.verdict!=='REVISION_REQUIRED' || !Array.isArray(r.issues))continue
    const text=finalTexts.get(r.shot_id)
    if(typeof text!=='string' || !text)continue
    for(const [j,issue] of r.issues.entries()){
      if(!['A','B'].includes(issue?.severity) || typeof issue.evidence!=='string')continue
      const seen=new Map()
      for(const m of issue.evidence.matchAll(/“([^”\n]+)”/gu)){
        const quote=m[1]
        if(quote.length<8 || quote.length>256)continue
        if(!seen.has(quote))seen.set(quote,m.index)
        else{
          const at=text.indexOf(quote)
          if(at>=0 && text.indexOf(quote,at+1)<0)rows.push([i,j,seen.get(quote),m.index,at])
        }
      }
    }
  }
  if(!rows.length)return ''
  return '【退回引文核对】下表依次为 reviews 下标、issues 下标、同一引文在 evidence 的两处左引号位置、在本镜 compiled_prompt 的唯一原文起点（均从0计 UTF-16）。'+
    JSON.stringify(rows.slice(0,12))+'每组仅在正文出现一次。重复引用不等于正文重复。分清正文与 acting_evidence 的来源，保留原退回、原证据、等级及责任岗。仅当退回事实成立且问题仅在分析表述时，可用 repair 纠正对应的 problem 或 combined_check，路径从 reviews 开始。不可改 evidence 或编造第二处引文。真实依据缺失、冲突未查明仍须指出。'
}
