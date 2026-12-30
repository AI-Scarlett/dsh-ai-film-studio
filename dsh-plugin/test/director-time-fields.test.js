import test from 'node:test'
import assert from 'node:assert/strict'
import {reviewStage} from '../src/stage-review.mjs'
import {crewPatchAllowed} from '../src/crew/semantic-review.mjs'

test('导演误改只读时间线时指明本镜字段和现值，保留整批回滚与独审',async()=>{
  const ids=['CLIP_001','CLIP_002']
  const shots=ids.map(shot_id=>({shot_id,duration_sec:4.5,staging:{windowSec:4},
    spatial_lock:{transition_reason:'原转场'}}))
  for(const field of ['staging','duration_sec','character_ids']){
    const seen=[]
    const proposal={decision:'repair',issues:['核对画外站位与镜头时长'],patches:[
      {path:['shots',1,'spatial_lock','transition_reason'],value:'新转场',basis:'creative'},
      {path:['shots',1,field,...(field==='staging'?['windowSec']:[])],value:9,basis:'creative'}
    ]}
    await assert.rejects(reviewStage({stage:'crew_director',role_id:'04',selection:{model:'offline'},draft:{shots},
      allowPatch:(path,_,value)=>path[2]!=='character_ids' && crewPatchAllowed(path,value),verifyLastRepair:true,
      redesignScope:{key:'shots',ids},validate:()=>[],
      bridge:{stageReview:true,async completeJson({prompt}){
        seen.push(JSON.parse(prompt))
        return structuredClone(proposal)
      }}}),/超出可改范围|仍未通过|未应用|站位|时长/u)
    assert.deepEqual(seen[1].draft.shots,shots)
    assert.equal(shots[1].spatial_lock.transition_reason,'原转场')
    const feedback=seen[1].feedback.join('')
    if(field==='character_ids')assert.doesNotMatch(feedback,/本岗只读的时间字段/u)
    else{
      assert.ok(feedback.includes('shots[1].'+field))
      assert.match(feedback,/staging.*只读.*\[4\.5,4\]/u)
    }
  }
})
