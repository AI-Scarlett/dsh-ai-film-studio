import test from 'node:test'
import assert from 'node:assert/strict'
import {spatialFindings} from '../src/crew/spatial.mjs'
import {speechViews} from '../src/production/scene-space.mjs'
const view={eye:[0,-3],target:[0,0],hfov:60}
const reverse={...view,target:[0,-4]}
function shot(first,second,startSec=2,endSec=4){
  return {shot_id:'D1',duration_sec:5,dialogue:'你好',dialogue_character_id:'A',dialogue_mode:'on_screen',character_ids:['A'],
    staging:{speech:{startSec,endSec}},action_phases:[{t:'0-2'},{t:'2-5'}],spatial_lock:{
      layout:{points:{桌边:[0,0]}},view:first,cuts:[{...second,at:2,anchor:'门口',facing:'桌边'}],
      positions:[{character_id:'A',world_mark:'桌边',screen_side:'auto',facing:'门',gaze_target:'门口'}]}}
}
const issues=s=>spatialFindings('04',{shots:[s]},[s]).filter(f=>f.code==='speaker_visibility')
test('首镜为空、第二机位发言，首镜入画但开口前切走，两者分别判定',()=>{
  assert.deepEqual(issues(shot(reverse,view)),[])
  assert.match(issues(shot(view,reverse))[0].message,/2–4 秒/)
  assert.equal(issues(shot(reverse,view,0,2)).length,1)
  assert.equal(issues(shot(view,reverse,0,2)).length,0)
  assert.deepEqual(issues({...shot(view,reverse),dialogue_mode:'voice_over'}),[])
})
test('发声中途切换时保留各段的遮挡依据，交给审稿核对',()=>{
  const s=shot(view,{...view,hidden:{桌边:'屏风完全遮挡'}},1,3)
  assert.deepEqual(issues(s),[])
  assert.deepEqual(speechViews(s.spatial_lock,'@A',s.staging.speech).map(r=>[r.viewIndex,r.startSec,r.endSec,r.reason]),
    [[0,1,2,'visible'],[1,2,3,'occluded']])
  s.spatial_lock.cuts.push({...view,at:1})
  assert.equal(speechViews(s.spatial_lock,'A',s.staging.speech),undefined)
})
