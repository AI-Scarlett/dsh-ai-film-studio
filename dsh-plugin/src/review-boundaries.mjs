// The critic may reject a weak opening, but a recommendation to lead
// with a later named work while forbidding reordering needs rechecking.
export function openingContradiction(row,acts,original){
  if(row?.status!=='FAIL'||row.rule_id!=='DRAMA_SLOW_OPENING'||row.field!=='five_act_narrative.act_1_setup'||
     typeof original!=='string'||typeof acts?.act_1_setup!=='string')return false
  const note=row.fix_instruction
  if(typeof note!=='string'||!/(?:开场|开篇|第一幕)(?:应|须|请|要)?(?:先|改以|从|改为)/u.test(note)||
     !/(?:不要|不能|不得|禁止|勿)[^，。；]{0,12}(?:提前|前置|前移|打乱)/u.test(note))return false
  const first=acts.act_1_setup
  const later=Object.entries(acts).filter(([k,v])=>/^act_[2-5]_/u.test(k)&&typeof v==='string').map(([,v])=>v)
  return [...note.matchAll(/《([^《》\n]{2,16})》/gu)].some(([,title])=>{
    const at=original.indexOf(title)
    return at>0 && original.lastIndexOf(title)===at && !first.includes(title) &&
      later.some(v=>v.includes('《'+title+'》')) && /[。；]/u.test(original.slice(0,at))
  })
}
// Discovery follows an intervening action. The object can have a known
// earlier position and a newly discovered one without a known route.
export function discoveryGuide(links){
  if(!Array.isArray(links))return ''
  const paths=links.flatMap(r=>{
    const a=r.previous,b=r.current
    if(!r.asset||!Number.isInteger(a?.index)||b?.index!==a.index+1||!/^P\d+$/u.test(r.key)||
      !/位置|去向/u.test(a.after)||!/未(?:载|交代|明|知|说明)|不详/u.test(a.after)||
      !/(?:摸索|伸手摸|探手|摸到|掀开|揭开|打开|翻找|搜寻)[^。！？]{0,16}(?:发现|竟|已|原来|才见|却见)/u.test(b.quote))return []
    return ['visual_events.'+b.index+'.preconditions.'+r.key,'visual_events.'+b.index+'.end_state.'+r.key]
  })
  if(!paths.length)return ''
  return '\n发现前后核对 '+JSON.stringify(paths)+'。起点对应上一动作完成后、此次发现前。若该时点的位置未载，保留该项未载及其他已知事实，不要回退到上一动作开始前。此次发现的位置属于本次落点，不能将落点改成发现前的未知。只改已授权字段，禁止添加移动过程。'
}

export function readingGuide(body){
  if(typeof body!=='string'||!/读《[^《》\n]{1,32}》[\s\S]{0,140}(?:问|回(?:答|道)|答(?:道|曰))/u.test(body))return ''
  return '\n读书后问答按事件单独核对。仅谈书中内容或回答问题不能证明此刻仍在读、持书。无实物参与依据时不沿用上一事件的书籍编号，required_props、preconditions、end_state 同步核对。原文有据的阅读、翻页、交接等动作和对应状态须保留。'
}

// A count in the second event can summarize an action begun in the
// preceding event. Flag the ambiguity without rewriting either event.
export function seriesGuide(events){
  if(!Array.isArray(events))return ''
  const pairs=[]
  for(let i=1;i<events.length;i++){
    const a=events[i-1],b=events[i]
    if(!a?.scene_id||a.scene_id!==b?.scene_id||!a.event_id||!b.event_id||
       !Array.isArray(a.required_actions)||!Array.isArray(b.required_actions)||
       typeof a.source_quote!=='string'||typeof b.source_quote!=='string'||/[「」“”『』]/u.test(b.source_quote))continue
    const count=b.source_quote.match(/连(?:续|着)?[\p{Script=Han}]{1,4}?[二两三四五六七八九十\d]{1,3}次[，、]?共/u)
    if(!count)continue
    const action=b.required_actions.find(v=>typeof v==='string' && /^[\p{Script=Han}]{2,8}$/u.test(v) &&
      a.source_quote.includes(v) && a.required_actions.some(t=>typeof t==='string' && t.endsWith(v)))
    if(action)pairs.push([a.event_id,b.event_id,action,count[0].replace(/[，、]?共$/u,'')])
  }
  return pairs.length?'\n相邻事件计数核对 '+JSON.stringify(pairs)+'。查原文确认总数是否含前一事件的第一次动作，勿把总数再追加一次。若为同一连续过程，在后一事件用一行动作交代承接、总数和各次结果，保留独立变化、交接和发言，不得合并事件。':''
}

// A local objection can name a leaf while a coupled registration change
// requires the parent map. Keep every objection but choose one write path.
export function stateWriteGuide(paths){
  const allowed=new Set(paths.map(p=>p.join('.')))
  const parents=new Set()
  for(const [root,index,key,prop,...tail] of paths){
    if(root!=='visual_events'||!/^\d+$/u.test(index)||!/^P\d+$/u.test(prop)||tail.length||
        !['preconditions','end_state'].includes(key))continue
    const parent=[root,index,key].join('.')
    if(allowed.has(parent)&&allowed.has(root+'.'+index+'.required_props'))parents.add(parent)
  }
  if(!parents.size)return ''
  return '\n状态补丁去重 '+JSON.stringify([...parents])+'。上述整表和子项指向同一状态。若要增减道具，请只提交一次该完整状态表，把子项指正一并写入，保留其他已登记键，禁止另交同表子路径。若仅修改已有单项就只交对应子路径。起点只记动作前，动作结果写入落点。'
}

export function knowledgeGuide(body){
 if(typeof body!=='string' || (body.match(/察觉|发现|得知|知晓|获知|知道|明白|知情/gu)||[]).length<2)return ''
 return '知情键贯穿全篇，始终记录同一主体对同一事实的认知。不同人物先后获知时分键，各自动作前后成对记录，不能把甲的察觉和乙的知情写在同一键上。知情不等于接触道具，不能因前次使用或本次得知而增列实物。保留明确的持有与交接，未知的获知过程不补写。'
}

// Event identifiers are opaque. Group only the state paths already granted.
export function stateIndexGuide(paths,events){
  const indices=new Set()
  for(const [root,i,part] of paths){
    if(root==='visual_events' && /^\d+$/u.test(i) && ['preconditions','end_state','required_props'].includes(part)
      && typeof events[i]?.source_quote==='string')indices.add(Number(i))
  }
  if(indices.size<3)return []
  return [...indices].sort((a,b)=>a-b).map(i=>[i,events[i].event_id,events[i].source_quote])
}
