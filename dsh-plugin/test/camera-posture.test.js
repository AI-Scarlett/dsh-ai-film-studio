import test from 'node:test'
import assert from 'node:assert/strict'
import {cameraPostureError} from '../src/crew/camera-posture.mjs'

const camera={shot_id:'S1',camera_height:'约1.4米，接近两人坐站交流时的视线高度'}
function director(){
  return {shot_id:'S1',action:'两人交换眼神',spatial_lock:{
    positions:[{character_id:'A',screen_side:'left',world_mark:'甲站位'},{character_id:'B',screen_side:'right',world_mark:'乙站位'}],
    layout:{points:{甲站位:[0,0],乙站位:[1,0]},furniture:[{name:'柜台'}]}
  }}
}

test('05 flags a mixed-posture claim only against two registered standing marks or explicit standing',()=>{
  const d=director()
  assert.match(cameraPostureError(camera,d),/甲站位、乙站位.*仅修正 camera_height.*保留原机高/u)
  delete d.spatial_lock.layout
  assert.equal(cameraPostureError(camera,d),'')
  d.action='两人都站在柜台旁'
  assert.match(cameraPostureError({...camera,camera_height:'一人坐一人站的对话高度'},d),/两人站立/u)
  d.action=''
  d.spatial_lock.positions.forEach(p=>p.posture='站立')
  assert.match(cameraPostureError(camera,d),/两人站立/u)
})

test('05 leaves seating, ambiguous marks, transitions, offscreen and other shots alone',()=>{
  for(const mutate of [
    d=>{d.shot_id='S2'},
    d=>{d.action='两人站在门口，甲随后坐下'},
    d=>{d.spatial_lock.match_in='乙刚站起来'},
    d=>{d.end_state={position_and_orientation:'甲蹲下'}},
    d=>{d.spatial_lock.positions[1].world_mark='驾驶座'},
    d=>{d.spatial_lock.positions[1].screen_side='offscreen'},
    d=>{d.spatial_lock.positions[1].character_id='A'},
    d=>{d.spatial_lock.positions.push({character_id:'C',screen_side:'center'})},
    d=>{d.spatial_lock.layout.points.乙站位=[0,0]},
    d=>{d.spatial_lock.layout.furniture.push({name:'小凳'})}
  ]){
    const d=director()
    mutate(d)
    assert.equal(cameraPostureError(camera,d),'',String(mutate))
  }
  for(const camera_height of ['约1.4米，接近两人交流时的视线高度','坐姿眼平高度','避免一坐一站的构图','坐站皆可','1.4m'])
    assert.equal(cameraPostureError({...camera,camera_height},director()),'')
})
