import {test} from 'node:test'
import assert from 'node:assert/strict'
import {developStory,validateStoryBible} from '../src/story-development.mjs'
import {body,prose,plan} from './fixtures/gate-evidence.mjs'

function fixture(){
 const b=plan()
 b.visual_events[2].preconditions.P1='小秋库房'
 delete b.visual_events[0].scene_id
 return b
}
test('场景缺号只报缺项，有编号却未登记仍报引用错误',()=>{
 const b=fixture()
 b.visual_events[1].scene_id='  '
 b.visual_events[2].scene_id='L999'
 const errors=validateStoryBible(b,{}, {prose}).errors.filter(e=>e.field.endsWith('.scene_id'))
 assert.deepEqual(errors.map(e=>e.code),['SCHEMA','SCHEMA','LOCK'])
 assert.match(errors[2].message,/L999/u)
})
async function inspect(change,reply=()=>({patches:[]})){
 const b=fixture(),calls=[]
 change(b)
 const result=await developStory({completeJson:async r=>{
  calls.push(r)
  return calls.length===1?b:reply(calls.length)
 }},{logline_idea:body},{prose,faithfulProse:true,sparseStateReview:true,targetSec:25,repairLimit:2})
 return {result,calls}
}
test('仅缺场景编号且明确无法匹配时停止原样派单，保留每条证据和原表',async()=>{
 const {result,calls}=await inspect(b=>{b.visual_events[1].scene_id=''})
 assert.equal(calls.length,2)
 assert.equal(result.reason,'PRE_CHECK')
 assert.equal(result.status,'ABORTED')
 assert.equal(result.failed_items.length,2)
 for(const [index,item] of result.failed_items.entries()){
  assert.equal(item.field,'visual_events['+index+'].scene_id')
  assert.match(item.message,/未匹配/u)
  assert.equal(item.evidence,prose.events[index])
 }
 assert.deepEqual(result.bible.world_and_assets.core_scenes,plan().world_and_assets.core_scenes)
 assert.match(calls[0].system,/每条摘录.*场景编号/u)
})
test('其他错误、无效编号、格式不明的空答复不能触发场景缺项早停',async()=>{
 for(const [change,reply] of [
   [b=>{b.visual_events[1].importance=''},undefined],
   [b=>{b.visual_events[0].scene_id='L99'},undefined],
   [()=>{},()=>({patches:[],comment:'other'})],
   [()=>{},()=>({})]
 ]){
  const {result,calls}=await inspect(change,reply)
  assert.equal(calls.length,3)
  assert.equal(result.status,'ABORTED')
 }
})
