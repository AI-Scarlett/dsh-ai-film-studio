import {validRunId} from './run-store.mjs'

// A revision clones the parent's meter but drops its unattended policy.
// Check the parent before creating the child, including interrupted saves.
export function hasUnsettledRequest(s){
  if(!s?.unattended?.enabled)return false
  const used=s.usage?.requests
  return !!s.unattended.uncertain || !Number.isSafeInteger(used) || used<0 ||
    !Array.isArray(s.trace) || s.trace.filter(t=>t?.kind==='request').length!==used
}

// A clean shutdown may checkpoint the last paid receipt before local export.
// This admits only local verification. sealUnattended still rebuilds the
// packet, rechecks every quote and validates the final export.
export function localAuditAtLimit(s){
  const policy=s?.unattended,audit=s?.independentReview,used=s?.usage?.requests
  if(policy?.enabled!==true || policy.phase!=='audit' || policy.restartSafe!==true ||
     !['running','paused'].includes(s.status) || s.error || s.revision?.pending ||
     !Number.isSafeInteger(used) || used<=0 || used>1000 || used!==s.options?.maxRequests ||
     hasUnsettledRequest(s) || Object.keys(s.pendingTasks||{}).length || Object.keys(s.recoveredTasks||{}).length ||
     !Array.isArray(audit?.attempts) || ![1,2].includes(audit.attempts.length))return false
  const r=audit.attempts.at(-1),qc=r?.result?.coverage_qc
  return r?.passed===true && qc?.passed===true && Array.isArray(qc.missing_entities) && !qc.missing_entities.length &&
    typeof s.markdown==='string' && !!s.markdown && s.markdown===audit.original &&
    [r.sourceHash,r.markdownHash,r.packetHash].every(h=>/^[a-f0-9]{64}$/u.test(h)) &&
    r.sourceHash===s.snapshot?.sourceSha256 && r.markdownHash===audit.markdownHash && r.packetHash===audit.packetHash
}

// Check once when discovering a candidate and again under the run lease.
// Only the worker knows whether it stopped at a safe checkpoint. A heartbeat
// timeout alone says nothing about a provider accepting the last request.
export function canRestart(s){
  const policy=s?.unattended
  if(policy?.enabled!==true || policy.restartSafe!==true || hasUnsettledRequest(s) || s.status!=='running' ||
     !validRunId(s.runId) || s.approvalMode!=='automatic' || s.options?.approvalMode!=='automatic' ||
     s.error || s.revision?.pending || Object.keys(s.pendingTasks||{}).length ||
     Object.keys(s.recoveredTasks||{}).length)return false
  const {restarts=0}=policy,used=s.usage?.requests,cap=s.options.maxRequests
  if(!Number.isSafeInteger(restarts) || restarts<0 || restarts>=2 ||
     !Number.isSafeInteger(used) || used<0 || !Number.isSafeInteger(cap) || cap>1000 ||
     cap<used || cap===used && !localAuditAtLimit(s))return false
  return ['provider','model'].every(k=>typeof s.selection?.[k]==='string' &&
    s.selection[k].trim() && s.selection[k]===s.snapshot?.selection?.[k])
}

// One scan per Host instance. A crashed worker's lease may still be fresh.
// Recheck it once after expiry. A live worker that renewed it stays in charge.
export function createRestartRecovery({store,resume}){
  const timers=new Map()
  let started=false,closed=false,client
  function cancel(id){
    clearTimeout(timers.get(id))
    timers.delete(id)
  }
  function close(){
    closed=true
    client=null
    for(const id of timers.keys())cancel(id)
  }
  async function recover(bridge,onError=()=>{}){
    if(closed || !bridge)return
    client=bridge
    if(started)return
    started=true
    async function launch(id){
      if(closed)return
      try{
        const row=store.restartCandidates(id)[0]
        if(!Number.isSafeInteger(row?.availableAt) || row.availableAt>Date.now())return
        const state=store.read(id)
        if(state?.runId===id && canRestart(state))await resume(id,client)
      }catch(error){
        if(!closed && error?.code!=='RUN_BUSY')onError()
      }
    }
    const ready=[]
    for(const {id,availableAt} of store.restartCandidates()){
      if(!validRunId(id) || !Number.isSafeInteger(availableAt))continue
      const delay=availableAt-Date.now()
      if(delay<=0)ready.push(launch(id))
      else if(delay<=120001){
        const timer=setTimeout(()=>{timers.delete(id);void launch(id)},delay)
        timer.unref?.()
        timers.set(id,timer)
      }
    }
    await Promise.all(ready)
  }
  return {recover,cancel,close,waiting:id=>timers.has(id)}
}
