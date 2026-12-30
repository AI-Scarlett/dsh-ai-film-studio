import test from 'node:test'
import assert from 'node:assert/strict'
import {motionEvidence} from '../src/production/motion-review.mjs'
import {scriptCastGuard} from '../src/production/script-cast.mjs'
import {validateStoryBible} from '../src/story-development.mjs'
const tasks=action=>{
 const state={tasks:new Map(),records:{},comprehensive:true}
 motionEvidence(state,{id:'M1',action})
 return [...state.tasks.values()].map(t=>t.clause)
}
test('试图套鞍不等于已套上，确实抬手、扣好和另有动作仍送审',()=>{
 for(const s of ['他试图给这匹马套上马鞍','旅人打算给白马装上鞍具','少年准备给黑马套上鞍具'])
  assert.deepEqual(tasks(s),[])
 for(const s of ['旅人给这匹白马套上马鞍','旅人试图给白马套上鞍具并扣好','旅人抬起马鞍试图给白马套上鞍具'])
  assert.ok(tasks(s).includes(s),s)
 assert.deepEqual(tasks('旅人试图给白马套上鞍具，随后将鞍具放回地面'),['随后将鞍具放回地面'])
})
test('已审故事改成意图后，分场不得重新写成已骑出',()=>{
 const original='将逃，以此马奔而鞴之，马见鞍，辄蹄啮不得近，乃止。'
 const world={characters:[]},story='旅人想骑马逃走，便要给它套鞍。'
 const events=[{event_id:'V1',source_quote:story}]
 const g=scriptCastGuard({original,story,world,events})
 const check=(text,dialogueIds=[])=>g.check('V1',{text,line:4,dialogueIds})
 assert.match(check('旅人骑着白马奔出。'),/V1 第4行.*受阻/u)
 assert.equal(check('旅人想骑白马奔出。'),undefined)
 assert.equal(check('旅人骑着白马奔出。',['D1']),undefined)
})
test('散文物件表与角色表不能为同一动物在同一个事件提供两个图号',()=>{
 const world={characters:[{character_id:'C1',name:'白马'}],core_props:[{prop_id:'P1',name:'白马'}],core_scenes:[]}
 const e={event_id:'V1',source_quote:'白马奔跑。',required_characters:['C1'],required_props:['P1'],preconditions:{P1:'圈中'},end_state:{P1:'跑出'}}
 const issues=()=>validateStoryBible({world_and_assets:world,visual_events:[e]}, {},{prose:{body:e.source_quote,events:[e.source_quote]}}).errors.filter(r=>r.code==='CAST_PROP_OVERLAP')
 assert.ok(issues().some(r=>r.field==='world_and_assets.core_props'))
 world.core_props[0].name='白马画像'
 assert.deepEqual(issues(),[])
 world.core_props[0].name='白马'
 e.required_characters=[]
 assert.deepEqual(issues(),[])
})
