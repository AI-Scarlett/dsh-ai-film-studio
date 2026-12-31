import {digest} from './workflow.mjs'
const list=v=>Array.isArray(v)?v:[]
const checked=r=>r?.stage_review?.checked===true && ['passed','warning'].includes(r.stage_review.status)
const labels=v=>v.map(r=>r?.shot_id||r?.id)
const equal=(a,b)=>digest(a)===digest(b)

// A receipt describes the accepted output and its independent review, not a
// successful transport call. Hash the ordered evidence, including retry rows.
export function checkpointSeal(v){
  return digest([v.fingerprint,v.input_ids,v.output_hash,v.completed_ids,v.batch_errors,v.raw_batches])
}
export function verifiedCheckpoint(v,key,review){
  if(!v || !v.seal || v.seal!==checkpointSeal(v) || !Array.isArray(v.raw_batches) ||
    !Array.isArray(v.mergedData?.[key]) || !Array.isArray(v.completed_ids))return false
  if(v.output_hash!==digest(v.mergedData))return false
  const complete=new Set(v.completed_ids),accepted=new Set(),present=new Set(labels(v.mergedData[key]))
  for(const r of v.raw_batches){
    const people=list(r?.accepted_people)
    if(!list(r?.accepted_ids).length && !people.length)continue
    if(r.error || review && !checked(r))return false
    for(const pair of people){
      if(!Array.isArray(pair)||!pair[1]||!list(r.shot_ids).includes(pair[0])||
        !v.mergedData[key].some(x=>x?.shot_id===pair[0] && x.character_id===pair[1]))return false
      accepted.add(pair[0])
    }
    for(const id of list(r.accepted_ids)){
      if(!id || !list(r.shot_ids).includes(id) || !present.has(id))return false
      accepted.add(id)
    }
  }
  return complete.size===v.completed_ids.length && [...complete].every(id=>accepted.has(id)) &&
    [...present].every(id=>accepted.has(id))
}

// Called after earlier batches have been rebuilt. Recompute the exact prompt
// with the current neighbours and upstream evidence; a scene ID alone never
// permits reuse. Only entire independently reviewed batches are eligible.
export function reviewedScene(cache,key,batch,inputHash,validate){
  if(!batch.length || !batch[0].scene_id || batch.some(x=>x.scene_id!==batch[0].scene_id) ||
     !verifiedCheckpoint(cache,key,true))return
  const ids=labels(batch)
  if(new Set(ids).size!==ids.length || ids.some(id=>!id || !cache.completed_ids.includes(id)))return
  const hits=cache.raw_batches.filter(r=>list(r?.accepted_ids).some(id=>ids.includes(id)))
  if(hits.length!==1)return
  const r=hits[0]
  let rejected
  if(r.attempt===2 && key==='shots' && r.retake_hash){
    // The rejection stays in the evidence chain. Only the final, complete
    // batch is eligible after an independent review of the merged rows.
    rejected=cache.raw_batches[cache.raw_batches.indexOf(r)-1]
    const subset=list(r.regenerated_ids)
    if(!subset.length || subset.length>=ids.length || !equal(ids.filter(id=>subset.includes(id)),subset) ||
       !rejected || rejected.batch!==r.batch || rejected.attempt!==1 || rejected.error!=='STAGE_REVIEW_BLOCKED' ||
       rejected.accepted_ids?.length!==0 || rejected.stage_review?.status!=='blocked' ||
       !rejected.stage_review.repairable || rejected.stage_review.tickets?.length ||
       r.stage_review?.status!=='passed' || r.stage_review.tickets?.length ||
       !equal(rejected.shot_ids,ids) || r.retake_hash!==digest([rejected,subset,inputHash]))return
  }else if(r.attempt!==1 || r.regenerated_ids || r.retake_hash)return
  if(!checked(r)||!inputHash||r.reuse_hash!==inputHash ||
    !equal(ids,r.shot_ids)||!equal(ids,r.accepted_ids)||
    r.metadata_hash!==digest([r.reuse_meta,r.stage_review,r.raw]))return
  const rows=cache.mergedData[key].filter(x=>ids.includes(x?.shot_id||x?.id))
  if(!equal(ids,labels(rows))||r.rows_hash!==digest(rows) ||
     rows.some((row,i)=>!validate(row,batch[i])))return
  return structuredClone({rows,record:r,...(rejected?{rejected}:{})})
}
