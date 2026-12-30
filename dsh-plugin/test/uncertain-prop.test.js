import test from 'node:test'
import assert from 'node:assert/strict'
import {stateErrors} from '../src/story-evidence.mjs'

const gap='此刻是否在场、由谁持有及具体位置未载。'
const sample=(start=gap,end=gap,props=[])=>({
 world_and_assets:{core_props:[{prop_id:'P1',name:'信件'}]},
 visual_events:[{event_id:'V1',required_actions:['回答'],required_props:props,
   preconditions:{P1:start,知情:'知情'},end_state:{P1:end,知情:'知情'}}]
})
const errors=b=>stateErrors(b,{production:true})
test('两端都只提是否在场未载，允许核实后撤去空占位，保留其他状态',()=>{
 const b=sample(),copy=structuredClone(b)
 const a=errors(b)
 assert.equal(a.length,1)
 assert.equal(a[0].field,'visual_events.0.required_props')
 assert.match(a[0].message,/P1.*是否在场.*preconditions.*end_state.*保留其他/u)
 assert.doesNotMatch(a[0].message,/须在 required_props 中登记/u)
 assert.deepEqual(b,copy)
 delete b.visual_events[0].preconditions.P1
 delete b.visual_events[0].end_state.P1
 assert.deepEqual(errors(b),[])
})
test('只缺位置、明确持有、未载货物、缺一端或已登记都不提示撤去占位',()=>{
 for(const [a,b] of [['位置未载','位置未载'],[gap,'在手中，地点未载'],['马车未载货物',gap],[gap,''],['是否在场未载，后来已交还。',gap]]){
   assert.match(errors(sample(a,b))[0].message,/须在 required_props 中登记 P1/u)
 }
 assert.deepEqual(errors(sample(gap,gap,['P1'])),[])
})
test('未载是否在场的各种表述只引导核实，仍保留结构错误',()=>{
 for(const value of ['原文未说明是否仍在场。','是否在场不详','此时是否在场及持有人未载。']){
  const a=errors(sample(value,value))
  assert.equal(a[0].code,'EVENT_STATE')
  assert.match(a[0].message,/核实.*实际参与.*无据/u)
 }
})
