// Compare immutable previewCrewArchive snapshots only. No writes, splicing of
// individual clips, approval decisions or carry-over of review records.
import {contentHash} from '../production-spec.mjs'

const list=v=>Array.isArray(v)?v:[]
const text=v=>typeof v==='string'?v.trim():''
const idOf=v=>text(typeof v==='string'?v:v?.id || v?.shot_id || v?.asset_id)
const hard=i=>['error','blocker','A','B'].includes(i?.severity)
const transient=new Set(['version','revision','stamp','updated_at','checked_at','run_id','generated_at','created_at','source_version','screenplay_version'])
function facts(v) {
  if(Array.isArray(v))return v.map(facts)
  if(!v || typeof v!=='object')return v
  return Object.fromEntries(Object.keys(v).sort().filter(k=>!transient.has(k) && v[k]!==undefined).map(k=>[k,facts(v[k])]))
}
const hash=v=>contentHash(facts(v))
const edge=c=>c && [idOf(c),c.startState,c.endState,c.spatial?.sceneId,c.spatial?.lock?.match_in,c.spatial?.lock?.match_out,c.visualState]
function evidence(c,prev,fingerprint) {
  const r=c.review
  if(!r || c.sourceKind!=='crew' || !text(c.prompt))return 'missing'
  if(c.fingerprint && c.fingerprint!==fingerprint || text(r.shot_id)!==idOf(c))return 'stale'
  const marks=[r.prompt_fingerprint,r.prompt_hash,r.fingerprint].filter(Boolean)
  const bodies=[r.final_prompt,r.compiled_prompt].filter(Boolean),quote=text(r.prompt_quote)
  if(marks.some(m=>m!==fingerprint) || bodies.some(b=>b!==c.prompt))return 'stale'
  const compared=list(r.context_compared).map(idOf)
  if(!compared.includes(idOf(c)) || prev && !compared.includes(idOf(prev)))return 'scope_missing'
  if(marks.length)return 'fingerprint'
  if(bodies.length)return 'full_text'
  if(/^[a-f0-9]{64}$/iu.test(quote))return quote===fingerprint?'fingerprint':'stale'
  if(quote.length>=8 && c.prompt.includes(quote))return 'quote'
  return 'unlinked'
}
// Only the two dispatch limits may change on a budget-only resume.
// Timing, locks, vendor, approval and reference settings remain significant.
export function creativeSettings(options) {
  const settings={...options}
  delete settings.maxRequests
  delete settings.maxRepairPasses
  return settings
}
function snapshot(draft={}) {
  const clips=list(draft.clips), ids=clips.map(idOf), unique=new Set(ids), rows=new Map()
  const globals=[],errors=new Map(),assets=new Map()
  for(const a of list(draft.assets)){
    const {evidence:stamp,...asset}=a
    assets.set(idOf(a),hash(asset))
  }
  for(const issue of list(draft.issues).filter(hard)){
    const id=text(issue.clipId || issue.shot_id)
    if(!id || !unique.has(id))globals.push(issue.code || issue.message || 'global_error')
    else {if(!errors.has(id))errors.set(id,[]);errors.get(id).push(issue.code || 'error')}
  }
  if(!ids.length || ids.includes('') || unique.size!==ids.length)globals.push('invalid_clip_ids')
  const coverage=draft.coverage || {}
  for(const c of [coverage.dialogues || coverage,coverage.events]){
    if(c && (c.verified===false || c.total>0 && c.covered!==c.total || [c.missing,c.changed,c.duplicates].some(a=>list(a).length)))globals.push('incomplete_coverage')
  }
  const sourceHash=hash([draft.project_id,draft.source,creativeSettings(draft.options)])
  const locks=hash([sourceHash,draft.voices,draft.musicTimeline,
    list(draft.roleEvidence).filter(x=>['01','03','07','08','09'].includes(x.role)).map(x=>[x.role,x.sceneBlocks,x.relations,x.costumes])])
  const globalFacts=hash([locks,[...assets].sort(([a],[b])=>a.localeCompare(b))])
  for(const [i,c] of clips.entries()){
    const id=ids[i],fingerprint=contentHash(c.prompt),prev=clips[i-1],r=c.review
    const grade=evidence(c,prev,fingerprint), verified=['fingerprint','full_text','quote'].includes(grade)
    const problems=errors.get(id) || []
    const clean=r?.verdict==='APPROVED' && !list(r?.issues).some(hard) && !list(r?.rework_tasks).some(x=>x.status!=='RESOLVED')
    const ok=verified && clean && c.reviewState==='model_reviewed' && c.draftState==='draft' && !problems.length
    // Include changed physical state, referenced assets and adjacency, but
    // exclude the new wording from the definition of locked upstream facts.
    const refs=[...list(c.bindings),...list(c.referenceList)].flatMap(b=>[idOf(b),b?.parentId,...list(b?.componentIds)]).filter(Boolean)
    const inputHash=hash([locks,c.sourceHash,c.masterId,c.sourceShotId,c.eventIds,c.dialogueIds,c.dialogue,c.speaker,c.mode,c.durationSec,c.startSec,c.endSec,
      c.modality,c.vendor,c.toneStyle,c.audio,c.bindings,c.referenceList,refs.map(k=>assets.get(k)),c.spatial?.sceneId,c.spatial?.lock,c.visualState,
      c.startState,c.endState,c.shotIR?.director,c.shotIR?.camera,c.images,c.performances,edge(prev),edge(clips[i+1])])
    rows.set(id,{ok,verdict:r?.verdict || null,evidence:grade,verified,fingerprint,inputHash,errors:problems,reviewHash:hash(r),binding:c.reviewBinding,previousFingerprint:prev?contentHash(prev.prompt):null})
  }
  return {rows,ids,globals,sourceHash,globalFacts,revision:draft.revision || null,complete:ids.length>0 && ids.every(id=>rows.get(id)?.verified) && !globals.length}
}

/** A recommendation concerns the WHOLE previous draft. protectedIds are
 * regression warnings, never permission to graft an older verdict onto text. */
export function compareDrafts(before,after){
  const a=snapshot(before),b=snapshot(after),rows=[],protectedIds=[]
  const sameOrder=contentHash(a.ids)===contentHash(b.ids)
  const sameSource=a.sourceHash===b.sourceHash && Boolean(before?.source && after?.source)
  const summary={fixed:0,regressed:0,unchanged:0,added:0,removed:0,modelFixed:0,modelRegressed:0,beforePassed:0,afterPassed:0,
    previousRevision:a.revision,currentRevision:b.revision,globalBefore:a.globals,globalAfter:b.globals,sameSource,sameOrder,sameGlobalFacts:a.globalFacts===b.globalFacts}
  for(const id of new Set([...a.ids,...b.ids])){
    const old=a.rows.get(id),current=b.rows.get(id)
    const sameFacts=!!(sameSource && old && current && old.inputHash===current.inputHash)
    const promptChanged=old?.fingerprint!==current?.fingerprint
    const contextChanged=!sameFacts || old?.previousFingerprint!==current?.previousFingerprint
    const newBinding=old?.binding && current?.binding && current.binding!==old.binding
    if(old && current && !newBinding && old.reviewHash===current.reviewHash && (promptChanged || contextChanged) && current.verified){
      current.ok=false;current.verified=false;current.evidence='stale'
    }
    const status=!old?'added':!current?'removed':old.ok===current.ok?'unchanged':current.ok?'fixed':'regressed'
    summary[status]++
    if(old?.ok)summary.beforePassed++
    if(current?.ok)summary.afterPassed++
    if(old?.verdict==='REVISION_REQUIRED' && current?.verdict==='APPROVED')summary.modelFixed++
    if(old?.verdict==='APPROVED' && current?.verdict==='REVISION_REQUIRED')summary.modelRegressed++
    const protect=Boolean(old?.ok && !contextChanged && sameOrder && !a.globals.length && !b.globals.length && status==='regressed')
    if(protect)protectedIds.push(id)
    rows.push({id,status,sameFacts,promptChanged,contextChanged,protected:protect,requiresReview:!current?.verified || !current.ok,before:old || null,after:current || null})
  }
  summary.net=summary.fixed-summary.regressed
  summary.protected=protectedIds.length
  summary.recommendPrevious=Boolean(a.complete && sameSource && sameOrder && a.globalFacts===b.globalFacts && rows.every(r=>r.sameFacts) &&
    (summary.regressed>0 || b.globals.length>a.globals.length) && summary.net<=0)
  return {summary,rows,protectedIds,recommendPrevious:summary.recommendPrevious}
}
