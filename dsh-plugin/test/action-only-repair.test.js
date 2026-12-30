import {test} from 'node:test'
import assert from 'node:assert/strict'
import {developStory} from '../src/story-development.mjs'
import {body,prose,plan} from './fixtures/gate-evidence.mjs'
const action={field:'visual_events.1.required_actions',value:['小秋查阅名册']}
const extra=[{field:'visual_events[1].required_props',value:['P1']},{field:'visual_events.1.preconditions',value:{P1:'库房'}},{field:'visual_events.1.end_state',value:{P1:'库房'}}]
async function run(registered=false,attempts=1){
 const fixture=plan()
 const event=fixture.visual_events[1]
 event.required_actions=[]
 if(!registered){
   fixture.world_and_assets.core_props.pop()
   Object.assign(event,{required_props:[],preconditions:{},end_state:{}})
 }
 fixture.visual_events[2].preconditions.P1='小秋库房'
 const calls=[]
 const out=await developStory({completeJson:async r=>{
  calls.push(r)
  if(r.label.includes('圣经1'))return fixture
  if(r.label.includes('圣经2'))return {patches:[action,...extra]}
  if(r.label.includes('圣经3'))return {patches:[action]}
  return {}
 }},{logline_idea:body},{prose,faithfulProse:true,sparseStateReview:true,targetSec:25,repairLimit:attempts})
 return {calls,out}
}
test('只有空动作项且无登记物时，不得通过修动作夹带相邻物件',async()=>{
 const {calls,out}=await run()
 assert.equal(out.failed_items[0].code,'PATCH_REJECTED')
 assert.match(calls[1].prompt,/只补动作/u)
 assert.deepEqual(out.bible.visual_events[1].required_actions,[])
 assert.deepEqual(out.bible.visual_events[1].required_props,[])
 assert.deepEqual(out.bible.visual_events[1].end_state,{})
})
test('退回越权补丁后可以只改动作，不能在前轮错误登记上继续',async()=>{
 const {calls,out}=await run(false,2)
 assert.match(calls[2].prompt,/整份补丁未采用/u)
 assert.deepEqual(out.bible.visual_events[1].required_actions,action.value)
 assert.deepEqual(out.bible.visual_events[1].required_props,[])
})
test('原有道具参与的事件仍给出联动修复范围',async()=>{
 const {calls}=await run(true)
 assert.doesNotMatch(calls[1].prompt,/只补动作/u)
 assert.match(calls[1].prompt,/visual_events\.1\.preconditions/u)
})
