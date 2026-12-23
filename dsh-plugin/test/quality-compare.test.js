import test from 'node:test'
import assert from 'node:assert/strict'
import {contentHash} from '../src/production-spec.mjs'
import {compareDrafts} from '../src/production/quality-compare.mjs'

const clip=(id,pass,previous)=>{
  const prompt='从店门朝钟表柜台拍摄，镜头固定，'+id
  const fingerprint=contentHash(prompt)
  return {id,sourceKind:'crew',prompt,fingerprint,durationSec:4,scene_id:'studio',dialogue:'该打烊了。',speaker:'陈叔',
    sourceShotId:id,eventIds:['E'+id],bindings:[{id:'P1'}],spatial:{sceneId:'store',lock:{camera_side:'A',match_out:'松开手'}},
    shotIR:{director:{shot_id:id,action:'松开手'},camera:{focal_length:'50mm'}},
    draftState:pass?'draft':'blocked',reviewState:pass?'model_reviewed':'rework',
    review:{shot_id:id,prompt_fingerprint:fingerprint,verdict:pass?'APPROVED':'REVISION_REQUIRED',context_compared:[previous,id].filter(Boolean)}}
}
const draft=(flags=[true,false,true])=>({source:{title:'钟铺',events:[{id:'E1',text:'摘下怀表'}]},revision:'before',approved:false,issues:[],
  assets:[{id:'P1',name:'怀表',evidence:'09-v1',anchors:['银色表壳']}],clips:flags.map((v,i)=>clip(String(i+1),v,i?String(i):null))})

test('whole snapshot recommendation: improvements and regressions cancel; versions alone are not new hard facts',()=>{
  const a=draft(),b=draft([false,true,true]);b.revision='after';b.source.version=23;b.assets[0].evidence='09-v2'
  b.clips[0].shotIR.camera.version=3
  const before=structuredClone([a,b]);const comparison=compareDrafts(a,b)
  assert.deepEqual([a,b],before)
  const {summary,protectedIds,recommendPrevious,rows}=comparison
  assert.deepEqual([summary.fixed,summary.regressed,summary.unchanged,summary.net],[1,1,1,0])
  assert.deepEqual(protectedIds,['1']);assert.equal(recommendPrevious,true)
  assert.equal(summary.recommendPrevious,true)
  assert.equal(rows[0].before.fingerprint,contentHash(a.clips[0].prompt));assert.equal(rows[0].after.evidence,'fingerprint')
  assert.equal(rows[0].requiresReview,true);assert.ok(!('clips' in comparison));assert.ok(!('approved' in comparison))
  assert.equal(compareDrafts(draft([true,false,false]),draft([false,true,true])).recommendPrevious,false)
})

test('changed dialogue, context, asset, timing, source, shot decision or axis prevents unsafe restoration',()=>{
  for(const change of [
    d=>d.source.events[0].text='收起怀表',d=>d.assets[0].anchors=['纯金'],d=>d.clips[0].dialogue='早点回家。',
    d=>d.clips[0].durationSec++,d=>d.clips[0].speaker='小周',d=>d.clips[0].spatial.lock.camera_side='B',
    d=>d.clips[0].bindings=[],d=>d.clips[0].shotIR.camera.focal_length='35mm',
    d=>d.clips[0].shotIR.director.action='握紧表链',d=>d.clips[1].spatial.lock.match_out='走出门外',
    d=>d.clips.reverse(),d=>d.source=undefined]){
    const b=draft([false,false,true]);change(b)
    const result=compareDrafts(draft(),b)
    assert.equal(result.recommendPrevious,false,change.toString());assert.deepEqual(result.protectedIds,[],change.toString())
  }
})

test('do not credit reused verdicts for revised prompts and old neighbour comparisons',()=>{
  const a=draft([true,true]),b=structuredClone(a)
  b.clips[0].prompt+='，女孩转身。';b.clips[0].fingerprint=contentHash(b.clips[0].prompt)
  const r=compareDrafts(a,b)
  assert.equal(r.summary.regressed,2);assert.deepEqual(r.protectedIds,['1']);assert.equal(r.recommendPrevious,true)
  assert.ok(r.rows.every(v=>v.after.evidence==='stale' && v.requiresReview))
  const c=draft([true]);delete c.clips[0].review.prompt_fingerprint;c.clips[0].review.prompt_quote=c.clips[0].prompt.slice(0,9)
  const d=structuredClone(c);d.clips[0].prompt+='，抬眼';d.clips[0].fingerprint=contentHash(d.clips[0].prompt)
  assert.equal(compareDrafts(c,d).rows[0].after.evidence,'stale')
})

test('evidence cannot be inferred from just a model vote, quote fragment, missing scope or fallback',()=>{
  const a=draft([true,true]);const b=structuredClone(a);delete b.clips[0].review.prompt_fingerprint;b.clips[0].review.prompt_quote='柜台'
  b.clips[1].review.context_compared=['2']
  const result=compareDrafts(a,b)
  assert.equal(result.summary.modelRegressed,0);assert.equal(result.summary.regressed,2)
  assert.deepEqual(result.rows.map(r=>r.after.evidence),['unlinked','scope_missing'])
  b.clips[0].sourceKind='plan_fallback';assert.equal(compareDrafts(a,b).rows[0].after.evidence,'missing')
  b.clips[0].sourceKind='crew';b.clips[0].review.final_prompt=b.clips[0].prompt
  assert.equal(compareDrafts(a,b).rows[0].after.evidence,'full_text')
})

test('missing or duplicate IDs, global blockers, and incomplete coverage are separately visible',()=>{
  const a=draft(),b=draft();b.clips.pop();b.clips.push(clip('4',false,'2'))
  const changed=compareDrafts(a,b)
  assert.equal(changed.summary.removed,1);assert.equal(changed.summary.added,1);assert.equal(changed.recommendPrevious,false)
  assert.equal(changed.rows.find(r=>r.id==='3').after,null)
  const duplicate=draft();duplicate.clips.push(duplicate.clips[0])
  assert.ok(compareDrafts(a,duplicate).summary.globalAfter.includes('invalid_clip_ids'))
  const global=draft();global.issues=[{code:'bad_metadata',severity:'error'}]
  const q=compareDrafts(a,global);assert.deepEqual(q.summary.globalAfter,['bad_metadata']);assert.equal(q.recommendPrevious,true)
  const invalid=draft();invalid.coverage={dialogues:{total:7,covered:6}}
  assert.equal(compareDrafts(invalid,draft([false,false,true])).recommendPrevious,false)
  assert.equal(compareDrafts({clips:[]},{clips:[]}).recommendPrevious,false)
})

test('raising call limits alone leaves prior comparisons intact without hiding new shot facts',()=>{
  const a=draft([true,true,true])
  a.options={vendor:'minimax-h3@api',maxRequests:54,maxRepairPasses:2,locks:{camera:false}}
  const b=structuredClone(a)
  Object.assign(b.options,{maxRequests:84,maxRepairPasses:4})
  const copy=structuredClone([a,b])
  const r=compareDrafts(a,b)
  assert.deepEqual([a,b],copy)
  assert.equal(r.summary.sameSource,true)
  assert.ok(r.rows.every(x=>x.sameFacts && !x.requiresReview))
  b.clips[0].spatial.lock.camera_anchor='店主右前方'
  assert.deepEqual(compareDrafts(a,b).rows.map(x=>x.requiresReview),[true,false,false])
  b.options.locks.camera=true
  assert.ok(compareDrafts(a,b).rows.every(x=>x.requiresReview))
})
