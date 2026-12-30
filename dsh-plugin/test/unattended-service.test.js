import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setImmediate as turn} from 'node:timers/promises'
import {removeTempDir} from './helpers/temp-cleanup.mjs'
import {createAutomaticService,createRunStore,runAutomatic} from '../src/production/automatic.mjs'

const runId='unattended-restart-001'
const selection={provider:'local-test',model:'original'}
const text='《关灯》\n第一场 内 书店 夜\n林青望向门外。\n林青：“天黑了。”'
const status={action:'status',runId}
function offline(){
  const calls=[]
  async function send(req){
    calls.push(req.selection)
    throw Object.assign(new Error('停止本地测试'),{code:'LLM_AUTH_FAILED',status:401})
  }
  return {calls,stageReview:true,current:()=>({provider:'another',model:'different'}),completeJson:send,complete:send}
}

// Capture the real initial snapshot without leaving a process or a lease open.
// Put that snapshot back into a file-backed store, then open a new service.
async function fixture(t){
  const dir=mkdtempSync(join(tmpdir(),'film-restart-'))
  const store=createRunStore(dir),services=[]
  t.after(async()=>{
    await Promise.all(services.map(service=>service.close()))
    store.close()
    await removeTempDir(dir,{recursive:true,force:true})
  })
  const controller=new AbortController(),bridge=offline()
  const options={approvalMode:'unattended',maxRequests:10,storyMode:'direct',concurrency:1}
  let saved
  await runAutomatic({action:'start',runId,text,selection,options},{store,bridge,
    signal:controller.signal,onProgress(){
      if(saved)return
      saved=store.read(runId)
      controller.abort()
    }})
  assert.deepEqual(bridge.calls,[])
  assert.equal(saved.status,'running')
  assert.equal(saved.unattended?.enabled,true)
  assert.equal(saved.unattended.restartSafe,true)
  assert.equal(saved.unattended.restarts,0)
  assert.equal(saved.unattended.passed,false)
  function save(s){
    const lease=store.claim(s.runId)
    try{lease.save(s)}finally{lease.release()}
  }
  save(saved)
  store.close()
  function open(){
    const service=createAutomaticService({dir})
    services.push(service)
    return service
  }
  return {store,saved,save,open}
}

test('状态查询不启动恢复。两个 Host 竞争同一断点时只有原模型收到一次调用',async t=>{
  const {store,open}=await fixture(t)
  const first=open(),second=open(),bridge=offline()
  await first.dispatch(status,bridge)
  await first.dispatch({...status,includeDetails:true},bridge)
  assert.deepEqual(bridge.calls,[])
  assert.equal(store.read(runId).unattended.restarts,0)
  await Promise.all([first.recover(bridge),second.recover(bridge),first.recover(bridge)])
  for(let i=0;i<100 && store.read(runId).status==='running';i++)await turn()
  const result=store.read(runId)
  assert.deepEqual(bridge.calls,[selection])
  assert.equal(result.unattended.restarts,1)
  assert.equal(result.usage.requests,1)
  assert.equal(result.status,'blocked')
  assert.equal((await first.dispatch(status)).approved,false)
  await open().recover(bridge)
  assert.deepEqual(bridge.calls,[selection])
})

test('恢复前取消会持久保存，换一个 Host 也不会再次提交',async t=>{
  const {store,open}=await fixture(t)
  const first=open(),bridge=offline()
  await first.dispatch({action:'cancel',runId})
  assert.equal(store.read(runId).status,'cancelled')
  await open().recover(bridge)
  await turn()
  assert.deepEqual(bridge.calls,[])
  assert.equal(store.read(runId).unattended.restarts,0)
})

test('关闭时保存已收到的读稿结果，下次从编剧岗继续，避免重复读稿',async t=>{
  const {store,open}=await fixture(t)
  const first=open(),roles=[]
  let release
  const bridge={async completeJson({role_id}){
    roles.push(role_id)
    if(roles.length>1)throw Object.assign(new Error('到达下一岗'),{code:'LLM_AUTH_FAILED',status:401})
    await new Promise(resolve=>{release=resolve})
    return {summary:'书店',evidence:[4],cast:['林青'],shots:[],
      turns:[{line:4,speaker:'林青',text:'天黑了。',mode:'on_screen'}]}
  }}
  await first.recover(bridge)
  for(let i=0;i<100 && !release;i++)await turn()
  const inFlight=store.read(runId)
  const closing=first.close()
  release?.()
  await closing
  assert.equal(inFlight.unattended.restartSafe,false)
  assert.equal(inFlight.usage.requests,1)
  const saved=store.read(runId)
  assert.deepEqual(roles,['00'])
  assert.equal(saved.status,'running',saved.error)
  assert.equal(saved.unattended.restartSafe,true)
  assert.equal(saved.unattended.restarts,1)
  await open().recover(bridge)
  for(let i=0;i<100 && store.read(runId).status==='running';i++)await turn()
  assert.deepEqual(roles,['00','01'])
  assert.equal(store.read(runId).unattended.restarts,2)
  assert.equal(store.read(runId).usage.requests,2)
})

test('请求进行中收到用户取消，只中止一次，其他实例不会恢复该请求',async t=>{
  const {store,open}=await fixture(t)
  const first=open()
  let sent=0,aborted=0
  const bridge={completeJson({signal}){
    sent++
    return new Promise((_,reject)=>signal.addEventListener('abort',()=>{
      aborted++
      reject(signal.reason)
    },{once:true}))
  }}
  await first.recover(bridge)
  for(let i=0;i<100 && !sent;i++)await turn()
  await first.dispatch({action:'cancel',runId})
  for(let i=0;i<100 && store.read(runId).status==='running';i++)await turn()
  await open().recover(bridge)
  await turn()
  assert.equal(store.read(runId).status,'cancelled')
  assert.equal(store.read(runId).unattended.restartSafe,false)
  assert.deepEqual([sent,aborted],[1,1])
})

test('原文或模型变化、预算耗尽、已恢复两次及结果不确定时均保留断点',async t=>{
  const {store,saved,save,open}=await fixture(t)
  const bridge=offline()
  const changes=[
    s=>s.text+='改稿',
    s=>s.selection.model='changed',
    s=>{s.options.maxRequests=1;s.usage.requests=1;s.trace.push({kind:'request',status:'returned'})},
    s=>s.unattended.restarts=2,
    s=>s.unattended.restartSafe=false,
    s=>s.pendingTasks={a:{id:'unresolved'}}
  ]
  const originals=changes.map((change,index)=>{
    const next=structuredClone(saved)
    if(index)next.runId=runId+'-'+index
    change(next)
    save(next)
    return next
  })
  await open().recover(bridge)
  await turn()
  assert.deepEqual(bridge.calls,[])
  for(const snapshot of originals)assert.deepEqual(store.read(snapshot.runId),snapshot)
})

test('计量已预留但回执未保存时，手动恢复也不重发',async t=>{
  const {open,save,saved}=await fixture(t)
  const service=open(),bridge=offline()
  for(const uncertain of [false,true]){
    const s=structuredClone(saved)
    s.usage.requests=1
    if(uncertain){
      s.trace.push({kind:'request',status:'failed',code:'ETIMEDOUT'})
      s.unattended.uncertain=true
    }
    s.unattended.restartSafe=false
    save(s)
    assert.equal((await service.dispatch(status)).summary.unattended.uncertain,true)
    await assert.rejects(service.dispatch({action:'resume',runId},bridge),/未结算/)
  }
  assert.deepEqual(bridge.calls,[])
})

test('关闭宿主拦截排队调用和已排定的限流重试',async t=>{
  const {open,save,saved,store}=await fixture(t)
  for(const retry of [false,true]){
    save(saved)
    const service=open()
    let sent=0,release
    const bridge={async completeJson(){
      sent++
      await new Promise(resolve=>{release=resolve})
      throw Object.assign(new Error('限流'),{code:'LLM_RATE_LIMITED',status:429})
    }}
    const pending=service.recover(bridge)
    if(retry)for(let i=0;i<100 && !release;i++)await turn()
    const done=service.close()
    release?.()
    await Promise.all([pending,done])
    assert.equal(sent,retry?1:0)
    assert.equal(store.read(runId).usage.requests,sent)
  }
})

test('无人值守工具首次启动缺编号时不生成匿名付费任务，普通自动入口不变',async t=>{
  const {open}=await fixture(t)
  const service=open(),bridge=offline()
  await assert.rejects(service.dispatch({action:'start',text,selection,options:{approvalMode:'unattended'}},bridge,true),/runId/u)
  assert.deepEqual(bridge.calls,[])
  const job=await service.dispatch({action:'start',text,selection,options:{approvalMode:'automatic'}},bridge,true)
  assert.ok(job.runId)
})

test('原任务费用不明或计数与回执不符时拒绝本地和模型修订，不创建子任务',async t=>{
  const {saved,save,store,open}=await fixture(t)
  const service=open(),bridge=offline()
  Object.assign(saved,{status:'blocked',updatedAt:new Date().toISOString()})
  saved.outputs['01']={role_id:'01',auto_draft:true,mode:'draft',version:1,generation_status:'completed',data:{logline:'街口的灯亮了。'}}
  saved.progress.find(r=>r.id==='01').status='draft'
  save(saved)
  const read=()=>service.dispatch({...status,includeDetails:true})
  const target=(await read()).revisionTargets.find(r=>r.id==='01')
  const edit={action:'revise',parentRunId:runId,expectedUpdatedAt:saved.updatedAt,roleId:'01',
    roleVersion:1,fieldToken:target.fields[0].token,instruction:'街口的灯亮起来。'}
  for(const uncertain of [true,false]){
    saved.unattended.uncertain=uncertain
    saved.usage.requests=uncertain?0:1
    save(saved)
    const receipt=await read()
    assert.ok(receipt.summary.unattended.uncertain)
    assert.deepEqual(receipt.revisionTargets,[])
    for(const mode of ['local','model']){
      const child='revision-blocked-'+mode
      await assert.rejects(service.dispatch({...edit,mode,runId:child},bridge),/未结算/u)
      assert.ok(!store.read(child))
    }
  }
  assert.deepEqual(bridge.calls,[])
})

test('同号启动和状态查询对失联任务给出相同待核回执，不续跑、不另计费',async t=>{
  const {store,open,save,saved}=await fixture(t)
  const service=open(),bridge=offline()
  const s=structuredClone(saved)
  s.usage.requests=1
  s.unattended.restartSafe=false
  save(s)
  await service.recover(bridge)
  const query=await service.dispatch(status)
  assert.equal(query.status,'paused')
  assert.equal(query.summary.unattended.uncertain,true)
  for(const tool of [false,true]){
    const again=await service.dispatch({action:'start',runId,text,options:{approvalMode:'unattended'}},bridge,tool)
    assert.deepEqual(again,query)
  }
  await assert.rejects(service.dispatch({action:'start',runId,text:text+'改'}),/已用于其他原文/u)
  await assert.rejects(service.dispatch({action:'resume',runId},bridge),/未结算/u)
  assert.deepEqual(store.read(runId),s)
  assert.deepEqual(bridge.calls,[])
})

test('跨宿主查询和同号启动尊重当前租约，释放后再按未结算处理',async t=>{
  const {open,store,saved}=await fixture(t)
  const other=open(),bridge=offline()
  const lease=store.claim(runId)
  const start={action:'start',runId,options:{approvalMode:'unattended'}}
  try{
    const s=structuredClone(saved)
    s.usage.requests=1
    s.unattended.restartSafe=false
    lease.save(s)
    for(const action of [status,start]){
      const v=await other.dispatch(action,bridge)
      assert.equal(v.status,'running')
      assert.ok(!v.summary.unattended.uncertain)
      assert.equal(v.summary.model_requests,1)
    }
  }finally{lease.release()}
  for(const action of [status,start]){
    const v=await other.dispatch(action,bridge)
    assert.equal(v.status,'paused')
    assert.equal(v.summary.unattended.uncertain,true)
  }
  assert.deepEqual(bridge.calls,[])
})

test('安全断点同号启动只读暂停回执，不能冒充自动恢复',async t=>{
  const {open,store,saved}=await fixture(t)
  const service=open(),bridge=offline()
  const prev=await service.dispatch(status)
  assert.equal(prev.status,'paused')
  assert.ok(!prev.summary.unattended.uncertain)
  assert.deepEqual(await service.dispatch({action:'start',runId,options:{approvalMode:'unattended'}},bridge),prev)
  assert.deepEqual(store.read(runId),saved)
  assert.deepEqual(bridge.calls,[])
})

test('读取租约与接管判定在到期边界一致，查询不会续租',async t=>{
  const {open,store}=await fixture(t)
  const service=open()
  const start=Date.now()
  const now=t.mock.method(Date,'now',()=>start)
  const lease=store.claim(runId)
  try{
    now.mock.mockImplementation(()=>start+120000)
    assert.equal((await service.dispatch(status)).status,'running')
    assert.throws(()=>store.claim(runId),{code:'RUN_BUSY'})
    now.mock.mockImplementation(()=>start+120001)
    assert.equal((await service.dispatch(status)).status,'paused')
    const acquired=store.claim(runId)
    try{assert.equal((await service.dispatch(status)).status,'running')}
    finally{acquired.release()}
  }finally{now.mock.restore();lease.release()}
})
