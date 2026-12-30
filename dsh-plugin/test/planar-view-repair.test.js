import test from 'node:test'
import assert from 'node:assert/strict'
import {reviewStage} from '../src/stage-review.mjs'

async function run({xy=[1,2],basis='format',role='04',eye=[1,2,1.7],focus=false}={}){
  const shot_id='CLIP_001',prompts=[]
  const draft={shots:[{shot_id,audience_focus:'先看椅子再看人',spatial_lock:{view:{eye}}}]}
  const patch=focus?{path:['shots',0,'audience_focus'],basis,value:'同在构图中，视线落向演员'}:
    {path:['shots',0,'spatial_lock','view','eye'],value:xy,basis}
  const answer=await reviewStage({source:'固定机位',selection:{provider:'fixture',model:'offline'},
    role_id:role,stage:'crew_director',verifyLastRepair:true,allowPatch:()=>true,draft,
    redesignScope:{key:'shots',ids:[shot_id]},
    validate:v=>!focus && v.shots[0].spatial_lock.view.eye.length!==2?['机位须为二维']:[],
    bridge:{stageReview:true,completeJson:async({prompt})=>{
      const req=JSON.parse(prompt)
      prompts.push(req)
      return !focus && req.errors.length || prompts.length===1?
        {decision:'repair',issues:['重新核对导演草稿'],patches:[patch]}:{decision:'pass',issues:[],patches:[]}
    }}})
  return {prompts,answer,draft}
}
test('已复核的格式补丁可修复误填的三维机位，重验未改平面点且保留原记录',async()=>{
  const {prompts,answer,draft}=await run()
  assert.equal(prompts.length,2)
  assert.match(prompts[1].feedback.join(),/原 z.*\[0,"eye",1.7\].*不能派给05/u)
  assert.deepEqual(answer.draft.shots[0].spatial_lock.view.eye,[1,2])
  assert.deepEqual(draft.shots[0].spatial_lock.view.eye,[1,2,1.7])
})
test('投影修复拒绝移动机位、越权、非格式补丁和非数字高度',async()=>{
  for(const args of [{xy:[0,1]},{role:'05'},{basis:'creative'},{eye:[1,2,'1.7']},{eye:[1,2,3,4]}]){
    await assert.rejects(run(args),{code:'STAGE_REVIEW_BLOCKED'})
  }
})
test('观众注意力的先后与遮挡揭示须分开验证',async()=>{
  const {prompts}=await run({focus:true})
  assert.match(prompts[1].feedback.join(),/注意力仍可先后转移.*时序冲突/)
})
