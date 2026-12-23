// Only the reader may group consecutive shots. The original clocks, asset
// names and citations always come from the numbered input, never a prediction.
export function sourceLayout(doc){
  if(!doc?.oii)return
  const shots=doc.shots.map((s,i)=>({
    ordinal:i+1,line:s.line,number:s.number,start:s.startSec,end:s.endSec
  }))
  const valid=shots.length>=2 && shots.every(({start,end},i)=>Number.isFinite(start) &&
    Number.isFinite(end) && start>=0 && end>start && (!i || Math.abs(start-shots[i-1].end)<0.001))
  const inventory=['characters','scenes','props'].flatMap(kind=>doc[kind]
    .filter(a=>a.line<shots[0]?.line).map(({id,name,line})=>({id,kind,name,line})))
  return {shots,valid,inventory,notes:doc.issues.filter(x=>x.code==='summary_count').map(x=>x.message)}
}

const instructions='按 sheet.shots 中 ordinal（从1起）把连续镜头划入2至12个叙事节拍。一镜只能属于一拍。每个 beat 另交 endShot（该拍末镜 ordinal，严格递增，最后等于镜头总数），以及 evidence（该拍中一个关键动作或对白所在的原始行号，程序自动取该行作为 quote，不用抄写）。core 只交 fact 和 evidence（代表原作核心的原文行号），不手抄 quote。每拍另交 assets 字符串数组，从 sheet.inventory 选本拍有原文根据的人物、场景、关键道具 ID。按行为与现场语境识别，区分同类不同批、背景和画外音。手部与局部特写归本人，红绳等饰物归道具。无匹配交空数组。不要根据总览补造镜头。'
export function layoutPrompt(layout){
  if(!layout?.valid)return {}
  return {sheet:{shots:layout.shots,inventory:layout.inventory},instructions}
}

export function sourceLines(value){
  const refs=Array.isArray(value)?value:[value]
  if(!refs.length || refs.length>12 || refs.some(n=>!Number.isSafeInteger(n)) || new Set(refs).size!==refs.length)return []
  return refs
}

export function bindLayout(layout,beats,lines,targetSec){
  if(!layout?.valid)return {}
  const {shots,inventory}=layout
  const rows=new Map(lines.map(r=>[r.line,r.text.trim()]))
  const ids=new Set(inventory.map(a=>a.id))
  const start=shots[0].start,end=shots.at(-1).end
  const scale=t=>t===end?(targetSec||end-start):Math.round((t-start)*(targetSec||end-start)/(end-start)*1000)/1000
  let cursor=0
  const ranges=[]
  for(const [i,row] of beats.entries()){
    const n=row?.endShot,first=shots[cursor],last=shots[n-1]
    if(!Number.isSafeInteger(n) || !last || n<=cursor || i===beats.length-1 && n!==shots.length)
      return {error:'第'+(i+1)+'拍 endShot 要递增，最后一拍必须为 '+shots.length}
    const evidence=sourceLines(row.evidence)
    const action=evidence.find(line=>/(?:画面描述(?:与人物动作)?|画面与动作|台词对白|对白|旁白|台词)[：:]/u.test(rows.get(line)||''))
    const text=rows.get(action)
    if(!text || evidence.some(line=>!rows.get(line) || line<=first.line || line>=(shots[n]?.line??Infinity)))
      return {error:'第'+(i+1)+'拍 evidence 必须是本拍从第 '+first.line+' 行起的画面描述或对白原始行号'}
    if(!Array.isArray(row.assets) || row.assets.some(a=>!ids.has(a)))
      return {error:'第'+(i+1)+'拍 assets 仅限清单 ID，没有则交 []'}
    const interval=[scale(first.start),scale(last.end)]
    if(interval[1]<=interval[0])return {error:'目标时长不足以分配原作节拍'}
    ranges.push({sourceSec:[first.start,last.end],targetSec:interval,shots:[cursor+1,n],
      evidence:action,refs:evidence,quote:Array.from(text).slice(0,175).join(''),assets:[...new Set(row.assets)]})
    cursor=n
  }
  if(cursor!==shots.length)return {error:'节拍必须覆盖到末镜'}
  return {ranges}
}
