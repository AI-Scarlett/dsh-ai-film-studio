import {test} from 'node:test'
import assert from 'node:assert/strict'
import {parseJsonLoose} from '../src/llm.mjs'

const inner={characters:[{name:'甲'}],core_props:[],core_scenes:[]}
const nested=JSON.stringify(inner)
const broken='{"world_and_assets":'+nested+',"visual_events":[{"description":"未结束"} }'
test('外层对象损坏时不把内部登记表、补丁或诊断片段当成完整结果',()=>{
 for(const source of [broken,'见[1]：'+broken,'以下为资料：'+broken,'```json\n'+broken+'\n```',
  '{"patches":[{"field":"private","value":"秘密"}',
  '[{"decision":"pass","issues":[],"patches":[]}', '{"draft":'+nested+', "body":"未闭合']){
  assert.throws(()=>parseJsonLoose(source),e=>{
   assert.equal(e.code,'LLM_BAD_JSON')
   assert.equal(e.details.kind,'bad_syntax')
   assert.doesNotMatch(e.message,/秘密|private|characters|decision/u)
   return true
  })
 }
})
test('外层结构完整时字符串中的围栏、推理标签和括号都原样保留',()=>{
 const obj={body:'```json [1,2,3]``` <think>故事原话</think> } ]',world_and_assets:inner}
 assert.deepEqual(parseJsonLoose(JSON.stringify(obj)),obj)
 assert.deepEqual(parseJsonLoose(JSON.stringify([obj])),[obj])
 assert.deepEqual(parseJsonLoose('说明[1]：'+nested+'。'),inner)
 assert.deepEqual(parseJsonLoose('说明：\n```json\n{world_and_assets:'+nested+',}\n```'),{world_and_assets:inner})
})
