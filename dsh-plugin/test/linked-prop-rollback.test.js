import assert from 'node:assert/strict'
import test from 'node:test'
import {developStory} from '../src/story-development.mjs'
import {events,body,prose,plan} from './fixtures/gate-evidence.mjs'

async function attempt(repairLimit){
 const sent=[]
 const result=await developStory({completeJson:async r=>{
  if(r.label.includes('圣经1'))return plan()
  if(r.label.includes('状态判读'))return {rows:[{id:'T1',kind:'conflict',quote:events[2],reason:'不确定到达码头前的实际交接。'}]}
  if(r.label.includes('圣经')){
   sent.push(r.prompt)
   return {patches:[
     {field:'visual_events.2.required_props',value:[]},
     {field:'visual_events.2.end_state',value:{}},
     {field:'visual_events.2.preconditions',value:{P1:'不应保留的单边状态'}}
   ]}
  }
  assert.fail('争议未解决，不能进入下游')
 }},{logline_idea:body},{prose,targetSec:25,repairLimit,faithfulProse:true,sparseStateReview:true})
 return {result,sent}
}
test('跨事件退回后，单边撤销道具不能污染已审事件表',async()=>{
 const {result}=await attempt(1)
 assert.equal(result.failed_items[0].code,'PATCH_REJECTED')
 assert.deepEqual(result.bible.visual_events[2].required_props,['P1'])
 assert.deepEqual(result.bible.visual_events[2].preconditions,{P1:'码头'})
 assert.deepEqual(result.bible.visual_events[2].end_state,{P1:'在码头找到'})
 assert.equal(result.handoff,null)
})
test('退回残缺补丁后仍把原始争议交给同一岗位，重复坏补丁及时停止',async()=>{
 const {result,sent}=await attempt(3)
 assert.equal(sent.length,2)
 assert.match(sent[1],/整份补丁未采用/u)
 assert.match(sent[1],/不确定到达码头前的实际交接/u)
 assert.doesNotMatch(sent[1],/不应保留的单边状态/u)
 assert.match(sent[0],/误登记.*required_props.*preconditions.*end_state/u)
 assert.equal(result.failed_items[0].code,'PATCH_REJECTED')
})
