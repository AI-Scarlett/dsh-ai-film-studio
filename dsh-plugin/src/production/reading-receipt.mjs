import {contentHash} from '../production-spec.mjs'
import {createHash} from 'node:crypto'
import {precheckDelivery} from './delivery-precheck.mjs'
import {snapshotChanges} from './production-evidence.mjs'
import {unattendedSummary} from './unattended.mjs'
import {attachmentIssues} from './attachment-plan.mjs'
import {readSections} from './unit-audit.mjs'

const digest=s=>createHash('sha256').update(s).digest('hex')
export function readingTask(settings){
  const fields=['vendor','modality','aspect_ratio'].filter(key=>typeof settings?.[key]==='string'&&settings[key])
  if(settings?.events)fields.push('events')
  return fields.length?Object.fromEntries(fields.map(k=>[k,settings[k]])):undefined
}

// Only the host run store can supply production provenance. Do not trust
// embedded hashes, user scores or a downloaded text receipt as a compiler.
export function readingReceipt(s,text){
  const task=readingTask(s.snapshot?.settings||s.options)
  const result=precheckDelivery(text,{reading:true,task})
  const layers={...result.evidence.layers}
  const units=readSections(text).units.filter(c=>!c.postOnly)
  const shots=(s.clips||[]).map((clip,i)=>{
    const prompt=units[i]?.prompt?.trim()
    const matches=!!prompt && [clip.prompt,clip.copy_prompt].some(v=>typeof v==='string' && v.trim()===prompt)
    return {id:units[i]?.id,source:clip.id,hash:prompt?digest(prompt):null,
      matched:matches && !!clip.prompt && clip.fingerprint===contentHash(clip.prompt) && !attachmentIssues(clip).length && !clip.draftState?.blocked}
  })
  const current=s.snapshot && !snapshotChanges(s).length && !s.retainedPrevious
  if(current && shots.length && shots.length===units.length && shots.every(v=>v.matched))layers.compilation='matched'
  if(current && s.unattended?.enabled && unattendedSummary(s).passed && s.independentReview?.attempts?.at(-1)?.passed)
    layers.review='source_reviewed'
  return {runId:s.runId,engine:s.engine,sourceSha256:s.snapshot?.sourceSha256,inputSha256:digest(text),
    inputScope:result.evidence.task,status:result.status,layers,shots,proof:result.evidence.proof,
    failures:result.evidence.groups.failures,warnings:result.evidence.groups.warnings,uploadPlan:result.evidence.uploadPlan}
}
