import {canAdapt} from './auto-edit.mjs'
import {motionCues,reviewMotion,timingKey} from './motion-review.mjs'
import {actionDemand} from '../storyboard/staging.mjs'
import {sourceKey,digest} from '../crew/workflow.mjs'

// Reconstruct the old source key with only the host's previous clocks.
// A change of words, cast, references, order or camera invalidates this
// path. The runner independently checks the actual per-shot projections.
export function timingBase(s,project,role,previous){
  const prior=s.outputs[role.id]
  if(!['04','05','06'].includes(role.id) || !prior?.stage_reviewed || prior.status!=='DRAFT' ||
    !Array.isArray(previous) || previous.length!==project.shots.length || !s.adaptive ||
    s.approvalMode!=='automatic' || s.sourceProject || s.baseline || s.revision || Object.keys(s.edits||{}).length ||
    !canAdapt(project.writer_source,s.options) || [s.options.locks,project.writer_source.intent?.locks].some(l=>l?.camera||l?.shotCount))return
  const changed=[],shots=[]
  for(const [i,row] of project.shots.entries()){
    const c=previous[i]
    if(!row.staging || c?.id!==row.shot_id || !c.staging || c.editSec!==c.staging.windowSec ||
       !Number.isFinite(c.editSec) || c.durationSec!==row.duration_sec)return
    const old={...row,staging:c.staging,edit_sec:c.editSec,edit_start_sec:c.startSec,edit_end_sec:c.endSec}
    if(digest(old)!==digest(row))changed.push(row.shot_id)
    shots.push(old)
  }
  if(!changed.length || changed.length===shots.length)return
  const key=sourceKey({...project,shots},role)
  if(key===prior.source_key)return {key,changed}
}

// A review ticket authorizes a check, never a duration. Only a typed
// shortfall from this director batch can request a new reading of the source.
export function timingRequest(s,plan,tickets,actions){
  if(!(actions instanceof Map) || !Array.isArray(tickets) || !tickets.length || tickets.length>16 ||
    s.approvalMode!=='automatic' || !s.adaptive || !(s.cutVersion>=4) || s.sourceProject ||
    s.revision?.pending || s.baseline || Object.keys(s.edits||{}).length || !canAdapt(plan.source,s.options) ||
    [s.options.locks,plan.source.intent?.locks].some(l=>l?.camera || l?.shotCount) ||
    Object.values(s.outputs).some(o=>o.human_decision || Object.values(o.field_decisions||{}).some(f=>f?.action==='lock') ||
      ['APPROVED','LOCKED','REJECTED','ARCHIVED'].includes(o.status)))return
  const requests=new Map()
  for(const t of tickets){
    if(t?.owner!=='02' || t.code!=='timing' || t.severity!=='error' || typeof t.message!=='string' || !t.message.trim() ||
      t.scene_block_id || !Array.isArray(t.shot_ids) || !t.shot_ids.length)return
    for(const id of t.shot_ids){
      const clip=plan.clips.find(c=>c.id===id),action=actions.get(id)
      if(!clip?.staging || !clip.action || typeof action!=='string' || !action || action.length>2000 ||
        clip.staging.windowSec!==(clip.editSec??clip.durationSec))return
      const key=timingKey(clip)
      if(s.tickets.some(t=>t.stage==='timing_check' && t.keys?.includes(key)))return
      const {beats,minimumSec}=actionDemand(clip.staging,action)
      if(!beats.length || minimumSec<=clip.staging.windowSec)return
      requests.set(id,{id,key,before:clip.staging.windowSec,minimumSec,kinds:beats.map(b=>b.kind)})
    }
  }
  return [...requests.values()]
}

// Ask the independent reader about original clauses only. Do not feed it
// the director's wording, requested seconds, or the critic's instructions.
export async function checkTiming({requests,plan,bridge,selection,signal,save}){
  const tasks=new Map(),records={}
  for(const r of requests){
    const clip=plan.clips.find(c=>c.id===r.id)
    const action=clip.action,known=clip.staging.timeline.map(b=>b.cue)
    if(action.length>600)return
    for(const m of action.matchAll(/[^，。；！？,;\n]+/gu)){
      if(m[0].length<2 || /[“”「」『』"]/u.test(m[0]))continue
      tasks.set(r.key+'-'+m.index,{master:r.id,action,known,clause:m[0],at:m.index})
    }
  }
  if(!tasks.size || tasks.size>48)return
  await reviewMotion({state:{tasks,records},bridge,selection,signal,save})
  const retakes={}
  for(const r of requests){
    const rows=Object.values(records).filter(v=>v.master===r.id).flatMap(motionCues).filter(v=>r.kinds.includes(v.kind))
    if(!rows.length)return
    retakes[r.key]=rows.map(({kind,cue})=>({kind,cue}))
  }
  return retakes
}

export function timingFits(requests,plan,retakes){
  return requests.every(r=>{
    const clip=plan.clips.find(c=>c.id===r.id)
    return clip?.staging && timingKey(clip)===r.key && clip.staging.windowSec>=r.minimumSec &&
      clip.staging.windowSec<=clip.durationSec && clip.minSec>=r.minimumSec &&
      retakes[r.key].every(e=>clip.staging.timeline.some(b=>b.kind===e.kind && b.cue===e.cue))
  }) && !plan.issues.some(i=>i.severity==='error' && ['staging_window','speech_window','speech_gap','dialogue_too_long','speech_budget','scene_budget','target_duration'].includes(i.code))
}
