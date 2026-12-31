import test from 'node:test'
import assert from 'node:assert/strict'
import {getEventListeners} from 'node:events'
import {setImmediate as turn} from 'node:timers/promises'
import {completionTiming,LlmBridge} from '../src/llm.mjs'

const selection={provider:'test',model:'fixture'}
const modelPricing={fixture:{id:'fixture-price',input_per_million_usd:1,output_per_million_usd:2}}
const ok=async function*(){yield {type:'text-delta',text:'ok'}}
const make=(stream=ok,usageStore,config={},onUsage)=>new LlmBridge({llm:{stream},defaultSelection:()=>selection,usageStore,onUsage},config)
const ledger=()=>({rows:[],recordMetric(metric){this.rows.push(metric)},summarizeMetrics({projectId}){
  return this.rows.filter(m=>!projectId || m.project_id===projectId).map(m=>({count:1,avg_input_chars:m.input_chars,avg_output_chars:m.output_chars,
    total_tokens:m.tokens_used ?? m.estimated_tokens,total_cost_usd:m.observed_cost_usd ?? m.estimated_cost_usd,unknown_cost_runs:Number(m.cost_status==='unknown')}))
}})

test('streaming retains separate provider token totals even when finish only repeats total',async()=>{
  const store=ledger()
  let calls=0
  const bridge=make(async function*(options){
    calls++
    assert.equal(options.maxTokens,8192)
    yield {type:'text-delta',text:'收到'}
    yield {type:'usage',usage:{prompt_tokens:100,completion_tokens:10250,total_tokens:10350}}
    yield {type:'finish',reason:{kind:'stop'},usage:{totalTokens:10350}}
  },store)
  assert.equal(await bridge.complete({prompt:'试读',maxTokens:8192}),'收到')
  assert.equal(calls,1)
  assert.equal(store.rows[0].tokens_used,10350)
  assert.equal(store.rows[0].observed_input_tokens,100)
  assert.equal(store.rows[0].observed_output_tokens,10250)
  assert.equal(store.rows[0].max_output_tokens,8192)
  assert.equal(store.rows[0].excess_output_tokens,2058)
})
test('default still accounts for usage without an implicit 500k ceiling or repeated budget queries',async()=>{
  const store=ledger()
  store.summarizeMetrics=()=>assert.fail('unlimited call need not request a total')
  const bridge=make(ok,store)
  assert.equal(bridge.projectBudgetChars,0)
  const large='x'.repeat(500001)
  assert.equal(await bridge.complete({project_id:'same',prompt:large}),'ok')
  assert.equal(await bridge.complete({project_id:'same',prompt:'more'}),'ok')
  assert.equal(store.rows[0].input_chars,500001)
  assert.equal(store.rows[0].token_count_status,'estimated')
  assert.equal(store.rows[0].cost_status,'unknown')
  assert.ok(!JSON.stringify(store.rows).includes(large))
  assert.equal(await make(ok,null,{projectBudgetChars:0}).complete({prompt:'x'}),'ok')
})

test('configured caps reserve before sending, never let a caller loosen them, fail closed on missing data',async()=>{
  const request={project_id:'demo',prompt:'abc',maxTokens:5,budget_chars:500}
  for(const [config,code] of [
    [{projectBudgetChars:20},'BUDGET_EXCEEDED'],[{projectBudgetTokens:6},'TOKEN_BUDGET_EXCEEDED'],
    [{projectBudgetUsd:1},'MODEL_PRICING_UNAVAILABLE'],[{modelPricing,projectBudgetUsd:0.000010},'COST_BUDGET_EXCEEDED'],
    [{projectBudgetChars:-1},'BUDGET_INVALID'],[{dailyBudgetUsd:0.000001,modelPricing},'DAILY_COST_BUDGET_EXCEEDED']]) {
    let calls=0
    const bridge=make(()=>{calls++;return ok()},ledger(),config)
    await assert.rejects(bridge.complete(request),{code})
    assert.equal(calls,0)
    assert.equal(bridge.reservedChars.size,0)
  }
  await assert.rejects(make().complete(request),{code:'USAGE_STORE_UNAVAILABLE'})
  await assert.rejects(make(ok,ledger(),{modelPricing}).complete({...request,maxCostUsd:0.000001}),{code:'CALL_COST_LIMIT_EXCEEDED'})
  const bridge=make(ok,ledger())
  await assert.rejects(bridge.withContext({budgetChars:4},()=>bridge.complete(request)),{code:'BUDGET_EXCEEDED'})
})

test('daily budgets total all projects and persist observed provider counters independently of money estimates',async()=>{
  const stream=async function*(){yield* ok();yield {type:'finish',usage:{total_tokens:11,cost_usd:0.05}}}
  for(const [config,code] of [[{dailyBudgetTokens:12},'DAILY_TOKEN_BUDGET_EXCEEDED'],[{modelPricing,dailyBudgetUsd:0.05},'DAILY_COST_BUDGET_EXCEEDED']]) {
    const store=ledger(),bridge=make(stream,store,config)
    await bridge.complete({prompt:'x',maxTokens:10,project_id:'p1'})
    assert.equal(store.rows[0].observed_cost_usd,0.05)
    assert.equal(store.rows[0].tokens_used,11)
    assert.equal(store.rows[0].cost_status,'observed')
    await assert.rejects(bridge.complete({prompt:'y',maxTokens:1,project_id:'p2'}),{code})
    assert.equal(store.rows.length,1)
  }
})

test('JSON retry retains source project and explicit limits; usage observer is non-blocking',async()=>{
  const stream=async function*(){yield {type:'text-delta',text:'plain'}}
  const store=ledger(),bridge=make(stream,store,{},()=>{throw Error('telemetry failure')})
  await assert.rejects(bridge.completeJson({project_id:'retry-project',budget_chars:10,maxTokens:2,prompt:'x'}),{code:'BUDGET_EXCEEDED'})
  assert.equal(store.rows.length,1)
  assert.equal(store.rows[0].project_id,'retry-project')
  const broken=make(ok,{...ledger(),recordMetric(){throw Error('disk unavailable')}},{projectBudgetChars:100})
  assert.equal(await broken.complete({prompt:'x',maxTokens:4}),'ok')
  await assert.rejects(broken.complete({prompt:'x',maxTokens:4}),{code:'USAGE_STORE_UNAVAILABLE'})
})

test('unrelated historical unknowns do not block a daily-only limit; daily unknowns still fail closed',async()=>{
  const store={recordMetric(){},summarizeMetrics({since}){return since ? [] : [{unknown_token_runs:1,unknown_cost_runs:1}]}}
  const caps={dailyBudgetTokens:6,dailyBudgetUsd:1,modelPricing}
  assert.equal(await make(ok,store,caps).complete({prompt:'x',maxTokens:3}),'ok')
  store.summarizeMetrics=()=>[{unknown_token_runs:1,unknown_cost_runs:1}]
  await assert.rejects(make(ok,store,caps).complete({prompt:'x',maxTokens:3}),{code:'TOKEN_USAGE_UNKNOWN'})
  await assert.rejects(make(ok,store,{modelPricing,dailyBudgetUsd:1}).complete({prompt:'x',maxTokens:3}),{code:'COST_USAGE_UNKNOWN'})
})

test('malformed upstream failures do not echo sensitive payloads or conceal format errors',async()=>{
  const err=Object.assign(new Error('Provider failed: private-value'),{request:{}})
  err.request.parent=err
  const bridge=make(async function*(){throw err})
  await assert.rejects(bridge.complete({prompt:'x'}),e=>e.code==='LLM_CALL_FAILED' && !e.message.includes('private-value') && !e.details)
  const schema=make(async function*(){throw Error('response_format unsupported')})
  await assert.rejects(schema.completeJson({prompt:'x',responseFormat:{type:'json_schema'}}),{code:'SCHEMA_UNSUPPORTED'})
})

test('timing follows task metadata and configured overrides, not words in the screenplay',()=>{
  for (const [label,totalMs] of [['题材分类',60000],['角色提取',120000],['虚拟剧组 05 摄影指导',240000],['虚拟剧组 06 表演指导',240000],['剧本',300000],['虚拟剧组 07 角色造型',300000],['成文复审',300000],['其他',180000]]) {
    assert.equal(completionTiming({label,prompt:'审核'}).totalMs,totalMs)
  }
  assert.equal(completionTiming({}, {stage:'crew:04'}).totalMs,300000)
  assert.equal(completionTiming({label:'剧本'},{},{requestTimeoutMs:900}).totalMs,900)
  assert.deepEqual(completionTiming({timeoutMs:500},{stage:'crew:05'},{llmTimeoutMs:200,llmIdleTimeoutMs:80}),{totalMs:200,idleMs:80,role:'05'})
})

test('idle timer refreshes only on output and works even if provider ignores AbortSignal',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const store=ledger(), events=[]
  let emit,signal
  const stream=async function*(opts){signal=opts.signal;while(true)yield await new Promise(r=>{emit=r})}
  const bridge=make(stream,store,{llmTimeoutMs:1000,llmIdleTimeoutMs:100},m=>events.push(m))
  const pending=bridge.complete({label:'虚拟剧组 04 总导演',prompt:'x',shot_id:'S1'})
  const rejected=assert.rejects(pending,error=>error.code==='LLM_IDLE_TIMEOUT' && error.details.output_chars===3)
  await turn()
  for(const part of [{type:'reasoning-delta',text:'private'},{type:'text-delta',text:'abc'},{type:'keepalive'}]) {
    t.mock.timers.tick(80);emit(part);await turn();assert.equal(signal.aborted,false)
  }
  t.mock.timers.tick(21);await rejected
  assert.equal(signal.aborted,true)
  emit({type:'text-delta',text:'late'});await turn()
  assert.equal(store.rows.length,1);assert.equal(store.rows[0].output_chars,3)
  assert.equal(events[0].error_code,'LLM_IDLE_TIMEOUT');assert.equal(events[0].role_id,'04');assert.equal(events[0].shot_id,'S1')
  assert.equal(JSON.stringify(events).includes('private'),false)
})

test('hard task deadline still stops an active stream',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  let emit
  const stream=async function*(){while(true)yield await new Promise(r=>{emit=r})}
  const pending=make(stream,undefined,{llmTimeoutMs:250,llmIdleTimeoutMs:100}).complete({prompt:'x'})
  const rejected=assert.rejects(pending,{code:'LLM_TIMEOUT'})
  await turn()
  for(let i=0;i<3;i++){t.mock.timers.tick(80);emit({type:'text-delta',text:'a'});await turn()}
  t.mock.timers.tick(10);await rejected
  emit({type:'text-delta',text:'late'});await turn()
})

test('caller abort wins, detaches listeners, records one failure and releases all concurrent reservations',async()=>{
  const controller=new AbortController(),store=ledger();let finish
  const stream=async function*(){yield await new Promise(r=>{finish=r})}
  const bridge=make(stream,store,{projectBudgetChars:9,projectBudgetTokens:5,dailyBudgetTokens:5,modelPricing,projectBudgetUsd:1,dailyBudgetUsd:1})
  const request={project_id:'p1',signal:controller.signal,prompt:'a',maxTokens:2}
  const pending=bridge.complete(request)
  await turn()
  await assert.rejects(bridge.complete(request),{code:'BUDGET_EXCEEDED'})
  controller.abort();await assert.rejects(pending,{code:'LLM_ABORTED'})
  finish({type:'text-delta',text:'late'});await turn()
  await assert.rejects(bridge.complete(request),{code:'LLM_ABORTED'})
  assert.equal(getEventListeners(controller.signal,'abort').length,0)
  for(const map of [bridge.reservedChars,bridge.reservedTokens,bridge.reservedCosts,bridge.reservedDailyTokens,bridge.reservedDailyCosts]) assert.equal(map.size,0)
  assert.equal(store.rows.length,1);assert.equal(store.rows[0].error_code,'LLM_ABORTED')
})

test('safe rejection evidence survives the bridge while partial work and unknown 502s stay blocked',async()=>{
  const {recoveryClass}=await import('../src/production/recovery.mjs')
  for(const [meta,expected] of [
    [{details:{accepted:false,retryAfter:'2'}},'transient'],
    [{cause:{safeToRetry:true},response:{headers:new Headers({'retry-after':'2'})}},'transient'],
    [{safeToRetry:true,cause:{partial_output:true}},'uncertain'],
    [{accepted:false,response:{usage:{total_tokens:1}}},'uncertain'],
    [{safe_to_retry:true,details:{accepted:true}},'uncertain'],
    [{safeToRetry:true,cause:{safeToRetry:false}},'uncertain'],
    [{},'uncertain']
  ]){
    const llm=make(async function*(){throw Object.assign(new Error('private-value'),{status:502,...meta})})
    await assert.rejects(llm.complete({prompt:'x'}),e=>{
      assert.equal(recoveryClass(e),expected)
      if(expected==='transient')assert.equal(e.details.retry_after_ms,2000)
      assert.doesNotMatch(JSON.stringify(e),/private-value/i)
      return true
    })
  }
})

test('上游 408/504 保留状态但不泄漏正文，未证实拒绝前禁止自动重发',async()=>{
  const {recoveryClass,unsettledFailure}=await import('../src/production/recovery.mjs')
  for(const status of [408,504]){
    for(const safe of [false,true]){
      const failure=Object.assign(Error('private-value'),{response:{status,...(safe?{accepted:false}:{})}})
      const bridge=make(async function*(){throw failure})
      await assert.rejects(bridge.complete({prompt:'x'}),e=>{
        assert.equal(e.code,'LLM_UPSTREAM_TIMEOUT')
        assert.ok(e.message.includes('HTTP '+status))
        assert.ok(!e.message.includes('private-value'))
        assert.equal(recoveryClass(e),safe?'transient':'uncertain')
        assert.equal(unsettledFailure(e),!safe)
        return true
      })
    }
  }
  const partial=make(async function*(){
    yield {type:'text-delta',text:'partial'}
    throw {http_status:408,accepted:false}
  })
  await assert.rejects(partial.complete({prompt:'x'}),e=>e.code==='LLM_UPSTREAM_TIMEOUT' && unsettledFailure(e))
  await assert.rejects(make(async function*(){throw Error('镜号408')}).complete({prompt:'x'}),{code:'LLM_CALL_FAILED'})
})
