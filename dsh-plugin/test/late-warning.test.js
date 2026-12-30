import test from 'node:test'
import assert from 'node:assert/strict'
import {reviewStage} from '../src/stage-review.mjs'

const line='CLIP_005：台词窗口为1.053秒；按预排3.8字/秒估算，自然试读可能偏紧，但尚无实测截词证据，暂不判为硬错误。'
const ids=['CLIP_005','CLIP_006']
const warn=()=>({decision:'warn',issues:[line],patches:[],tickets:[
  {owner:'04',code:'speech_window',shot_ids:[ids[0]],message:line}]})
function run(final,compact=false){
  let n=0
  return reviewStage({stage:'crew_acting_coach',role_id:'06',verifyLastRepair:true,
    draft:{note:'初稿'},source:'原始资料',selection:{model:'offline'},
    ticketScope:{ids,owners:['04'],clips:ids.map((shot_id,i)=>({shot_id,dialogue_ids:['D'+i]}))},
    bridge:{stageReview:true,completeJson:async({prompt,system})=>{
      const data=JSON.parse(prompt)
      if(++n<=3)return {decision:'repair',issues:['调整'],patches:[{path:['note'],value:String(n),basis:'format'}]}
      const answer=warn()
      if(n===4){answer.tickets[0].message='预排紧，宜试读。';return answer}
      assert.deepEqual(data.correction.issue_ids,['I1'])
      assert.match(system,/只纠正提醒工单/)
      assert.match(data.rule,/decision:"warn"/)
      answer.issue_ids=['I1']
      if(n===5){
        assert.equal(data.draft,undefined)
        if(!compact)return {...answer,decision:'repair'}
      }else{
        assert.equal(n,6)
        assert.equal(data.draft.note,'3')
        assert.equal(data.source,'原始资料')
      }
      final?.(answer)
      return answer
    }}})
}
test('末轮试读工单纠正只保留提醒，确需全文时允许一次复阅',async()=>{
  for(const compact of [true,false]){
    const {report}=await run(undefined,compact)
    assert.equal(report.status,'warning')
    assert.equal(report.changes.length,3)
    assert.equal(report.attempts,compact?5:6)
    assert.deepEqual(report.tickets,[{...warn().tickets[0],severity:'warning'}])
  }
})
test('末轮补全文不能放行、换镜、丢失实测问题或无限申请全文',async()=>{
  for(const edit of [a=>a.decision='pass',a=>a.tickets[0].shot_ids=[ids[1]],
    a=>a.issues[0]+='复测确认漏词。',a=>a.tickets[0].message+='台词缺失。',a=>a.decision='repair']){
    await assert.rejects(run(edit),e=>e.code==='STAGE_REVIEW_BLOCKED' && e.report.attempts===6)
  }
})
