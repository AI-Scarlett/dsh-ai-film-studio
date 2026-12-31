import { setTimeout as sleep } from 'node:timers/promises'

// Keep just the serializable circuit state on the run. Live probe coordination
// belongs to this process; a resumed run can probe again after its deadline.
const probes = new WeakMap()
function waitForProbe(probe,signal,timeout){
  if(signal?.aborted)throw abortReason(signal)
  // Timed/aborted callers unregister immediately, including when the provider
  // never settles. Only the probe owner can close the circuit.
  return new Promise((resolve,reject)=>{
    const finish=ok=>{
      clearTimeout(timer);probe.delete(finish);signal?.removeEventListener('abort',cancel)
      if(signal?.aborted)reject(abortReason(signal));else resolve(ok)
    }
    const cancel=()=>finish(false)
    const timer=setTimeout(cancel,timeout)
    probe.add(finish)
    signal?.addEventListener('abort',cancel,{once:true})
  })
}
const bounded = (n, fallback, min, max) => Number.isSafeInteger(n) ? Math.max(min, Math.min(max, n)) : fallback
const cleanCode = code => /^[A-Z0-9_]{1,64}$/iu.test(String(code ?? '')) ? String(code).toUpperCase() : 'CALL_FAILED'
const terminal = /BUDGET|TOKENIZER|TOKEN_USAGE|COST|PRICING|PAYMENT|BILLING|BALANCE|QUOTA|CREDIT|AUTH|FORBIDDEN|PERMISSION|CREDENTIAL|API_KEY|ACCESS_DENIED|USAGE_STORE|CANCEL|ABORT|CONTENT_BLOCKED|SAFETY|MODEL_UNAVAILABLE|NO_MODEL|OUTDATED|SCHEMA_UNSUPPORTED/u
const refused = new Set(['LLM_RATE_LIMITED','RATE_LIMITED','TOO_MANY_REQUESTS','SERVICE_UNAVAILABLE','LLM_SERVICE_UNAVAILABLE','TEMPORARILY_UNAVAILABLE','PROVIDER_OVERLOADED','LLM_OVERLOADED','OVERLOADED','OVERLOADED_ERROR'])
const preconnect = new Set(['EAI_AGAIN','ECONNREFUSED','ENETUNREACH','EHOSTUNREACH','UND_ERR_CONNECT_TIMEOUT'])
const ambiguous = new Set(['LLM_UPSTREAM_TIMEOUT','LLM_CALL_FAILED','LLM_FAILED','LLM_TIMEOUT','LLM_IDLE_TIMEOUT','ECONNRESET','ETIMEDOUT','EPIPE','UND_ERR_SOCKET','NETWORK_ERROR','FETCH_FAILED','BAD_GATEWAY','GATEWAY_TIMEOUT'])
const telemetryCode=code=>refused.has(code)||preconnect.has(code)||ambiguous.has(code)||code==='OK'||code==='CIRCUIT_OPEN' ? code : 'CALL_FAILED'
// Transport request ids and local trace ids do not identify paid jobs.
const providerTasks=new WeakMap()
export function bindTask(error,failure){
  const value=[failure,failure?.details,failure?.cause,failure?.response,failure?.cause?.response].map(taskId).find(Boolean)
  if(value)providerTasks.set(error,value)
  return error
}
const taskId=r=>providerTasks.get(r)||r?.prediction_id || r?.task_id || r?.predictionId || r?.taskId
export const possibleWork=r=>!!taskId(r) || r.retryable===false || r.safeToRetry===false || r.safe_to_retry===false ||
  r.accepted===true || r.requestAccepted || r.partial || r.partial_output || r.partialOutput ||
  r.rawOutput || r.generated || r.output || r.outputText || typeof r.text==='string' && r.text || r.raw || r.output_chars>0 || r.outputChars>0 ||
  r.billed || r.charged || r.mayHaveBilled || r.billing_uncertain || r.billingUnknown || r.maybeCharged ||
  r.billingRisk || r.billing_risk || r.observed_cost_usd>0 || r.cost_usd>0 || r.tokens_used>0 || r.observed_tokens>0 || r.output_tokens>0 ||
  r.usage?.cost_usd>0 || r.usage?.costUsd>0 || r.usage?.totalTokens>0 || r.usage?.total_tokens>0 || r.usage?.output_tokens>0 || r.usage?.outputTokens>0

// An explicit input-size rejection permits a smaller request, never a blind
// replay. Check provider metadata and metering before the batcher sees it.
export function contextRejected(error,metric){
  if(error?.recoveryStop || error?.name==='AbortError')return false
  const rows=[error,error?.details,error?.cause,error?.response,metric].filter(Boolean)
  const codes=rows.flatMap(r=>[r.code,r.provider_code,r.error_code]).filter(Boolean).map(cleanCode)
  const statuses=rows.flatMap(r=>[r.status,r.statusCode,r.status_code,r.http_status]).map(Number).filter(n=>n>=400)
  if(rows.some(possibleWork) || codes.some(c=>terminal.test(c)) || statuses.some(n=>![400,413,422].includes(n)))return false
  return statuses.includes(413) || codes.some(c=>['CONTEXT_LENGTH_EXCEEDED','LLM_CONTEXT_LENGTH','LLM_CONTEXT_LIMIT'].includes(c))
}

// Separate explicit local vetoes from unknown transport failures. Keep
// the budget reservation even when no provider request was dispatched.
export function localVeto(error){
  if(error?.not_dispatched!==true)return false
  const pending=[error],seen=new Set()
  while(pending.length){
    const row=pending.pop()
    if(!row || seen.has(row))continue
    if(typeof row!=='object' || seen.size>=16)return false
    seen.add(row)
    if(possibleWork(row) || row.sent || row.requestSent || row.dispatched || row.response ||
       row.usage || row.observed_input_tokens || row.observed_output_tokens || row.input_tokens ||
       row.status>=100 || row.statusCode>=100 || row.http_status>=100)return false
    pending.push(row.cause,row.details)
  }
  return true
}

export function recoveryClass(error, metric) {
  const rows=[error,error?.details,error?.cause,error?.response,metric].filter(Boolean)
  const codes=rows.flatMap(r=>[r.code,r.provider_code,r.error_code]).filter(Boolean).map(cleanCode)
  const statuses=rows.flatMap(r=>[r.status,r.statusCode,r.status_code,r.http_status]).map(Number).filter(Number.isFinite)
  if(error?.recoveryStop || error?.name==='AbortError' || codes.some(c=>terminal.test(c)) || statuses.some(n=>[400,401,402,403,404,409,413,422].includes(n))) return 'terminal'
  if(rows.some(possibleWork)) return 'uncertain'
  // Only outright rejections and pre-connection failures imply no generation.
  // A generic failure, an empty stream, or a timeout after dispatch do not.
  const safe=rows.some(r=>r.not_dispatched===true || r.dispatched===false || r.requestSent===false || r.sent===false || r.accepted===false || r.safeToRetry===true || r.safe_to_retry===true)
  const network=codes.some(c=>preconnect.has(c))
  const rejection=codes.some(c=>refused.has(c)) || statuses.some(n=>[429,503,529].includes(n))
  if(network || rejection || safe && (codes.some(c=>ambiguous.has(c)) || statuses.some(n=>[408,500,502,504].includes(n))))return 'transient'
  if(codes.some(c=>ambiguous.has(c)) || statuses.some(n=>n>=500 || n===408))return 'uncertain'
  return 'other'
}

// A terminal stream abort cannot be retried by transport. It can still
// represent paid work, even if the local signal was never cancelled.
export function unsettledFailure(error,metric){
  if(recoveryClass(error,metric)==='uncertain')return true
  const rows=[error,error?.details,error?.cause,error?.response,metric].filter(Boolean)
  if(rows.some(r=>r.billing_uncertain || r.billingUnknown || r.mayHaveBilled || r.maybeCharged || r.billingRisk || r.billing_risk))return true
  const aborted=rows.some(r=>r.name==='AbortError' || /ABORT|CANCEL/u.test(cleanCode(r.code)))
  return aborted && rows.some(r=>possibleWork({...r,retryable:undefined,safeToRetry:undefined,safe_to_retry:undefined}))
}

export function taskPending(){
  return Object.assign(new Error('提供方已返回任务编号，尚未查明原任务结果，已保留断点并停止重复提交'),{code:'PROVIDER_TASK_PENDING',recoveryStop:true})
}
export function rememberTask(state,error,metric,request){
  const value=[error,error?.details,error?.response,error?.cause,metric].map(taskId).find(Boolean)
  if(!value)return false
  const id=(typeof value==='string'||Number.isSafeInteger(value)) && /^[\w.:-]{1,180}$/u.test(String(value))?String(value):null
  ;(state.pendingTasks??={})[request.inputHash]={...request,id,since:new Date().toISOString()}
  return true
}
// A host may supply a read-only lookup returning the original bridge result.
// No polling by generation, no new task on timeouts, unknowns or billed failures.
export async function recoverTasks(state,bridge,signal,persist){
  for(const task of Object.values(state.pendingTasks||{})){
    signal?.throwIfAborted()
    if(!task.id || typeof bridge.lookupTask!=='function')throw taskPending()
    let answer
    try{answer=await bridge.lookupTask({id:task.id,selection:state.selection,method:task.method,signal})}
    catch{signal?.throwIfAborted();throw taskPending()}
    if(answer?.id!==task.id)throw taskPending()
    const ok=answer.status==='succeeded' && (task.method==='complete'?typeof answer.result==='string':
      answer.result && typeof answer.result==='object')
    if(ok)(state.recoveredTasks??={})[task.inputHash]={result:answer.result,stage:task.stage,label:task.label}
    else if(answer.status!=='failed'||answer.safeToRetry!==true||answer.billed!==false || possibleWork(answer))throw taskPending()
    delete state.pendingTasks[task.inputHash]
    state.trace.push({kind:'task_lookup',stage:task.stage,inputHash:task.inputHash,status:answer.status,at:new Date().toISOString()})
    persist()
  }
}

function stop(error,reason){
  // Preserve the original code, class, cause, and object. The outer batcher
  // must not turn a transport retry into another split/repost cycle.
  if(error && typeof error==='object' && Object.isExtensible(error)){
    try {
      Object.defineProperty(error,'recoveryStop',{value:true,configurable:true})
      Object.defineProperty(error,'recoveryReason',{value:reason,configurable:true})
    } catch { /* immutable provider errors */ }
  }
  return error
}
function abortReason(signal){return stop(signal?.reason ?? Object.assign(new Error('自动恢复已取消'),{code:'LLM_ABORTED'}))}
async function delay(ms,wait,signal){
  if(signal?.aborted)throw abortReason(signal)
  if(!signal)return wait(ms)
  let cancel
  const aborted=new Promise((_,reject)=>{cancel=()=>reject(abortReason(signal));signal.addEventListener('abort',cancel,{once:true})})
  try { await Promise.race([wait(ms,signal),aborted]) }
  finally { signal.removeEventListener('abort',cancel) }
}

/**
 * fn(1-based attempt) returns the original unwrapped result. Pass one mutable
 * `state` object per run/route and persist it from onEvent. `wait(ms, signal)`
 * and `now()` (epoch ms) can be injected. getUsage(attempt) must refer to the
 * current attempt only. probeWaitMs bounds other requests waiting for a probe.
 * No extra paid health-check call: a half-open probe is
 * the next eligible work request. Never persist raw errors or payloads here.
 */
export async function withRecovery(fn, options={}) {
  const {state={},signal,onEvent,getUsage,now=Date.now,wait=(ms,s)=>sleep(ms,undefined,{signal:s})}=options
  if(typeof fn!=='function'||!state||typeof state!=='object'||Array.isArray(state))throw new TypeError('需要请求函数和独立的运行状态对象')
  const attempts=bounded(options.maxAttempts,3,1,5)
  const threshold=bounded(options.threshold,2,1,10)
  const base=bounded(options.baseMs,1000,1,60000)
  const limit=bounded(options.maxDelayMs,30000,1,300000)
  const cooldown=bounded(options.cooldownMs,15000,1,300000)
  const probeWait=bounded(options.probeWaitMs,Math.max(limit,cooldown)+300000,1,600000)
  const notify=async (action,attempt,code,ms=0)=>{
    if(!onEvent)return
    try {await onEvent({kind:'recovery',action,attempt,code:telemetryCode(code),delay_ms:ms,...(ms>0?{next_attempt_at:now()+ms}:{}),failures:state.failures||0,open_until:state.openUntil||0})} catch { /* telemetry must not change request semantics */ }
  }
  let previous
  for(let attempt=1;attempt<=attempts;attempt++){
    if(signal?.aborted)throw abortReason(signal)
    let probe=null,probePassed=false
    try {
      if(state.openUntil>0){
        const ms=Math.max(0,state.openUntil-now())
        // Other callers cannot dispatch a burst during the same outage.
        const ongoing=probes.get(state)
        const deferred=()=>stop(previous || Object.assign(new Error('模型服务冷却中，保留断点'),{code:state.lastCode||'CIRCUIT_OPEN',details:{not_dispatched:true,retry_after_ms:Math.max(0,state.openUntil-now())}}))
        if(ongoing){
          const pending=waitForProbe(ongoing,signal,probeWait)
          void notify('waiting',attempt,state.lastCode,probeWait)
          if(!await pending || state.openUntil)throw deferred()
        }else if(ms>Math.max(limit,cooldown)){
          await notify('defer',attempt,state.lastCode,ms)
          throw deferred()
        }else{
          probe=new Set();probes.set(state,probe)
          const deadline=state.openUntil
          if(ms){await notify('defer',attempt,state.lastCode,ms);await delay(ms,wait,signal)}
          if(state.openUntil>deadline)throw deferred()
          await notify('probe',attempt,state.lastCode)
        }
      }
      if(signal?.aborted)throw abortReason(signal)
      try {
        const value=await fn(attempt)
        if(probe || !state.openUntil){
          const recovering=state.failures || state.openUntil
          state.failures=0;state.openUntil=0;delete state.lastCode
          if(recovering)await notify('closed',attempt,'OK')
        }
        probePassed=true
        return value
      } catch(error){
        if(signal?.aborted)throw stop(error)
        let metric
        try {metric=getUsage?.(attempt)}catch {throw stop(error)}
        if(options.allowContextSplit && contextRejected(error,metric))throw error
        const reason=recoveryClass(error,metric),code=cleanCode(error?.code)
        if(reason==='other')throw error // validation/format handling belongs to the caller
        if(reason!=='transient'){
          await notify('stop',attempt,code)
          throw stop(error,reason)
        }
        previous=error
        state.lastCode=telemetryCode(code)
        state.failures=bounded(state.failures,0,0,1000)+1
        const after=Math.max(0,...[error?.retryAfterMs,error?.retry_after_ms,error?.details?.retry_after_ms,error?.details?.retryAfterMs].map(Number).filter(Number.isFinite))
        const backoff=Math.min(limit,base*2**(attempt-1))
        if(probe || state.failures>=threshold || after>limit){
          state.openUntil=Math.max(state.openUntil||0,now()+Math.max(cooldown,backoff,after))
          await notify('open',attempt,code,state.openUntil-now())
        }
        if(probe || attempt===attempts || after>limit){
          await notify('stop',attempt,code)
          throw stop(error,reason)
        }
        if(!state.openUntil){
          const ms=Math.max(after,backoff)
          await notify('retry',attempt,code,ms)
          await delay(ms,wait,signal)
        }
      }
    } finally {
      if(probe){
        probes.delete(state)
        for(const release of probe)release(probePassed)
      }
    }
  }
}
