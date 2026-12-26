export const GATE0_RULES = ["DRAMA_SLOW_OPENING", "DRAMA_TALK_ONLY", "DRAMA_NO_FORESHADOW", "DRAMA_FLAT_ENDING", "AI_BUDGET_EXCEEDED", "AI_PHYSICS_PITFALL", "AI_MATERIAL_LOGIC_ERR", "AI_SAFETY_VIOLATION", "AI_ERA_ANACHRONISM"]
// A readable appendix may store the same five acts in order. Only map a
// complete array. Never manufacture missing events, biographies or assets.
export const ACT_KEYS = ['act_1_setup','act_2_escalation','act_3_twist','act_4_climax','act_5_resolution']
export function validActArray(acts){
  if(!Array.isArray(acts) || acts.length!==ACT_KEYS.length)return false
  // Legacy arrays without numbering are ordered by position.
  const numbered=acts.some(a=>a?.act!=null)
  return ACT_KEYS.every((_,i)=>{
    const row=acts[i],body=row?.body??row?.text
    return typeof body==='string' && !!body.trim() && (!numbered || String(row.act)===String(i+1))
  })
}
export function namedActs(input) {
  if(!validActArray(input?.acts) || ACT_KEYS.some(k=>Object.hasOwn(input,k)))return input
  return Object.fromEntries(ACT_KEYS.map((k,i)=>[k,input.acts[i]?.body??input.acts[i]?.text??'']))
}

// Shared by the standalone story gate and the project validator.
// Exempt complete nouns only. A direction elsewhere in the same line
// must still be checked, even when it contains the same word “全景”.
const panoramaNouns=/全景(?:声(?:家庭影院|影院|影厅|电影院)|式?(?:咖啡[厅馆]|餐厅|观景台|(?:落地|天)?(?:玻璃)?窗|玻璃|阳台|露台|地图|图像))/gu
const cameraWords=/第\s*\d+\s*场|内景|外景|内\/外|特写|全景|中景|近景|远景(?!规划|目标|展望)|俯拍|仰拍|运镜|[推拉]镜头|摇镜|跟拍/u
// A movement after 镜头 must be in the same clause. A verb such as
// “移到” alone also describes ordinary action. Do not skip arbitrary text.
const cameraMove=/镜头[ \t]*(?:(?:缓缓|缓慢|慢慢|徐徐|逐渐|快速|迅速|突然|轻轻|平稳|慢速|匀速)地?[ \t]*)?(?:[向往朝][左右上下前后][ \t]*)?(?:推[至到向近进远]|拉[至到向近远开回]|摇[至到向过]|移[至到向近开]|平移|横移|跟随|跟进|上摇|下摇|左摇|右摇)/u
// Masked phrases must break a movement, even if it accepts horizontal space.
const speech=/「[^「」\n]*」|“[^“”\n]*”|『[^『』\n]*』|‘[^‘’\n]*’|"[^"\n]*"/gu
export function hasShotVocabulary(text){
  const prose=String(text??'').replace(speech,'。').replace(panoramaNouns,'。')
  return cameraWords.test(prose) || cameraMove.test(prose)
}

// Keep the previous .test(text) entry point for existing skill clients.
export const shotVocabulary=Object.freeze({test:hasShotVocabulary})

// A year in historical prose can predate 1000. Require a calendar marker for
// the shortest dates so durations such as “现代生活3年” do not pass as dates.
export const shortYearRule='古代可用明确年号纪年，如建安十三年、贞观12年。无年号的一位或两位数年份须注明公元或公元前，也可用西元或西元前。'
const calendarYear=/(?:^|[^\d.])(?=\d*[1-9])\d{4}\s*年(?!代)/u
const historicalYear=/(?:公元\s*前?\s*|西元\s*前?\s*|纪元前\s*)[1-9]\d{0,3}\s*年(?!代)/u
// Accept known era names only. An arbitrary Han prefix could instead be a
// duration (“在长安生活13年”). This checks notation, not reign lengths.
const regnalYear=/(?:建元|元狩|元鼎|元封|太初|建武|永平|建安|黄初|章武|建兴|太康|永和|开皇|大业|武德|贞观|永徽|开元|天宝|大历|元和|会昌|建隆|太平兴国|庆历|熙宁|元丰|元祐|靖康|建炎|绍兴|淳熙|至元|至正|洪武|建文|永乐|洪熙|宣德|正统|景泰|天顺|成化|弘治|正德|嘉靖|隆庆|万历|泰昌|天启|崇祯|顺治|康熙|雍正|乾隆|嘉庆|道光|咸丰|同治|光绪|宣统)\s*(?:元|[1-9]\d?|[一二三四五六七八九]?十[一二三四五六七八九]?|[一二三四五六七八九])\s*年(?!代)/u
function preciseYear(era){
  return calendarYear.test(era) || historicalYear.test(era) ||
    (/古代/u.test(era) && (regnalYear.test(era) || /(?:^|[^\d.])[1-9]\d{2}\s*年(?!代)/u.test(era)))
}
export function shortYearHint(value){
  const era=String(value??'').normalize('NFKC')
  if(!/古代/u.test(era) || preciseYear(era))return ''
  const year=era.match(/(?:^|[^\d.])([1-9]\d?)\s*年(?!代)/u)?.[1]
  return year?'若“'+year+'年”指具体年份，请按原文写成“公元'+year+'年”或“公元前'+year+'年”，也可用西元或西元前。若为年号纪年，请保留年号。':''
}
export function vagueEra(value){
  const era=String(value??'').normalize('NFKC').trim()
  if(!era || /某年|^近世$/u.test(era))return true
  if(!/现代|古代|当代/u.test(era))return false
  return !preciseYear(era)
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
