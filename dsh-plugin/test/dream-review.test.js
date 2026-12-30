import test from 'node:test'
import assert from 'node:assert/strict'
import {reviewStage} from '../src/stage-review.mjs'

async function capture(events,body,old='小红问路',value='小红问路。'){
 const requests=[],stop=Error('checked')
 await assert.rejects(reviewStage({stage:'story_preview',selection:{provider:'fixture',model:'offline'},
  draft:{body,events,character_bios:[{evidence:old}]},source:{original:body},storyEvents:true,proseRecheck:true,repairLimit:4,verifyLastRepair:true,
  bridge:{stageReview:true,completeJson:async r=>{
    requests.push(r)
    if(requests.length>1)throw stop
    return {decision:'repair',issues:['称谓不一致，需核对归属。'],patches:[{path:['character_bios',0,'evidence'],value,basis:'source'}]}
  }}}),e=>e===stop)
 return requests
}
test('梦中与醒后跨场摘录只提示核实，已分开、题字或引语不提示',async()=>{
 const before='小红梦见旧宅。',middle='小红问路。',end='及觉，她立即敲门。'
 const body=before+middle+end
 const [r]=await capture([before,middle+end],body)
 assert.match(r.system,/events.*下标 1.*梦中.*醒后/u)
 for(const [events,story] of [[[before,middle,end],body],[[middle+end],middle+end],[[before,'甲说：「小红问路。及觉，她立即敲门。」'],before+'甲说：「小红问路。及觉，她立即敲门。」']]){
   const [other]=await capture(events,story)
   assert.doesNotMatch(other.system,/梦醒边界/u)
 }
})
test('已更新引文只确认字面，保留混合异议，未逐字匹配的引文不背书',async()=>{
 for(const value of ['小红问路。','小红看门。']){
   const [,req]=await capture([],'小红问路。','小红来问路。',value)
   const p=JSON.parse(req.prompt)
   assert.ok(p.feedback.includes('称谓不一致，需核对归属。'))
   assert.equal(p.feedback.some(x=>x.includes('已逐字匹配的引文下标 0')),value==='小红问路。')
 }
})
