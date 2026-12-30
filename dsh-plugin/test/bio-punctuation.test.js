import test from 'node:test'
import assert from 'node:assert/strict'
import {reviewStage} from '../src/stage-review.mjs'

const issue='character_bios[0].evidence 与本版正文不逐字一致：正文该处以分号「；」结束，小传引文用了句号「。」。'
async function verify(note,old='刘叔递信。',value='刘叔递信；'){
 const stop=new Error('inspect')
 let visits=0,second
 await assert.rejects(reviewStage({stage:'story_preview',selection:{provider:'fixture',model:'offline'},
  draft:{body:'刘叔递信；小方开门。',character_bios:[{evidence:old}]},storyEvents:true,proseRecheck:true,repairLimit:4,verifyLastRepair:true,
  bridge:{stageReview:true,completeJson:async req=>{
    if(!visits++)return {decision:'repair',issues:[note],patches:[{path:['character_bios',0,'evidence'],value,basis:'source'}]}
    second=JSON.parse(req.prompt)
    throw stop
  }}}),e=>e===stop)
 assert.equal(visits,2)
 assert.equal(second.draft.character_bios[0].evidence,value)
 return second.feedback
}
test('小传引文仅句末标点已核实，复审依据当前值',async()=>{
 for(const note of [issue,issue.replace('该处','引文'),issue.replaceAll('分号','逗号').replace('；','，')]){
   const feedback=await verify(note)
   if(note.includes('逗号')) assert.ok(feedback.includes(note))
   else {
     assert.match(feedback.join(),/证据摘录已更新/u)
     assert.ok(!feedback.includes(note))
   }
 }
})
test('标点变更不能消除内容或归属异议，意见和补丁必须同一行且逐字相符',async()=>{
 for(const [note,old,value] of [[issue+'人物有误。'],[issue.replace('[0]','[1]')],[issue.replace('分号','逗号')],[issue,'刘叔接信。'],[issue,undefined,'刘叔递信，']])
   assert.ok((await verify(note,old,value)).includes(note))
})
