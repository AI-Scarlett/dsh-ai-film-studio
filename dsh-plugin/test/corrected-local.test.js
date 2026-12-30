import {reviewStage} from '../src/stage-review.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'

const ids=['CLIP_001','CLIP_002']
const issue='多余身份参考，核对当前蒸屉特写。'
const ticket=(owner,shot_ids,message)=>({decision:'route',issues:[issue],patches:[],tickets:[{owner,shot_ids,message,code:'prompt'}]})
function check(original,corrected){
 let n=0
 return reviewStage({stage:'crew_image_prompt',role_id:'10',selection:{provider:'local',model:'mock'},
   ticketScope:{owners:['04'],ids,clips:ids.map(shot_id=>({shot_id}))},redesignScope:{ids,key:'image_tasks'},
   draft:{image_tasks:ids.map(shot_id=>({shot_id}))},bridge:{stageReview:true,completeJson:async()=>n++?corrected:original}})
}
test('correcting local ticket quotation can request a fresh design solely for the original shot',async()=>{
 const shot=ids.slice(1)
 await assert.rejects(check(ticket('10',shot,'换说法'),ticket('10',shot,issue)),e=>
   e.code==='STAGE_REVIEW_BLOCKED' && e.report.redesign?.reason==='self_route' &&
   e.report.redesign.ids.join()==='CLIP_002' && e.report.remaining.includes(issue))
})
test('corrections cannot substitute a shot, widen a local ticket or appropriate an upstream decision',async()=>{
 for(const [owner,scope] of [['10',ids],['10',[ids[0]]],['10',['OTHER']],['04',[ids[1]]]]){
   await assert.rejects(check(ticket(owner,[ids[1]],'换说法'),ticket('10',scope,issue)),
     e=>e.code==='STAGE_REVIEW_BLOCKED' && !e.report.redesign && e.report.status==='blocked')
 }
})
