// A readable appendix may store the same five acts in order. Only map a
// complete array. Never manufacture missing events, biographies or assets.
export const ACT_KEYS = ['act_1_setup','act_2_escalation','act_3_twist','act_4_climax','act_5_resolution']
export function namedActs(input) {
  if(!Array.isArray(input?.acts) || input.acts.length!==ACT_KEYS.length || ACT_KEYS.some(k=>Object.hasOwn(input,k)))return input
  return Object.fromEntries(ACT_KEYS.map((k,i)=>[k,input.acts[i]?.body??input.acts[i]?.text??'']))
}

// Shared by the standalone story gate and the project validator.
export const shotVocabulary=/第\s*\d+\s*场|内景|外景|内\/外|特写|全景(?!天?窗|玻璃|地图|图像)|中景|近景|远景(?!规划|目标|展望)|俯拍|仰拍|运镜|[推拉]镜头|摇镜|跟拍/u
export function vagueEra(value){
  const era=String(value??'').trim()
  return !era || /某年|^近世$/u.test(era) ||
    /现代|古代|当代/u.test(era) && !/(?:^|\D)\d{4}\s*年/u.test(era)
}

// Use the outermost pair to classify each utterance once, including a quote
// nested inside a monologue. Unpaired punctuation remains part of the prose.
export function storyParts(text){
  const turns=[],monologueTurns=[]
  const action=String(text??'').replace(/「([^」]*)」|“([^”]*)”|『([^』]*)』/gu,(_,spoken,curly,thought)=>{
    const body=(spoken??curly??thought).replace(/\s/gu,'')
    if(body)(thought===undefined?turns:monologueTurns).push(body)
    return ''
  }).replace(/\s/gu,'').length
  return {action,dialogue:turns.join('').length,monologue:monologueTurns.join('').length,turns,monologueTurns}
}
