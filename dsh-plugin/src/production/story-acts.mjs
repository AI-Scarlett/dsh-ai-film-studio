// A readable appendix may store the same five acts in order. Only map a
// complete array. Never manufacture missing events, biographies or assets.
export const ACT_KEYS = ['act_1_setup','act_2_escalation','act_3_twist','act_4_climax','act_5_resolution']
export function namedActs(input) {
  if(!Array.isArray(input?.acts) || input.acts.length!==ACT_KEYS.length || ACT_KEYS.some(k=>Object.hasOwn(input,k)))return input
  return Object.fromEntries(ACT_KEYS.map((k,i)=>[k,input.acts[i]?.body??input.acts[i]?.text??'']))
}

// Shared by the standalone story gate and the project validator.
const cameraWords=/第\s*\d+\s*场|内景|外景|内\/外|特写|全景(?!式?(?:(?:落地|天)?(?:玻璃)?窗|玻璃|阳台|露台|地图|图像))|中景|近景|远景(?!规划|目标|展望)|俯拍|仰拍|运镜|[推拉]镜头|摇镜|跟拍/u
// Only matched pairs on one line can delimit speech. Use a space to avoid
// forming a new camera term by concatenating the surrounding prose.
const speech=/「[^「」\n]*」|“[^“”\n]*”|『[^『』\n]*』|‘[^‘’\n]*’|"[^"\n]*"/gu
export function hasShotVocabulary(text){
  return cameraWords.test(String(text??'').replace(speech,' '))
}

// Keep the previous .test(text) entry point for existing skill clients.
export const shotVocabulary=Object.freeze({test:hasShotVocabulary})

// A year in historical prose can predate 1000. Require a calendar marker for
// the shortest dates so durations such as “现代生活3年” do not pass as dates.
const calendarYear=/(?:^|[^\d.])(?=\d*[1-9])\d{4}\s*年(?!代)/u
const historicalYear=/(?:公元\s*前?\s*|西元\s*前?\s*|纪元前\s*)[1-9]\d{0,3}\s*年(?!代)/u
export function vagueEra(value){
  const era=String(value??'').normalize('NFKC').trim()
  if(!era || /某年|^近世$/u.test(era))return true
  if(!/现代|古代|当代/u.test(era))return false
  const ancient=/古代/u.test(era) && /(?:^|[^\d.])[1-9]\d{2}\s*年(?!代)/u.test(era)
  return !(calendarYear.test(era)||historicalYear.test(era)||ancient)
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
