import {test} from 'node:test'
import assert from 'node:assert/strict'
import {LlmBridge,LlmBridgeError} from '../src/llm.mjs'
import {createRunStore,runAutomatic} from '../src/production/automatic.mjs'

const invalid='{"title":"not-for-display","body":}'
async function simulate(t,{text=invalid,metrics={},limit=2,maxRepairPasses=4,forged=false}={}){
 const store=createRunStore(':memory:'),requests=[]
 t.after(()=>store.close())
 const selection={provider:'local',model:'fixture'}
 const bridge={stageReview:true,current:()=>selection,async completeJson(req){
   requests.push(req)
   req.onUsage({status:'success',output_chars:text.length,observed_output_tokens:10,...metrics})
   if(forged)throw new LlmBridgeError('invalid','LLM_BAD_JSON',{kind:'bad_syntax',output_chars:text.length})
   return LlmBridge.prototype.completeJson.call({complete:async()=>text},req)
 }}
 const runId='format-repair-0001'
 const result=await runAutomatic({runId,selection,text:'客至，执壶而还。',options:{targetSec:32,inputKind:'prose',storyMode:'faithful',
  approvalMode:'unattended',maxRequests:limit,maxRepairPasses}},{store,bridge})
 return {result,requests,state:store.read(runId)}
}
test('仅已完成、已计量的本地解析失败可交原岗重做一次，独立计费，不回送无效输出',async t=>{
 const {result,requests,state}=await simulate(t)
 assert.equal(requests.length,2,result.error)
 assert.equal(result.usage.requests,2)
 assert.equal(result.usage.failed,2)
 assert(!state.unattended.uncertain)
 assert.equal(state.storyFlow.formatRepairs.length,1)
 assert.equal(state.storyFlow.formatRepairs[0].status,'failed')
 assert.equal(requests[0].prompt,requests[1].prompt)
 assert.notEqual(requests[0].system,requests[1].system)
 assert.match(requests[1].label,/格式返修/u)
 assert(requests.every(q=>q.retryOnBadJson===false))
 assert(!JSON.stringify(requests[1]).includes('not-for-display'))
 assert(!JSON.stringify(result).includes('not-for-display'))
 assert.equal(result.status,'blocked')
 assert.equal(result.approved,false)
})
test('无回执、伪造、未闭合、部分返回、计费待核和上限不追加模型请求',async t=>{
 for(const opt of [{forged:true},{text:'{"body":"test'},{metrics:{partial:true}},{metrics:{billing_uncertain:true}},
   {metrics:{status:'error'}},{metrics:{output_chars:1}},{metrics:{observed_output_tokens:0}},{limit:1},{maxRepairPasses:0}]){
  const {requests,result,state}=await simulate(t,opt)
  assert.equal(requests.length,1,JSON.stringify(opt))
  assert.equal(result.usage.requests,1)
  assert.equal(result.status,'blocked')
  if(!opt.limit && opt.maxRepairPasses!==0)assert.equal(state.unattended.uncertain,true)
 }
})
