import {test} from 'node:test'
import assert from 'node:assert/strict'
import {previewCrewArchive} from '../src/production/crew-preview.mjs'

const shot_id='CLIP_001'
const row=(role_id,key,props)=>({role_id,role_name:role_id,run_id:'example'+role_id,version:1,model:'offline',status:'DRAFT',data:{[key]:[{shot_id,...props}]}})
const director=row('04','shots',{action:'抬起手。',duration_sec:4})
const camera=row('05','shot_camera_specs',{focal_length:'错'})
const preview=(records,deferMissing=true,notes=[])=>previewCrewArchive({mode:'auto',records,deferMissing,notes,plannedClips:[{id:shot_id,durationSec:4,action:'抬起手。',modality:'t2v'}]})
test('未交付角色不按空行逐项报光学或空间缺陷，实际缺交与上游阻断仍保留',()=>{
 const reason={code:'stage_blocked',severity:'error',message:'导演修订未通过',responsible_agent:'04'}
 const result=preview([],true,[reason])
 assert.ok(result.issues.some(i=>i.code==='stage_blocked'))
 assert.ok(result.issues.some(i=>i.code==='missing_delivery'))
 assert.equal(result.issues.filter(i=>['optics','spatial_missing'].includes(i.code)).length,0)
})
test('已交付的不完整摄影或导演数据仍检查，完整验收不能跳过缺项',()=>{
 for(const [records,expected] of [[[camera],['optics']],[[director],['spatial_missing']],[[director,camera],['optics','spatial_missing']]]){
  const codes=new Set(preview(records).issues.map(i=>i.code))
  for(const code of ['spatial_missing','optics'])assert.equal(codes.has(code),expected.includes(code),code)
 }
 const strict=preview([],false)
 for(const code of ['spatial_missing','optics'])assert.ok(strict.issues.some(i=>i.code===code))
})
