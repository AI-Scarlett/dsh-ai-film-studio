// A statement about missing source evidence is not a performance cue.
// Keep proposals and qualified instructions intact, even if they mention it.
export function voiceValue(v){
  return typeof v==='string' && /^(?:原文|原稿|原作|原剧本)(?:中)?(?:未明(?:确|示)?|未(?:说明|注明|提及|交代|指定|设定))(?:音色|声线|口音|语速)?[。.]?$/u.test(v.trim())?'':v
}

// Numbers identifying the source belong in evidence, never in spoken instructions.
// Protect quoted dialogue, decimal times and age/quantity expressions.
const markers=/“[^”\n]*”|「[^」\n]*」|"[^"\n]*"|(?:原镜(?:头)?\s*(?:第\s*)?|\b(?:original|source)\s+shot\s*#?\s*)(\d+)(?![\dA-Za-z]|[.．]\d|\s*(?:秒|岁|枚|个|次|米|元|字))|(\bCLIP_\d+\b)/giu
export function hasShotMarker(value){
  return typeof value==='string' && [...value.matchAll(markers)].some(m=>m[1] || m[2])
}

// Old profiles sometimes attach a local note to the base voice. Resolve a
// label only if the original action line uniquely belongs to this take.
export function voiceCues(audio,events,eventIds){
  if(audio.speechRoute!=='native' || !audio.dialogue)return audio
  const fields=['timbre','tone']
  if(!fields.some(k=>hasShotMarker(audio[k])))return audio
  const numbered=new Map()
  for(const e of events||[]){
    const id=e.action && e.text?.match(/^\s*(\d+)[.、．]\s*(?!\d)/u)?.[1]
    if(id)numbered.set(+id,numbered.has(+id)?null:e.id)
  }
  const result={...audio}
  for(const key of fields){
    if(typeof audio[key]!=='string')continue
    result[key]=audio[key].replace(markers,(label,no)=>{
      if(!no || !numbered.get(+no) || !eventIds.includes(numbered.get(+no)))return label
      return label.startsWith('原')?'本镜':'this shot'
    })
  }
  return result
}
