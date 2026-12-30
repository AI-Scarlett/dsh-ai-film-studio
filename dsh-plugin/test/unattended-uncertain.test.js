import test from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as turn} from 'node:timers/promises'
import {createRunStore,runAutomatic} from '../src/production/automatic.mjs'
import {onModelRoute} from '../src/production/model-queue.mjs'
import {canRestart} from '../src/production/unattended-restart.mjs'

const runId='uncertain-dispatch-010',selection={provider:'fixture',model:'offline'}
const text=['《河岸》','第一场 外 河岸 日',...Array.from({length:20},(_,i)=>'镜头'+(i+1)+' 小林望着远处。')].join('\n')
const options={approvalMode:'unattended',storyMode:'direct',maxRequests:10,concurrency:2}

async function simulate(scenario){
  const store=createRunStore(),calls=[]
  const bridge={async completeJson({label,onUsage,signal}){
    calls.push(label)
    const n=calls.length
    if(n===1){
      // The second lane has already scheduled a rate-limit retry.
      if(scenario==='retry')await turn()
      throw Object.assign(new Error('结算不明'),{code:'ETIMEDOUT'})
    }
    if(scenario==='retry' && n===2)
      throw Object.assign(new Error('限流'),{code:'LLM_RATE_LIMITED',status:429})
    await turn()
    signal.throwIfAborted()
    onUsage({observed_tokens:47,observed_cost_usd:0.01})
    return {summary:'已完成的批次',evidence:[12],cast:['小林'],shots:[],turns:[]}
  }}
  // Leave a single route slot free so the other reader is already queued.
  let release
  const gate=new Promise(resolve=>{release=resolve})
  const held=Array.from({length:scenario==='queue'?5:0},()=>onModelRoute(bridge,selection,null,()=>gate))
  try{
    const result=await runAutomatic({action:'start',runId,text,selection,options},{store,bridge})
    assert.equal(result.status,'blocked')
    const s=store.read(runId),requests=s.trace.filter(t=>t.kind==='request')
    const count=scenario==='queue'?1:2
    assert.equal(calls.length,count)
    assert.equal(s.usage.requests,count)
    assert.equal(requests.length,count)
    assert.equal(s.unattended.uncertain,true)
    assert.equal(s.unattended.restartSafe,false)
    assert.equal(canRestart(s),false)
    assert.deepEqual(store.restartCandidates(),[])
    await assert.rejects(runAutomatic({action:'resume',runId},{store,bridge}),/未结算/u)
    assert.equal(calls.length,count)
    return {s,requests}
  }finally{
    release()
    await Promise.all(held)
    store.close()
  }
}

test('同任务结算不明后，等待模型槽位的请求不得派发或预扣',async()=>{
  const {s}=await simulate('queue')
  assert.equal(s.usage.failed,1)
})
test('同任务结算不明后，已安排的限流重试不得派发或预扣',async()=>{
  const {s}=await simulate('retry')
  assert.equal(s.usage.failed,2)
  assert.ok(s.trace.some(t=>t.kind==='recovery' && t.action==='retry'))
})
test('同任务结算不明时已在途的回包、用量与费用仍须保存',async()=>{
  const {s,requests}=await simulate('drain')
  assert.deepEqual(requests.map(r=>r.status),['failed','returned'])
  assert.equal(s.reading.parts[1].first.summary,'已完成的批次')
  assert.equal(s.usage.observedTokens,47)
  assert.equal(s.usage.observedCostUsd,0.01)
  assert.equal(requests[1].usage.observedCostUsd,0.01)
})

test('供应商流已输出部分文本后中止，未取消本地信号也禁止再次提交',async t=>{
  const store=createRunStore()
  t.after(()=>store.close())
  let calls=0
  const bridge={async completeJson({onUsage,signal}){
    assert.ok(!signal?.aborted)
    calls++
    onUsage({output_chars:28})
    throw Object.assign(new Error('供应商中止'),{code:'LLM_ABORTED',details:{retryable:false,output_chars:28}})
  }}
  await runAutomatic({action:'start',runId,text,selection,options:{...options,concurrency:1}},{store,bridge})
  const s=store.read(runId)
  assert.ok(s.unattended.uncertain)
  await assert.rejects(runAutomatic({action:'resume',runId},{store,bridge}),/未结算/u)
  assert.equal(calls,1)
})
test('无输出且明确未派发的拒绝不记为费用未明，带计费风险的回执仍锁定',async()=>{
  const {unsettledFailure}=await import('../src/production/recovery.mjs')
  assert.equal(unsettledFailure({code:'LLM_AUTH_FAILED',not_dispatched:true,retryable:false}),false)
  assert.equal(unsettledFailure({code:'LLM_ABORTED',not_dispatched:true,retryable:false,output_chars:0}),false)
  assert.equal(unsettledFailure({code:'LLM_ABORTED',details:{billing_uncertain:true}}),true)
})
