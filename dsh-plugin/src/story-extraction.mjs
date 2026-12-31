import {turnEvidence} from './production/turn-evidence.mjs'
import {timeLayers,stateMemory} from './production/story-ledger.mjs'
import {storyUtterances,groupSpeechGuidance} from './story-utterances.mjs'
import {extractionRules} from './story-evidence.mjs'

const list=v=>Array.isArray(v)?v:[]
const validName=x=>typeof x==='string' && x.trim() && x.length<=120
const manifestOK=v=>v?.project_setup?.logline && v?.era_env_lock && ['characters','core_scenes','core_props'].every(k=>{
  const rows=v.world_and_assets?.[k]
  const key={characters:'character_id',core_scenes:'scene_id',core_props:'prop_id'}[k]
  return Array.isArray(rows) && (k==='core_props'||rows.length>0) && rows.every(r=>validName(r?.name) && validName(r[key])) &&
    new Set(rows.map(r=>r[key])).size===rows.length
})
export const needsBatches=prose=>prose.events.length>10 || prose.body.length>1800
export const sceneCoverage='逐条核对 events 摘录与前后正文，再登记 core_scenes。登记每段实际行动的现场，区分当下、回忆、转述和仅提及的地点。具体地名未明时只按原文可见的环境或动作界定现场，不虚构地名、不借用邻场、不把不同现场笼统合并。提交前逐一确认每条摘录都有可引用的场景编号。地点未载时用有据动作标明现场并注明地点未载。身份、评论等背景只随其有据画面呈现，不为概述补造新场所。逐项检查跨时段的独立行动，尤其是递交、授职等一句带过的事件。若原文明示行动而地点未载，以原句动作标识现场，注明地点未载。不得借用前后不同时间的会面或任职现场。'
const retryable=e=>!e?.recoveryStop && ['LLM_BAD_JSON','LLM_OUTPUT_LIMIT','LLM_CONTEXT_LIMIT'].includes(e?.code)
const broken=message=>Object.assign(new Error(message),{code:'UPSTREAM_BLOCKED'})

// An event excerpt can start inside a spoken line. Assign the entire line
// to the first group that actually quotes it. Later excerpts from that same
// line must not pull it forwards again, even on a recursive batch split.
function speechEdges(all,turns,length){
  let i=0
  const edges=all.map(({pos},n)=>{
    if(!n)return 0
    while(i<turns.length && turns[i].index+1+turns[i].text.length<=pos)i++
    const turn=turns[i],prev=all[n-1]
    return turn && turn.index<pos && prev.pos+prev.quote.length<=turn.index?turn.index:pos
  })
  edges.push(length)
  return edges
}

// Match the ordered locks, never broadcast every speaker of an identical
// line into each group. A partial lock with ambiguous occurrences is left
// to the full-story validator instead of guessing the local speaker.
function lockPositions(turns,locked){
  let start=0,end=turns.length-1
  const positions=[]
  for(const line of locked){
    while(start<turns.length && turns[start].text!==line.text)start++
    if(start===turns.length)return []
    positions.push(start++)
  }
  for(let i=locked.length-1;i>=0;i--){
    while(end>=0 && turns[end].text!==locked[i].text)end--
    positions[i]=positions[i]===end?turns[end].index:undefined
    end--
  }
  return positions
}

// The run's resumable bridge checkpoints every reply. Deterministic partitions
// plus stable prompts make completed groups reusable even after a budget stop.
export async function extractBatches({bridge,request,prose,input,targetSec,report,repairLimit,faithfulProse=false,extractionFocus=''}){
  const send=async(label,system,payload,maxTokens,repair=false)=>{
    request.signal?.throwIfAborted()
    return bridge.completeJson({selection:request.model,signal:request.signal,label,system,repair,
      prompt:JSON.stringify(payload),responseFormat:{type:'json_object'},temperature:.1,maxTokens,retryOnBadJson:false})
  }
  let cursor=0
  const all=prose.events.map((quote,i)=>{
    const pos=prose.body.indexOf(quote,cursor)
    if(pos<0)throw broken('事件摘录失去原文位置')
    cursor=pos+quote.length
    return {event_id:'V'+(i+1),quote,pos}
  })
  const lots=faithfulProse?additionalLots(prose.events):[]
  if(lots.length)extractionFocus+=lotGuide
  const setup={body:prose.body,...(lots.length?{distinct_lots:lots}:{}),...(faithfulProse?{events:prose.events}:{}),cast:prose.character_bios?.map(({name,tier})=>({name,tier})),locked:prose.locked,requirement:input.requirement,limits:input.custom_budget_override,targetSec,world:input.world_defaults}
  const guidance=faithfulProse?groupSpeechGuidance(prose.body):''
  const metaRule=extractionRules+extractionFocus+(faithfulProse?sceneCoverage:'')+' 本次只交全篇共用的 project_setup、world_and_assets、era_env_lock，禁止输出 visual_events。'+
    (guidance?'所有发言人按已审称谓登记，':'所有发言人必须实名登记，')+'同称谓不同人分开，同一件实物在各时段共用一个编号，同场不同用途且各自独立的物资须用不同编号，不能只因名字相似就认定同一件。资产只列剧情必需项，字段用短语。'
  let meta
  for(let pass=0;pass<=(repairLimit?1:0);pass++){
    meta=await send('故事策划师 · 全局档案 '+(pass+1),metaRule,{...setup,feedback:pass && lots.length && manifestOK(meta) && lotError(meta,lots)?'distinct_lots 中的先后两批仍未按原称分别登记，请用原词加批次限定和不同编号。':pass?'请补齐档案，人物/地点/物件必须使用唯一字符串编号。':undefined},5000,pass>0)
    if(manifestOK(meta) && !lotError(meta,lots))break
  }
  if(!manifestOK(meta))throw broken('故事全局档案缺少必要字段或实体编号重复，未派发分组任务')
  if(lotError(meta,lots))throw broken('全局档案未区分原文明示的两批物件，保留已审原稿，不沿用同一编号')
  const {project_setup,world_and_assets,era_env_lock}=meta
  const registry=Object.fromEntries(Object.entries({characters:'character_id',core_scenes:'scene_id',core_props:'prop_id'})
    .map(([k,id])=>[k,world_and_assets[k].map(r=>[r[id],r.name])]))
  const events=[],memory=new Map(),times=timeLayers(prose.body,prose.events)
  // Earliest and latest ordered matches must agree before using a
  // repeated phrase to partition dialogue. This is only a batching hint.
  // The state cache still requires independently unique source evidence.
  const ordered=[]
  let right=prose.body.length
  for(let i=all.length-1;i>=0;i--){
    const {pos,quote}=all[i]
    right=prose.body.lastIndexOf(quote,right-quote.length)
    if(right===pos)ordered.push({index:i,start:pos,end:pos+quote.length})
  }
  const groupKeys=timeLayers(prose.body,prose.events,ordered).map(t=>t.cache)
  const rule=extractionRules+extractionFocus+(faithfulProse?'逐条核对 scene_id 与 registry.core_scenes 的编号和动作依据，地点未载不等于编号可省略。不得挪用仅被提到的地点。':'')+' 本次只返回 {"visual_events":[...]}。仅处理 batch 中的事件，严格使用传入 event_id 和 registry 的实体编号。全文用于核对前后因果。不得输出其他批次的发言。本批发言须逐字按 turns 数组顺序提取且每句只登记一次（不含声源说明），包括事件摘录之间的原话。根据上下文判断说话人、动作前的状态以及完成后的状态，登记明确交接、闪回和画外购买，不推测当时尚未揭晓的地点或不影响剧情的细节。不要把后面场景的物件状态搬到闪回里。不得更改原话。上一批末尾与下一批开头只作边界参考。last 是上次出现的状态，闪回和跳时不强制照搬。last_reports 若有，保留含观察、指令或未载细节的原记录。逐项核实 value 与原文，不能把要求当成交付，也不能抹掉实际执行的动作。每个事件只记录必要的状态和动作。'
  const {turns,errors}=storyUtterances(prose.body)
  if(errors.length)throw broken("发言或题字的引号不成对，无法分批定位原话")
  const edges=speechEdges(all,turns,prose.body.length)
  const turnSources=faithfulProse?turnEvidence(prose,world_and_assets.characters)?.filter(r=>r.name):undefined
  const locks=lockPositions(turns,list(prose.locked))
  const group=async(start,end,depth=0)=>{
    const batch=all.slice(start,end)
    const uncertain=times.slice(start,end).some(t=>!t.source)
    const {layer,edge}=times[start]
    const cache=uncertain?'uncertain@'+start:times[start].cache
    if(!memory.has(cache))memory.set(cache,new Map())
    const states=memory.get(cache)
    const label='故事策划师 · 事件 '+(start+1)+'-'+end
    report('EXTRACT_EVENTS',{round:start+1,end,total:all.length})
    const from=edges[start],to=edges[end]
    const offset=depth?Math.max(0,from-300):0
    const body=depth?prose.body.slice(offset,to+300):prose.body
    const named=turnSources?.filter(r=>r.event>=start && r.event<end && r.start>=from && r.end<=to)
    const payload={body,registry,batch,...(named?.length?{turn_sources:named}:{}),...(lots.length?{distinct_lots:lots}:{}),previous:all[start-1],next:all[end],...stateMemory(states,registry.core_props),time_layer:uncertain?null:layer,time_boundary:edge,...(times[start].gap?{time_gap:times[start].gap}:{}),
      ...(offset?{body_offset:offset,position_rule:'pos 是全文位置，定位本段时减去 body_offset。'}:{}),
      ...(guidance?{attribution:guidance}:{}),
      turns:turns.filter(m=>m.index>=from && m.index<to).map(m=>m.text)}
    if(prose.locked)payload.locked=prose.locked.filter((_,i)=>locks[i]>=from && locks[i]<to)
    let rows
    const splitKey=[request.model,label,rule,payload]
    if(!bridge.hasPartition?.(splitKey))try{
      const result=await send(label,rule,payload,Math.min(7600,1400+batch.length*1000))
      rows=list(result?.visual_events)
    }catch(error){
      request.signal?.throwIfAborted()
      if(!retryable(error) || batch.length<2 || depth>=repairLimit)throw error
    }
    if(rows?.length!==batch.length || !rows.every((row,i)=>row?.event_id===batch[i].event_id)){
      if(batch.length<2 || depth>=repairLimit)throw broken(label+' 编号或数量不匹配，禁止合并不完整批次')
      bridge.markPartition?.(splitKey)
      const mid=start+Math.floor(batch.length/2)
      await group(start,mid,depth+1)
      await group(mid,end,depth+1)
      return
    }
    for(const row of rows){
      events.push(row)
      for(const [key,value] of Object.entries(row.end_state||{}))if(typeof value==='string')states.set(key,{at:row.event_id,value})
    }
  }
  for(let start=0;start<all.length;){
    let end=start+1
    while(end<Math.min(start+6,all.length) && groupKeys[end]===groupKeys[start])end++
    await group(start,end)
    start=end
  }
  return {project_setup,world_and_assets,era_env_lock,visual_events:events}
}

// Distinct lots can have the same common noun. Require both an earlier
// single item and an explicit additional quantity with the same measure.
// Never infer new identities from a second sighting or dialogue.
export function additionalLots(events){
  const first=new Map(),lots=[]
  for(const [i,text] of events.entries()){
    if(typeof text!=='string' || /[「『“"]|如果|假如|是否|并未|没有|似乎|或许|不曾|打算/u.test(text))continue
    for(const m of text.matchAll(/(?:挖出|掘出|买下|买到|取出|拾得|捡到|找到|购入)一([具件只把枚颗箱卷幅支本辆匹张座袋])([\p{Script=Han}]{2,6})(?=[，；。！]|$)/gu)){
      const key=m[1]+m[2]
      first.set(key,first.has(key)?null:i)
    }
    for(const m of text.matchAll(/(?:^|[，；。])(?:又|另|另外)(?:得|挖出|掘出|买下|买到|取出|拾得|捡到|找到|购入)([\p{Script=Han}]{2,6}?)([两二三四五六七八九十百2-9][二三四五六七八九十百0-9]{0,3})([具件只把枚颗箱卷幅支本辆匹张座袋])(?=[，；。！]|$)/gu)){
      const prior=first.get(m[3]+m[1])
      if(!Number.isInteger(prior) || prior>=i)continue
      lots.push({first:'V'+(prior+1),additional:'V'+(i+1),name:m[1],amount:m[2]+m[3]})
    }
  }
  return lots
}
const lotGuide='distinct_lots 来自明确的另外取得与数量。每项 first 和 additional 指向不同批次，名称均保留 name 原词加批次限定，core_props 分编号。本次实际涉及哪批就引用哪批，不把前批状态套给新批，数量按原文，不推定此前那件的去向。'
function lotError(meta,lots){
  return lots.some(l=>{
    const rows=meta.world_and_assets.core_props.filter(p=>p.name.includes(l.name))
    return new Set(rows.map(p=>p.name.trim())).size<2
  })
}
