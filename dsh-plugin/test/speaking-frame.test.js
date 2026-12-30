import test from 'node:test'
import assert from 'node:assert/strict'
import {stagePerformance,physicalBeats,stagingDefects} from '../src/storyboard/staging.mjs'
import {directorBoundary} from '../src/crew/runner.mjs'

test('接话紧跟回应时不占用实物交接时间，保留后续真实交接',()=>{
  const stage={windowSec:1.993,limit:1,timeline:[]}
  for(const action of ['接住其话开始回应；对方听着。','接过他的话回答。','接住对方的话随即开口。','接过她的话头继续说。']){
    assert.deepEqual(physicalBeats(action),[],action)
    assert.deepEqual(stagingDefects(stage,{action}),[],action)
  }
  for(const action of ['接住其话筒开始回应','接住其话剧票','接住其话开始回应，随后接住茶杯','接住其递来的伞回答']){
    assert.deepEqual(physicalBeats(action).map(b=>b.verb),['接住'],action)
    assert.match(stagingDefects(stage,{action})[0],/3\.15/u)
  }
})
test('口型镜的通用构图理由不要求增加听者',()=>{
  const stage=stagePerformance({action:'甲回应',speaking:true,windowSec:2.406,speechSec:1.316})
  assert.match(stage.camera.reason,/口型.*眼线/u)
  assert.doesNotMatch(stage.camera.reason,/听者反应/u)
  assert.equal(stage.camera.primary,'static')
})
test('同场名单缩小时分清镜内固定和镜间重构图，保留真实冲突',()=>{
  const prev={shot_id:'V1',scene_id:'A',character_ids:['C001','C002']}
  const shot={shot_id:'V2',scene_id:'A',character_ids:['C001']}
  const text=directorBoundary(shot,prev)
  assert.match(text,/镜内固定.*reframe.*名单外.*反应.*原文.*退回/u)
  assert.doesNotMatch(directorBoundary({...shot,scene_id:'B'},prev),/镜内固定/u)
  assert.equal(directorBoundary(shot,{...prev,character_ids:shot.character_ids}),'')
  assert.doesNotMatch(directorBoundary(prev,shot),/镜内固定/u)
})
