import test from 'node:test'
import assert from 'node:assert/strict'
import {LlmBridge} from '../src/llm.mjs'

const rule='{"checks":[{"rule_id":"AI_SAFETY_VIOLATION","status":"PASS","evidence":"例句"}]}'
function request(text){
 let calls=0
 const llm={async *stream(){
   assert.equal(++calls,1)
   yield {type:'text-delta',text}
   yield {type:'finish',reason:{kind:'stop'}}
 }}
 const bridge=new LlmBridge({llm,defaultSelection:()=>({provider:'fixture',model:'local'})})
 return bridge.completeJson({prompt:'x',retryOnBadJson:false})
}
test('审校编号与服务拒绝分开，截断和损坏的审校报告仍然阻断',async()=>{
 for(const text of [rule.slice(0,-3),rule.replace(',"evidence"', ' "evidence"')]){
   await assert.rejects(request(text),{code:'LLM_BAD_JSON'})
 }
})
test('正常审校走原解析路径，含规则编号的服务拒绝仍须停止',async()=>{
 assert.deepEqual(await request(rule),JSON.parse(rule))
 for(const text of ['blocked by safety policy','{"error":{"message":"content policy"}}',
   '{"message":"safety rejection"}',rule.slice(0,-3)+' blocked by safety policy',
   '{"error":{"message":"safety violation","rule_id":"AI_SAFETY_VIOLATION"}}']){
   await assert.rejects(request(text),{code:'LLM_CONTENT_BLOCKED'})
 }
})
