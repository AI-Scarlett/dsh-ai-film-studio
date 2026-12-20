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
