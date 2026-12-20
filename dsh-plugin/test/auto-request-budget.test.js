import test from 'node:test'
import assert from 'node:assert/strict'
import {resolveProductionOptions} from '../src/production/defaults.mjs'
import {createRunStore,createAutomaticService,runAutomatic} from '../src/production/automatic.mjs'
const runId='request-budget-001',selection={provider:'unit',model:'offline'}
const req={runId,selection,text:'《钟铺》\n第一场 内 钟表店 日\n小夏抬起头。\n小夏：“慢慢来。”'}
const resume={runId,action:'resume'}
function fixture(store,editorIssue=false){
  const calls=[]
  const bridge={calls,async completeJson({role_id:id,retryOnBadJson}){
    calls.push(id)
    assert.equal(retryOnBadJson,false)
    if(store)assert.equal(store.read(runId).usage.requests,calls.length)
    if(id==='00')return {summary:'钟表店',evidence:[4],cast:['小夏'],shots:[],turns:[{line:4,speaker:'小夏',text:'慢慢来。',mode:'on_screen'}]}
    if(id==='01')return {scene_blocks:[{scene_block_id:'S001',scene_name:'钟表店',event_ids:['E001','E002'],action_and_dialogue:[{type:'action',content:'小夏抬起头。'},{type:'dialogue',speaker:'小夏',line:'慢慢来。'}]}]}
    if(id==='02')return {overall_score:91,issues:editorIssue?[{severity:'A',location:'S001',original_content:'S001：“小夏抬起头。”',evidence:'小夏抬起头。',suggestion:'核实开口时机'}]:[]}
    if(id==='03')return {characters:[{character_id:'C001',name:'小夏',voice_profile:{timbre:'清亮',speaking_rate:'慢速'}}]}
    if(id==='04')return new Promise(resolve=>setImmediate(()=>resolve({shots:[]})))
    throw Error('unexpected call '+id)
  }}
  return bridge
}
test('strict optional request and repair pass limits preserve zero, reject ambiguous values',()=>{
  for(const n of [1,1000])assert.equal(resolveProductionOptions({options:{maxRequests:n,maxRepairPasses:0}}).maxRepairPasses,0)
  for(const [k,ns] of [['maxRequests',[0,-1,1001,null,1.2,true,'1']],['maxRepairPasses',[-1,5,null,false,'0',NaN]]])for(const n of ns)assert.throws(()=>resolveProductionOptions({options:{[k]:n}}),{code:'PRODUCTION_INPUT'})
})
test('cap persisted before provider invocation, explicit increase reuses prior deliveries and keeps checkpoint approval',async()=>{
  const store=createRunStore(':memory:'),bridge=fixture(store),ctx={store,bridge}
  try{
    const result=await runAutomatic({...req,options:{maxRequests:2,approvalMode:'checkpoints'}},ctx)
    assert.equal(result.status,'blocked');assert.match(result.error,/maxRequests/);assert.deepEqual(bridge.calls,['00','01']);assert.equal(store.read(runId).options.maxRepairPasses,4)
    for(const options of [{},{maxRequests:2},{maxRequests:1},{maxRequests:1001},{maxRequests:3,maxRepairPasses:0}])await assert.rejects(runAutomatic({...resume,options},ctx))
    const next=await runAutomatic({...resume,options:{maxRequests:3}},ctx)
    assert.equal(next.status,'paused',next.error);assert.equal(next.approved,false);assert.deepEqual(bridge.calls,['00','01','02']);assert.equal(next.usage.requests,3)
    assert.equal(store.read(runId).trace.find(x=>x.kind==='request_budget').used,2)
  }finally{store.close()}
})
test('concurrent role dispatch cannot spend the same remaining slot',async()=>{
  const store=createRunStore(':memory:'),bridge=fixture(store)
  try{
    const result=await runAutomatic({...req,options:{maxRequests:5,concurrency:3}},{store,bridge})
    assert.equal(result.status,'blocked');assert.equal(bridge.calls.length,5);assert.equal(result.usage.requests,5);assert.match(result.error,/maxRequests/)
  }finally{store.close()}
})
test('a safe transport retry consumes the same cumulative limit',async()=>{
  const store=createRunStore(':memory:');let sent=0
  try{
    const result=await runAutomatic({...req,options:{maxRequests:1}},{store,bridge:{async completeJson(){sent++;throw Object.assign(new Error('refused'),{code:'ECONNREFUSED'})}}})
    assert.equal(result.status,'blocked');assert.match(result.error,/maxRequests/);assert.equal(sent,1);assert.equal(result.usage.failed,1)
  }finally{store.close()}
})
test('pre-breakdown literary rework respects repair and request budgets',async()=>{
  for(const maxRepairPasses of [0,1]){
    const store=createRunStore(':memory:'),bridge=fixture(store,true)
    try{
      const result=await runAutomatic({...req,options:{maxRequests:3,maxRepairPasses}},{store,bridge})
      assert.equal(result.status,'blocked');assert.match(result.error,maxRepairPasses?/maxRequests/:/返工轮次/);assert.deepEqual(bridge.calls,['00','01','02']);assert.equal(store.read(runId).tickets.length,maxRepairPasses)
      if(maxRepairPasses){
        assert.ok(store.read(runId).pendingRepair['01'])
        const next=await runAutomatic({...resume,options:{maxRequests:4}},{store,bridge})
        assert.equal(next.usage.requests,4);assert.equal(bridge.calls.at(-1),'01');assert.equal(store.read(runId).tickets.length,1)
      }
    }finally{store.close()}
  }
})
test('native service rejects invalid resume before detached execution',async()=>{
  const service=createAutomaticService({dir:':memory:'}),bridge=fixture()
  try{
    await service.dispatch({...req,options:{maxRequests:1}},bridge)
    await new Promise(resolve=>setImmediate(resolve))
    const status=await service.dispatch({action:'status',runId},null)
    assert.equal(status.status,'blocked')
    await assert.rejects(service.dispatch(resume,bridge),{code:'REQUEST_BUDGET_EXCEEDED'})
    assert.deepEqual(bridge.calls,['00'])
  }finally{await service.close()}
})
