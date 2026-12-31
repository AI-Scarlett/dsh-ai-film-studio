import {contentHash} from '../production-spec.mjs'

// Derive coordinates only from unique verbatim excerpts. Keep the original
// offsets: a position in a normalized or reconstructed string is not proof.
export function sourceWindows(body,events){
  if(typeof body!=='string'||!Array.isArray(events))return []
  return events.flatMap((event,index)=>{
    const quote=typeof event==='string'?event:event?.source_quote
    if(!quote || typeof quote!=='string')return []
    const start=body.indexOf(quote)
    if(start<0 || start!==body.lastIndexOf(quote))return []
    const end=start+quote.length
    const context=body.slice(Math.max(0,start-24),end)
    const markers=[]
    if(/回忆|想起|往事|从前|昔年|当年|生前|那年|梦中|梦醒|醒来|回到眼前/u.test(context))markers.push('核对叙述时间与当时状态')
    if(/[〈〉]|榜文|告示|写着|题字|信中|碑文|铭文/u.test(context))markers.push('分清文字、朗读与现场动作')
    if(/未载|未交代|未说明|下落不明/u.test(context))markers.push('未知不可当作转移或冲突')
    if(/要求|命令|嘱咐|请求|提议|指示|吩咐/u.test(quote) && /送|运|转交|归还|移|转输|发放|交给|带去/u.test(quote))
      markers.push('核实要求和实际执行的时点。指令记在发令者或知情状态。实物若未改变，保留前次有据状态和未知项，不用指令替换物理状态。')
    return [{index,id:event.event_id,start,end,...(markers.length?{markers}:{})}]
  })
}

// Never let generated issue text choose arbitrary write paths. Only exact
// event keys from the validated handoff can select an existing script row.
export function scriptScope(events,last){
  if(!last?.errors?.length || last.rows?.length!==events.length || events.length<2)return
  const ids=events.map(e=>e.event_id)
  if(new Set(ids).size!==ids.length || ids.some((id,i)=>!id || last.rows[i]?.event_id!==id))return
  const chosen=new Set()
  for(const error of last.errors){
    if(typeof error!=='string')return
    const targets=ids.filter(id=>error.split(/[^A-Za-z0-9_.-]+/u).includes(id))
    if(targets.length!==1)return
    chosen.add(targets[0])
  }
  if(chosen.size===ids.length)return
  const write=ids.filter(id=>chosen.has(id))
  const neighbors=last.rows.filter((r,i)=>!chosen.has(r.event_id) && (chosen.has(ids[i-1])||chosen.has(ids[i+1])))
  return {write,neighbors,previous:last.rows.filter(r=>chosen.has(r.event_id))}
}
export function mergeScript(rows,scope,prior){
  if(!scope)return rows
  // Older providers may echo the entire table. Only accept an exact
  // read-only echo, never silently discard a change outside the scope.
  if(rows.length===prior.length){
    if(rows.some((r,i)=>r.event_id!==prior[i].event_id ||
        (!scope.write.includes(r.event_id) && contentHash(r.lines)!==contentHash(prior[i].lines))))return
    rows=rows.filter(r=>scope.write.includes(r.event_id))
  }
  if(rows.length!==scope.write.length || rows.some((r,i)=>r.event_id!==scope.write[i] || !r.lines.length))return
  const updates=new Map(rows.map(r=>[r.event_id,r]))
  return prior.map(r=>updates.get(r.event_id)??r)
}

// Separate per invocation. A new draft, new evidence or different repair
// target is a new attempt. Never persist rejected text in diagnostic records.
export function repairTracker(){
  const seen=new Map()
  return (stage,owner,draft,evidence,patches,mode)=>{
    if(!Array.isArray(patches) || !patches.length || patches.some(p=>!Array.isArray(p?.path)))return
    const paths=patches.map(p=>p.path).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)))
    const key=contentHash([stage,owner??'',mode,paths,draft,evidence??null])
    const change=contentHash(patches.map(p=>[p.path,p.value]).sort((a,b)=>JSON.stringify(a[0]).localeCompare(JSON.stringify(b[0]))))
    const prior=seen.get(key)??new Set()
    const repeated=prior.has(change)
    prior.add(change)
    seen.set(key,prior)
    return {stage,owner:owner||stage,issue:key,attempts:prior.size,repeated}
  }
}

// Only narrow when every event is uniquely anchored and ordered. Never
// compress unresolved identities, locked quotations or the source of a
// cross-scene handoff. Fallback to the original brief if any link is opaque.
export function localScriptContext(body,events,scope,world,bios,transitions,beats){
  if(!scope || !Array.isArray(events) || !Array.isArray(beats) || !world || !Array.isArray(bios))return
  const windows=sourceWindows(body,events)
  if(windows.length!==events.length || windows.some((w,i)=>i && w.start<windows[i-1].end))return
  const active=new Set([...scope.write,...scope.neighbors.map(r=>r.event_id)])
  const links=Array.isArray(transitions)?transitions:[]
  let before
  do{
    before=active.size
    for(const t of links){
      const a=t?.previous?.event,b=t?.current?.event
      if(!a || !b)return
      if(active.has(a)||active.has(b)){active.add(a);active.add(b)}
    }
  }while(before!==active.size)
  const local=events.filter(r=>active.has(r.event_id))
  if(local.length!==active.size || local.length>=events.length ||
    local.some(e=>!e.scene_id || !Array.isArray(e.required_props)||!Array.isArray(e.required_characters)))return
  const ids=new Set(local.flatMap(e=>e.required_characters)),props=new Set(local.flatMap(e=>e.required_props))
  const scenes=new Set(local.map(e=>e.scene_id))
  const {characters,core_scenes,core_props}=world
  if(![characters,core_scenes,core_props].every(Array.isArray))return
  const selected=characters.filter(c=>ids.has(c.character_id))
  const items=core_props.filter(p=>props.has(p.prop_id)),places=core_scenes.filter(s=>scenes.has(s.scene_id))
  if(selected.length!==ids.size || items.length!==props.size || places.length!==scenes.size)return
  const names=new Set(selected.map(r=>r.name))
  for(const e of local)for(const d of e.speech||[])names.add(d.speaker)
  if([...names].some(n=>bios.filter(b=>b.name===n).length!==1 || !selected.some(r=>r.name===n)))return
  const chosen=beats.filter(b=>Array.isArray(b.event_ids) && b.event_ids.some(id=>active.has(id)))
  if(local.some(e=>!chosen.some(b=>b.event_ids.includes(e.event_id))))return
  return {story:windows.filter(w=>active.has(w.id)).map(w=>body.slice(w.start,w.end)).join('\n'),
    source_range:windows.filter(w=>active.has(w.id)),character_bios:bios.filter(b=>names.has(b.name)),
    world_and_assets:{...world,characters:selected,core_props:items,core_scenes:places},beats:chosen}
}
