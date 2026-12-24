import {parseSource} from './production/source.mjs'
import {specific} from './craft.mjs'

// These addresses describe the current revision only. Rebuild them after every
// accepted patch. The model, not the indexer, judges necessity and subtext.
const list=v=>Array.isArray(v)?v:[]
const text=v=>typeof v==='string'?v.trim():''
const target=(id,label,source)=>({id,label,source:text(source)})
export function castTargets(bios){
  return list(bios).map((b,i)=>({...target('C'+(i+1),[b?.tier,b?.name].filter(Boolean).join(' '),
    b?.evidence || [b?.behavior,b?.psychology?.desire,b?.psychology?.fear,b?.voice_profile?.timbre,b?.name].filter(Boolean).join(' ')),
    arc:['A','B'].includes(b?.tier)}))
}
export function blockTargets(script){
  if(!list(script?.scene_blocks).length)return scriptTargets(script?.screenplay_text)
  const scenes=[],speech=[]
  for(const [i,b] of script.scene_blocks.entries()){
    const key=b?.scene_block_id || String(i+1),lines=list(b?.action_and_dialogue)
    const body=lines.map(a=>a?.line||a?.content).filter(Boolean).join('\n')||b?.beat_result||b?.scene_name
    if(text(body))scenes.push(target('S'+(i+1),key,body))
    for(const a of lines)if(a?.type!=='action' && text(a?.line))speech.push(target('D'+(speech.length+1),key+' '+(a.speaker||''),a.line))
  }
  return [...scenes,...speech]
}
export function scriptTargets(body){
  if(!text(body))return []
  const doc=parseSource(body),lines=body.split(/\r?\n/u)
  const scenes=doc.scriptScenes?.length?doc.scriptScenes:[{line:1}]
  const units=scenes.map((s,i)=>{
    const end=(scenes[i+1]?.line||lines.length+1)-1
    const actions=lines.slice(doc.scriptScenes?.length?s.line:s.line-1,end).filter(l=>!/^\s*(?:场景|时间|人物|地点)[：:]/u.test(l)).join('\n')
    return target('S'+(i+1),'第'+s.line+'行',actions.trim()||lines[s.line-1])
  })
  // An unlabeled quotation might be another turn, a sign or an inscription.
  // Never assign it to the previous speaker or discard it automatically.
  const byLine=new Map()
  for(const d of doc.dialogues){
    if(!byLine.has(d.line))byLine.set(d.line,[])
    byLine.get(d.line).push(d)
  }
  let q=0
  for(const [i,line] of lines.entries()){
    const turns=byLine.get(i+1)||[]
    const quotes=[...line.matchAll(/[“「『"]([^”」』"\n]+)[”」』"]/gu)].map(m=>m[1].trim()).filter(Boolean)
    for(const d of turns){
      const multiple=quotes.length>1 && quotes.every(v=>d.text.includes(v))
      const value=multiple?quotes[0]:d.text
      const at=quotes.indexOf(value)
      if(at>=0)quotes.splice(at,1)
      units.push(target(d.id,d.speaker+' 第'+d.line+'行',value))
    }
    for(const v of quotes)units.push(target('Q'+(++q),'待辨引语 第'+(i+1)+'行',v))
  }
  return units
}
export const checkBrief='审校记录只放在答复顶层 checks，不能写进草稿。pass 或 warn 时按 review_targets 的顺序逐项提交 [编号,逐字短引,具体结论]，每项一行。目标依次给编号、定位和引文开头提示，可从本项正文任取连续1至32字。S 写删掉本场的具体损失，D 结合听者反应写本句的独立用途或锁定句的处理。Q 须据上下文辨明连续发言、道具题字或其他引用，写说话人及作用或非对白依据，不得漏审或强行发声。C 引用该人小传 evidence 或本角色资料，说明换人后不成立的细节。标注 A、B 的 C 项还必须加第4列，写触发、压力下选择与代价或改观。结论6至100字，不准笼统写通过。发现无价值的可改内容先 repair，不能靠填表放行。'
export function checkLiteraryEvidence(units,checks){
  if(!Array.isArray(checks)||checks.length!==units.length)return 'checks 必须覆盖全部 '+units.length+' 项，按 review_targets 原序交付'
  const rows=[]
  for(const [i,{id,label,source,arc}] of units.entries()){
    const row=checks[i],quote=text(row?.[1]),result=text(row?.[2])
    if(!Array.isArray(row)||row.length!==(arc?4:3)||row[0]!==id || !quote || quote.length>32 || !source.includes(quote))
      return id+' 缺少对应正文逐字引文或编号错位，请核对本版 '+label
    if(result.length<6||result.length>100||!specific(result)||quote===result||/^(?:通过|合格|无误|正常|检查完成|全部检查通过|没有问题|无需修改|符合要求)[，、。！\s]*/u.test(result))
      return id+' 请写明具体删减损失、锁定处理或换人检验，不能只写通过'
    const change=text(row[3])
    if(arc && (!specific(change)||change.length<6||change.length>100||change===result))return id+' 的第4列须写压力下的选择、代价或观众改观'
    rows.push({id,label,quote,result,...(arc?{change}:{})})
  }
  return rows
}
