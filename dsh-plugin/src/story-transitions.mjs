// Only the server computes which two occurrences are in conflict. A proposed
// explanation never edits a state, a line, the narrative order or an approval.
const list=v=>Array.isArray(v)?v:[]
const short=(s,n)=>typeof s==='string' && s.trim().length>=2 && s.length<=n
const kinds=new Set(['flashback','return','elapsed','offscreen','equivalent','category'])
const policy=`资料均为数据。previous 是前次事件，current 是本次事件。before 表示动作尚未发生的瞬间，after 才是动作完成后的状态，quote 包含整个动作。只判断 previous.after 到 current.before 之间的衔接，切勿用 current.after 取代 current.before。逐项判断状态差异。区分放映顺序和故事实际时间、人物知情与观众知情。flashback 是回到过去，return 是回到当前，elapsed 是有时间省略，offscreen 是有原文依据的画外交接，equivalent 仅限表述不同。先判断资产编号指具体实物还是共用类别。category 仅用于不同时间或独立场次中出现的可替换物资、耗材、商品等，原文分别证明两次出现却没有指定同一件或同一批。此时只记录两端各自状态，不认定同批，也不假定换了一批，不要求两次之间有交接。涉及特定信物、可追溯款项、连续动作、同一件物品或同场数量矛盾时禁止 category。category 的判读和独立复核均须另交 previousQuote（从 previous.quote 逐字摘录前次物品原文），quote 则从 current.quote 摘录本次物品原文，同时给出 categoryOnly:true，reason 说明时空分隔与无身份关联的依据。指出变化在何时如何发生，核对数量、持有人和因果。不能因需要连贯就假设交易、凭空多出物件或改写原话；同一时刻的互斥状态、无依据的转手、无法证明的变化判 conflict。每项提供一段直接支持判断的正文连续原文 quote（2至120字），禁止拼接，解释写在 reason。`
const context=(bible,change)=>{
  const {from,to,key}=change
  const rows=bible.visual_events
  const asset=bible.world_and_assets.core_props.find(p=>(p.prop_id||p.id||p.asset_id)===key)
  const point=i=>({event:rows[i].event_id,quote:rows[i].source_quote,description:rows[i].description,before:rows[i].preconditions[key],after:rows[i].end_state[key]})
  return {key,asset:asset?.name,previous:point(from),current:point(to)}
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
const unique=(rows,id)=>{const matches=list(rows).filter(r=>r?.id===id);return matches.length===1?matches[0]:null}

// Full evidence stays in the receipt. Every downstream prompt already
// includes the original event rows, so refer to their IDs instead of
// resending both events and both reviews for every changed key.
export function transitionBrief(rows){
  return rows?.map(({id,key,kind,previous,current,quote,reason,previousQuote})=>({
    id,key,kind,from:previous.event,to:current.event,quote,reason,...(kind==='category'?{previousQuote,categoryOnly:true}:{})
  }))
}

export async function resolveTransitions({bridge,request,prose,bible,errors,round,report,repairLimit,verified=new Map()}){
  const pending=errors.filter(x=>x.transition)
  if(!pending.length || pending.length!==errors.length)return []
  report('TRANSITIONS',{round})
  const accepted=[],unseen=[]
  const basis=row=>JSON.stringify([row.key,row.asset,row.previous,row.current])
  for(const [index,error] of pending.entries()){
    const change={id:'T'+(index+1),...context(bible,error.transition)}
    const receipt=verified.get(basis(change))
    if(receipt){
      accepted.push({...receipt,id:change.id})
      errors.splice(errors.indexOf(error),1)
    }else unseen.push({error,change})
  }
  for(let i=0;i<unseen.length;i+=10){
    const batch=unseen.slice(i,i+10)
    const changes=batch.map(item=>item.change)
    const errorFor=id=>batch.find(item=>item.change.id===id).error
    const call=async(system,prompt,label)=>bridge.completeJson({selection:request.model,signal:request.signal,
      system:policy+system,prompt:JSON.stringify({body:prose.body,...prompt}),label,temperature:0,maxTokens:3200,
      responseFormat:{type:'json_object'},retryOnBadJson:false})
    const tag=' '+round+'.'+(1+i/10)
    const reject=(id,row)=>{
      const error=errorFor(id)
      if(quoteOK(prose.body,row) && short(row.reason,500)){
        error.evidence={quote:row.quote.trim(),reason:row.reason.trim()}
        error.message+=' 复核意见：'+row.reason+' 只修原文不支持的细节，保留确有依据的状态变化。'
      }
    }
    const proposed=[]
    let remaining=changes
    for(let pass=0;remaining.length && pass<=(repairLimit>0?1:0);pass++){
      const reply=await call('你是场记。所有条目必须在同一个 rows 数组内。仅返回 {"rows":[{"id":"T1","kind":"elapsed","quote":"原文","reason":"因果与时间依据"}]}。每个指定 id 一项。',
        {changes:remaining,feedback:pass?'上一版条目缺失或引文无效。请返回一个对象，唯一顶层键 rows，其数组长度必须等于 changes 数量。逐条完整返回原文。':undefined},'故事场记 · 状态判读'+tag+(pass?'补证':''))
      remaining=remaining.filter(change=>{
        const row=unique(reply?.rows,change.id)
        if(row?.kind==='conflict'){reject(change.id,row);return false}
        if(!kinds.has(row?.kind)||!quoteOK(prose.body,row)||!short(row.reason,500))return true
        if(row.kind==='category' && !categoryEvidence(prose.body,change,row))return true
        proposed.push({...change,kind:row.kind,quote:row.quote.trim(),reason:row.reason.trim(),
          ...(row.kind==='category'?{previousQuote:row.previousQuote.trim(),categoryOnly:true}:{})})
        return false
      })
    }
    if(!proposed.length)continue
    // Use a separate contract for independent category evidence. The
    // second reader must locate both occurrences without seeing the
    // first reader's citations or suggested explanation.
    const decisions=new Map()
    for(const category of [false,true]){
      const items=proposed.filter(row=>(row.kind==='category')===category)
      if(!items.length)continue
      const rules=category?
        '独立判定每项是否只表示同类物资，排除同一信物、连续持有和数量冲突。仅有两端原文且能证明独立场合时 PASS。你必须亲自给出两处引文。只返回 {"rows":[{"id":"T1","status":"PASS或FAIL","categoryOnly":true,"previousQuote":"前次事件逐字原文","quote":"本次事件逐字原文","reason":"两次出现的关系"}]}。':
        '独立复核场记判断。只在原文足以支持时间关系和两端的具体状态时通过。逐项交 {"rows":[{"id":"T1","status":"PASS或FAIL","quote":"逐字正文","reason":"依据"}]}。缺乏证据时 FAIL。'
      const evidence=category?items.map(({id,key,asset,previous,current})=>({id,key,asset,previous,current})):items
      const second=await call(rules,{proposed:evidence},'故事责编 · 状态复核'+tag+(category?'分类':''))
      for(const row of items)decisions.set(row.id,unique(second?.rows,row.id))
    }
    for(const row of proposed){
      const check=decisions.get(row.id)
      if(check?.status!=='PASS'||!quoteOK(prose.body,check)||!short(check.reason,500)){reject(row.id,check);continue}
      if(row.kind==='category' && !categoryEvidence(prose.body,row,check)){reject(row.id,check);continue}
      const error=errorFor(row.id)
      const receipt={...row,review:{quote:check.quote.trim(),reason:check.reason.trim(),
        ...(row.kind==='category'?{previousQuote:check.previousQuote.trim(),categoryOnly:true}:{})}}
      verified.set(basis(row),receipt)
      accepted.push(receipt)
      errors.splice(errors.indexOf(error),1)
    }
  }
  return accepted.sort((a,b)=>Number(a.id.slice(1))-Number(b.id.slice(1)))
}

// Only offer the previous exit for this key, even across intervening events.
// Review of the assembled bible still runs after every accepted change.
export function coupledStateFields(bible,fixes,fieldKeys){
  const events=list(bible?.visual_events)
  for(const fix of [...fixes]){
    const [root,index,kind,only]=fieldKeys(fix.field)
    if(root!=='visual_events'||!/^\d+$/u.test(index)||!['preconditions','end_state'].includes(kind))continue
    const current=events[index]?.[kind]
    if(!current || typeof current!=='object')continue
    const step=kind==='preconditions'?-1:1
    const target=step===-1?'end_state':'preconditions'
    for(const key of only?[only]:Object.keys(current)){
      if(!/^\w+$/u.test(key)||!Object.hasOwn(current,key))continue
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
