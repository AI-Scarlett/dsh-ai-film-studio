import test from 'node:test'
import assert from 'node:assert/strict'
import {spatialFindings} from '../src/crew/spatial.mjs'

function check(left,right,cut_type='reframe',extra={}){
 const shot=(shot_id,camera_side)=>({shot_id,scene_id:'R',character_ids:[],spatial_lock:{
   axis_id:'table',camera_side,camera_anchor:'窗框',camera_facing:'案几',positions:[],reference_ids:[],
   cut_type,transition_reason:'沿桌缘重新定位',match_in:'桌缘',match_out:'桌缘'}})
 const shots=[shot('P',left),{...shot('Q',right),...extra}]
 return spatialFindings('04',{shots},shots).filter(r=>r.code==='axis_flip')
}
test('同场重构图和匹配剪辑均核对机位侧别，中性机位不能隐式改侧',()=>{
 for(const cut of ['match','reframe'])
  for(const left of ['A','B','neutral'])for(const right of ['A','B','neutral']){
   const results=check(left,right,cut)
   assert.equal(results.length,left===right?0:1,left+'→'+right+' '+cut)
   if(left!==right && [left,right].includes('neutral')){
    assert.equal(results[0].shot_id,'Q')
    assert.match(results[0].message,/neutral.*reestablish/u)
   }
  }
})
test('明确重建、时间中断和不同场景不误用同场轴线规则',()=>{
 assert.deepEqual(check('A','neutral','reestablish'),[])
 assert.deepEqual(check('neutral','B','reframe',{discontinuity_reason:'次日'}),[])
 assert.deepEqual(check('A','neutral','reframe',{scene_id:'E'}),[])
})
