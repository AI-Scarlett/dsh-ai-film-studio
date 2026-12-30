import test from 'node:test'
import assert from 'node:assert/strict'
import {reviewCrewBatch} from '../src/crew/semantic-review.mjs'
import {ROLES} from '../src/crew/roles.mjs'
const prev={shot_id:'CLIP_007',scene_id:'L1',character_ids:['C1'],prop_ids:['P1']}
const next={shot_id:'CLIP_008',scene_id:'L1',character_ids:['C1'],prop_ids:[],dialogue_mode:'on_screen'}
async function check(id,shot=next,first=prev){
 let brief
 const batch=id==='04'?[shot]:[]
 await assert.rejects(reviewCrewBatch({role:ROLES.find(r=>r.id===id),batch,continuityPlan:[first,shot],draft:id==='04'?{shots:[shot]}:{costumes:[],props:[]},
   autoDraft:true,vendor:'seedance25@vercel-gateway',checkShot:()=>[],selection:{provider:'fixture',model:'offline'},
   bridge:{stageReview:true,completeJson:async req=>{brief=req.system;throw Error('offline-stop')}}}),/offline-stop/)
 return brief
}
test('导演及道具岗位都能区分参考图空表和持物矛盾，明确上游动作错误仍需退回',async()=>{
 for(const id of ['04','09']){
  const brief=await check(id)
  assert.match(brief,/CLIP_007→CLIP_008.*空表不能单独证明.*实质矛盾/u)
  if(id==='04')assert.match(brief,/复演.*repair/u)
 }
})
test('换场、换人、没有上镜依据或本镜已绑定时不提示空表',async()=>{
 for(const change of [{scene_id:'L2'},{character_ids:['C2']},{prop_ids:['P1']},{dialogue_mode:'none'}])
  assert.doesNotMatch(await check('04',{...next,...change}),/空表不能单独证明/u)
 assert.doesNotMatch(await check('09',next,{...prev,prop_ids:[]}),/空表不能单独证明/u)
})
