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

export const sourceBoundary='【监制取证】final_segments.post_captions 为已导出字幕轨按镜索引，from/to 是全片绝对秒。相同 cue_id、原句和时窗在 covers 各镜引用的是同一条跨镜字幕，只导出一次。异号重复、同号内容或时窗冲突仍需核实。核对观众能否获知背景、数量及画外事实时，联合检查正文、声音和字幕轨。字幕原句不是发音、画面动作或 compiled_prompt 引文；不能用字幕替代应拍动作。字幕可交代的明确画外信息不要求增加出镜人或朗读，时序或原文冲突仍退回。只写本镜可核验的画面与可听声音。shot_master.sound 仅摘录本镜原生声音短句，逐项对照 compiled_prompt 和路由。缺摘录仍核原文，后配需分列。声效本身不能辨认人物身份。说明听不出某事实属于听觉局限，勿误判为声称听到了它。combined_check 只写本镜观众可见、可听、字幕可知的结果。prop_check.sameShot 是09本镜登记，仅供幕后对照。空数组表示无本镜记录，未入画不说明谁拿着或是否交接，不能把后镜持有倒推到本镜。已收纳也不能写成观众看见袋内状态。上游实质冲突仍须举证退回。未写入正文的轴线编号、空间点名、袋内归属只在上游资料中对照，不当成观众所见；报告真实冲突时明确两侧来源。visual_check、audio_check、combined_check 及 issues.evidence 中的直接引文只能来自该镜 compiled_prompt。调度、04 reaction、06 表演依据仅用字段名及不带引号的转述，勿冒充投喂文字。prompt_quote 可原样使用指纹。逐项区分导演规定的动作、演员可逆细节和正文实际新增的动作。核对观察同一动作时的短暂视线跟随是否仍符合站位、目光锁定及已审06时序；若另设反应、改变信息或违背明确的注视限制，必须如实退回。'

// Diagnosis only. Return locations, never copy untrusted text into system.
export function misquotedChecks(reviews,texts){
  if(!Array.isArray(reviews)||!texts?.get)return ''
  const bad=[]
  for(const [i,r] of reviews.entries()){
    const body=texts.get(r?.shot_id)
    if(!body || typeof body!=='string')continue
    for(const k of ['combined_check','visual_check','audio_check']){
      if(typeof r?.[k]==='string' && [...r[k].matchAll(/[“「]([^”」]+)[”」]/gu)].some(m=>!body.includes(m[1])))
        bad.push(['reviews',i,k])
    }
  }
  return bad.length?'未匹配最终正文的分析引文路径 '+JSON.stringify(bad.slice(0,12))+'。只修分析叶字段中误用引号的转述或引文本身，保留已发现的问题、原证据与等级。issues 的 evidence 是只读记录，不能下补丁；若证据本身错误仍须退回，禁止改判。':''
}
