import {performanceRange} from '../production/performance-time.mjs'

// Only expose a post-line cue if the actual quoted line is unique, a
// different named performer follows it, and both belong to this shot.
export function listenerCue(shot,cast){
  const w=shot.staging?.speech,q=shot.dialogue,src=shot.script_anchor
  if(!Number.isFinite(w?.endSec) || !Number.isFinite(w?.startSec) ||
    !shot.dialogue_character_id || !q || shot.dialogue_ids?.length!==1 ||
    typeof src!=='string' || !src.includes(q) || src.indexOf(q)!==src.lastIndexOf(q))return
  const tail=src.slice(src.indexOf(q)+q.length).match(/^[”」』"]\s*[，。；]?\s*([^。！？；\n]{2,72})/u)?.[1]
  if(!tail || /同时|正当|一边|说到|话音未落|话没说完|未等|还没|没等|已经|此前|早已|说话时|过程中/u.test(tail))return
  const rows=cast.filter(c=>c.name && tail.startsWith(c.name) && c.id!==shot.dialogue_character_id &&
    shot.character_ids?.includes(c.id))
  if(rows.length!==1)return
  return {id:rows[0].id,shot:shot.shot_id,text:tail,fromSec:w.startSec,toSec:w.endSec}
}
export function listenerBrief(batch,cast){
  const cues=batch.map(c=>listenerCue(c,cast)).filter(Boolean)
  const roles=cast.filter(c=>/(?:老师|教师|医生|司机|店主|长者|老人|师傅|店员|邻居|保安|护士)$/u.test(c.name) &&
    batch.some(s=>s.character_ids?.includes(c.id))).map(c=>c.name)
  const identity=roles.length?'\n【表演人称】角色 '+roles.join('、')+' 以姓名或原称谓标示。逐一检查起姿、末态、视线对象、微动作与听者反应，未明确性别时不得补用单数他、她。保留原稿全部台词及原有指代。':''
  return identity+(cues.length?'\n【对白后的听者反应】原文在发言之后另写的动作如下。'+JSON.stringify(cues)+
    ' 从前镜末态起步。听见起声才发生的动作不得写进 fromSec 之前的段落。区分听到开头与听完整句，原文明确同时发生的按原文，未指定同步时将引号后所写反应放在 toSec 后的收势段，听者的 micro_timeline 与 listening_response 要一致。':'')
}
export function earlyListenerError(shot,row){
  const w=shot.staging?.speech
  if(!Number.isFinite(w?.startSec) || w.startSec<=0 || !shot.dialogue_character_id ||
    !row.character_id || row.character_id===shot.dialogue_character_id || !Array.isArray(row.micro_timeline))return
  for(const t of row.micro_timeline){
    const range=performanceRange(t?.time)
    if(!range || range.start>=range.end || range.end>Math.round(w.startSec*1000))continue
    const text=String(t.action||'')
    if(/还未|尚未|未听|不|无|待|等|前镜|前句|上句|此前|回忆|避免|禁止/u.test(text))continue
    if(/听(?:见|到)[^，。；]{0,10}(?:起声|开口|发声|说话|这句)[^，。；]{0,3}后/u.test(text))
      return '听者反应写在发言开始前结束的时段 '+t.time+'，本镜起声为 '+w.startSec+' 秒。请将听到开口后才发生的反应移到对应时段，保持原台词及起姿。'
  }
}
