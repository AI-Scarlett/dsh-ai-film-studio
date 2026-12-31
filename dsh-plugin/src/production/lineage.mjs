import {contentHash} from '../production-spec.mjs'
import {storyLedger} from './story-ledger.mjs'
import {manifestRows,referenceLabel} from '../reference-manifest.mjs'
import {videoSlots} from './attachment-plan.mjs'
const list=v=>Array.isArray(v)?v:[]
const ids=rows=>list(rows).map(r=>r?.id)
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const distinct=xs=>[...new Set(xs.filter(Boolean))]
const refs=c=>distinct(list(c?.bindings).flatMap(b=>[b?.id,b?.parentId,...list(b?.componentIds)]))

// Run after actual allocation. The visual, speech and editing clocks must
// identify the very same shot. No silent zip-by-index fallback.
export function allocationErrors({clips,tracks,timeline,assets,source}){
  const issues=[],seen=new Set(),registered=new Set(ids(assets))
  const add=(clipId,field,message)=>issues.push({severity:'error',code:'allocation_mismatch',responsible_agent:'00',clipId,field,message})
  for(const [key,table] of Object.entries({tracks,timeline}))if(list(table).length!==clips.length)
    add('',key,key+' 与执行镜头数量不一致')
  const post=new Set(list(source?.events).filter(e=>e?.post===true).map(e=>e.id))
  const assigned=new Set()
  for(const task of list(source?.postTasks)){
    if(!task?.text?.trim?.() || !list(task.eventIds).length)add('','postTasks','后期任务缺少正文或来源事件')
    for(const id of list(task?.eventIds)){
      if(!post.has(id) || assigned.has(id))add('','postTasks','后期事件重复或与实拍事件冲突 '+id)
      assigned.add(id)
    }
  }
  for(const id of post)if(!assigned.has(id))add('','postTasks','后期事件缺少任务登记 '+id)
  for(const [i,c] of clips.entries()){
    if(!c.id || seen.has(c.id))add(c.id,'id','镜号为空或重复')
    seen.add(c.id)
    const track=tracks?.[i],picture=timeline?.[i]
    if(track?.clipId!==c.id || track?.masterId!==c.masterId || !same(track?.dialogueIds,c.dialogueIds) || track?.startSec!==c.startSec || track?.endSec!==c.endSec)
      add(c.id,'tracks.'+i,c.id+' 声音轨镜号、母版或对白编号不符')
    if(picture?.clipId!==c.id || !same(picture?.eventIds,c.eventIds) ||
      picture?.startSec!==c.startSec || picture?.endSec!==c.endSec)
      add(c.id,'timeline.'+i,c.id+' 时间轴镜号、事件或取用窗口不符')
    // A post caption may be anchored to the preceding live event.
    if(list(c.eventIds).length && c.eventIds.every(id=>post.has(id)))add(c.id,'eventIds',c.id+' 后期专用事件不能独立生成画面')
    const bound=ids(c.bindings)
    if(new Set(bound).size!==bound.length || refs(c).some(id=>!registered.has(id)))
      add(c.id,'bindings',c.id+' 参考资产重复或缺少登记')
    const slots=videoSlots(c)
    if(slots.length && slots.every(r=>typeof r?.id==='string' && r.id && !/[\x60\r\n]/u.test(r.id))){
      const back=manifestRows(slots.map(referenceLabel).join('；'))
      if(back.length!==slots.length || slots.some(({id,name,slot},i)=>id!==back[i]?.id ||
        String(name??'').trim()!==back[i]?.name || String(slot??'').trim()!==back[i]?.slot))
        add(c.id,'manifest',c.id+' 挂图名称、顺序或槽位无法完整回读')
    }else if(slots.length)add(c.id,'manifest',c.id+' 挂图编号损坏')
  }
  return issues
}

// Keep recommendations and measured facts separate. No fixed act ratios
// or literary diagnoses can turn themselves into hard delivery failures.
function pacing(clips){
  const scenes=new Map()
  for(const c of clips){
    const scene=c.sceneLine??c.scriptScene??c.spatial?.sceneId??c.locationId??null
    if(!scenes.has(scene))scenes.set(scene,{scene,location:c.locationId,sceneId:c.spatial?.sceneId,ordinal:scenes.size+1,edit:0,estimated:0,speech:0,shots:[],voice:[],evidence:[]})
    const item=scenes.get(scene)
    item.shots.push(c.id)
    item.edit+=c.editSec??c.durationSec??0
    item.estimated+=c.minSec||0
    if(c.dialogue){item.speech+=c.clocks?.speechSec||0;item.voice.push(c.id)}
    if(c.minSec>(c.editSec??c.durationSec))item.evidence.push({id:c.id,reason:'估时超过取用窗'})
  }
  return [...scenes.values()].map(r=>({...r,measured:null,share:r.edit?r.speech/r.edit:null}))
}
export function impactIndex(clips){
  const uses=new Map()
  for(const c of clips){
    const scope=[...refs(c),c.spatial?.sceneId,...list(c.spatial?.people),...list(c.eventIds),...list(c.dialogueIds)]
    for(const key of distinct(scope)){
      if(!uses.has(key))uses.set(key,[])
      uses.get(key).push(c.id)
    }
  }
  return uses
}
export function productionLineage(s){
  const p=s.preflight||{},flow=s.storyFlow||{},bible=flow.development?.bible
  const clips=list(p.shots).filter(c=>c?.id),uses=impactIndex(clips),assets=list(p.assets).filter(a=>a?.id)
  const versions=new Map(assets.map(r=>[r.id,contentHash(r)]))
  const issues=[...list(s.issues),...list(flow.development?.failed_items)].filter(r=>r?.severity==='error'||r?.status==='FAIL'||r?.fix_instruction)
  const failures=issues.map(r=>{
    const key=r.code||r.rule_id,id=r.clipId||r.timing?.eventId
    const field=r.field || (r.timing?'source_timecode':key==='unwritable_route'?'bindings':null)
    return {id,field,code:key,origin:r.review_origin,owner:r.responsible_agent,
      evidence:r.message||r.fix_instruction,location:r.timing?.line??r.line,version:contentHash([key,id,field,r.message||r.fix_instruction])}
  })
  if(s.error && !failures.some(f=>f.evidence===s.error)){
    const evidence=String(s.error),owner=String(s.progress?.find?.(p=>['failed','blocked'].includes(p?.status))?.id||flow.stage||'')
    const id=evidence.match(/\bCLIP_\d+\b/u)?.[0]
    const field=evidence.match(/(?:visual_events[.\[]\d+\]?\.[a-z_]+|spatial_lock\.[a-z_]+|move_evidence|prop_ids|character_bios|source_timecode)/u)?.[0]
    failures.push({owner,id,field,evidence,version:contentHash([owner,id,field,evidence])})
  }
  const shots=clips.map((c,index)=>{
    const assets=refs(c).map(id=>[id,versions.get(id)])
    const source=[c.masterId,c.sourceShotId,c.eventIds,c.dialogueIds,c.action,c.dialogue]
    return {id:c.id,index,master:c.masterId,eventIds:c.eventIds,dialogueIds:c.dialogueIds,scene:c.spatial?.sceneId,
      source:contentHash(source),version:contentHash([source,assets,c.spatial,c.visualState,c.startSec,c.endSec,c.audio]),
      assets,seconds:[c.startSec,c.endSec],estimated:c.minSec,measured:null}
  })
  const actual=new Map(list(s.clips).filter(c=>c?.id).map(c=>[c.id,c]))
  for(const row of shots){
    const c=actual.get(row.id)
    if(!c)continue
    row.delivery={version:contentHash([c.fingerprint,c.prompt,c.action,c.dialogue,c.startSec,c.endSec,refs(c)]),
      seconds:[c.startSec,c.endSec],assets:refs(c),mode:c.mode,speaker:c.speaker}
  }
  const story=flow.story && bible?storyLedger(flow.story,bible,flow.script?.links):undefined
  if(story)for(const e of story.rows){
    e.shots=distinct(e.sourceIds.flatMap(id=>uses.get(id)||[]))
    const linked=clips.filter(c=>e.shots.includes(c.id))
    e.actions=linked.filter(c=>c.action).map(c=>({id:c.id,line:c.actionLine,version:contentHash(c.action)}))
    e.voice=linked.filter(c=>c.dialogue).map(c=>({id:c.id,mode:c.mode,speaker:c.speaker,lines:c.dialogueIds}))
  }
  if(story)for(const c of story.characters)c.shots=distinct(story.rows.filter(e=>c.events.includes(e.id)).flatMap(e=>e.shots))
  const beats=beatDiagnostics(flow.development?.structure?.beat_sheet,story,clips)
  return {schema:1,story,shots,beats,uses:Object.fromEntries(uses),scenes:pacing(clips),failures,
    obligations:list(p.source?.events).filter(e=>e?.id).map(e=>({id:e.id,line:e.line,disposition:e.post?'post':uses.has(e.id)?'scheduled':'unassigned',shots:uses.get(e.id)||[]})),
    issues:ticketHistory(s),
    edits:list(s.trace).filter(t=>['cut_inheritance','continuity_bindings','scene_batch_reused'].includes(t?.kind))}
}

// Rank proposals near the scheduled beat by text overlap and visible intensity.
// Never infer event coverage, emotional truth or an approval from this ranking.
export function beatDiagnostics(sheet,story,clips){
  const beats=list(sheet).filter(b=>b?.beat_id)
  const seconds=n=>Number.isFinite(n)&&n>0?n:0
  const duration=beats.reduce((n,b)=>n+seconds(b.duration_sec),0)
  const total=clips.reduce((n,c)=>n+seconds(c.editSec??c.durationSec),0)
  if(!duration || !total)return []
  const words=s=>new Set([...String(s||'').matchAll(/(?=([\p{Script=Han}]{2}))/gu)].map(m=>m[1]))
  const tags=s=>distinct(String(s||'').match(/愤怒|大怒|惊恐|害怕|迟疑|沉默|哽咽|哭|笑|颤抖|落泪|激动|绝望|欣喜|争吵|叫喊/gu)||[])
  const used=new Set()
  let offset=0,elapsed=0
  const rows=clips.map(c=>{
    const len=seconds(c.editSec??c.durationSec),center=(elapsed+len/2)/total
    elapsed+=len
    const text=[c.action,c.dialogue].join(' ')
    return {id:c.id,center,terms:words(text),signals:tags(text),len}
  })
  return beats.map(b=>{
    const budget=seconds(b.duration_sec),expected=(offset+budget/2)/duration
    offset+=budget
    const terms=words(b.key_event),signals=tags(b.key_event)
    const bound=new Set(list(story?.rows).filter(e=>list(b.event_ids).includes(e.id)).flatMap(e=>e.shots))
    const actual=rows.filter(r=>bound.has(r.id))
    const candidates=rows.flatMap(r=>{
      const distance=Math.abs(r.center-expected)
      const matched=[...terms].filter(t=>r.terms.has(t)).length
      const emotion=r.signals.filter(s=>signals.includes(s)).length
      if(!matched && !emotion || distance>Math.max(.20,1/beats.length))return []
      const score=matched/(terms.size||1)+emotion/(signals.length||1)-distance-(used.has(r.id)?.4:0)
      return [{id:r.id,score,matched,emotion,distance}]
    }).sort((a,b)=>b.score-a.score).slice(0,3)
    if(candidates.length)used.add(candidates[0].id)
    const assigned=actual.reduce((sum,r)=>sum+r.len,0)
    return {id:b.beat_id,expected,budget,assigned,delta:assigned-budget,shots:[...bound],
      signals:actual.map(r=>[r.id,r.signals]),candidates,advisory:true}
  })
}

// Record actual attempts and the scope allowed by dispatch. A changed output
// alone cannot close an issue. Require the final independent receipt.
function ticketHistory(state){
  const counts=new Map()
  return list(state.tickets).flatMap(t=>list(t?.identities).filter(i=>i?.hash).map(i=>{
    const key=JSON.stringify([i.id,i.key,i.field||i.code])
    const attempts=(counts.get(key)||0)+1
    counts.set(key,attempts)
    const output=state.outputs?.[i.id]
    const target=list(t.targets?.[i.id]).find(r=>Array.isArray(r) && r[0]===i.key)
    const checked=output?.stage_reviewed && !state.partial?.[i.id] && output.generation_status==='completed'
    return {...i,pass:t.pass,attempts,scope:target?.[0],reason:target?.[1],version:output?.version,
      status:checked && state.unattended?.passed===true?'verified':checked?'stage_reviewed':'open'}
  }))
}
