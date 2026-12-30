// A reign can date a chronicle entry without placing its ruler on screen.
// Match only complete annalistic clauses, corroborated by the original.
const list=x=>Array.isArray(x)?x:[]
const clause=/^(初霸一方|在位|当政|执政)(?:之时|时|期间|年间)?[，,](?:曾有|时有|有|发生过|发生)?((?:天雨毛|天降毛发|人变虎|地震|大旱|大水|日食|月食)(?:[、，,及和](?:天雨毛|天降毛发|人变虎|地震|大旱|大水|日食|月食))*)(?:之事|者耳)?$/u
function dated(line,name){
  if(!line.startsWith(name))return
  const hit=clause.exec(line.slice(name.length))
  if(hit)return {era:hit[1],events:hit[2].replaceAll('天雨毛','天降毛发').split(/[、，,及和]/u)}
}
export function eraReferenceErrors(original,bible){
  if(typeof original!=='string')return []
  const lines=original.replace(/「[^」]*」|“[^”]*”|『[^』]*』/gu,'引语').split(/[。；！？\n]/u).map(s=>s.trim())
  const errors=[]
  for(const [i,e] of list(bible?.visual_events).entries()){
    if(typeof e?.source_quote!=='string' || list(e.speech).length)continue
    for(const c of list(bible.world_and_assets?.characters)){
      const id=c?.character_id,name=c?.name
      if(!id || typeof name!=='string' || !name.trim() || !list(e.required_characters).includes(id))continue
      const entry=dated(e.source_quote.trim().replace(/。$/u,''),name)
      if(!entry || !lines.some(line=>{
        const src=dated(line,name)
        return src?.era===entry.era && entry.events.every(event=>src.events.includes(event))
      }))continue
      errors.push({code:'LOCK',field:'visual_events.'+i+'.required_characters',
        message:id+' 在本条灾异概述中仅用来标记时间，不能据此认定在场。核对本条原文，若无出场依据，仅从本事件移除该编号。保留其他人物、全局登记及其他事件；无人出场可交空数组。'})
    }
  }
  return errors
}

// Only a complete, independent closing annal can be background. An
// eyewitness, reaction, quoted utterance or continuation stays in scope.
export function closingAnnal(source){
  if(typeof source!=='string')return
  const parts=source.trim().replace(/。$/u,'').split(/[。；！？\n]/u).filter(Boolean)
  const last=parts.at(-1)
  if(parts.length<2 || !last)return
  const prefix=/^(\p{Script=Han}{1,5}?)(?=初霸一方|在位|当政|执政)/u.exec(last)?.[1]
  if(prefix && dated(last,prefix))return '保留末句纪事的全部信息、正文与结尾原意。若纪年仅概述异象，不是当前发生的动作，events 摘至最后一个有据的剧情结果，不将纪事单列成有现场的事件，不虚构人物、场景或时序。'
}
