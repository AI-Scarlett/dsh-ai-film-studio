import test from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as turn} from 'node:timers/promises'
import {withRecovery} from '../src/production/recovery.mjs'
import {LlmBridge} from '../src/llm.mjs'

const fault=(code='LLM_CALL_FAILED',extra={})=>Object.assign(new Error('private provider response'),{code,...extra})
function clock(){
  let t=50
  const events=[],delays=[],state={}
  return {events,delays,state,now:()=>t,onEvent:e=>events.push(e),wait:async ms=>{delays.push(ms);t+=ms}}
}

test('bounded exponential recovery preserves the unwrapped response and original failure',async()=>{
  const ctx=clock(), value={completed:true},attempts=[]
  const response=await withRecovery(n=>{attempts.push(n);if(n<4)throw fault('ECONNREFUSED');return value},{...ctx,threshold:6,maxAttempts:4,maxDelayMs:3000})
  assert.equal(response,value);assert.deepEqual(attempts,[1,2,3,4]);assert.deepEqual(ctx.delays,[1000,2000,3000])
  assert.equal(ctx.state.failures,0)
  const error=fault('LLM_RATE_LIMITED')
  await assert.rejects(withRecovery(()=>{throw error},{...ctx,maxAttempts:1}),e=>e===error && e.code==='LLM_RATE_LIMITED' && e.recoveryStop)
  assert.ok(!JSON.stringify(ctx.events).includes('private'))
})

test('explicit budget, authorization, cancellation, partial output and unknown billing are not retried',async()=>{
  for(const [code,extra] of [
    ...['DAILY_TOKEN_BUDGET_EXCEEDED','LLM_AUTH_FAILED','USAGE_STORE_UNAVAILABLE','LLM_INSUFFICIENT_BALANCE','LLM_ABORTED','LLM_CONTENT_BLOCKED','LLM_MODEL_UNAVAILABLE'].map(code=>[code,{status:503}]),
    ['LLM_CALL_FAILED',{}],['LLM_TIMEOUT',{}],['LLM_IDLE_TIMEOUT',{details:{output_chars:0}}],['LLM_CALL_FAILED',{status:502}],
    ['LLM_CALL_FAILED',{status:503,details:{output_chars:2}}],['LLM_RATE_LIMITED',{details:{billing_uncertain:true}}],['LLM_CALL_FAILED',{status:503,billed:true}],['ECONNRESET',{accepted:true}],['LLM_CALL_FAILED',{status:401,details:{status:503}}]
  ]){
    const ctx=clock();let count=0;const err=fault(code,extra)
    await assert.rejects(withRecovery(()=>{count++;throw err},ctx),e=>e===err && e.recoveryStop)
    assert.equal(count,1,code);assert.equal(ctx.delays.length,0)
  }
  const ctx=clock();await assert.rejects(withRecovery(()=>{throw fault('LLM_RATE_LIMITED')},{...ctx,getUsage:()=>({output_chars:1})}),{code:'LLM_RATE_LIMITED'})
  assert.deepEqual(ctx.delays,[])
  const invalid=fault('LLM_BAD_JSON');await assert.rejects(withRecovery(()=>{throw invalid},ctx),e=>e===invalid && !e.recoveryStop)
})

test('cancel before dispatch or during cooldown never posts a second request',async()=>{
  const c=new AbortController(), ctx=clock();let count=0
  const run=()=>withRecovery(()=>{count++;throw fault('LLM_RATE_LIMITED')},{...ctx,signal:c.signal,wait:()=>new Promise(()=>{})})
  const active=run();await turn();c.abort();await assert.rejects(active,{name:'AbortError'})
  await assert.rejects(run(),{name:'AbortError'});assert.equal(count,1)
})

test('one probe only, no cross-run state; circuit can survive a restart',async()=>{
  const ctx=clock();let release,attempts=0
  const one=withRecovery(()=>{attempts++;if(attempts===1)throw fault('LLM_CALL_FAILED',{details:{status:503}});return 'ok'},
    {...ctx,threshold:1,wait:()=>new Promise(done=>{release=done})})
  await turn();assert.equal(ctx.state.openUntil,15050)
  let secondSent=0
  const two=withRecovery(()=>{secondSent++;return 'second'},ctx)
  await turn();assert.equal(secondSent,0)
  assert.equal(await withRecovery(()=>42,clock()),42)
  const restored=JSON.parse(JSON.stringify(ctx.state))
  release();assert.equal(await one,'ok');assert.equal(attempts,2)
  assert.equal(await two,'second');assert.equal(secondSent,1)
  assert.equal(ctx.events.filter(e=>e.action==='probe').length,1)
  assert.deepEqual(ctx.state,{openUntil:0,failures:0})
  const ctx2=clock();let probes=0
  await assert.rejects(withRecovery(()=>{probes++;throw fault('SERVICE_UNAVAILABLE')},{...ctx2,state:restored}),{code:'SERVICE_UNAVAILABLE'})
  assert.deepEqual(ctx2.delays,[15000]);assert.equal(probes,1);assert.equal(restored.openUntil,30050)
})

test('probe followers are bounded, respect abort, and are not posted after a failed probe',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const ctx=clock(),c=new AbortController();let rejectProbe,other=0
  Object.assign(ctx.state,{failures:2,openUntil:49,lastCode:'LLM_RATE_LIMITED'})
  const first=withRecovery(()=>new Promise((_,reject)=>{rejectProbe=reject}),ctx)
  await turn()
  const follower=()=>{other++}
  const timed=assert.rejects(withRecovery(follower,{...ctx,probeWaitMs:50}),e=>e.code==='LLM_RATE_LIMITED' && e.details.not_dispatched)
  const cancelled=assert.rejects(withRecovery(follower,{...ctx,signal:c.signal}),{name:'AbortError'})
  const blocked=assert.rejects(withRecovery(follower,ctx),e=>e.details.not_dispatched && e.recoveryStop)
  c.abort();t.mock.timers.tick(50);await Promise.all([cancelled,timed]);assert.equal(other,0)
  rejectProbe(fault('SERVICE_UNAVAILABLE'));await Promise.all([assert.rejects(first,{code:'SERVICE_UNAVAILABLE'}),blocked]);assert.equal(other,0)
  assert.equal(ctx.events.filter(e=>e.action==='probe').length,1)
})

test('observe provider retry-after, never shorten an excessive delay',async()=>{
  const ctx=clock();await withRecovery(n=>{if(n===1)throw fault('LLM_RATE_LIMITED',{retryAfterMs:3100})},ctx)
  assert.deepEqual(ctx.delays,[3100]);await assert.rejects(withRecovery(()=>{throw fault('LLM_RATE_LIMITED',{retryAfterMs:60000})},ctx),{code:'LLM_RATE_LIMITED'})
  await assert.rejects(withRecovery(()=>assert.fail('premature request'),ctx),e=>e.details.retry_after_ms===60000)
  assert.deepEqual(ctx.delays,[3100])
})

const make=stream=>new LlmBridge({llm:{stream},defaultSelection:()=>({provider:'fixture',model:'test'})})
test('bridge keeps only whitelisted refusal evidence, not private headers, content or response',async()=>{
  let attempts=0
  const bridge=make(async function*(){
    if(++attempts===1)throw fault('provider-private',{status:503,headers:{authorization:'private'}})
    yield {type:'text-delta',text:'ok'}
  })
  const ctx=clock();assert.equal(await withRecovery(()=>bridge.complete({prompt:'x'}),ctx),'ok');assert.deepEqual(ctx.delays,[1000]);assert.equal(attempts,2)
  const refused=make(async function*(){yield {type:'finish',reason:{kind:'error',failure:{status:503,message:'private message',response:{secret:'private'},retryAfterMs:50}}}})
  await assert.rejects(refused.complete({prompt:'x'}),e=>e.code==='LLM_CALL_FAILED' && e.details.status===503 && e.details.retry_after_ms===50 && !JSON.stringify(e).includes('private'))
})

test('bridge never retries streams carrying usage, visible content or non-visible progress',async()=>{
  for(const part of [{type:'text-delta',text:'private'}, {type:'reasoning-delta',delta:'private'},{type:'usage',usage:{total_tokens:2}},{type:'usage',usage:{cost_usd:1}}]){
    const ctx=clock();let attempts=0
    const bridge=make(async function*(){attempts++;yield part;throw fault('overloaded_error',{status:503})})
    await assert.rejects(withRecovery(()=>bridge.complete({prompt:'x'}),ctx),e=>e.code==='LLM_CALL_FAILED' && e.details.retryable===false && !JSON.stringify(e).includes('private'))
    assert.equal(attempts,1);assert.deepEqual(ctx.delays,[])
  }
})

test('provider retry headers become a numeric floor, not raw metadata; nested billing flags still veto retry',async()=>{
  const ctx=clock();let count=0
  const bridge=make(async function*(){
    if(++count===1)throw fault('upstream',{response:{status:503,headers:{'Retry-After':'3',debug:'private'}}})
    throw fault('overloaded_error',{status:503,details:{charged:true}})
  })
  await assert.rejects(withRecovery(()=>bridge.complete({prompt:'test'}),ctx),e=>e.details.retryable===false && e.recoveryStop)
  assert.equal(count,2);assert.deepEqual(ctx.delays,[3000]);assert.ok(!JSON.stringify(ctx.events).includes('private'))
})

test('real host bridge keeps a provider job id out of error JSON but available to local resume',async()=>{
  const {rememberTask}=await import('../src/production/recovery.mjs')
  const bridge=make(async function*(){yield {type:'finish',reason:{kind:'error',failure:{status:503,task_id:'private-72'}}}})
  await assert.rejects(bridge.complete({prompt:'x'}),error=>{
    assert.doesNotMatch(JSON.stringify(error),/private-72/)
    const state={}
    assert.equal(rememberTask(state,error,null,{inputHash:'x'}),true)
    assert.equal(state.pendingTasks.x.id,'private-72')
    return true
  })
})
