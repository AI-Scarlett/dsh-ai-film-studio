import assert from 'node:assert/strict'
import test from 'node:test'
import {reviewStage} from '../src/stage-review.mjs'
import {crewPatchAllowed} from '../src/crew/semantic-review.mjs'
const ids=['CLIP_001','CLIP_002']
const issues=['CLIP_001 的入画位置与起幅构图冲突；需交导演核实。','lighting.key_light 未明确光线方向。']
const tickets=[{owner:'04',code:'camera',message:issues[0],shot_ids:[ids[0]]},{owner:'05',code:'missing_field',message:issues[1],shot_ids:[ids[0]]}]
const input={decision:'route',issues,tickets:[{...tickets[0],message:'CLIP_001 的入画位置与起幅构图冲突；请核实。'}],
 patches:[{path:['shot_camera_specs',0,'lighting','key_light'],basis:'creative',value:'待核的光向'}]}
async function probe(first,second){
 const draft={shot_camera_specs:ids.map(shot_id=>({shot_id,lighting:{key_light:'天空光'}}))}
 const prompts=[]
 let report
 await assert.rejects(reviewStage({stage:'crew_cinematographer',role_id:'05',draft,
  ticketScope:{ids,owners:['04'],clips:ids.map(shot_id=>({shot_id}))},redesignScope:{key:'shot_camera_specs',ids},
  selection:{provider:'fixture',model:'offline'},allowPatch:(path,_,value)=>crewPatchAllowed(path,value),
  bridge:{stageReview:true,completeJson:async({prompt})=>{
    prompts.push(JSON.parse(prompt))
    return prompts.length===1?first:second
  }}}),e=>{report=e.report;return e.code==='STAGE_REVIEW_BLOCKED'})
 assert.deepEqual(report.changes,[])
 return {report,prompt:prompts[1]}
}
test('摄影同镜混交，按明确字段和行号要求重新交两张票，保留原问题，不直接套用补丁',async()=>{
 const {prompt,report}=await probe(input,{decision:'route',issues,tickets,patches:[]})
 assert.equal(prompt.correction.mixed,true)
 assert.match(prompt.rule,/2张.*patches/u)
 assert.deepEqual(prompt.correction.targets.map(t=>[t.owner,t.ids]),[['04',[ids[0]]],['05',[ids[0]]]])
 assert.equal(report.attempts,2)
 assert.equal(report.tickets[0].message,issues[0])
 assert.equal(report.localRepairs[0].message,issues[1])
})
test('字段、上游引文、责任岗和镜号不一致时不可推断，纠正仍不可漏票',async()=>{
 for(const edit of [x=>x.patches[0].path[1]=1,x=>x.tickets[0].message='CLIP_001：另一个问题',
  x=>x.issues[1]='主光方向不清',x=>x.tickets[0].shot_ids=[ids[1]],x=>x.tickets[0].owner='05']){
   const a=structuredClone(input);edit(a)
   const {prompt}=await probe(a,a)
   assert.ok(!prompt.correction.mixed,String(edit))
 }
 const {report}=await probe(input,{decision:'route',issues,tickets:tickets.slice(1),patches:[]})
 assert.deepEqual(report.tickets,[])
 assert.equal(report.localRepairs,undefined)
})
