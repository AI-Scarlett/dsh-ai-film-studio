import test from 'node:test'
import assert from 'node:assert/strict'
import {directorPositionError,spatialContract} from '../src/crew/spatial.mjs'
import {reviewStage} from '../src/stage-review.mjs'
const lock={layout:{points:{壤位:[-1,0],瑶位:[1,0]}},view:{eye:[0,-4],target:[0,0],hfov:70},
 positions:[{character_id:'C001',world_mark:'壤位',screen_side:'left'},{character_id:'C002',world_mark:'瑶位',screen_side:'right'}],reference_ids:['C002']}
const error=l=>directorPositionError(l,['C002'],new Set(['C001','C002']))
test('有平面图和机位时说明自动投影，不以手填画外代替核验',()=>{
 const before=structuredClone(lock)
 assert.match(spatialContract('04').cut,/screen_side=auto/u)
 for(const side of ['left','auto','offscreen']){
  const p=structuredClone(lock)
  p.positions[0].screen_side=side
  assert.match(error(p),/screen_side=auto.*投影.*offscreen.*C001 不在本片/u)
  assert.doesNotMatch(error(p),/明确标记 offscreen/u)
 }
 assert.deepEqual(lock,before)
 assert.match(error({...lock,layout:null,view:null}),/明确标记 offscreen/u)
})
test('新说明仍只容许据实定向退回已核实的站位镜头',async()=>{
 const ids=['CLIP_002','CLIP_003','CLIP_004']
 const msg='CLIP_002、CLIP_004：C001 不在本片 character_ids，删除该 positions 项会改动数组而非叶字段，保留则无法消除错误。请裁决能否保留画外站位。'
 const run=id=>reviewStage({stage:'crew_director',role_id:'04',selection:{provider:'local',model:'test'},
  draft:{shots:ids.map(shot_id=>({shot_id}))},redesignScope:{key:'shots',ids},
  validate:()=>[ids[0],ids[2]].map(k=>k+' '+error(lock).replace('C001',id)),
  bridge:{stageReview:true,completeJson:async()=>({decision:'clarify',issues:[msg],patches:[]})}})
 await assert.rejects(run('C001'),e=>e.report?.redesign?.ids?.join(',')==='CLIP_002,CLIP_004')
 await assert.rejects(run('C009'),e=>e.code==='STAGE_NEEDS_CONFIRMATION' && !e.report?.redesign)
})
