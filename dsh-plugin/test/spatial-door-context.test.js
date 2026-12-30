import test from 'node:test'
import assert from 'node:assert/strict'
import {planSpatial} from '../src/production/spatial.mjs'
import {spatialFindings} from '../src/crew/spatial.mjs'

// Exercise both the initial planner and the director's missing-door check.
function check(action,expected){
  const source={shots:[],characters:[{id:'C'}],scenes:[{id:'L'}],props:[],intent:{locks:{}}}
  const clip={id:'S',action,locationId:'L',refs:['C']}
  const issues=planSpatial(source,[clip])
  assert.equal(clip.spatial.hinged,expected,action)
  assert.equal(issues.some(i=>i.code==='spatial_unresolved' && i.severity==='error'),expected,action)
  const row={shot_id:'S',scene_id:'L',action,character_ids:['C']}
  const spatial_lock={positions:[{character_id:'C',screen_side:'center',facing:'前',gaze_target:'桌面'}]}
  const findings=spatialFindings('04',{shots:[{...row,spatial_lock}]},[row])
  assert.equal(findings.some(i=>i.code==='door_geometry'),expected,action)
}

test('a guardroom is a location and light through a gap is not a moving door',()=>{
  for(const action of [
    '另一只手掀开门房里冒着热气的粥锅。',
    '他打开门房的抽屉。',
    '对门的门缝一亮，老人举着手电。',
    '门缝里忽然亮起一道白光。',
    '楼道灯灭了，门缝也一暗。'
  ])check(action,false)
})

test('guardroom and light cues do not hide contact or an aperture change',()=>{
  for(const action of [
    '一把拉开门，把理发椅转向父亲。',
    '笑着打开门，走廊空空荡荡。',
    '打开门房的木门。',
    '门缝一亮又敲门。',
    '门缝一亮，随后门缝由窄变宽。',
    '门缝一亮又慢慢变宽。',
    '推开门缝透出一道白光。',
    '掀开门房里的锅盖，随后关门。'
  ])check(action,true)
})
