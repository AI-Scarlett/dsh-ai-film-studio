import {contentHash} from '../production-spec.mjs'
// Reuse, preview and repair must agree on what constitutes evidence. A valid
// alias must not hide a second, stale fingerprint or a mismatched full body.
export function matchesReview(review,text,fingerprint){
  if(!review||!text)return false
  const marks=[review.prompt_fingerprint,review.prompt_hash,review.fingerprint].filter(Boolean)
  const bodies=[review.final_prompt,review.compiled_prompt].filter(Boolean)
  const quote=typeof review.prompt_quote==='string'?review.prompt_quote.trim():''
  if(/^[a-f0-9]{64}$/iu.test(quote))marks.push(quote)
  if(marks.some(m=>m!==fingerprint)||bodies.some(b=>b!==text))return false
  return !!(marks.length||bodies.length||quote.length>=8 && text.includes(quote))
}

// A language reviewer must not count hex characters or repair citations.
// Bind each verdict to the exact candidate; never supply a replacement quote.
export function citationReadback(batch,reviews,segments){
  if(![batch,reviews,segments].every(Array.isArray))return ''
  const checks=[]
  for(const row of batch){
    const id=row?.shot_id
    const rs=reviews.filter(r=>r?.shot_id===id),ss=segments.filter(s=>s?.shot_id===id)
    if(!id || rs.length!==1 || ss.length!==1)continue
    const {compiled_prompt:text,prompt_fingerprint:hash}=ss[0]
    const q=rs[0].prompt_quote
    if(typeof text!=='string' || !text || typeof q!=='string' || !q.trim() || !hash)continue
    const quote=q.trim()
    const match=hash===contentHash(text) && matchesReview(rs[0],text,hash) &&
      (quote===hash || Array.from(quote).length>=8 && text.includes(quote))
    checks.push([id,quote===hash?'完整指纹':'正文引文或待核值',match?'一致':'不一致'])
  }
  return checks.length?'\n【终审引文程序核对】按本轮同镜正文重算指纹并逐字比对 '+JSON.stringify(checks)+
    '。该项仅证明引用匹配，一致时不凭目测十六进制串另判拼接。不一致必须报告，禁止补写或改动引文。仍须独立核对画面、声音、接点、证据含义及结论。':''
}
