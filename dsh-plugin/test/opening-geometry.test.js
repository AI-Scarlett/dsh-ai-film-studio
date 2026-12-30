import assert from 'node:assert/strict'
import test from 'node:test'
import {openingCutGuide} from '../src/crew/semantic-review.mjs'

function guide(eye,target=[0,0],position=[0,0],overrides={}){
  const shot={shot_id:'CLIP_001',spatial_lock:{cut_type:'reestablish',view:{eye,target,hfov:50},
    positions:[{character_id:'C001',world_mark:'站位'}],layout:{points:{站位:position}},...overrides}}
  return openingCutGuide([shot],[shot],{shots:[shot]})
}
test('首镜把相对站位的机位方向与摄影机拍摄方向分开，不能反推视线',()=>{
  assert.match(guide([2,0]),/机位在站位以东，镜头向西.*画中.*不能推断人物朝向或视线/u)
  assert.match(guide([0,-4],[0,2],[0,2]),/机位在站位以南，镜头向北/u)
  assert.match(guide([-3,0],[0,1]),/机位在站位以西，镜头向东北/u)
  assert.match(guide([2,1],[4,1],[3,1]),/机位在站位以西，镜头向东/u)
})
test('单人首镜不将画外、无效或有歧义的站位变成建轴证据',()=>{
  for(const result of [guide([0,0]),guide([1,0],[0,0],[2,0]),guide([1,0],[0,0],[0,5]),
    guide([2,0],[0,0],null),guide([2,0],[0,0],[0,0],{positions:[{},{}]}),
    guide([2,0],[0,0],[0,0],{cuts:[{}]}),guide([2,0],[0,0],[0,0],{layout:{points:{}}})]){
    assert.match(result,/无前场/u)
    assert.doesNotMatch(result,/机位在站位/u)
  }
})
