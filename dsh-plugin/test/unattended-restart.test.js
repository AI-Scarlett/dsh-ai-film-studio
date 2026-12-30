import test from 'node:test'
import assert from 'node:assert/strict'
import {createRunStore} from '../src/production/run-store.mjs'
import {canRestart,createRestartRecovery} from '../src/production/unattended-restart.mjs'

const id=n=>'restart-candidate-'+n
function checkpoint(n=0){
  const selection={provider:'saved',model:'original'}
  return {runId:id(n),status:'running',approvalMode:'automatic',
    options:{approvalMode:'automatic',maxRequests:5},usage:{requests:1},
    trace:[{kind:'request',status:'failed',code:'LLM_RATE_LIMITED'}],
    selection,snapshot:{selection:{...selection}},unattended:{enabled:true,restartSafe:true,restarts:0}}
}
function save(store,state,keepLease=false){
  const lease=store.claim(state.runId)
  lease.save(state)
  if(keepLease)return lease
  lease.release()
}

test('重启必须获授权、保留原模型、确认请求结算并同时满足两项上限',()=>{
  const allowed=checkpoint()
  assert.equal(canRestart(allowed),true)
  allowed.unattended.restarts=1
  assert.equal(canRestart(allowed),true)
  for(const change of [
    s=>delete s.unattended,s=>s.unattended.enabled=1,s=>s.unattended.restartSafe=false,
    s=>s.status='cancelled',s=>s.status='blocked',s=>s.status='draft',s=>s.status='paused',
    s=>s.approvalMode='checkpoints',s=>s.options.approvalMode='checkpoints',
    s=>s.selection.provider='other',s=>s.selection.model='other',s=>delete s.snapshot,
    s=>s.pendingTasks={a:{id:'pending'}},s=>s.recoveredTasks={a:{}},s=>s.revision={pending:true},
    s=>s.unattended.restarts=2,s=>s.unattended.restarts=-1,s=>s.unattended.restarts='0',
    s=>s.options.maxRequests=1,s=>delete s.options.maxRequests,s=>s.options.maxRequests=1001,
    s=>s.usage.requests=2,s=>s.usage.requests=-1,s=>s.error='stop'
  ]){
    const state=checkpoint()
    change(state)
    assert.equal(canRestart(state),false,String(change))
  }
})

test('仅扫描一次。读取候选不会取走租约，未合并的调用计量禁止重发',async t=>{
  const store=createRunStore(':memory:'),sent=[],host={}
  const restart=createRestartRecovery({store,resume:(...args)=>sent.push(args)})
  t.after(()=>{restart.close();store.close()})
  save(store,checkpoint())
  save(store,{...checkpoint(1),status:'cancelled'})
  save(store,{...checkpoint(2),unattended:{enabled:1,restartSafe:true}})
  const pending=save(store,checkpoint(3),true)
  pending.saveMeter({requests:2})
  pending.release()
  assert.deepEqual(store.restartCandidates().map(row=>[row.id,row.availableAt]),[[id(0),0]])
  const held=store.claim(id(0))
  held.release()
  const before=store.read(id(0))
  await restart.recover(null)
  await Promise.all([restart.recover(host),restart.recover(host)])
  assert.deepEqual(sent,[[id(0),host]])
  assert.deepEqual(store.read(id(0)),before)
  assert.equal(store.read(id(3)).usage.requests,2)
})

test('过期租约仅复查一次，续约、撤销和延迟期间变化的任务不会被接管',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:1_000_000})
  const store=createRunStore(':memory:'),sent=[]
  const restart=createRestartRecovery({store,resume:runId=>sent.push(runId)})
  const leases=Array.from({length:5},(_,i)=>save(store,checkpoint(i),true))
  t.after(()=>{restart.close();for(const lease of leases)lease.release();store.close()})
  await restart.recover({})
  t.mock.timers.tick(100)
  leases[1].save(checkpoint(1))
  leases[2].save({...checkpoint(2),status:'cancelled'})
  leases[2].release()
  restart.cancel(id(3))
  leases[4].saveMeter({requests:2})
  t.mock.timers.tick(119900)
  assert.deepEqual(sent,[])
  t.mock.timers.tick(1)
  assert.deepEqual(sent,[id(0)])
  t.mock.timers.tick(120001)
  assert.deepEqual(sent,[id(0)])
})

test('Host 关闭后不会因旧定时器重新打开数据库或恢复任务',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:1_000_000})
  const store=createRunStore(':memory:'),sent=[]
  const lease=save(store,checkpoint(),true)
  const restart=createRestartRecovery({store,resume:runId=>sent.push(runId)})
  await restart.recover({})
  restart.close()
  lease.release()
  store.close()
  store.restartCandidates=()=>{sent.push('unexpected scan');return []}
  t.mock.timers.tick(120001)
  await restart.recover({})
  assert.deepEqual(sent,[])
})
