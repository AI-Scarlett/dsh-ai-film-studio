// Coordinates only. Never feed rejected edits, names or story data
// into system text. Recompute on the committed revision in every round.
export function previewLinksGuide({body,character_bios:bios,events,ending}){
  if(typeof body!=='string' || !Array.isArray(bios) || !Array.isArray(events) ||
     bios.length>32 || events.length>96 || body.length>24000)return ''
  const rows=body.split('\n').filter(line=>line.trim())
  if(!rows.length)return ''
  const locate=text=>{
    if(typeof text!=='string' || !text.trim() || text.includes('\n') ||
       body.indexOf(text)<0 || body.indexOf(text)!==body.lastIndexOf(text))return 0
    return rows.findIndex(row=>row.includes(text))+1
  }
  const refs=[]
  for(const [i,b] of bios.entries()){
    const paragraph=locate(b?.evidence)
    if(paragraph)refs.push('小传下标'+i+'在第'+paragraph+'段')
  }
  if(!refs.length)return ''
  const positions=events.map(e=>locate(e)||null)
  return '\n现稿引文位置（仅供核对，不能判定内容正确）：'+refs.join('、')+
    '。events 依序所在段号 '+JSON.stringify(positions)+'，null 表示未唯一定位。'+
    (locate(ending)?'ending 在第'+locate(ending)+'段。':'')+
    '正文只改有据错误，原话保留原字。提交前逐段核对，改动涉及的 events、ending、character_bios[下标].evidence 必须从新正文逐字复制，同批各交 path、value、basis。'+
    '复核表仅交答复顶层 checks。短引仅取本人 evidence，不能引 portrait 或 behavior，也不交到 patches。'
}

// Only current, host-assigned addresses reach the feedback. An extra
// row can hide a missing one or an invalid quotation in another row.
export function scriptCheckGuide(units,checks){
  if(!units.length || units.length>160 || units.some(t=>!(/^[SDQ]\d+$/u.test(t.id))))return ''
  const ids=units.map(t=>t.id)
  const base='本轮顶层 checks 仅交这 '+ids.length+' 行，顺序为 '+ids.join('、')+
    '。不增加人物 C 行。每行第2项只引连续1至32字，可选 review_targets 同行第3项中支持结论的原句片段。'
  if(!Array.isArray(checks))return base
  const missing=[],repeat=[],changed=[]
  for(const {id,source} of units){
    const matching=checks.filter(row=>Array.isArray(row) && row[0]===id)
    if(!matching.length)missing.push(id)
    else if(matching.length>1)repeat.push(id)
    else{
      const value=matching[0][1]
      if(typeof value!=='string'||!value.trim()||Array.from(value.trim()).length>32||!source.includes(value.trim()))changed.push(id)
    }
  }
  const extra=checks.filter(row=>!Array.isArray(row)||!ids.includes(row[0])).length
  return base+(missing.length?'缺行 '+missing.join('、')+'。':'')+(extra?'额外或无效行 '+extra+' 条。':'')+
    (repeat.length?'编号重复 '+repeat.join('、')+'。':'')+(changed.length?'引文超长或未逐字匹配 '+changed.join('、')+'。只摘有据短句，勿按常用字改写生僻字。':'')+
    '逐项重新核实并重交完整审查，不得为匹配引文改剧本。'
}

export function objectReveal(event){
  const props=event?.required_props
  if(!Array.isArray(props)||!props.length||!Array.isArray(event.required_actions)||event.required_actions.length ||
     !Array.isArray(event.required_characters)||event.required_characters.length ||
     !Array.isArray(event.speech)||event.speech.length || !Array.isArray(event.required_visual_evidence) ||
     !event.required_visual_evidence.some(x=>typeof x==='string'&&x.trim()) ||
     !props.every(k=>typeof k==='string' && [event.preconditions,event.end_state].every(map=>
       map && Object.hasOwn(map,k) && typeof map[k]==='string' && map[k].trim())))return ''
  return '本条无人物或发言，有已登记实物及两端状态。先核实是否以静物首次显露来推进剧情。若原文有据，required_actions 仅写观众能看到的物件显露或同场对照，保持物件原状，不增加发现者、操作、移动或镜头词。纯背景仍交空表。'
}
