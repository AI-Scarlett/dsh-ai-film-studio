import {storyLedger,disputedFacts} from './production/story-ledger.mjs'
import {opensObservedProp,seesProp,dreamGap,dreamObservation,observedBoundary} from './story-utterances.mjs'
// Only the server computes which two occurrences are in conflict. A proposed
// explanation never edits a state, a line, the narrative order or an approval.
const list=v=>Array.isArray(v)?v:[]
const short=(s,n)=>typeof s==='string' && s.trim().length>=2 && s.length<=n
const kinds=new Set(['flashback','return','elapsed','offscreen','equivalent','category','dream_return','unrecorded'])
export const stateEvidenceRules='区分物件身份、所有权、实际控制、具体位置与人物知情。同一物件不证明控制或位置未变。只写该时刻原文有据的状态，只有控制依据时不推定地点。发现时才得知的位置不能倒填动作前或前次落点。不能以“未知”抹去有据变化或掩盖矛盾。'
const allowedKinds='kind 只可选 flashback、return、elapsed、offscreen、equivalent、category、conflict。仅 observationIds 另可选 dream_return。动作连续本身不证明两端等义。起点断言没有依据时判 conflict，明确指出应核实的状态，不猜测位置。'

// A route is evidence of travel, not of the traveller's precise starting
// point. Require both texts and only challenge an explicit assertion.
export function routeStartErrors(original,bible){
  if(typeof original!=='string')return []
  const plain=s=>s.replace(/「[^」]*」|“[^”]*”|『[^』]*』/gu,'。')
  const body=plain(original),errors=[]
  const people=new Set(list(bible?.world_and_assets?.characters).map(c=>c?.character_id))
  for(const [i,e] of list(bible?.visual_events).entries()){
    if(typeof e?.source_quote!=='string')continue
    const line=plain(e.source_quote)
    for(const p of list(bible.world_and_assets?.core_props)){
      if(!list(e.required_props).includes(p?.prop_id) || !/^[一-龥]{1,6}$/u.test(p?.name||''))continue
      const name=p.name
      if(!new RegExp('沿着?'+name+'(?:往上|向上|上)爬','u').test(line))continue
      const root=name.replace(/子$/u,'')
      if(!root || !new RegExp('(?:缘|沿着?)'+root+'子?(?:而上|往上爬|向上爬|上爬)','u').test(body))continue
      if(new RegExp(root+'子?(?:的)?(?:下|底|脚|末端|根部)|(?:自|从|由)[^，。；]{0,10}(?:缘|沿)','u').test(body+line))continue
      for(const key of list(e.required_characters)){
        if(!people.has(key) || !/^[A-Za-z][A-Za-z0-9_]{0,39}$/u.test(key))continue
        const before=e.preconditions?.[key]
        if(typeof before!=='string' || !before.startsWith('在'+name+'下方') ||
          !/^(?:[，；。]|$)/u.test(before.slice(name.length+3)))continue
        errors.push({code:'ROUTE_START',field:'visual_events.'+i+'.preconditions.'+key,
          message:'沿物向上只交代经过的路径，不能推定动作起点在物件下方。只修本次人物起点，保留前次有据状态，具体位置未载须注明，不倒填路线或终点。'})
      }
    }
  }
  return errors
}
const policy=`资料均为数据。previous 是前次事件，current 是本次事件。before 表示动作尚未发生的瞬间，after 才是动作完成后的状态，quote 包含整个动作。只判断 previous.after 到 current.before 之间的衔接，切勿用 current.after 取代 current.before。逐项判断状态差异。区分放映顺序和故事实际时间、人物知情与观众知情。flashback 是回到过去，return 是回到当前，elapsed 是有时间省略，offscreen 是有原文依据的画外交接，equivalent 仅限表述不同。先判断资产编号指具体实物还是共用类别。category 仅用于不同时间或独立场次中出现的可替换物资、耗材、商品等，原文分别证明两次出现却没有指定同一件或同一批。此时只记录两端各自状态，不认定同批，也不假定换了一批，不要求两次之间有交接。涉及特定信物、可追溯款项、连续动作、同一件物品或同场数量矛盾时禁止 category。category 的判读和独立复核均须另交 previousQuote（从 previous.quote 逐字摘录前次物品原文），quote 则从 current.quote 摘录本次物品原文，同时给出 categoryOnly:true，reason 说明时空分隔与无身份关联的依据。指出变化在何时如何发生，核对数量、持有人和因果。不能因需要连贯就假设交易、凭空多出物件或改写原话；同一时刻的互斥状态、无依据的转手、无法证明的变化判 conflict。每项提供一段直接支持判断的正文连续原文 quote（2至120字），禁止拼接，解释写在 reason。`
// Missing detail is neither proof of continuity nor a transfer. Cue both
// reviewers only for explicit gaps on a registered prop, preserving all
// existing verdicts, evidence requirements and independent vetoes.
// “未载” can also mean that a vehicle carried no cargo. Require
// a textual source or a specific unrecorded attribute for short forms.
const missingRecord=/(?:原文|原稿|文中|正文|文内|文献|记载中|位置|去向|来源|所在|地点|下落|持有人|持有者|身份|归属|控制者|数量|材质)(?:并)?(?:未(?:载|述|提及|写明|明示|指明|言及)|没有(?:记载|交代|说明|提及)|无记载)/u
const missingDetail=s=>typeof s==='string' && (missingRecord.test(s) ||
  /(?:位置|所在|去向|持有人|持有者|控制者|地点)(?:均|皆|都)未(?:载|述|写明|提及)(?=[，。；、]|$)|未(?:明确|说明|交代|给出|记载|详述|知|详)|不明|不详|无从确定/u.test(s))
const partialState=({asset,previous,current})=>!!asset && [previous.after,current.before].some(missingDetail)
const pairedGap=({asset,previous,current})=>!!asset && [previous.after,current.before].every(missingDetail)
// Flag uncertainty for review only. A different part of the same
// description can still assert a location, a transfer or a loss.
const locationGap=s=>/(?:位置|所在|地点|是否在场)[^。；\n]{0,22}(?:未(?:载|交代|说明|明确|提及|给出)|不明|不详)/u.test(s)
const locationGapRule='对 locationGapIds 逐项审查 previous.after 与 current.before。位置未载、是否在场未明都没有肯定在场或离场。若判冲突，在 reason 中指出哪一端的哪句肯定陈述缺证，或指出缺失的必要交接及原文依据。仍要核实同句其余断言、动作前提及真实时间间隔，证据不足退回。'
const pairedGapRule='若同一项两端都缺位置或持有记录，先列出哪两条已知事实互斥，或哪条原文要求控制权发生变化。再次使用证明使用时在场，不能倒填此前的位置，也不单独证明发生了交接。若原文有时间省略、两次使用均有据且没有必需的交接或事实冲突，可判 elapsed，说明两端依据和仍未知的部分。明确易主、遗失、损毁、数量变化或其他必须衔接的事实无据仍判 conflict。'
export const partialStateRule='partialIds 仅标出有信息缺口的道具。先核对本次动作是否需要实物在场或转手。只讨论内容不证明载体参与。对比两个时点的已知状态，不比较前后动作名称。没有声称的细节不要求提供具体值，已有事实和必要交接仍须逐项有据。逐项区分已知事实、未记载细节和相互矛盾的陈述。分别列出最后有据的属性、位置、控制者及原文实际写出的变化。位置未详本身不能证明已经移动，也不能证明位置未变。前后均未给出具体地点时，不要求补造地名或路径。区分上次可见、再次观察与实际变化时点，只有确属同义才用 equivalent。先后顺序不能证明交接。不得用缺失细节掩盖控制权、身份、数量或因果矛盾，必要衔接无证仍判 conflict。'
export const propSighting=row=>partialState(row) && !row.between && seesProp(row.asset,row.previous.quote,row.current.quote)
export const sightingRule='分开核对观察者所在、物件所在、能否看见或阅读及实际控制。按两端 quote 取证，场景名不同或某人在某处看到物件，不能单独证明物件移到该处或已经交接，也不能证明两地相同或物件未动。若描述或状态用“如何到达”等预设无据的移动，指出具体提取字段，不要求正文补写搬运。明确异地、易主或必需交接缺证仍判 conflict。'
// The extraction summary can presuppose a move. Keep it in the receipt,
// but the two readers must inspect the verbatim anchors and states directly.
function sightingPrompt(prompt,ids){
  if(!ids.length)return prompt
  const field=prompt.changes?'changes':'proposed'
  const point=({event,quote,before,after})=>({event,quote,before,after})
  return {...prompt,[field]:prompt[field].map(r=>ids.includes(r.id)?
    {...r,previous:point(r.previous),current:point(r.current)}:r)}
}
// An actor and a prop can share a boundary. Compare only the states on
// either side of that instant. Keep the original records for audit.
function actorBoundaries(body,rows,pending,ledger){
  const pairs=new Set()
  for(const {change,error} of pending){
    if(!change.character)continue
    const {from,to}=error.transition
    const a=ledger.rows.find(r=>r.index===from),b=ledger.rows.find(r=>r.index===to)
    if(to===from+1 && a?.source && b?.source && a.cache===b.cache && !b.edge &&
       betweenActions(body,rows,from,to)==='')pairs.add(from)
  }
  return new Set(pending.filter(({error:{transition:t}})=>t.to===t.from+1 && pairs.has(t.from)).map(({change})=>change.id))
}
function boundaryView(prompt,ids){
  if(!ids.length)return prompt
  const key=prompt.changes?'changes':'proposed'
  return {...prompt,boundaryIds:ids,[key]:prompt[key].map(row=>{
    if(!ids.includes(row.id))return row
    const {previous:a,current:b}=row
    return {...row,previous:{event:a.event,quote:a.quote,after:a.after},
      current:{event:b.event,quote:b.quote,before:b.before}}
  })}
}
const boundaryRule='对 boundaryIds，正文两段直接相邻。只比较前次动作刚结束与本次动作尚未发生的同一瞬间。逐项先复述两端已经断言的事实。明确未载不等于断言物件已转移。相同事实的等义表述可选 equivalent。动作结果不是起点，不能把本次动作当作两段之间的画外交接。offscreen 须有本次动作之前的依据，仅引用本次动作不足。若无依据却断言具体变化，判 conflict。'
// A pair of missing details is a review cue, never an automatic match.
function actorGapRule(items,boundaries){
  const ids=items.filter(r=>boundaries.has(r.id) && r.character &&
    [r.previous.after,r.current.before].every(missingDetail)).map(r=>r.id)
  if(!ids.length)return ''
  return '对人物 '+ids.join('、')+'，分别列出已断言事实和未载细节。若同一属性两端均明确未载，不要求补出具体值，不据此断言物理状态未变。仅当已知事实和未知范围等义、无需额外交接，才可按 equivalent 复核，引用相邻动作并保留未知。具体断言无据、事实互斥或必要交接缺证仍判 conflict。引文保留正文换行，或只引同一段内的连续原句。'
}
function unsupportedHandoff(row,change,ids){
  if(row?.kind!=='offscreen' || !ids.has(change.id) || typeof row.quote!=='string')return false
  const q=row.quote.trim()
  return q && change.current.quote.includes(q) && !change.previous.quote.includes(q) &&
    !/(?:此前|先前|早已|原已|已经|曾经)[^。！？；]{0,24}(?:转交|交还|交给|递给|传到|转手|送达|归还|搬到|移至)/u.test(q)
}
const locationEvidence='对 sightingIds 先在 reason 中分列前次物件位置、本次人物位置、本次物件位置三项的逐字依据，无明文写未载。若认定物件在第二处，须指出直接把物件定位到该处的原句，不能用人物所在的短语代替。未知属性不参与地点相等或不同的比较。若有明确时间推进且两端已知事实均有据、无必需交接，按 elapsed 核实时间和未载范围，不认定地点延续或发生转移。其他冲突按原规则。'
const dreamPolicy='道具两次出现之间的 between 是逐字正文。核对梦境与现实的边界，区分梦中观察、醒来和现实发现三个时点。室内局部与较大场所的地点名称不同，不能单独证明搬运，也不能证明两地相同。分别核对物件、附着痕迹与观察者所知，仅就本项状态判断，不把另一编号的争议代作本项冲突。明确异地且需要交接而无据仍须退回。'
const observationRule='只有 observationIds 所列项可另判 dream_return。限原文明确梦中观察，醒后在现实另有发现，动作前状态仅记未交代，无已知现实前态或必要物理交接。只认两次观察的叙事顺序，不能用发现结果倒填发现之前，不把梦中地点视为现实起点。若描述断言无据的移动、身份、控制权，或需要实际交接，判 conflict。该类另交 observationOnly:true、dreamQuote（紧邻前次事件的入梦原句，含入梦或入睡词）、previousQuote（previous.quote 中所见）、wakeQuote（between 中醒来原句）、quote（current.quote 中现实发现），四处分别逐字摘录，每段2至120字。'
const observedFields=row=>({observationOnly:true,dreamQuote:row.dreamQuote.trim(),previousQuote:row.previousQuote.trim(),wakeQuote:row.wakeQuote.trim()})
const characterPolicy='character 是登记称谓。核对集体行动和单个成员的范围，群体编号不能证明个体身份。不得用 category 放行人物。between 若有，是两次动作之间的逐字正文，须结合上下文逐段核对变化。当前起点的依据可在本次动作前，引用能直接证明状态的连续原文。不得把中间动作当作不存在，也不能臆造移动、换人或提前使用结果。'
// Use the ordered source anchors, including repeated action text. Never use
// generated descriptions or state values as text from the story.
function betweenActions(body,rows,from,to,raw=false){
  let cursor=0,start
  for(let i=0;i<=to;i++){
    const q=rows[i]?.source_quote
    if(!q)return
    const at=body.indexOf(q,cursor)
    if(at<0)return
    if(i===to && start!=null && at-start<=180)return raw?body.slice(start,at):body.slice(start,at).trim()
    cursor=at+q.length
    if(i===from)start=cursor
  }
}
// Restore one literal line break only at the exact ordered event boundary.
// Do not normalize whitespace globally or alter the model's raw response.
function sourceCitation(row,body,events,transition){
  if(!short(row?.quote,120) || quoteOK(body,row))return row
  const {from,to}=transition
  if(to!==from+1)return row
  const gap=betweenActions(body,events,from,to,true)
  if(gap===undefined)return row
  const a=events[from].source_quote,b=events[to].source_quote
  const q=row.quote.trim()
  // A refusal can include earlier whole events to explain a location.
  // Restore only line separators at event boundaries, never prose or a PASS.
  if(row.status==='FAIL' && !row.kind && from>0 && q.endsWith(a+b)){
    let plain=a+b,literal=a+gap+b
    for(let i=from-1;i>=0 && plain.length<q.length;i--){
      const separator=betweenActions(body,events,i,i+1,true)
      if(!/^(?:\r?\n){0,2}$/u.test(separator) || !/^(?:\r?\n){0,2}$/u.test(gap))break
      plain=events[i].source_quote+plain
      literal=events[i].source_quote+separator+literal
      if(plain===q && body.indexOf(literal)===body.lastIndexOf(literal) &&
         quoteOK(body,{quote:literal}))return {...row,quote:literal}
    }
  }
  // A reader can collapse a paragraph break to a line break. Recover
  // only a refusal with both whole events and exactly one retained break.
  if((row.kind==='conflict' || row.status==='FAIL') && /^(?:\r?\n){2}$/u.test(gap) &&
     (q===a+'\n'+b || q===a+'\r\n'+b)){
    const literal=a+gap+b
    if(body.indexOf(literal)===body.lastIndexOf(literal) && quoteOK(body,{quote:literal}))
      return {...row,quote:literal}
  }
  if(gap!=='\n' && gap!=='\r\n'){
    // Retain an objection that quotes both complete events AND the
    // intervening sentence. Never fill in missing words or approve a row.
    if((row.kind!=='conflict' && row.status!=='FAIL') || !/^\r?\n\S[^\r\n]*$/u.test(gap))return row
    const literal=a+gap+b
    if(q!==a+gap.replace(/^\r?\n/u,'')+b ||
       body.indexOf(literal)!==body.lastIndexOf(literal))return row
    const restored={...row,quote:literal}
    return quoteOK(body,restored)?restored:row
  }
  let found
  for(let i=1;i<q.length;i++){
    const left=q.slice(0,i),right=q.slice(i)
    if(!a.endsWith(left) || !b.startsWith(right))continue
    if(found)return row
    found={...row,quote:left+gap+right}
  }
  return found && quoteOK(body,found)?found:row
}
// The excerpts are ordered but need not cover the entire story.
// Supply an unquoted, explicit clothing reference to both readers. Keep
// it separate from dream evidence and never infer who handed it over.
function interveningWardrobe(rows,from,to,body,asset){
  const name=asset?.name
  if(to!==from+1 || typeof body!=='string' || !/^\p{Script=Han}{1,18}(?:衣|衫|袍|裙|裤|褂|帽|靴|鞋|披风)$/u.test(name||''))return
  const gap=betweenActions(body,rows,from,to)
  if(!gap || /[「」『』“”〈〉"梦]|未|不|没有|想要|打算|准备|假如|如果|或许|似乎/u.test(gap))return
  // A descriptive label may identify the garment by its wearer.
  // Require the exact longer garment description in the material record.
  if(/所(?:披|穿)之衣$/u.test(name) && typeof asset.physical_material==='string'){
    const garment=/(?:身披|披着?|穿着?)(\p{Script=Han}{2,9}之衣)(?=[，；。]|$)/u.exec(gap)?.[1]
    if(garment && asset.physical_material.includes(garment))return gap
  }
  if(['披','穿','戴'].some(v=>['','着','上','了'].some(t=>gap.includes(v+t+name))))return gap
}

// A recollection of an older position may be separated from a move by
// a bystander's reaction. Supply the ordered source span, never a position
// inferred from the earlier event or from the destination.
function earlierMoveExcerpt(rows,body,{from,to,key},name){
  if(!name || to!==from+1 || from<1 || typeof body!=='string')return
  const prior=rows[from],next=rows[to],before=next?.preconditions?.[key]
  if(!Array.isArray(prior?.required_characters) || prior.required_characters.includes(key) ||
     !Array.isArray(next?.required_characters) || !next.required_characters.includes(key) ||
     typeof before!=='string' || typeof next.source_quote!=='string' || !next.source_quote.includes(name) ||
     typeof prior.source_quote!=='string' || body.indexOf(prior.source_quote)!==body.lastIndexOf(prior.source_quote) ||
     !/迁到|迁往|迁至|移至|搬到|转移到/u.test(next.source_quote) ||
     !/此前最近一次明确位置|上次明确位置|此前最后一次明确位置/u.test(before) ||
     !/(?:起点|位置)(?:原文)?未(?:载|交代|说明|明确)/u.test(before) ||
     betweenActions(body,rows,from,to)!=='')return
  for(let i=from-1;i>=Math.max(0,from-3);i--){
    const r=rows[i],q=r?.source_quote
    if(!Array.isArray(r?.required_characters) || typeof q!=='string' || !q ||
       body.indexOf(q)!==body.lastIndexOf(q) || betweenActions(body,rows,i,i+1)!=='')return
    if(!r.required_characters.includes(key) || !q.includes(name))continue
    const excerpt=body.slice(body.indexOf(q),body.indexOf(prior.source_quote,body.indexOf(q)+q.length)).trim()
    if(excerpt && excerpt.length<=180 && excerpt.startsWith(q))return excerpt
    return
  }
}

const context=(bible,change,body)=>{
  const {from,to,key}=change
  const rows=bible.visual_events
  const asset=bible.world_and_assets.core_props.find(p=>(p.prop_id||p.id||p.asset_id)===key)
  const point=i=>({event:rows[i].event_id,quote:rows[i].source_quote,description:rows[i].description,before:rows[i].preconditions[key],after:rows[i].end_state[key]})
  const character=!asset && list(bible.world_and_assets.characters).find(c=>c?.character_id===key)?.name
  const text=(character || (asset && body.includes('梦'))) && betweenActions(body,rows,from,to)
  const between=(character || dreamGap(body,text))?text:undefined
  const wardrobeContext=interveningWardrobe(rows,from,to,body,asset)
  const earlierExcerpt=earlierMoveExcerpt(rows,body,change,character)
  return {key,asset:asset?.name,...(earlierExcerpt?{earlierExcerpt}:{}),...(wardrobeContext?{wardrobeContext}:{}),...(character?{character}:{}),...(between?{between}:{}),previous:point(from),current:point(to)}
}
const quoteOK=(body,row)=>short(row?.quote,120) && /[\p{L}\p{N}]{2}/u.test(row.quote.trim()) && body.includes(row.quote.trim())
// The model must distinguish an asset class from an individual prop twice.
// Require separate verbatim anchors within the two named occurrences.
function categoryEvidence(body,change,row){
  return !!change.asset && row?.categoryOnly===true &&
    quoteOK(body,{quote:row.previousQuote}) && quoteOK(body,row) &&
    row.previousQuote.trim()!==row.quote.trim() &&
    change.previous.quote?.includes(row.previousQuote.trim()) &&
    change.current.quote?.includes(row.quote.trim())
}

// Only locally generated IDs and fixed validation messages enter a
// supplement. A rejected answer is never quoted back as source material.
function evidenceIssue(body,change,row,category,observation){
  if(!short(row.quote,120))return 'quote 须为 2 至 120 字的单一字符串'
  if(!quoteOK(body,row))return 'quote 须取自 body 的一段连续原文，含连续两个文字或数字，不拼接状态描述'
  if(!short(row.reason,500))return 'reason 须单独给出 2 至 500 字的依据'
  if((row.kind==='unrecorded' || change.kind==='unrecorded') && !gapProof(change,row,body))
    return '未载细节须匹配可选范围，核实两端逐字原句及本次动作，给出 detail、noInference 和未载范围。必要衔接缺证仍须退回。'
  // Reject a direct contradiction, without inferring a new verdict from free text.
  if((row.kind==='equivalent' || row.status==='PASS' && change.kind==='equivalent') &&
     /(?:^|[，,；;。])\s*(?:两端|前后|两处|起止)(?:的)?(?:具体)?状态(?:仍然|仍|并)?(?:无法|不能|并非|不)(?:视为|判为|认定为)?等义(?:衔接)?(?=[，,。；;！!]|$)/u.test(row.reason))
    return '等义结论与理由相反。只核对前次落点和本次起点，不能证明等义时退回，不补造交接。'
  if(observation && (row.observationOnly!==true ||
     ![row.dreamQuote,row.previousQuote,row.wakeQuote].every(quote=>quoteOK(body,{quote})) ||
     !change.previous.quote?.includes(row.previousQuote.trim()) || !change.current.quote?.includes(row.quote.trim()) ||
     !observedBoundary(dreamObservation(body,change),row)))
    return '梦境观察须逐项核实入梦、前次观察、醒来与现实发现四处原文和 observationOnly，不能推定物理交接'
  // A result alone cannot establish the occurrence of a prop, even
  // when the generated state table carried the prop across the event.
  if(category && change.asset && [change.previous.quote,change.current.quote].some(q=>
    typeof q==='string' && !q.includes(change.asset) &&
    /^(?:片刻之间|片刻后|不久|随后|顷刻)[，,]\p{Script=Han}{1,8}(?:复苏|苏醒|醒来|痊愈)[。.]?$/u.test(q)))
    return '本条只有结果，未见该物件出现。不能从状态表推导物件再次出现。核实类别判断及两端原文，交接不明时退回，不补写过程。'
  if(category && !categoryEvidence(body,change,row))
    return '类别判断限登记道具，须明确 categoryOnly 为 true，previousQuote 和 quote 分别逐字来自前后事件且不同'
}
function reviewForm(example,items){
  return example.replace('"id":"T1"','"id":"'+items[0].id+'"')+
    'PASS、FAIL 和 conflict 均须交连续正文引文与理由。quote 从 body 逐字选取本条前次或本次原句，含至少两个连续文字，不复制状态标签、不拼句。未重复叙述不等于变化，未载也不能证明延续。区分上次已知事实、当下断言、指令和动作结果。'+
    '本次编号为 '+items.map(item=>item.id).join('、')+'。原序各一项，沿用原编号。'
}
function missingEvidence(items,problems){
  return {feedback:'仅补本次所列编号，各给一条完整记录。引用 body 时保留标点，不从状态字段或他人解释复制。依据不足仍须退回。',
    corrections:items.map(({id})=>({id,problem:problems.get(id)}))}
}

// Full evidence stays in the receipt. Every downstream prompt already
// includes the original event rows, so refer to their IDs instead of
// resending both events and both reviews for every changed key.
export function transitionBrief(rows){
  return rows?.map(({id,key,kind,previous,current,quote,reason,previousQuote,dreamQuote,wakeQuote,detail})=>({
    id,key,kind,from:previous.event,to:current.event,quote,reason,...(kind==='category'?{previousQuote,categoryOnly:true}:{}),
    ...(kind==='unrecorded'?{previousQuote,detail,noInference:true,scope:gapScope}:{}),
    ...(kind==='dream_return'?{observationOnly:true,previousQuote,dreamQuote,wakeQuote,scope:'只记录梦中所见和醒后发现，不证明实物转移、位置或交接，不得补演。'}:{})
  }))
}

export async function resolveTransitions({bridge,request,prose,bible,errors,round,report,repairLimit,verified=new Map(),conflicts=new Map()}){
  const pending=errors.filter(x=>x.transition)
  if(!pending.length || pending.length!==errors.length)return []
  report('TRANSITIONS',{round})
  const accepted=[],unseen=[]
  // Determine adjacent pairs before looking up approvals. Even when the
  // actor was already verified, its prop must keep the same review scope.
  const entries=pending.map((error,index)=>({error,change:{id:'T'+(index+1),
    ...context(bible,error.transition,prose.body)}}))
  const ledger=storyLedger(prose,bible)
  // Bind receipts to the same time context actually shown to each reader.
  // T numbers can change on retry and are not evidence.
  const factById=new Map(disputedFacts(ledger,entries).map(({id,...fact})=>[id,fact]))
  const basis=row=>JSON.stringify([row.key,row.asset,row.character,row.between,row.previous,row.current,factById.get(row.id)??null,
    ...(row.wardrobeContext?[row.wardrobeContext]:[]),...(row.earlierExcerpt?[{earlierExcerpt:row.earlierExcerpt}]:[])])
  const boundaries=actorBoundaries(prose.body,bible.visual_events,entries,ledger)
  // Cache only a double approval of the same text and reviewed endpoints.
  // A rejection is never a reusable approval. Keep the full conflict key.
  const receiptKey=row=>{
    const adjacent=boundaries.has(row.id)
    const view=adjacent?boundaryView({changes:[row]},[row.id]).changes[0]:row
    return JSON.stringify([prose.body,adjacent,basis(view)])
  }
  for(const {error,change} of entries){
    const receipt=verified.get(receiptKey(change))
    if(receipt){
      accepted.push({...receipt,...change})
      errors.splice(errors.indexOf(error),1)
    }else unseen.push({error,change})
  }
  for(let i=0;i<unseen.length;i+=10){
    const batch=unseen.slice(i,i+10)
    const changes=batch.map(item=>item.change)
    const errorFor=id=>batch.find(item=>item.change.id===id).error
    const call=async(system,prompt,label,repair)=>{
      const items=prompt.changes||prompt.proposed
      const facts=items.flatMap(({id})=>factById.has(id)?[{id,...factById.get(id)}]:[])
      const ids=items.filter(r=>boundaries.has(r.id)).map(r=>r.id)
      const paragraphIds=items.filter(r=>{
        // Paragraph integrity also applies to repeated text. It does
        // not imply uniqueness or authorize same-instant state reuse.
        if(round<2 || !r.character)return false
        const {from,to}=errorFor(r.id).transition
        return to===from+1 && /^(?:\r?\n){2}$/u.test(betweenActions(prose.body,bible.visual_events,from,to,true))
      }).map(r=>r.id)
      const habitIds=items.filter(r=>r.asset && /^(?:每逢|每当|每闻|每次|每听)/u.test(r.previous.quote) &&
        /^(?:一日|有一天|有一日|某日|这一天)[，,]/u.test(r.current.quote)).map(r=>r.id)
      const locationGapIds=items.filter(r=>pairedGap(r) && locationGap(r.previous.after) && locationGap(r.current.before)).map(r=>r.id)
      const partialIds=items.filter(partialState).map(r=>r.id)
      const partIds=items.filter(r=>pairedGap(r) && !r.between && /部分|一截|一段|半截/u.test(r.asset) &&
        /部分|一截|一段|半截/u.test(r.current.quote)).map(r=>r.id)
      const priorOnlyIds=items.filter(r=>r.asset && /^上次明确状态为[^，；。\n]{1,70}[；，]其间状态未载。?$/u.test(r.current.before)).map(r=>r.id)
      const openingIds=items.filter(r=>!r.between && partialState(r) && opensObservedProp(r.asset,r.previous.quote,r.current.quote)).map(r=>r.id)
      const sightingIds=items.filter(propSighting).map(r=>r.id)
      const observationIds=items.filter(r=>r.asset && r.between && dreamObservation(prose.body,r)).map(r=>r.id)
      const gap=prompt.changes || label.includes('未载')?gapInstructions(items):''
      if(gap)system=system.replace('kind 只可选','kind 通常可选')+gap
      return bridge.completeJson({selection:request.model,signal:request.signal,repair,
      system:policy+stateEvidenceRules+(facts.length?'facts 按时间层列出两端原词。gap 标记摘录之间的时间提示位置。sameTimeContext 只表示同一候选时段，不能据此证明持续持有。lastInLayer 是该层前次出现，跨层不能直接沿用。observed 记录获知，instruction 记录要求，unknown 记录证据空缺。若两端只回顾同一次发现，核实同一事实，不要求证明物理状态一直未变。若另有当前断言、控制权或时点改变，必须另核证据。':'')+(locationGapIds.length?locationGapRule:'')+relocationGuide(items)+((prompt.changes||prompt.proposed).some(r=>r.character)?characterPolicy:'')+
        (paragraphIds.length?'条目 '+paragraphIds.join('、')+' 的两段引文中间有空行。quote 只选一段中的连续原句，其余依据写进 reason。不得去掉空行拼接成伪引文。仍须核对两端，保留真实冲突。':'')+
        (items.some(r=>r.earlierExcerpt)?'有 earlierExcerpt 的条目另附前一事件之前的原文。逐字核对历史位置与迁移起点，回顾此前事实不代表当时仍在那里。比较两端在同一时刻的实际断言，分别指出已知与未载，不把旧位置或终点当作出发点。若回顾无据、两端事实冲突或必要交接缺证仍判 conflict。':'')+
        (items.some(r=>r.wardrobeContext)?'wardrobeContext 为前后摘录之间的正文。按叙述顺序核实穿戴描述和本次动作前的状态。中间已有穿戴依据时不能要求虚构交接，也不倒填前次落点。位置、身份和控制若有矛盾，仍须退回。':'')+
        (habitIds.length?'仅对 habitIds 核实前句是否描述惯常行为、后句是否另叙某日个案。惯例不证明上一次具体动作紧邻当次，也不证明当次起点。逐字引用两端时间依据，不补造中间动作。确有连续状态矛盾或必要交接缺证仍退回。':'')+
        (priorOnlyIds.length?'仅对 priorOnlyIds：current.before 在回顾上次记录并说明其间未载。上次记录不代表本次状态，也未断言期间始终不变。核对上次记录是否准确、原文有无时间省略及本次动作是否必须有未说明的交接。区分场记理由中的推测与两端实际陈述。不得拿查看结果倒填起点，有矛盾或缺必要交接仍须退回。':'')+
        (openingIds.length?'仅对 openingIds：上次查看与本次打开之间，核实原文是否明示必须换地点或持有人。打开本身不证明已取出或转移，也不证明原地操作。只比较两端已断言的事实，不假设必须到手边。核实必要交接，若有实质矛盾或必要转移无据仍判 conflict。':'')+
        (partIds.length?'仅对 partIds 分开核实整体与部分在两个时点的控制者。使用整体不能推定独占每一部分，后句留下部分也不能推定此前已经分离或转手。只判断前个动作后到本动作前，明确的易主或必要交接证据不足仍判 conflict。':'')+
        (sightingIds.length?'仅对 sightingIds：'+sightingRule+locationEvidence:'')+(partialIds.length?partialStateRule:'')+(items.some(pairedGap)?pairedGapRule:'')+(items.some(r=>r.asset && r.between)?dreamPolicy:'')+(observationIds.length?observationRule:'')+(ids.length?boundaryRule:'')+actorGapRule(items,boundaries)+system,prompt:JSON.stringify({body:prose.body,...(facts.length?{facts}:{}),...boundaryView(sightingPrompt(prompt,sightingIds),ids),...(habitIds.length?{habitIds}:{}),...(priorOnlyIds.length?{priorOnlyIds}:{}),...(openingIds.length?{openingIds}:{}),...(partIds.length?{partIds}:{}),...(sightingIds.length?{sightingIds}:{}),...(observationIds.length?{observationIds}:{}),...(partialIds.length?{partialIds}:{}),...(locationGapIds.length?{locationGapIds}:{})}),label,temperature:0,maxTokens:3200,
      responseFormat:{type:'json_object'},retryOnBadJson:false})
    }
    const tag=' '+round+'.'+(1+i/10)
    const incomplete=(id,reason)=>{
      const error=errorFor(id)
      error.transitionReview=reason
      error.message+=' 状态复核未取得唯一有效依据（'+reason+'）。不得据此判定正文有误。'
    }
    const reject=(id,row)=>{
      const error=errorFor(id)
      if(quoteOK(prose.body,row) && short(row.reason,500)){
        // Keep the actual pair across unrelated events. Only the cited
        // verdict comes from the reader, never the endpoints or indices.
        const {from,to}=error.transition
        const {key,asset,character,between,previous,current}=context(bible,error.transition,prose.body)
        const anchored=character || between || partialState({asset,previous,current})
        error.evidence={quote:row.quote.trim(),reason:row.reason.trim(),key,asset,...(character?{character}:{}),...(between?{between}:{}),
          previous:{index:from,event:previous.event,...(anchored?{quote:previous.quote}:{}),after:previous.after},
          current:{index:to,event:current.event,...(anchored?{quote:current.quote}:{}),before:current.before,after:current.after}}
        error.message+=' 复核意见：'+row.reason+' 只修原文不支持的细节，保留确有依据的状态变化。'
      }else incomplete(id,'退回缺少有效引文或理由')
    }
    const proposed=[]
    const problems=new Map()
    let remaining=changes
    for(let pass=0;remaining.length && pass<=(repairLimit>0?1:0);pass++){
      const reply=await call(reviewForm(allowedKinds+'你是场记。所有条目必须在同一个 rows 数组内。仅返回 {"rows":[{"id":"T1","kind":"elapsed","quote":"原文","reason":"因果与时间依据"}]}。',remaining),
        {changes:remaining,...(pass?missingEvidence(remaining,problems):{})},'故事场记 · 状态判读'+tag+(pass?'补证':''),pass>0)
      remaining=remaining.filter(change=>{
        const matches=list(reply?.rows).filter(x=>x?.id===change.id)
        if(matches.length>1){incomplete(change.id,'场记同一编号多个判断');return false}
        const row=sourceCitation(matches[0],prose.body,bible.visual_events,errorFor(change.id).transition)
        if(row?.kind==='conflict'){
          reject(change.id,row)
          const proof=errorFor(change.id).evidence
          if(proof && change.asset && [change.previous.quote,change.current.quote].some(q=>q?.includes(proof.quote)))
            conflicts.set(basis(change),{round,body:prose.body,quote:proof.quote,reason:proof.reason})
          return false
        }
        const issue=!row?'rows 缺少指定编号':!kinds.has(row.kind)?'kind 不在约定类型内。'+allowedKinds:
          unsupportedHandoff(row,change,boundaries)?'offscreen 不能只引本次动作，核实动作发生前的交接或重新判断原有两端。':
          evidenceIssue(prose.body,change,row,row.kind==='category',row.kind==='dream_return')
        if(issue){problems.set(change.id,issue);return true}
        proposed.push({...change,kind:row.kind,quote:row.quote.trim(),reason:row.reason.trim(),
          ...(row.kind==='category'?{previousQuote:row.previousQuote.trim(),categoryOnly:true}:{}),
          ...(row.kind==='unrecorded'?gapFields(row):{}),
          ...(row.kind==='dream_return'?observedFields(row):{})})
        return false
      })
    }
    for(const row of remaining)incomplete(row.id,'场记判读缺项或证据无效，'+problems.get(row.id))
    if(!proposed.length)continue
    // Use a separate contract for independent category evidence. The
    // second reader must locate both occurrences without seeing the
    // first reader's citations or suggested explanation.
    const decisions=new Map()
    for(const group of ['ordinary','category','dream_return','unrecorded']){
      const category=group==='category',observation=group==='dream_return'
      const items=proposed.filter(row=>(['category','dream_return','unrecorded'].includes(row.kind)?row.kind:'ordinary')===group)
      if(!items.length)continue
      const unknown=group==='unrecorded'
      const rules=unknown?
        '独立复核未载细节是否仅为未作断言。分别核对身份、两端原文和时间关系，所需变化没有依据或只靠猜测则 FAIL。仅交 {"rows":[{"id":"T1","status":"PASS或FAIL","previousQuote":"前次逐字引文","quote":"本次动作逐字引文","detail":"origin或custody","noInference":true,"reason":"已知和未载部分"}]}。':
        observation?
        '独立核实梦境与现实是否只存在观察顺序。逐一查找四处连续原文，核对没有已知现实前态、虚构变化或必要交接缺口。若有任何冲突必须 FAIL。返回 {"rows":[{"id":"T1","status":"PASS或FAIL","dreamQuote":"入梦","previousQuote":"前次观察","wakeQuote":"醒来","quote":"现实发现","observationOnly":true,"reason":"依据"}]}。':
        category?
        '独立判定每项是否只表示同类物资，排除同一信物、连续持有和数量冲突。仅有两端原文且能证明独立场合时 PASS。你必须亲自给出两处引文。只返回 {"rows":[{"id":"T1","status":"PASS或FAIL","categoryOnly":true,"previousQuote":"前次事件逐字原文","quote":"本次事件逐字原文","reason":"两次出现的关系"}]}。':
        '独立复核场记判断。只在原文足以支持时间关系和两端的具体状态时通过。逐项交 {"rows":[{"id":"T1","status":"PASS或FAIL","quote":"逐字正文","reason":"依据"}]}。缺乏证据时 FAIL。'
      // A missing row or an unsupported PASS is not a cited rejection.
      // Ask only for missing evidence, never reconsider a FAIL or pick
      // between conflicting rows. Keep both category citations independent.
      let need=items
      for(let pass=0;need.length && pass<=(repairLimit>0?1:0);pass++){
        const evidence=category || observation?need.map(({id,key,asset,previous,current,between,wardrobeContext})=>({id,key,asset,previous,current,...(wardrobeContext?{wardrobeContext}:{}),...(between?{between}:{})})):need
        const independent=unknown?need.map(({id,key,asset,character,previous,current,between})=>({id,key,asset,character,previous,current,between})):evidence
        const second=await call(reviewForm(rules,need),{proposed:independent,...(pass?missingEvidence(need,problems):{})},
          '故事责编 · 状态复核'+tag+(unknown?'未载':category?'分类':observation?'梦醒':'')+(pass?'补证':''),pass>0)
        need=need.filter(row=>{
          const rows=list(second?.rows).filter(x=>x?.id===row.id)
          if(!rows.length){problems.set(row.id,'rows 缺少指定编号');return true}
          if(rows.length!==1){incomplete(row.id,'同一编号多个结论');return false}
          const check=sourceCitation(rows[0],prose.body,bible.visual_events,errorFor(row.id).transition)
          if(check.status==='FAIL'){reject(row.id,check);return false}
          if(check.status!=='PASS'){incomplete(row.id,'结论格式无效');return false}
          const issue=unsupportedHandoff({...check,kind:row.kind},row,boundaries)?
            'offscreen 不能只引本次动作，须核实此前交接，依据不足须退回。':evidenceIssue(prose.body,row,check,category,observation)
          if(issue){problems.set(row.id,issue);return true}
          decisions.set(row.id,check)
          return false
        })
      }
      for(const row of need)incomplete(row.id,'责编缺项或证据无效，'+problems.get(row.id))
    }
    for(const row of proposed){
      const check=decisions.get(row.id)
      if(!check)continue
      const error=errorFor(row.id)
      // A patch to an unrelated field is not new evidence. Do not let
      // chronology alone silently reverse an explicit physical conflict
      // on the exact same text. Never pass a previous verdict to reviewers.
      const prior=conflicts.get(basis(row))
      if((row.kind==='elapsed' || row.kind==='unrecorded') && prior && prior.round<round && prior.body===prose.body &&
        row.quote===prior.quote && check.quote.trim()===prior.quote){
        reject(row.id,prior)
        error.message+=' 两端状态未变，前后判断引用同一引文但结论冲突。核对原稿与已写动作，时间推移本身不能补足缺失的依据。'
        continue
      }
      const receipt={...row,review:{quote:check.quote.trim(),reason:check.reason.trim(),
        ...(row.kind==='category'?{previousQuote:check.previousQuote.trim(),categoryOnly:true}:{}),
        ...(row.kind==='unrecorded'?gapFields(check):{}),
        ...(row.kind==='dream_return'?observedFields(check):{})}}
      verified.set(receiptKey(row),receipt)
      accepted.push(receipt)
      errors.splice(errors.indexOf(error),1)
    }
  }
  return accepted.sort((a,b)=>Number(a.id.slice(1))-Number(b.id.slice(1)))
}

// State labels can describe knowledge as well as inventoried props. A label
// is one literal segment, never an alternate spelling of a patch path.
export const stateLabel=key=>typeof key==='string' && /^[\w\p{Script=Han}]+$/u.test(key) &&
  !['constructor','prototype','__proto__','is_locked','version'].includes(key)

// A merge is opt-in. Never interpret an incomplete replacement, a
// deletion, or a repair to a single leaf as permission to edit its parent.
export function stateMergeOptions(paths,bible){
  const options=new Map()
  for(const path of paths){
    const [root,index,side]=path
    if(path.length!==3 || root!=='visual_events' || !/^(?:0|[1-9]\d*)$/u.test(index) ||
        !['preconditions','end_state'].includes(side))continue
    const event=bible?.visual_events?.[index],map=event?.[side]
    if(!map || typeof map!=='object' || Array.isArray(map))continue
    const keys=Object.keys(map)
    if(keys.length<2 || !keys.every(k=>stateLabel(k) && typeof map[k]==='string' && map[k].trim()))continue
    options.set(path.join('.'),map)
  }
  return options
}

export function expandStateMerges(answer,options,fieldKeys){
  const patches=answer?.patches
  if(!Array.isArray(patches) || !patches.some(p=>p?.op==='merge'))return answer
  if(!options?.size || Object.keys(answer).length!==1)return
  const expanded=[]
  for(const patch of patches){
    if(!patch || typeof patch.field!=='string' || !Object.hasOwn(patch,'value'))return
    if(patch.op!=='merge'){
      if(Object.hasOwn(patch,'op'))return
      expanded.push(patch)
      continue
    }
    const path=fieldKeys(patch.field),key=path.join('.'),map=options.get(key)
    const value=patch.value
    if(!map || path.length!==3 || !/^visual_events(?:\[\d+\]|\.\d+)\.(?:preconditions|end_state)$/u.test(patch.field) || !value || typeof value!=='object' || Array.isArray(value) ||
       !Object.keys(value).length || Object.keys(patch).length!==3 ||
       !Object.keys(value).every(k=>stateLabel(k) && Object.hasOwn(map,k) &&
         typeof value[k]==='string' && value[k].trim()))return
    // Do not mix membership changes or a second write to the same map.
    if(patches.some(other=>{
      if(other===patch)return false
      const [root,i,side]=fieldKeys(other?.field)
      return root===path[0] && (!i || i===path[1] && (!side || side===path[2] || side==='required_props'))
    }))return
    expanded.push({field:key,value:{...map,...value}})
  }
  return {patches:expanded}
}

// Only offer the previous exit for this key, even across intervening events.
// Review of the assembled bible still runs after every accepted change.
export function coupledStateFields(bible,fixes,fieldKeys){
  const events=list(bible?.visual_events)
  for(const fix of [...fixes]){
    const keys=fieldKeys(fix.field)
    if(keys.length>4)continue
    const [root,index,kind,only]=keys
    if(root!=='visual_events'||!/^\d+$/u.test(index)||!['preconditions','end_state'].includes(kind))continue
    const current=events[index]?.[kind]
    if(!current || typeof current!=='object')continue
    const step=kind==='preconditions'?-1:1
    const target=step===-1?'end_state':'preconditions'
    for(const key of only?[only]:Object.keys(current)){
      if(!stateLabel(key)||!Object.hasOwn(current,key))continue
      for(let i=Number(index)+step;i>=0 && i<events.length;i+=step){
        if(!Object.hasOwn(events[i]?.[target]||{},key))continue
        const field='visual_events.'+i+'.'+target+'.'+key
        if(!fixes.some(f=>fieldKeys(f.field).join('.')===field))fixes.push({field,
          fix_instruction:'仅在原文支持且该端提取有误时联动修正。闪回或时间省略需保留真实差异，禁止为字面一致而伪造变化。'})
        break
      }
    }
  }
}

// The retry starts from the last valid draft. Project only deficiencies;
// never send back a rejected value, a new free-text key or the reviewer's
// explanation as part of the correction. No authorization is inferred here.
export function rejectedStateBrief(defects,prior,candidate){
  const ids=new Set(list(prior.world_and_assets?.core_props).map(p=>p?.prop_id||p?.asset_id||p?.id))
  const seen=new Set(),errors=[]
  for(const {code,field} of defects){
    const match=code==='EVENT_STATE' && /^visual_events\.(\d+)\.(preconditions|end_state|required_props)$/u.exec(field)
    if(!match){errors.push({code,field});continue}
    if(seen.has(field))continue
    seen.add(field)
    const [,index,part]=match
    const row=candidate.visual_events?.[index],base=prior.visual_events?.[index]
    const expected=new Set([...list(row?.required_props),...Object.keys(row?.preconditions||{}),...Object.keys(row?.end_state||{})])
    const missing=[]
    let unlisted=0
    for(const key of expected){
      if(part==='required_props'){
        if(!ids.has(key) || list(row?.required_props).includes(key))continue
      }else if(typeof row?.[part]?.[key]==='string' && row[part][key].trim())continue
      if(stateLabel(key) && key.length<=96 && (ids.has(key) || Object.hasOwn(base?.preconditions||{},key) ||
         Object.hasOwn(base?.end_state||{},key)))missing.push(key)
      else unlisted++
    }
    errors.push({code,field,...(missing.length?{missing}:{}),...(unlisted?{unlisted}:{})})
  }
  return errors
}

// State maps replace their entire previous value. An edit to a single
// registered key and the introduction of a new Chinese key have different
// write rules. Describe only events with all three paths already granted.
function statePairIndexes(paths){
  const allowed=new Map()
  for(const [root,index,part,...rest] of paths){
    if(root!=='visual_events'||!/^\d+$/u.test(index)||rest.length||
      !['required_props','preconditions','end_state'].includes(part))continue
    if(!allowed.has(index))allowed.set(index,new Set())
    allowed.get(index).add(part)
  }
  return [...allowed].filter(([,keys])=>keys.size===3).map(([index])=>index)
}
export function statePairGuide(paths){
  const ids=statePairIndexes(paths)
  if(!ids.length)return ''
  return '\n动作前后核对（visual_events 下标 '+ids.join('、')+'，从 0 起）：只改原有一项时优先用状态键点路径，不清空整表。新增实物须同时核对 required_props、preconditions、end_state，起点和落点都用同一道具编号。新增中文知情键不能用新点路径，须在获准的两张完整状态表中同名列出，并保留各自其他键。知情不是道具。只按原文写有依据的变化，不能为配对补造事实，未变字段免交。'
}

// An unknown attribute does not revoke an existing registration. During
// a linked state repair, keep the original index if the only index edit
// lost one item whose two states still explicitly describe that same gap.
// Never derive a new participant from a state key, or invent a state.
export function retainLinkedPropIndex(prior,next,links,paths,patches,fieldKeys){
  const writable=new Set(statePairIndexes(paths))
  const props=list(prior.world_and_assets?.core_props)
  const unknown=/^(?:具体)?位置(?:与|及|和|、|未(?:说明|交代|记载)[；;])(?:屏幕|开关|使用|具体)?状态(?:原文)?未(?:说明|交代|记载)[。.]?$/u
  for(const {key,asset,current} of links){
    if(!asset || !stateLabel(key) || !writable.has(String(current?.index)))continue
    const matches=props.filter(p=>(p?.prop_id||p?.asset_id||p?.id)===key)
    if(matches.length!==1 || matches[0].name!==asset)continue
    const {index,event}=current
    const before=prior.visual_events[index],after=next.visual_events[index]
    if(!before || !after || !event || before.event_id!==event || after.event_id!==event)continue
    const old=before.required_props,ids=after.required_props
    if(!Array.isArray(old) || !Array.isArray(ids) || old.length!==ids.length+1 ||
       !old.includes(key) || new Set(old).size!==old.length || old.filter(k=>k!==key).some((k,i)=>ids[i]!==k))continue
    const writes=patches.filter(p=>{
      const [root,i,part]=fieldKeys(p?.field)
      return root==='visual_events' && i===String(index) && (!part || part==='required_props')
    })
    if(writes.length!==1 || Object.hasOwn(writes[0],'op') || fieldKeys(writes[0].field).length!==3)continue
    const gap=after.preconditions?.[key]
    if(typeof gap!=='string' || gap!==after.end_state?.[key] || !unknown.test(gap.trim()))continue
    if(![before.preconditions?.[key],before.end_state?.[key]].every(s=>typeof s==='string' && s.trim()) ||
       before.preconditions[key]===gap && before.end_state[key]===gap)continue
    after.required_props=old.slice()
  }
}

// Only direct, cited editor findings qualify. Paths added for adjacent
// continuity never grant deletion, even when they name the same key.
export function removableStatePairs(bible,review){
  const findings=review.checks.filter(c=>c.status==='FAIL' && c.rule_id==='AI_MATERIAL_LOGIC_ERR')
    .flatMap(c=>[c,...(c.related||[])])
  const props=new Set(list(bible.world_and_assets?.core_props).map(p=>p.prop_id||p.asset_id||p.id))
  const pairs=new Map()
  for(const f of findings){
    const match=/^visual_events(?:\[(\d+)\]|\.(\d+))\.(preconditions|end_state)\.([\w\p{Script=Han}]+)$/u.exec(f.field)
    if(!match || !f.evidence)continue
    const index=match[1]??match[2],side=match[3],key=match[4]
    const row=bible.visual_events[index]
    if(!row || !stateLabel(key) || props.has(key) || list(row.required_props).includes(key) ||
      !Object.hasOwn(row[side]||{},key))continue
    const instruction=/^删除\s*([\w\p{Script=Han}]+)(?:[。；，,;.]|$)/u.exec(String(f.fix_instruction??'').trim())
    if(instruction?.[1]!==key)continue
    const id=index+'.'+key
    if(!pairs.has(id))pairs.set(id,{index,key,fields:[]})
    pairs.get(id).fields.push('visual_events.'+index+'.'+side+'.'+key)
  }
  return [...pairs.values()].filter(p=>p.fields.length===2 && p.fields[0]!==p.fields[1])
}

export function removeStatePairs(next,pairs,patches,fieldKeys){
  for(const {index,key,fields} of pairs){
    const actions=patches.filter(p=>{
      const path=fieldKeys(p?.field).join('.')
      return path && fields.some(f=>path===f || f.startsWith(path+'.') || path.startsWith(f+'.'))
    })
    if(actions.length!==2 || !fields.every(f=>actions.some(p=>p.op==='remove' &&
      !Object.hasOwn(p,'value') && (p.field===f || p.field===f.replace('visual_events.'+index+'.','visual_events['+index+'].')))))continue
    for(const side of ['preconditions','end_state'])delete next.visual_events[index][side][key]
  }
}

// A model may echo one field verbatim after a complete replacement.
// Drop only a single redundant plain write, never a delete, merge or dispute.
export function collapseStateEchoes(paths,patches,fieldKeys){
  const tables=new Map(),leaves=new Map()
  for(const patch of patches){
    const keys=fieldKeys(patch?.field)
    const [root,index,side,key]=keys
    if(root!=='visual_events' || !/^\d+$/u.test(index) || !['preconditions','end_state'].includes(side))continue
    const parent=keys.slice(0,3).join('.')
    if(keys.length===3){
      if(!paths.some(p=>p.length>=2 && p.length<=3 && p.every((part,i)=>keys[i]===part)))continue
      tables.set(parent,tables.has(parent)?null:patch)
    }else if(keys.length===4 && stateLabel(key)){
      const path=keys.join('.')
      leaves.set(path,leaves.has(path)?null:{patch,parent,key})
    }
  }
  const omit=new Set()
  for(const item of leaves.values()){
    if(!item)continue
    const {patch,parent,key}=item,table=tables.get(parent)
    if(!table || Object.hasOwn(table,'op') || Object.hasOwn(patch,'op'))continue
    const map=table.value
    if(map && typeof map==='object' && !Array.isArray(map) && Object.hasOwn(map,key) &&
       typeof patch.value==='string' && patch.value.trim() && map[key]===patch.value)omit.add(patch)
  }
  return omit.size?patches.filter(p=>!omit.has(p)):patches
}

// A state map is a replacement. A second writer for the same path can
// silently undo a correction. Analyze submitted paths before any mutation.
export function overlappingStates(paths,patches,fieldKeys,bible){
  const allowed=paths.filter(([root])=>root==='visual_events')
  const seen=new Map(),conflicts=new Set(),maps=new Map()
  // A new Chinese knowledge key cannot be written by a leaf path.
  // Ignore it unless it also occurs in a submitted replacement.
  for(const patch of patches){
    const keys=fieldKeys(patch?.field)
    if(keys.length===3)maps.set(keys.join('.'),patch?.value)
    if(keys.length===2)for(const side of ['preconditions','end_state']){
      if(patch?.value?.[side])maps.set(keys.join('.')+'.'+side,patch.value[side])
    }
  }
  const record=(parent,key)=>{
    if(!seen.has(parent))seen.set(parent,new Set())
    const writes=seen.get(parent)
    if(writes.has(key) || writes.has(null) || (key===null && writes.size))conflicts.add(parent)
    writes.add(key)
  }
  for(const patch of patches){
    const keys=fieldKeys(patch?.field)
    if(!allowed.some(p=>p.every((part,i)=>keys[i]===part)))continue
    const [root,index,part,key]=keys
    if(!/^\d+$/u.test(index))continue
    const parent=root+'.'+index+'.'
    for(const side of ['preconditions','end_state']){
      if(keys.length===2 && patch?.value && Object.hasOwn(patch.value,side))record(parent+side,null)
      if(part===side && keys.length===3)record(parent+side,null)
      if(part===side && keys.length===4 && stateLabel(key)){
        if(bible && /\p{Script=Han}/u.test(key) && !Object.hasOwn(bible.visual_events[index]?.[side]||{},key) &&
          !Object.hasOwn(maps.get(parent+side)||{},key))continue
        record(parent+side,key)
      }
    }
  }
  return [...conflicts]
}

// A general feeding practice is not a dated transfer. If the extraction
// already preserves the uncertainty, keep the veto at the state check.
function citedPair(issue,prose){
  const {key,from,to}=issue?.transition||{},e=issue?.evidence
  if(!e?.asset || !/^P\d+$/u.test(key) || e.key!==key || !Number.isInteger(from) ||
     !Number.isInteger(to) || from<0 || to<=from || e.previous?.index!==from || e.current?.index!==to ||
     !Array.isArray(prose?.events) || typeof prose.body!=='string')return false
  const a=prose.events[from],b=prose.events[to]
  return typeof a==='string' && typeof b==='string' && e.previous.quote===a && e.current.quote===b &&
    typeof e.quote==='string' && e.quote.trim().length>=2 && b.includes(e.quote) &&
    prose.body.includes(a) && prose.body.indexOf(b,prose.body.indexOf(a)+a.length)>=0
}
export function unresolvedServing(issue,prose){
  if(!citedPair(issue,prose))return false
  const e=issue.evidence,a=e.previous.quote,b=e.current.quote
  if(/碗$/u.test(e.asset) && /连碗给[^。；\n]{1,6}吃/u.test(a) &&
     /正在吃[^。；\n]{0,24}弃食/u.test(b) && !b.includes('碗') &&
     /不能证明[^。；\n]{0,16}同一只碗/u.test(e.reason) && /碗/u.test(e.current.before))return true
  return /凡[^。；\n]{1,42}；?所食(?:物)?有?余[^。；\n]{1,24}给[^。；\n]{1,6}吃/u.test(a) &&
    /正吃着[^。；\n]{0,24}丢下食物/u.test(b) &&
    /是否[^。；\n]{0,18}同一份[，,]?(?:原文)?未(?:载|说明|交代)/u.test(e.current.before)
}

function unusedReference(issue,prose){
  if(!citedPair(issue,prose))return false
  const {previous,current,asset}=issue.evidence
  return previous.index+1===current.index && previous.quote.includes(asset) &&
    !current.quote.includes(asset) && /放在[^。；\n]{1,8}边[^。\n]{1,42}像有人睡着[^。\n]{1,18}藏/u.test(previous.quote) &&
    previous.quote.split('边')[0].includes(asset) &&
    /进了?房门[，,]以为[^。；，\n]{1,10}睡了。?$/u.test(current.quote) &&
    /未载|未交代|未说明/u.test(current.before)
}

// A chase followed by a spoken line is not a second use of footwear.
// Only request re-extraction if both citations and the uncertainty survive.
function unusedFootwear(issue,story){
  if(!citedPair(issue,story))return false
  const {asset,previous,current}=issue.evidence
  return previous.index+1===current.index && /^(?:鞋|鞋子|屣)$/u.test(asset) &&
    previous.quote.includes(asset) && /(?:倒穿着?鞋子?|倒屣)(?:而)?离去。$/u.test(previous.quote) &&
    !/[鞋履屣]/u.test(current.quote) &&
    /^[\p{Script=Han}]{1,6}追上去(?:说|喊|问)[：:][「“][^「」“”\n]+[」”]$/u.test(current.quote) &&
    /是否仍为倒穿状态[^。；\n]{0,18}未(?:另)?(?:载|说明|交代)/u.test(current.before) &&
    /未(?:载|说明|交代)[^。；\n]{0,16}鞋/u.test(current.after)
}

function mealInvitation(issue,story){
  if(!citedPair(issue,story))return false
  const {asset,previous,current}=issue.evidence
  return previous.index+1===current.index && /^饭食(?:（[^）]*）)?$/u.test(asset) &&
    /办家宴[^。\n]{0,16}[「“][^\n」”]*入宴/u.test(previous.quote) &&
    !/饭|食|菜|摆|端|送|递|交|盛|取用|开席/u.test(previous.quote) &&
    /^[\p{Script=Han}]{1,8}吃完饭[，。]/u.test(current.quote) &&
    /饭食是否已摆出[^。；\n]{0,24}未载/u.test(previous.after) &&
    /饭食具体摆放[^。；\n]{0,20}是否正在取用[，,]原文未载/u.test(current.before)
}

// An instruction alone cannot establish custody. Only re-extract when
// both edges explicitly lack a prior state and later use is cited.
function instructionThenUse(issue,story){
  if(!citedPair(issue,story))return false
  const {previous,current,asset,quote}=issue.evidence
  const unknown=/未(?:说明|载|交代|提及|明确)/u
  return /(?:吩咐|嘱咐|命令|委托|嘱托)[^。！？]{0,32}[：:][「“]/u.test(previous.quote) &&
    unknown.test(previous.after) && unknown.test(current.before) &&
    /持有|位置|交接|所在/u.test(previous.after) && /持有|位置|交接|所在/u.test(current.before) &&
    typeof asset==='string' && quote.includes(asset) && /捧起|拿起|提起|取出|举起|抱起/u.test(quote) &&
    typeof current.after==='string' && current.after.includes(asset)
}

// Retain the signed story and the rejection. Only fresh extraction and
// independent state checks can produce a handoff, within the same budget.
export function extractionRetry(issues,story,revisions){
  if(!issues?.length || revisions.some(r=>r.extractionOnly) ||
     !issues.every(i=>i?.code==='STORY_LINK'))return ''
  if(issues.every(i=>instructionThenUse(i,story)))
    return '分别核实口头指令和后来的实际使用。指令中提及不证明当场有实物操作或已经交接。仅被提及时保留原话，不将提及本身登记成实际使用。后一次按原文明示的动作登记道具。此前若另有使用或交接依据须保留，不能由后一次使用推定履约、转移或持有人。'
  if(issues.every(i=>unresolvedServing(i,story)))
    return '区分惯常分食与当次进食。概述不证明同一份或另换一份，分别核实有据动作和必要交接。分别核对参照物和实际参与动作的物件，不把未再次使用的物件机械抄入后续事件。'
  if(issues.every(i=>mealInvitation(i,story)))
    return '分开核实邀请入宴和吃完饭。前文邀请并不能证明已摆出或递交饭食。按实际涉及道具的动作核对首次状态，不将进食结果倒填为起点。'
  if(issues.every(i=>unusedFootwear(i,story)))
    return '核对离去时穿戴的物件是否实际参与后续追赶和发言。保留已载穿戴状态，后文未再使用时不要沿抄为必需道具，不猜测更换或延续。'
  if(issues.every(i=>unusedReference(i,story)))
    return '逐项核对布置中的参照物在后续误认时是否再次使用。只登记有据参与的物件，不由缺失信息推定物件移走或仍在原处。区分藏身者与被误认的布置，勿补造受伤对象。'
  return ''
}

// Read-only context, never included in the set of citable draft values.
export function rememberDisputes(history,pending,story){
  for(const issue of pending){
    if(!citedPair(issue,story))continue
    const {from,to,key}=issue.transition,{quote,reason}=issue.evidence
    if(typeof reason!=='string'||!reason.trim()||reason.length>512||quote.length>512)continue
    const id=JSON.stringify([from,to,key])
    if(history.size<8 || history.has(id))history.set(id,{from,to,key,quote,reason})
  }
}

export function relocationGuide(items){
  const ids=items.filter(r=>r.character && r.between?.trim() && /^T\d+$/u.test(r.id) &&
    /(?:地点|位置|起点)(?:原文)?未(?:载|交代|说明|明确)/u.test(r.current?.before) &&
    /(?:迁到|迁往|移至|迁至|移到|搬到|转移到)/u.test(r.current?.quote) &&
    r.current.quote.includes(r.character)).map(r=>r.id)
  return ids.length?'对 '+ids.join('、')+' 分开核对前次已知位置、期间经过和本次迁移。未载具体起点并未断言地点已变或没变。只在原文确有时间省略、没有事实冲突且不缺必要交接时才可判 elapsed，逐字引用依据。不得把迁移终点当作起点，不能仅凭先后臆断时间省略。其余疑点仍判 conflict。':''
}

// An omitted starting detail is neither an inferred transfer nor equality.
// Both readers must independently identify the two actions and the precise
// unasserted detail. Changing either state invalidates the cached receipt.
const unknownHolder=s=>typeof s==='string' &&
  /未(?:交代|说明|载|明确)[^。；]{0,32}(?:持有人|持有者|谁持有)|(?:持有人|持有者|谁持有)[^。；]{0,32}(?:未载|未交代|不明|未知|未说明)/u.test(s) &&
  !/(?:持有人|持有者)(?:为|是|：)|(?:仍|现|正|已|继续)(?:由|持有)|归[^，。；]{1,12}所有/u.test(s)
function unrecordedDetail(r){
  const a=r.previous?.after,b=r.current?.before,q=r.current?.quote
  if(!a || !b || !q || !missingDetail(b) || /已(?:经)?交|已经|手中|持有着|损毁|遗失|被毁|丢失|焚毁|被盗|易主|摔碎|耗尽|不再|仍在|已在|已被|换成|只剩|仍由/u.test(a+b) ||
    /[「“]/u.test(q.split(/[，。；]/u)[0]))return
  if(r.character && !r.asset && r.between && q.includes(r.character) &&
     /迁到|迁往|移至|迁至|搬到|转移到/u.test(q) &&
     /^(?:迁移|搬迁|转移)前[^，；。]{0,16}(?:具体)?(?:地点|位置|起点)未(?:载|说明|交代)[。]?(?:；原文此前只说[^。]+未说明[^。]+。?)?$/u.test(b))return 'origin'
  if(r.asset && !r.character && pairedGap(r) && unknownHolder(a) && unknownHolder(b) && /买下|取得|得到|传看|捧起|拿起|带走/u.test(q) &&
     !/原主|交给|交还|递给|归还|(?:由|被)[^，。；]{1,12}(?:保管|拿着|握着|占有)/u.test(a+b) &&
     /(?:未(?:载|交代|说明)|不明|未知)/u.test(a) && /(?:未(?:载|交代|说明)|不明|未知)/u.test(b))return 'custody'
}
const gapScope='只保留前次已知事实和本次明示动作，未载部分保持未知。不得据此演出交易过程、补造交接、添加持有人、推断地点或认定未变。'
function gapInstructions(rows){
  const scope=rows.filter(r=>unrecordedDetail(r) && /^T\d+$/u.test(r.id)).map(r=>[r.id,unrecordedDetail(r)])
  if(!scope.length)return ''
  return '仅下列项可另选 kind=unrecorded '+JSON.stringify(scope)+'。origin 表示明示迁移但未载起点，custody 表示明示使用或取得但未载事前持有人。'+gapScope+
    '两端身份和各自动作必须有据，无互斥事实，动作本身或后来指令不能倒推出此前已有交接。缺必要交接、身份数量存疑、已有具体起点断言或前态不可能支持后续动作，仍判 conflict。须另交 detail 为上述类型、noInference:true、previousQuote 和 quote 分别为前次与本次事件中能支持结论的不同逐字原文，reason 写明已知和未载部分。'
}
function gapProof(change,row,body){
  const type=unrecordedDetail(change)
  return !!type && type===row.detail && row.noInference===true &&
    quoteOK(body,{quote:row.previousQuote}) && quoteOK(body,row) &&
    row.previousQuote.trim()!==row.quote.trim() && change.previous.quote?.includes(row.previousQuote.trim()) &&
    change.current.quote.includes(row.quote.trim()) && /未载|未说明|未交代|不明|未知|没有交代|未记载/u.test(row.reason) &&
    (type==='origin'?/迁到|迁往|移至|迁至|搬到|转移到/u:/买下|取得|得到|传看|捧起|拿起|带走/u).test(row.quote)
}
const gapFields=row=>({previousQuote:row.previousQuote.trim(),detail:row.detail,noInference:true})
