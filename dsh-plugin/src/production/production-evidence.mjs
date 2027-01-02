import {createHash} from 'node:crypto'
import {capabilityFor,vendorEvidence} from '../storyboard/vendor-capabilities.mjs'
import {contentHash} from '../production-spec.mjs'
import {diagnostics,edition} from '../knowledge/methods.mjs'
import {creativeSettings} from './quality-compare.mjs'
import {actingTracks} from '../crew/acting-evidence.mjs'
import {videoSlots,attachmentIssues} from './attachment-plan.mjs'

const list=v=>Array.isArray(v)?v:[]
const pick=(o,keys)=>Object.fromEntries(keys.map(k=>[k,o?.[k]??null]))
const fields=['vendor','modality','aspect_ratio','mode','targetSec','maxSec','audioMode','musicMode','referenceStyle','genre']
const limits=['id','model_id','channel','source_url','verified_at','version','modes','duration','aspect_ratios','prompt_limits','max_reference_images','max_total_inputs','supports_audio','pending_reasons']
function profile(vendor){
  const p=capabilityFor(vendor)
  if(!p)return null
  // The clock is not a vendor revision. Keep evidence_stale, the expiry
  // policy and all source fields in the digest, excluding only elapsed days.
  const {evidence_age_days,...evidence}=p.evidence
  return {...pick(p,limits),hash:contentHash({...p,evidence})}
}
function legacyProfileMatches(s,current){
  const saved=s.snapshot.profile
  if(!saved?.hash || !current ||
    contentHash({...current,hash:saved.hash})!==contentHash(saved))return false
  const p=capabilityFor(s.options.vendor)
  if(!p)return false
  // Old hashes included age. Reproduce only that field at dispatch.
  // Never roll back the current expiry status to match a historical run.
  if(contentHash(p)===saved.hash)return true
  if(typeof s.createdAt!=='string' || !Number.isFinite(Date.parse(s.createdAt)))return false
  const {evidence_age_days}=vendorEvidence(p,{now:new Date(s.createdAt)})
  return contentHash({...p,evidence:{...p.evidence,evidence_age_days}})===saved.hash
}

// Freeze the facts available at dispatch. Do not backfill a historical
// generation with today's documentation or infer permissions from a catalogue.
export function productionSnapshot(text,options,selection){
  return {sourceSha256:createHash('sha256').update(text,'utf8').digest('hex'),
    settings:{...pick(options,fields),...(options.events?{events:structuredClone(options.events)}:{}),methodAdvice:options.methodAdvice!==false},settingsHash:contentHash(creativeSettings(options)),
    selection:pick(selection,['provider','model']),profile:profile(options.vendor),edition}
}
export function snapshotChanges(s){
  if(!s.snapshot)return []
  const current=productionSnapshot(s.text,s.options,s.selection)
  const fields=['sourceSha256','settingsHash','selection','profile']
  if((current.settings.events||s.snapshot.settings?.events)&&contentHash(current.settings.events??null)!==contentHash(s.snapshot.settings?.events??null))
    return ['events']
  return fields.filter(k=>
    contentHash(s.snapshot[k])!==contentHash(current[k]) &&
    !(k==='profile' && legacyProfileMatches(s,current.profile)))
}
function shot(c,source){
  const m=c.shotMaster
  const audio=c.audio||m?.sound
  const sourceShot=source.get(c.sourceShotId||c.masterId)
  const refs=videoSlots(c).map(r=>pick(r,['id','slot','subject']))
  return {id:c.id,sourceShotId:c.sourceShotId||null,mode:c.modality||null,scene:m?.scene_id??null,
    edit:[c.startSec??null,c.endSec??null],editSec:c.editSec??c.durationSec,generationSec:c.durationSec,
    dialogueIds:list(c.dialogueIds),eventIds:list(c.eventIds),
    frameReview:{actors:list(m?.actors).map(a=>a?.character_id).filter(Boolean),tracks:actingTracks(c.performances)||[]},
    anchors:contentHash([m?.scene_id,m?.actors?.map(a=>a.character_id),c.speaker,c.dialogue,c.action,c.startState,c.endState,c.visualState]),
    promptHash:c.prompt?contentHash(c.prompt):null,compiledVideoSlots:refs,
    composites:list(c.bindings).filter(b=>list(b?.componentIds).length).map(b=>pick(b,['id','kind','componentIds'])),
    attachmentIssues:attachmentIssues(c),audio:pick(audio,['speechRoute','sfxRoute','musicRoute','sourceMode']),
    screenText:sourceShot?.screenText??null,review:c.reviewState??null}
}
export function productionEvidence(s){
  const flow=s.storyFlow,source=new Map(list(s.preflight?.source?.shots).map(r=>[r.id,r]))
  const roles=Object.entries(s.outputs||{}).map(([role,r])=>({role,...pick(r,['version','source_key','dependencies','generation_status']),hash:contentHash(r.data)}))
  const pending=Object.values(s.pendingTasks||{}).map(t=>pick(t,['stage','inputHash','since']))
  return {schema:1,runId:s.runId,parent:s.revision?.parentRunId??null,status:s.status,
    snapshot:s.snapshot??null,changed:snapshotChanges(s),retainedPrevious:!!s.retainedPrevious,
    story:{version:flow?.story?.bio_version??null,handoff:flow?.stamp??null,script:flow?.script?.key??null},
    roles,shots:list(s.clips).map(c=>shot(c,source)),pending,
    metrics:{...pick(s.usage,['requests','failed','notDispatched','observedTokens','observedInputTokens','observedOutputTokens','missingTokenReports','observedCostUsd']),
      elapsedMs:Number.isFinite(Date.parse(s.updatedAt)-Date.parse(s.createdAt))?Date.parse(s.updatedAt)-Date.parse(s.createdAt):null,
      repairRequests:list(s.trace).filter(t=>t.kind==='request' && t.repair).length,
      dialogueCoverage:s.coverage?.dialogues?.percent??null,
      reviewed:list(s.clips).filter(c=>c.reviewState==='model_reviewed').length,
      timingErrors:new Set(list(s.issues).filter(i=>i.clipId && i.severity==='error' && /^(?:speech_|edit_duration|target_duration|staging_window|dialogue_too_long)/u.test(i.code)).map(i=>i.clipId)).size},
    verification:{scope:'text_plan',uploadedMedia:null,providerPermissions:null,liveLimits:null,renderedVideo:null,audioMeasured:null},
    issues:list(s.issues).map(i=>pick(i,['code','clipId','dialogueId','responsible_agent','severity'])),
    diagnostics:{edition,methods:diagnostics.map(m=>m.id)}}
}
