import test from 'node:test'
import assert from 'node:assert/strict'
import {doctorProjection,resolveCitations} from '../src/crew/doctor-citations.mjs'
import {groundedFixes} from '../src/production/dispatch.mjs'
import {reviewCrewBatch} from '../src/crew/semantic-review.mjs'
import {ROLES} from '../src/crew/roles.mjs'
const script={scene_blocks:[{scene_block_id:'第10场',action_and_dialogue:[{content:'抢通后的半幅路面，路边还堆着清出的碎石。'}]},{scene_block_id:'第11场',action_and_dialogue:[{content:'车队沿着恢复半幅通行的山路前行。'},{content:'字幕：12月14日13时，道路全幅恢复通行。'}]}]}
const issue={severity:'B',location:'第10场、第11场',original_content:'第10场：“抢通后的半幅路面”；第11场：「车队沿着恢复半幅通行的山路前行。」\n第11场：『字幕：12月14日13时，道路全幅恢复通行。』',evidence:'道路状态不一致',suggestion:'核对日期'}
test('doctor receives verified excerpts, not wrappers; original is retained and dispatch checks it again',async()=>{
 let calls=0
 const bridge={stageReview:true,completeJson:async req=>{calls++;const i=JSON.parse(req.prompt).draft.issues[0];assert.equal(i.original_content,undefined);assert.equal(i.citations.length,3);return {decision:'pass',issues:[],patches:[]}}}
 const out=await reviewCrewBatch({bridge,selection:{provider:'m',model:'test'},role:ROLES.find(r=>r.id==='02'),draft:{issues:[issue]},script,autoDraft:true})
 assert.equal(calls,1);const row=out.draft.issues[0];assert.equal(row.original_content_raw,issue.original_content);assert.equal(row.original_content.split('\n').length,3);assert.equal(groundedFixes(out.draft,script).length,1)
 row.original_content='虚构内容';assert.equal(groundedFixes(out.draft,script).length,0)
})
test('wrong scene, fabricated dates, ambiguous duplicate matches and fake evidence are rejected',()=>{
 for(const raw of [issue.original_content.replace('14日','15日'),issue.original_content.replace('第10场','第11场'),'第10场：“抢通后的半幅路面”；第99场：“不存在的道路”'])assert.equal(resolveCitations({...issue,original_content:raw},script),null)
 assert.equal(resolveCitations({original_content:'半幅路面'}, {scene_blocks:[script.scene_blocks[0],script.scene_blocks[0]]}),null)
 const x=doctorProjection({issues:[{...issue,original_content:'不存在的引文',citations:['伪造']}]},script);assert.equal(x.draft.issues[0].citations,undefined);assert.equal(groundedFixes(x.draft,script).length,0)
})
