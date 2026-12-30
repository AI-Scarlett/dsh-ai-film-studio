import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createRunStore,runAutomatic} from '../src/production/automatic.mjs'
import {canRestart,hasUnsettledRequest} from '../src/production/unattended-restart.mjs'

const runId='lease-isolation-0026',other='another-worker-0026'
const request={action:'start',runId,text:'《河岸》\n第一场 外 河岸 日\n小林望着远处。',
  selection:{provider:'fixture',model:'offline'},
  options:{approvalMode:'unattended',storyMode:'direct',maxRequests:3,concurrency:1}}
const failHeartbeat=`CREATE TRIGGER deny_pulse BEFORE UPDATE OF heartbeat ON runs
  WHEN OLD.id='${runId}' AND NEW.lease=OLD.lease AND NEW.snapshot=OLD.snapshot
  BEGIN SELECT RAISE(ABORT,'fixture pulse'); END`

function fixture(t,beforeDispatch=()=>{}){
  const dir=mkdtempSync(join(tmpdir(),'film-lease-'))
  const store=createRunStore(dir,{storageStats(){
    beforeDispatch()
    return {bsize:4096,bavail:65536}
  }})
  store.read(runId)
  const db=new DatabaseSync(join(dir,'draft-runs.sqlite'))
  t.after(()=>{db.close();store.close();rmSync(dir,{recursive:true,force:true})})
  return {store,db}
}

test('one failing heartbeat does not kill sibling leases or allow a dispatch until renewal',t=>{
  t.mock.timers.enable({apis:['setInterval','Date'],now:1_000_000})
  const {store,db}=fixture(t)
  const a=store.claim(runId),b=store.claim(other)
  try{
    db.exec(failHeartbeat)
    t.mock.timers.tick(30000)
    const pulse=id=>db.prepare('SELECT heartbeat FROM runs WHERE id=?').get(id).heartbeat
    assert.equal(pulse(runId),1_000_000)
    assert.equal(pulse(other),1_030_000)
    assert.throws(a.checkStorage,{code:'RUN_HEARTBEAT_FAILED',not_dispatched:true,recoveryStop:true})
    b.checkStorage()
    b.save({status:'running',trace:[]})
    assert.equal(store.read(other).status,'running')
    db.exec('DROP TRIGGER deny_pulse')
    a.checkStorage()
    assert.equal(pulse(runId),1_030_000)
  }finally{a.release();b.release()}
})

test('the old lease cannot write, dispatch or unlock a replacement after heartbeat loss',t=>{
  t.mock.timers.enable({apis:['setInterval','Date'],now:1_000_000})
  const {store,db}=fixture(t),old=store.claim(runId)
  db.exec(failHeartbeat)
  t.mock.timers.tick(120001)
  db.exec('DROP TRIGGER deny_pulse')
  const next=store.claim(runId)
  try{
    next.save({status:'running',trace:[]})
    t.mock.timers.tick(30000)
    assert.throws(old.checkStorage,{code:'RUN_LEASE_LOST',not_dispatched:true})
    assert.throws(()=>old.save({status:'draft'}),{code:'RUN_LEASE_LOST'})
    assert.throws(()=>old.saveMeter({requests:1}),{code:'RUN_LEASE_LOST'})
    old.release()
    assert.throws(()=>store.claim(runId),{code:'RUN_BUSY'})
    assert.deepEqual(store.read(runId),{status:'running',trace:[]})
  }finally{next.release()}
})

for(const fault of ['heartbeat','reservation'])test('storage fault before '+fault+' dispatch leaves no phantom charge',async t=>{
  t.mock.timers.enable({apis:['setInterval','Date'],now:1_000_000})
  let calls=0,checks=0
  const {store,db}=fixture(t,()=>{
    if(checks++)return
    if(fault==='heartbeat'){
      db.exec(failHeartbeat)
      t.mock.timers.tick(30000)
    }else db.exec(`CREATE TRIGGER deny_charge BEFORE UPDATE OF snapshot ON runs
      WHEN json_extract(NEW.snapshot,'$.usage.requests')>0
      BEGIN SELECT RAISE(ABORT,'fixture charge'); END`)
  })
  const r=await runAutomatic(request,{store,bridge:{async completeJson(){calls++;throw new Error('not expected')}}})
  assert.equal(calls,0)
  assert.equal(r.status,'blocked')
  const state=store.read(runId)
  assert.equal(state.usage.requests,0)
  assert.equal(state.trace.filter(x=>x.kind==='request').length,0)
  assert.equal(hasUnsettledRequest(state),false)
  assert.equal(state.unattended.passed,false)
  assert.ok(state.issues.some(i=>i.code===(fault==='heartbeat'?'RUN_HEARTBEAT_FAILED':'RUN_RESERVATION_FAILED')))
})

test('failure to store an already returned receipt never authorizes another model submission',async t=>{
  const {store,db}=fixture(t)
  db.exec(`CREATE TRIGGER deny_meter BEFORE INSERT ON run_meter BEGIN SELECT RAISE(ABORT,'fixture meter'); END`)
  let calls=0
  const bridge={async completeJson(){calls++;return {ok:true}}}
  const r=await runAutomatic(request,{store,bridge})
  assert.equal(calls,1)
  assert.equal(r.status,'blocked')
  const state=store.read(runId)
  assert.equal(state.usage.requests,1)
  assert.equal(state.trace.filter(x=>x.kind==='request').length,1)
  assert.equal(hasUnsettledRequest(state),true)
  assert.equal(canRestart(state),false)
  assert.ok(state.issues.some(i=>i.code==='RUN_RECEIPT_FAILED'))
  db.exec('DROP TRIGGER deny_meter')
  await assert.rejects(runAutomatic({action:'resume',runId},{store,bridge}),/未结算/u)
  assert.equal(calls,1)
})
