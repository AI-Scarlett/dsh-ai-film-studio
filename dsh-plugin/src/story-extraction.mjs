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
const retryable=e=>!e?.recoveryStop && ['LLM_BAD_JSON','LLM_OUTPUT_LIMIT','LLM_CONTEXT_LIMIT'].includes(e?.code)
const broken=message=>Object.assign(new Error(message),{code:'UPSTREAM_BLOCKED'})

// The run's resumable bridge checkpoints every reply. Deterministic partitions
// plus stable prompts make completed groups reusable even after a budget stop.
export async function extractBatches({bridge,request,prose,input,targetSec,report,repairLimit}){
  const send=async(label,system,payload,maxTokens)=>{
    request.signal?.throwIfAborted()
    return bridge.completeJson({selection:request.model,signal:request.signal,label,system,
      prompt:JSON.stringify(payload),responseFormat:{type:'json_object'},temperature:.1,maxTokens,retryOnBadJson:false})
  }
  const setup={body:prose.body,cast:prose.character_bios?.map(({name,tier})=>({name,tier})),locked:prose.locked,requirement:input.requirement,limits:input.custom_budget_override,targetSec,world:input.world_defaults}
  const metaRule=extractionRules+' 本次只交全篇共用的 project_setup、world_and_assets、era_env_lock，禁止输出 visual_events。所有发言人必须实名登记，同称谓不同人分开，同一件实物在各时段共用一个编号，同场不同用途且各自独立的物资须用不同编号，不能只因名字相似就认定同一件。资产只列剧情必需项，字段用短语。'
  let meta
  for(let pass=0;pass<=(repairLimit?1:0);pass++){
    meta=await send('故事策划师 · 全局档案 '+(pass+1),metaRule,{...setup,feedback:pass?'请补齐档案，人物/地点/物件必须使用唯一字符串编号。':undefined},5000)
    if(manifestOK(meta))break
  }
  if(!manifestOK(meta))throw broken('故事全局档案缺少必要字段或实体编号重复，未派发分组任务')
  const {project_setup,world_and_assets,era_env_lock}=meta
  const registry=Object.fromEntries(Object.entries({characters:'character_id',core_scenes:'scene_id',core_props:'prop_id'})
    .map(([k,id])=>[k,world_and_assets[k].map(r=>[r[id],r.name])]))
  const events=[],states=new Map()
  const rule=extractionRules+' 本次只返回 {"visual_events":[...]}。仅处理 batch 中的事件，严格使用传入 event_id 和 registry 的实体编号。全文用于核对前后因果。不得输出其他批次的发言。本批发言须逐字按 turns 数组顺序提取且每句只登记一次（不含声源说明），包括事件摘录之间的原话。根据上下文判断说话人、动作前的状态以及完成后的状态，登记明确交接、闪回和画外购买，不推测当时尚未揭晓的地点或不影响剧情的细节。不要把后面场景的物件状态搬到闪回里。不得更改原话。上一批末尾与下一批开头只作边界参考。last 是上次出现的状态，闪回和跳时不强制照搬。每个事件只记录必要的状态和动作。'
  let cursor=0
  const all=prose.events.map((quote,i)=>{
    const pos=prose.body.indexOf(quote,cursor)
    if(pos<0)throw broken('事件摘录失去原文位置')
    cursor=pos+quote.length
    return {event_id:'V'+(i+1),quote,pos}
  })
  const turns=[...prose.body.matchAll(/[「『“]([^」』”\n]+)[」』”]/gu)]
  const group=async(start,end,depth=0)=>{
    const batch=all.slice(start,end)
    const label='故事策划师 · 事件 '+(start+1)+'-'+end
    report('EXTRACT_EVENTS',{round:start+1,end,total:all.length})
    const from=start?batch[0].pos:0,to=all[end]?.pos??prose.body.length
    const body=depth?prose.body.slice(Math.max(0,from-300),to+300):prose.body
    const payload={body,registry,batch,previous:all[start-1],next:all[end],last:Object.fromEntries(states),
      turns:turns.filter(m=>m.index>=from && m.index<to).map(m=>m[1])}
    if(prose.locked){
      // Reprises may be identical words at opposite ends of the film.
      // Locate occurrences, never select a prior speaker by text alone.
      const exact=prose.locked.length===turns.length && turns.every((m,i)=>m[1]===prose.locked[i].text)
      payload.locked=exact?prose.locked.filter((_,i)=>turns[i].index>=from && turns[i].index<to)
        :prose.locked.filter(d=>payload.turns.includes(d.text))
    }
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
  for(let start=0;start<all.length;start+=6)await group(start,Math.min(start+6,all.length))
  return {project_setup,world_and_assets,era_env_lock,visual_events:events}
}
