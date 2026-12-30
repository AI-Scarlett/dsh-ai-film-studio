import assert from 'node:assert/strict'
import test from 'node:test'
import {backgroundProjection} from '../src/crew/semantic-review.mjs'
import {reviewStage} from '../src/stage-review.mjs'
const issue='CLIP_004 未明确背景位置'
const view={eye:[1,-3],target:[4,0],hfov:34}
const shot={shot_id:'CLIP_004',spatial_lock:{layout:{landmarks:['站台雨棚'],points:{站台雨棚:[4,2]}},view}}
test('only the point projects left. A cut recomputes the side and honors declared occlusion',()=>{
 const cuts=[{at:2,eye:[7,-3],target:[4,0],hfov:34},{at:4,...view,hidden:{站台雨棚:'挡住'}},{at:6,...view,hfov:9}]
 const detail=backgroundProjection([{...shot,spatial_lock:{...shot.spatial_lock,cuts}}],[issue])
 assert.match(detail,/不证明整件物体/)
 assert.deepEqual(JSON.parse(detail.slice(detail.indexOf('[['))).map(row=>row.slice(1)),
   [[0,'站台雨棚','画左'],[2,'站台雨棚','画右'],[4,'站台雨棚','登记遮挡'],[6,'站台雨棚','画外']])
})
test('no background inference from an unrelated issue, unregistered point or invalid camera',()=>{
 assert.equal(backgroundProjection([shot],['角色画面位置']),'')
 assert.equal(backgroundProjection([{shot_id:'S'},{...shot,spatial_lock:{...shot.spatial_lock,view:null}},
   {...shot,spatial_lock:{view,layout:{landmarks:['物'],points:{}}}}],[issue]),'')
})
test('only a substantive framing recheck receives projections. It can still reject the draft',async()=>{
 const seen=[]
 const bridge={stageReview:true,completeJson:async req=>{
   seen.push(JSON.parse(req.prompt).source)
   return seen.length===1?{decision:'repair',issues:[issue],patches:[{path:['shots',0,'camera_intent'],value:'身后',basis:'source'}]}:
     {decision:'clarify',issues:['与画面冲突'],patches:[]}
 }}
 await assert.rejects(reviewStage({bridge,stage:'crew_video_prompt',role_id:'11',verifyLastRepair:true,
   selection:{provider:'local',model:'test'},source:(_,ctx)=>'原始'+backgroundProjection([shot],ctx.feedback),
   draft:{shots:[{shot_id:'CLIP_004',camera_intent:'后景'}]},allowPatch:()=>true}),/画面冲突/)
 assert.equal(seen[0],'原始')
 assert.match(seen[1],/站台雨棚","画左/)
})
