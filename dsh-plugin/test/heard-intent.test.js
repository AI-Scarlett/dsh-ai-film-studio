import test from 'node:test'
import assert from 'node:assert/strict'
import {checkExtraction} from '../src/story-evidence.mjs'
import {reviewCrewBatch} from '../src/crew/semantic-review.mjs'
import {ROLES} from '../src/crew/roles.mjs'
const line='太守闻其善辩，欲先试其才。'
const visual=['太守闻其善辩','太守欲先试其才']
const inspect=(q,items=visual,speech=[])=>checkExtraction({world_and_assets:{core_scenes:[{}]},visual_events:[{required_visual_evidence:items,speech}]},{events:[q],body:q}).filter(e=>e.field.endsWith('required_visual_evidence'))
test('听闻和意图原句照抄到可见证据时，仅退回该项',()=>{
 assert.deepEqual(inspect(line).map(e=>e.field),['visual_events.0.required_visual_evidence'])
 assert.match(inspect(line)[0].message,/知情.*画外音/u)
})
test('有反应、具体传讯、声源或引用时不推断无视觉依据',()=>{
 for(const input of [[line,['太守抬头注视来人']],['太守听见脚步，欲起身。'],['他道：「太守闻其善辩，欲先试其才。」'],['太守读信，欲先试其才。'],[line,visual,[{speaker:'太守',text:'善辩'}]],[line,[]]])
   assert.deepEqual(inspect(...input),[])
})
test('无对白的听闻意图镜头须提示导演区分观众与人物，保留原文边界',async()=>{
 const shot={shot_id:'CLIP_001',character_ids:['C1'],prop_ids:[],dialogue_ids:[],dialogue_mode:'none',action:'太守闻其善辩，神色一敛，欲先试其才。',staging:{timeline:[]}}
 const row={shot_id:shot.shot_id,action:'太守看向门口',camera:'朝向太守',sound_design:'庭院风声',goal:'建立态度',info_change:'神色变化',narrative_purpose:'开场'}
 for(const mode of ['none','voice_over']){
  let system
  await assert.rejects(reviewCrewBatch({role:ROLES.find(r=>r.id==='04'),batch:[{...shot,dialogue_mode:mode}],draft:{shots:[row]},autoDraft:true,checkShot:()=>[],selection:{provider:'fixture',model:'offline'},
    bridge:{stageReview:true,completeJson:async r=>{system=r.system;throw Error('stop')}}}),/stop/u)
  assert.equal(system.includes('人物知情不等于观众知情'),mode==='none')
 }
})
