// Only check an explicit performer of a visible movement in a linked source event.
// A summons alone does not prove attendance. Never assign an actor by inference.
const list=v=>Array.isArray(v)?v:[]
const role=/(?:诸御史|众侍卫|众官员|众人|群臣|使者|信使|侍卫|差役|随从|侍从|卫兵|官兵|士兵|御史|盗贼|仆人|侍女|路人|行人)/u
const entry=new RegExp('(?:^|以|由|的|只见|画面中|镜头中|现场|可见|呈现)('+role.source+')(?:们)?(?:受召而来|往来|走入|走进|走出|奔入|跑入|赶到|赶来|入场|入画|上前|进门|列队|跪下|行礼)(?!与否|的(?:消息|传闻|画像|照片|声音|脚步声|记录|文书|命令))','u')
const hasSource=(text,name)=>text.includes(name) || name==='使者' && /发使|遣使/u.test(text)
export function visibleRoleBrief(events){
 if(!list(events).some(e=>role.test(e?.text)||/发使|遣使/u.test(e?.text)))return []
 return ['逐场核对动作执行者与 visible_ids。仅被召见、提及或画外传达时，不额外安排到场动作。未登记的人物不可直接入画，保留原事件和结果，必要时注明场外或字幕承接。若必须入画却无对应编号，报告上游缺项，不借用他人编号。']
}
export function visibleRoleIssues(source,block){
 const events=list(source.events).filter(e=>e && list(block?.event_ids).includes(e.id))
 const errors=new Set()
 for(const line of list(block?.action_and_dialogue)){
  if(line?.type!=='action'||typeof line.content!=='string')continue
  const content=line.content.replace(/“[^”]*”|「[^」]*」|『[^』]*』|"[^"]*"/gu,'')
  for(const sentence of content.split(/[。；;\n]/u)){
   if(/[？?]|画外|场外|字幕|字卡|文字交代|声音|传闻|假如|假设|若是|是否|不确定|可能|未必|(?:不|未|无需|禁止|避免)(?:直接)?(?:呈现|展示|拍摄|安排|描写|表现)|不入画|未入画|不出镜/u.test(sentence))continue
   for(const part of sentence.split(/[，,：:]/u)){
    const name=entry.exec(part.trim())?.[1]
    if(!name || !events.some(e=>typeof e.text==='string' && hasSource(e.text,name)))continue
    const cast=list(source.characters).filter(c=>c?.id && [c.name,...list(c.aliases)].includes(name))
    if(cast.some(c=>list(block.visible_ids).includes(c.id)))continue
    const hint=cast.length===1?'核对原有角色 '+cast[0].id:'缺唯一登记，勿虚构或借用编号'
    errors.add((block.scene_block_id||'未编号')+' 动作写明“'+name+'”入画，visible_ids 未对应。'+hint+'。保留事件，未登记的执行者可由场外或字幕承接。确须入画则报告上游缺项。')
   }
  }
 }
 return [...errors]
}

// A distant image may be part of the observed scene. Flag only an exact
// linked source, without assigning a performer or bypassing cast checks.
export function imageFigureGuide(handoff,events){
 const story=handoff?.story
 if(typeof story!=='string' || !/海市蜃楼|山市|幻景|蜃景|幻象/u.test(story))return ''
 const ids=[]
 for(const e of list(events)){
  if(!/^E\d+$/u.test(e?.id) || typeof e.text!=='string' || !/人影/u.test(e.text) ||
     e.ledgerCast || e.refs?.length || e.dialogueIds?.length)continue
  const links=list(handoff.links).filter(r=>list(r?.source_ids).includes(e.id))
  if(links.length!==1 || links[0].source_ids.length!==1 || !links[0].event_id)continue
  const rows=list(handoff.events).filter(v=>v?.event_id===links[0].event_id)
  const [v]=rows
  if(rows.length!==1 || ![v.required_characters,v.required_props,v.speech].every(a=>Array.isArray(a)&&!a.length) ||
    typeof v.source_quote!=='string' || !story.includes(v.source_quote) ||
    !list(v.required_actions).length)continue
  const action=/来往|往来|倚着|站着|走动|穿行/u
  if([e.text,v.source_quote,...v.required_actions].some(t=>typeof t!=='string' || !action.test(t) ||
    /说|喊|答|问|递|交给|招手|握手|对话|告知|“|「|@/u.test(t)))continue
  if(/人影|人群|人们|的人|有人/u.test(v.source_quote))ids.push(e.id)
 }
 return ids.length?'核对 '+ids.join('、')+' 是否仅为所见景象内部的无名人影。若原文和已审事件均支持，保留其动作和姿态，写明属于景象，不当作现场演员，不新增或借用编号。若是实际在场者、有互动或承担独立剧情，仍须核实出镜登记，缺项须退回。':''
}
