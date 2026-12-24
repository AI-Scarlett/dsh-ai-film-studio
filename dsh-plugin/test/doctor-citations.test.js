import {reviewPass} from './fixtures/review.mjs'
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
 const bridge={stageReview:true,completeJson:async req=>{calls++;const i=JSON.parse(req.prompt).draft.issues[0];assert.equal(i.original_content,undefined);assert.equal(i.citations.length,3);return reviewPass(req)}}
 const out=await reviewCrewBatch({bridge,selection:{provider:'m',model:'test'},role:ROLES.find(r=>r.id==='02'),draft:{issues:[issue]},script,autoDraft:true})
 assert.equal(calls,1);const row=out.draft.issues[0];assert.equal(row.original_content_raw,issue.original_content);assert.equal(row.original_content.split('\n').length,3);assert.equal(groundedFixes(out.draft,script).length,1)
 row.original_content='虚构内容';assert.equal(groundedFixes(out.draft,script).length,0)
})
test('wrong scene, fabricated dates, ambiguous duplicate matches and fake evidence are rejected',()=>{
 for(const raw of [issue.original_content.replace('14日','15日'),issue.original_content.replace('第10场','第11场'),'第10场：“抢通后的半幅路面”；第99场：“不存在的道路”'])assert.equal(resolveCitations({...issue,original_content:raw},script),null)
 assert.equal(resolveCitations({original_content:'半幅路面'}, {scene_blocks:[script.scene_blocks[0],script.scene_blocks[0]]}),null)
 const x=doctorProjection({issues:[{...issue,original_content:'不存在的引文',citations:['伪造']}]},script);assert.equal(x.draft.issues[0].citations,undefined);assert.equal(groundedFixes(x.draft,script).length,0)
})
test('doctor self-correction is local to one verified finding and must be independently rechecked',async()=>{
 const {localFinding}=await import('../src/crew/doctor-citations.mjs')
 const script={scene_blocks:[{scene_block_id:'S009',action_and_dialogue:[{line:'车门关上了。',emotion_cue:'轻声说完最后一句。'}]}]}
 const draft={overall_score:87,issues:[{issue_id:'I003',location:'S009',severity:'B',original_content:'S009：车门关上了。S009：轻声说完最后一句。',evidence:'不确切的推断',problem:'前后不一致',suggestion:'核对动作'}]}
 const message='I003 对动作的解释缺乏依据。'
 const bad={decision:'route',issues:[message],tickets:[{message,owner:'02',code:'source_conflict',shot_ids:['S009']}],patches:[]}
 const edit={issue_id:'I003',problem:'车门关上前的位置需核实。',suggestion:'核对上镜。',revised_content:'前镜位置作为待核提案。'}
 const task=localFinding(doctorProjection(draft,script).draft,bad)
 for(const x of [{severity:'C'},{issue_id:'I004'},{original_content:'改写'},{evidence:'新证据'},{problem:''}])assert.ok(!task.apply({...edit,...x}))
 assert.ok(!localFinding(draft,bad))
 const calls=[]
 const bridge={stageReview:true,completeJson:async req=>{
  const data=JSON.parse(req.prompt);calls.push(data)
  if(calls.length===1)return bad
  if(calls.length===2){assert.equal(data.issue_id,'I003');assert.equal(data.citations.length,2);return edit}
  assert.deepEqual(data.draft.issues[0].citations,calls[0].draft.issues[0].citations)
  assert.equal(data.draft.issues[0].problem,edit.problem)
  return reviewPass(req)
 }}
 const r=await reviewCrewBatch({bridge,selection:{provider:'m',model:'test'},role:ROLES.find(r=>r.id==='02'),draft,script,autoDraft:true})
 assert.equal(r.report.rewritten_finding,'I003')
 assert.equal(r.report.status,'passed')
 assert.equal(r.draft.overall_score,87)
 assert.equal(r.draft.issues[0].severity,'B')
 assert.equal(r.draft.issues[0].original_content_raw,draft.issues[0].original_content)
 assert.match(r.draft.issues[0].evidence,/车门关上了/)
 assert.equal(groundedFixes(r.draft,script).length,1)
 assert.equal(calls.length,3)
})

test('prop state evidence is bound to the exact scene and prop and rechecked before dispatch',()=>{
 const raw='告别前两人将各自的饭盒放在袋旁。'
 const prop={prop_id:'P001',action:raw,description:'并非可引用的原文证据'}
 const script={scene_blocks:[{scene_block_id:'E109',prop_states:[prop,{prop_id:'P002',state:'腕上的红绳已经系好。'}],action_and_dialogue:[{content:raw}]}]}
 const row={...issue,location:'第23场／E109／prop_states／P001',original_content:raw}
 const expected=[{scene:'E109',prop_id:'P001',quote:raw}]
 assert.deepEqual(resolveCitations(row,script),expected)
 assert.equal(groundedFixes({issues:[row]},script).length,1)
 for(const change of [{location:'E109／prop_states／P002'},{location:'E101／prop_states／P001'},{prop_id:'P002'},{original_content:prop.description},{original_content:raw+'补写'}]){
   assert.equal(resolveCitations({...row,...change},script),null)
 }
 const view=doctorProjection({issues:[row]},script)
 const restored=view.restore(view.draft)
 assert.deepEqual(restored.issues[0].citation_sources,expected)
 prop.action='已纠正的状态'
 assert.equal(groundedFixes(restored,script).length,0)
})
